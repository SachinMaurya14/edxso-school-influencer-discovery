import type {
  DiscoveredPostRecord,
  DiscoveryRelationshipRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';
import type { CommentCompleteness } from '../../shared/schemas.ts';
import type {
  RelationshipBuildOutput,
  SelectedPostCandidate,
} from './types.ts';

/**
 * Builds the validated post-to-commenter relationship graph and enriches each
 * selected post with exact retrieved, duplicate, unique-resolved, and unresolved counts.
 *
 * Guarantees:
 * - One unique relationship per (resolvedProfileId, postId) aggregating all commentIds.
 * - Full referential integrity across selectedPosts, resolvedProfiles, and extractedComments.
 * - Downgrades post completeness honestly if comment/profile pagination was interrupted.
 */
export function buildPostCommenterRelationships(params: {
  selectedCandidates: SelectedPostCandidate[];
  extractedComments: ExtractedCommentEvent[];
  resolvedProfiles: ResolvedProfessionalProfile[];
  duplicateCommentCountByPost: Map<string, number>;
  commentsPaginationComplete: boolean;
  profilesPaginationComplete: boolean;
}): RelationshipBuildOutput {
  const {
    selectedCandidates,
    extractedComments,
    resolvedProfiles,
    duplicateCommentCountByPost,
    commentsPaginationComplete,
    profilesPaginationComplete,
  } = params;

  const warnings: string[] = [];
  const selectedPostIds = new Set(selectedCandidates.map((c) => c.post.id));
  const resolvedProfileIds = new Set(resolvedProfiles.map((p) => p.id));

  // Build one unique relationship per (resolvedProfileId, postId)
  const relMap = new Map<string, { postId: string; resolvedProfileId: string; commentIds: string[] }>();
  const retrievedCountByPost = new Map<string, number>();
  const resolvedProfilesByPost = new Map<string, Set<string>>();
  const unresolvedCountByPost = new Map<string, number>();

  for (const postId of selectedPostIds) {
    retrievedCountByPost.set(postId, 0);
    resolvedProfilesByPost.set(postId, new Set<string>());
    unresolvedCountByPost.set(postId, 0);
  }

  for (const comment of extractedComments) {
    if (!selectedPostIds.has(comment.postId)) {
      continue;
    }

    retrievedCountByPost.set(
      comment.postId,
      (retrievedCountByPost.get(comment.postId) ?? 0) + 1
    );

    if (
      comment.identityStatus === 'resolved' &&
      comment.resolvedProfileId &&
      resolvedProfileIds.has(comment.resolvedProfileId)
    ) {
      resolvedProfilesByPost.get(comment.postId)!.add(comment.resolvedProfileId);
      const relKey = `${comment.postId}::${comment.resolvedProfileId}`;
      const existing = relMap.get(relKey);
      if (existing) {
        existing.commentIds.push(comment.id);
      } else {
        relMap.set(relKey, {
          postId: comment.postId,
          resolvedProfileId: comment.resolvedProfileId,
          commentIds: [comment.id],
        });
      }
    } else {
      unresolvedCountByPost.set(
        comment.postId,
        (unresolvedCountByPost.get(comment.postId) ?? 0) + 1
      );
    }
  }

  const postOrderIndex = new Map<string, number>();
  selectedCandidates.forEach((c, idx) => postOrderIndex.set(c.post.id, idx));

  const relationships: DiscoveryRelationshipRecord[] = Array.from(relMap.values())
    .map((rel) => ({
      postId: rel.postId,
      resolvedProfileId: rel.resolvedProfileId,
      commentIds: rel.commentIds,
      commentCount: rel.commentIds.length,
    }))
    .sort((a, b) => {
      const postCmp = (postOrderIndex.get(a.postId) ?? 0) - (postOrderIndex.get(b.postId) ?? 0);
      if (postCmp !== 0) return postCmp;
      return a.resolvedProfileId.localeCompare(b.resolvedProfileId);
    });

  const discoveredPosts: DiscoveredPostRecord[] = selectedCandidates.map((candidate, index) => {
    const post = candidate.post;
    const retrievedCommentCount = retrievedCountByPost.get(post.id) ?? 0;
    const duplicateCommentCount = duplicateCommentCountByPost.get(post.id) ?? 0;
    const uniqueResolvedCommenterCount = resolvedProfilesByPost.get(post.id)?.size ?? 0;
    const unresolvedCommentCount = unresolvedCountByPost.get(post.id) ?? 0;

    let commentCompleteness: CommentCompleteness = post.commentCompleteness;
    let coverageWarning: string | null = null;

    if (!commentsPaginationComplete) {
      if (commentCompleteness === 'complete') {
        commentCompleteness = 'partial';
      }
      coverageWarning =
        'Comment pagination stopped before reaching the end of provider pages; coverage cannot be treated as complete.';
    } else if (!profilesPaginationComplete && unresolvedCommentCount > 0) {
      coverageWarning =
        'Profile pagination was incomplete; some commenter identities could not be resolved.';
    } else if (commentCompleteness === 'partial') {
      coverageWarning =
        post.knownCommentTotal !== null
          ? `Partial comment coverage: retrieved ${retrievedCommentCount} of ${post.knownCommentTotal} source-reported comments.`
          : 'Partial comment coverage reported by the source dataset.';
    } else if (commentCompleteness === 'unknown') {
      coverageWarning =
        'Source did not report a total comment count; retrieval completeness is unknown.';
    } else if (commentCompleteness === 'unavailable') {
      coverageWarning = 'Comments were reported unavailable for this post in the source dataset.';
    }

    if (
      post.knownCommentTotal !== null &&
      retrievedCommentCount < post.knownCommentTotal &&
      commentCompleteness === 'complete'
    ) {
      commentCompleteness = 'partial';
      coverageWarning = `Retrieved ${retrievedCommentCount} comments, fewer than source-reported total ${post.knownCommentTotal}; downgraded to partial.`;
    }

    return {
      id: post.id,
      sourcePostId: post.sourcePostId,
      originalUrl: post.originalUrl,
      canonicalUrl: post.canonicalUrl,
      authorName: post.authorName,
      authorProfileUrl: post.authorProfileUrl,
      publishedAt: post.publishedAt,
      contentSnippet: post.contentSnippet,
      retrievalOrder: index + 1,
      matchEvidence: candidate.matchEvidence,
      retrievedCommentCount,
      duplicateCommentCount,
      uniqueResolvedCommenterCount,
      unresolvedCommentCount,
      knownCommentTotal: post.knownCommentTotal,
      commentCompleteness,
      completenessNote: post.completenessNote,
      coverageWarning,
      provenance: post.provenance,
    };
  });

  const nonCompleteCount = discoveredPosts.filter(
    (p) => p.commentCompleteness !== 'complete'
  ).length;
  if (nonCompleteCount > 0) {
    warnings.push(
      `${nonCompleteCount} of ${discoveredPosts.length} selected post${discoveredPosts.length === 1 ? '' : 's'} have partial, unknown, or unavailable comment coverage.`
    );
  }

  return {
    relationships,
    discoveredPosts,
    warnings,
  };
}
