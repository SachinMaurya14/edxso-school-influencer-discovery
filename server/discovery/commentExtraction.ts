import type {
  CanonicalCommentRecord,
  CanonicalProfileRecord,
} from '../../shared/providerSchemas.ts';
import type { DataProvider } from '../providers/types.ts';
import {
  traverseProviderPages,
  type CommentExtractionOutput,
} from './types.ts';

export interface CommentExtractionParams {
  provider: DataProvider;
  sessionId: string;
  selectedPostIds: string[];
  pageSize?: number;
  maxPages?: number;
}

/**
 * Retrieves all available authorised comment pages and profile pages for the selected posts
 * through the unified DataProvider abstraction, without applying any top-N commenter cap.
 *
 * - Preserves nested/reply comments (retaining parentCommentId) without counting parent refs as extra events.
 * - Detects and counts duplicate source comment events per post cleanly.
 * - Preserves provider pagination completeness honestly on errors, loops, or page caps.
 */
export async function extractCommentsForPosts(
  params: CommentExtractionParams
): Promise<CommentExtractionOutput> {
  const commentsByPost = new Map<string, CanonicalCommentRecord[]>();
  const duplicateCommentCountByPost = new Map<string, number>();
  for (const postId of params.selectedPostIds) {
    commentsByPost.set(postId, []);
    duplicateCommentCountByPost.set(postId, 0);
  }

  if (params.selectedPostIds.length === 0) {
    return {
      commentsByPost,
      allUniqueComments: [],
      profilesById: new Map(),
      duplicateCommentCountByPost,
      totalDuplicateCommentEvents: 0,
      commentsPagesFetched: 0,
      profilesPagesFetched: 0,
      commentsPaginationComplete: true,
      profilesPaginationComplete: true,
      warnings: [],
    };
  }

  const selectedPostIdSet = new Set(params.selectedPostIds);

  const [commentTraversal, profileTraversal] = await Promise.all([
    traverseProviderPages(
      (pagination) => params.provider.listComments(params.sessionId, pagination),
      {
        resourceLabel: 'comments',
        pageSize: params.pageSize,
        maxPages: params.maxPages,
      }
    ),
    traverseProviderPages(
      (pagination) => params.provider.listProfiles(params.sessionId, pagination),
      {
        resourceLabel: 'profiles',
        pageSize: params.pageSize,
        maxPages: params.maxPages,
      }
    ),
  ]);

  const warnings: string[] = [
    ...commentTraversal.warnings,
    ...profileTraversal.warnings,
  ];

  const profilesById = new Map<string, CanonicalProfileRecord>();
  for (const profile of profileTraversal.items) {
    if (!profilesById.has(profile.id)) {
      profilesById.set(profile.id, profile);
    }
  }

  const seenCommentIds = new Set<string>();
  const seenSourceCommentKeys = new Set<string>();
  const seenExactTimestampedEvent = new Set<string>();
  const allUniqueComments: CanonicalCommentRecord[] = [];
  let totalDuplicateCommentEvents = 0;

  for (const comment of commentTraversal.items) {
    if (!selectedPostIdSet.has(comment.postId)) {
      continue;
    }

    const sourceKey =
      comment.sourceCommentId && comment.sourceCommentId.trim().length > 0
        ? `${comment.postId}::src::${comment.sourceCommentId.trim()}`
        : null;
    const exactEventKey =
      comment.publishedAt !== null
        ? `${comment.postId}::${comment.commenterProfileId}::${comment.publishedAt}::${comment.content}`
        : null;

    const isDuplicate =
      seenCommentIds.has(comment.id) ||
      (sourceKey !== null && seenSourceCommentKeys.has(sourceKey)) ||
      (exactEventKey !== null && seenExactTimestampedEvent.has(exactEventKey));

    if (isDuplicate) {
      totalDuplicateCommentEvents += 1;
      duplicateCommentCountByPost.set(
        comment.postId,
        (duplicateCommentCountByPost.get(comment.postId) ?? 0) + 1
      );
      continue;
    }

    seenCommentIds.add(comment.id);
    if (sourceKey !== null) {
      seenSourceCommentKeys.add(sourceKey);
    }
    if (exactEventKey !== null) {
      seenExactTimestampedEvent.add(exactEventKey);
    }

    allUniqueComments.push(comment);
    const list = commentsByPost.get(comment.postId);
    if (list) {
      list.push(comment);
    }
  }

  // Deterministic ordering of comments within each post (publishedAt ASC where present, then id ASC)
  for (const [, list] of commentsByPost.entries()) {
    list.sort((a, b) => {
      const aMs = a.publishedAt ? Date.parse(a.publishedAt) : Number.MAX_SAFE_INTEGER;
      const bMs = b.publishedAt ? Date.parse(b.publishedAt) : Number.MAX_SAFE_INTEGER;
      if (aMs !== bMs) return aMs - bMs;
      return a.id.localeCompare(b.id);
    });
  }

  // Build ordered allUniqueComments aligned with selectedPostIds order
  const orderedComments: CanonicalCommentRecord[] = [];
  for (const postId of params.selectedPostIds) {
    const list = commentsByPost.get(postId);
    if (list) {
      orderedComments.push(...list);
    }
  }

  if (totalDuplicateCommentEvents > 0) {
    warnings.push(
      `Detected and excluded ${totalDuplicateCommentEvents} duplicate source comment event${totalDuplicateCommentEvents === 1 ? '' : 's'} across selected posts.`
    );
  }

  return {
    commentsByPost,
    allUniqueComments: orderedComments,
    profilesById,
    duplicateCommentCountByPost,
    totalDuplicateCommentEvents,
    commentsPagesFetched: commentTraversal.pagesFetched,
    profilesPagesFetched: profileTraversal.pagesFetched,
    commentsPaginationComplete: commentTraversal.paginationComplete,
    profilesPaginationComplete: profileTraversal.paginationComplete,
    warnings,
  };
}
