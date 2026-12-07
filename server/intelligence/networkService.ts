import { performance } from 'node:perf_hooks';
import type { ProfileAiAnalysis, RunAnalysisResult } from '../../shared/aiSchemas.ts';
import type {
  DiscoveryRunResult,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';
import {
  DEFAULT_MAX_NETWORK_PROFILE_NODES,
  HARD_MAX_NETWORK_PROFILE_NODES,
  type NetworkCommentSnippet,
  type NetworkMetrics,
  type NetworkPostNode,
  type NetworkProfileNode,
  type NetworkRelationshipEdge,
  type NetworkResponse,
  type NetworkUnresolvedNode,
} from '../../shared/intelligenceSchemas.ts';
import type { ProfileReviewDecision, ReviewDecisionStatus } from '../../shared/schemas.ts';
import {
  filterAndSortRankedItems,
  getEffectiveReviewStatus,
  type RankedProfileEntry,
} from '../ai/resultsIntelligence.ts';

export interface NetworkQueryFilters {
  q?: string;
  postId?: string;
  category?: string;
  band?: string;
  minConfidence?: number | null;
  maxConfidence?: number | null;
  shortlistedOnly?: boolean;
  reviewStatus?: 'all' | ReviewDecisionStatus;
  multiPostOnly?: boolean;
  rankedState?: 'all' | 'ranked' | 'unranked';
  maxProfileNodes?: number;
}

const ENGAGEMENT_DISCLAIMER =
  'Edges represent observed commenting activity on the selected source posts only. They do not represent the full LinkedIn social graph or prove personal relationships or decision-maker access.';

function deriveInitials(name: string): string {
  const cleaned = name
    .replace(/\(.*?\)/g, '')
    .replace(/\b(Dr|Prof|Mr|Mrs|Ms|Mx)\.?\s+/gi, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildRelationshipId(postId: string, resolvedProfileId: string): string {
  return `rel_${postId}__${resolvedProfileId}`;
}

/**
 * Computes mathematically exact run-level network metrics from the full validated
 * discovery run (never conflates comment-event count with distinct-post participation).
 */
export function computeNetworkMetrics(run: DiscoveryRunResult): NetworkMetrics {
  const totalPostNodes = run.posts.length;
  const totalProfileNodes = run.profiles.length;
  const totalRelationshipEdges = run.relationships.length;

  let multiPostProfileCount = 0;
  let singlePostProfileCount = 0;
  let maxDistinctPostParticipation = 0;
  let sumDistinctPosts = 0;

  // Derive distinct-post participation directly from validated unique relationships
  const distinctPostsByProfile = new Map<string, Set<string>>();
  for (const profile of run.profiles) {
    distinctPostsByProfile.set(profile.id, new Set<string>());
  }
  for (const rel of run.relationships) {
    const set = distinctPostsByProfile.get(rel.resolvedProfileId);
    if (set) {
      set.add(rel.postId);
    }
  }

  for (const postsSet of distinctPostsByProfile.values()) {
    const degree = postsSet.size;
    sumDistinctPosts += degree;
    if (degree > maxDistinctPostParticipation) {
      maxDistinctPostParticipation = degree;
    }
    if (degree > 1) {
      multiPostProfileCount += 1;
    } else if (degree === 1) {
      singlePostProfileCount += 1;
    }
  }

  const averageDistinctPostParticipation =
    totalProfileNodes > 0 ? Number((sumDistinctPosts / totalProfileNodes).toFixed(2)) : 0;

  return {
    totalPostNodes,
    totalProfileNodes,
    totalRelationshipEdges,
    totalCommentEvents: run.comments.length,
    unresolvedCommenterCount: run.unresolvedCommenters.length,
    multiPostProfileCount,
    singlePostProfileCount,
    maxDistinctPostParticipation,
    averageDistinctPostParticipation,
    postParticipationSummary: run.posts.map((post) => ({
      postId: post.id,
      retrievalOrder: post.retrievalOrder,
      authorName: post.authorName,
      uniqueProfileCount: post.uniqueResolvedCommenterCount,
      retrievedCommentCount: post.retrievedCommentCount,
      unresolvedCommentCount: post.unresolvedCommentCount,
      commentCompleteness: post.commentCompleteness,
    })),
    engagementDisclaimer: ENGAGEMENT_DISCLAIMER,
  };
}

/**
 * Builds the deterministic bipartite relationship graph for `/app/network` strictly
 * from stored DiscoveryRunResult and RunAnalysisResult records (zero new AI inference).
 */
export function buildNetworkGraphResponse(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  filters?: NetworkQueryFilters;
}): NetworkResponse {
  const startMs = performance.now();
  const { run, analysis, shortlistedIds, reviewDecisions, filters = {} } = params;

  const analysisByProfileId = new Map<string, ProfileAiAnalysis>(
    (analysis?.profileAnalyses ?? []).map((item) => [item.resolvedProfileId, item])
  );
  const commentById = new Map<string, ExtractedCommentEvent>(
    run.comments.map((comment) => [comment.id, comment])
  );

  // Full run metrics (always reflect complete source run, never conflated with visible filter subset)
  const metrics = computeNetworkMetrics(run);

  // Filter profiles using the shared Phase 07 full-population engine
  const allEntries: RankedProfileEntry[] = run.profiles.map((profile) => ({
    profile,
    analysis: analysisByProfileId.get(profile.id) ?? null,
  }));

  let filteredEntries = filterAndSortRankedItems(
    allEntries,
    {
      q: filters.q,
      postId: filters.postId,
      category: filters.category,
      includeSecondary: false,
      band: filters.band,
      minConfidence: filters.minConfidence,
      maxConfidence: filters.maxConfidence,
      shortlistedOnly: filters.shortlistedOnly,
      reviewStatus: filters.reviewStatus,
      rankedState: filters.rankedState,
      sort: 'rank_asc',
    },
    shortlistedIds,
    reviewDecisions
  );

  if (filters.multiPostOnly) {
    filteredEntries = filteredEntries.filter(({ profile }) => profile.distinctPostCount > 1);
  }

  // Enforce explicit bounded graph display limit without silently hiding the fact
  const requestedLimit = filters.maxProfileNodes ?? DEFAULT_MAX_NETWORK_PROFILE_NODES;
  const maxProfileNodes = Math.max(
    10,
    Math.min(HARD_MAX_NETWORK_PROFILE_NODES, Math.floor(requestedLimit))
  );

  const matchedProfileCount = filteredEntries.length;
  const displayLimitApplied = matchedProfileCount > maxProfileNodes;
  const displayedEntries = displayLimitApplied
    ? filteredEntries.slice(0, maxProfileNodes)
    : filteredEntries;
  const displayedProfileIds = new Set(displayedEntries.map((e) => e.profile.id));

  // Filter visible posts: if postId filter is active, show that post; otherwise show all selected posts
  const visiblePosts = filters.postId
    ? run.posts.filter((p) => p.id === filters.postId)
    : run.posts;
  const visiblePostIds = new Set(visiblePosts.map((p) => p.id));

  // Index post vertical ordering for deterministic crossing-minimized bipartite layout
  const postOrderMap = new Map<string, number>();
  visiblePosts.forEach((post, index) => postOrderMap.set(post.id, index));

  // Partition displayed profiles into multi-post (bridge column) vs single-post (clustered by primary post)
  const multiPostVisible: RankedProfileEntry[] = [];
  const singlePostVisible: RankedProfileEntry[] = [];

  for (const entry of displayedEntries) {
    const activePosts = entry.profile.associatedPostIds.filter((pid) => visiblePostIds.has(pid));
    if (entry.profile.distinctPostCount > 1 && activePosts.length > 1) {
      multiPostVisible.push(entry);
    } else {
      singlePostVisible.push(entry);
    }
  }

  // Sort single-post profiles by their connected post order, then by rank/extraction order to minimize edge crossings
  singlePostVisible.sort((a, b) => {
    const postA = a.profile.associatedPostIds.find((pid) => visiblePostIds.has(pid)) ?? '';
    const postB = b.profile.associatedPostIds.find((pid) => visiblePostIds.has(pid)) ?? '';
    const orderDiff = (postOrderMap.get(postA) ?? 99) - (postOrderMap.get(postB) ?? 99);
    if (orderDiff !== 0) return orderDiff;
    const rankA = a.analysis?.rank ?? Number.MAX_SAFE_INTEGER;
    const rankB = b.analysis?.rank ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.profile.extractionOrder - b.profile.extractionOrder;
  });

  // Sort multi-post profiles by mean post index to align smoothly between the posts they bridge
  multiPostVisible.sort((a, b) => {
    const meanIdx = (p: ResolvedProfessionalProfile) => {
      const idxs = p.associatedPostIds
        .filter((pid) => visiblePostIds.has(pid))
        .map((pid) => postOrderMap.get(pid) ?? 0);
      return idxs.length > 0 ? idxs.reduce((s, v) => s + v, 0) / idxs.length : 0;
    };
    const diff = meanIdx(a.profile) - meanIdx(b.profile);
    if (Math.abs(diff) > 0.001) return diff;
    return (a.analysis?.rank ?? 9999) - (b.analysis?.rank ?? 9999);
  });

  // Compute deterministic coordinates:
  // Column 0 (x=40): Source Posts
  // Column 1 (x=430): Multi-post Bridge Professionals (if any)
  // Column 2 (x=810 if bridges exist, else x=470): Single-post Professionals arranged in 2 tidy columns when > 12
  const hasMultiColumn = multiPostVisible.length > 0;
  const singleColStartX = hasMultiColumn ? 800 : 470;
  const singleRowSpacing = 112;
  const singleUseTwoSubCols = singlePostVisible.length > 14;

  const singleColumnRows = singleUseTwoSubCols
    ? Math.ceil(singlePostVisible.length / 2)
    : singlePostVisible.length;
  const totalCanvasHeight = Math.max(
    visiblePosts.length * 195,
    multiPostVisible.length * 135,
    singleColumnRows * singleRowSpacing,
    460
  );

  // Position Post nodes evenly across the vertical axis
  const postStepY =
    visiblePosts.length > 1
      ? Math.max(170, (totalCanvasHeight - 140) / (visiblePosts.length - 1))
      : 0;
  const postStartY = visiblePosts.length === 1 ? totalCanvasHeight / 2 - 70 : 40;

  const postNodes: NetworkPostNode[] = visiblePosts.map((post, idx) => ({
    id: `post:${post.id}`,
    nodeType: 'post',
    postId: post.id,
    sourcePostId: post.sourcePostId,
    retrievalOrder: post.retrievalOrder,
    authorName: post.authorName,
    publishedAt: post.publishedAt,
    contentSnippet: post.contentSnippet,
    originalUrl: post.originalUrl,
    canonicalUrl: post.canonicalUrl,
    retrievedCommentCount: post.retrievedCommentCount,
    uniqueResolvedCommenterCount: post.uniqueResolvedCommenterCount,
    unresolvedCommentCount: post.unresolvedCommentCount,
    knownCommentTotal: post.knownCommentTotal,
    commentCompleteness: post.commentCompleteness,
    coverageWarning: post.coverageWarning,
    sourceName: post.provenance.sourceName,
    sourceType: post.provenance.sourceType,
    isSynthetic: post.provenance.isSynthetic,
    position: {
      x: 40,
      y: Math.round(postStartY + idx * postStepY),
    },
  }));

  const toProfileNode = (
    entry: RankedProfileEntry,
    x: number,
    y: number
  ): NetworkProfileNode => {
    const { profile, analysis: profileAnalysis } = entry;
    return {
      id: `profile:${profile.id}`,
      nodeType: 'profile',
      profileId: profile.id,
      name: profile.name,
      initials: deriveInitials(profile.name),
      currentRole: profile.currentRole,
      organisation: profile.organisation,
      location: profile.location,
      canonicalProfileUrl: profile.canonicalProfileUrl,
      primaryCategory: profileAnalysis?.primaryCategory ?? null,
      primaryCategoryLabel: profileAnalysis?.primaryCategoryLabel ?? null,
      relevanceScore: profileAnalysis?.relevanceScore ?? null,
      unroundedRelevanceScore: profileAnalysis?.unroundedRelevanceScore ?? null,
      relevanceBand: profileAnalysis?.relevanceBand ?? null,
      rank: profileAnalysis?.rank ?? null,
      evidenceConfidenceIndex: profileAnalysis?.evidenceConfidence.index ?? null,
      evidenceConfidenceBand: profileAnalysis?.evidenceConfidence.band ?? null,
      manualReviewRecommended: profileAnalysis?.manualReviewRecommended ?? false,
      isShortlisted: shortlistedIds.has(profile.id),
      reviewStatus: getEffectiveReviewStatus(profile.id, reviewDecisions),
      distinctPostCount: profile.distinctPostCount,
      commentCount: profile.commentCount,
      associatedPostIds: profile.associatedPostIds,
      position: { x: Math.round(x), y: Math.round(y) },
    };
  };

  const profileNodes: NetworkProfileNode[] = [];

  // Position multi-post bridge profiles in center column
  const multiStepY =
    multiPostVisible.length > 1
      ? Math.max(124, (totalCanvasHeight - 160) / (multiPostVisible.length - 1))
      : 0;
  const multiStartY = multiPostVisible.length === 1 ? totalCanvasHeight / 2 - 50 : 60;
  multiPostVisible.forEach((entry, idx) => {
    profileNodes.push(toProfileNode(entry, 430, multiStartY + idx * multiStepY));
  });

  // Position single-post profiles on right axis
  singlePostVisible.forEach((entry, idx) => {
    if (singleUseTwoSubCols) {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = singleColStartX + col * 310;
      const y = 30 + row * singleRowSpacing;
      profileNodes.push(toProfileNode(entry, x, y));
    } else {
      const y = 30 + idx * singleRowSpacing;
      profileNodes.push(toProfileNode(entry, singleColStartX, y));
    }
  });

  // Build validated relationship edges strictly from DiscoveryRelationshipRecord[]
  const edges: NetworkRelationshipEdge[] = [];
  for (const rel of run.relationships) {
    if (!visiblePostIds.has(rel.postId) || !displayedProfileIds.has(rel.resolvedProfileId)) {
      continue;
    }
    const comments: NetworkCommentSnippet[] = rel.commentIds
      .map((cid) => commentById.get(cid))
      .filter((c): c is ExtractedCommentEvent => Boolean(c))
      .map((c) => ({
        commentId: c.id,
        sourceCommentId: c.sourceCommentId,
        publishedAt: c.publishedAt,
        content: c.content,
        parentCommentId: c.parentCommentId,
      }));

    const relId = buildRelationshipId(rel.postId, rel.resolvedProfileId);
    const post = visiblePosts.find((p) => p.id === rel.postId);

    edges.push({
      id: `edge:${relId}`,
      relationshipId: relId,
      sourceNodeId: `post:${rel.postId}`,
      targetNodeId: `profile:${rel.resolvedProfileId}`,
      edgeKind: 'post_profile',
      postId: rel.postId,
      resolvedProfileId: rel.resolvedProfileId,
      commentIds: rel.commentIds,
      commentCount: rel.commentCount,
      comments,
      sourceName: post?.provenance.sourceName ?? run.datasetName,
      isSynthetic: run.isSynthetic,
    });
  }

  // Optional unresolved-commenter group nodes (per post, only when unresolved records exist & not filtering to resolved-only criteria)
  const unresolvedNodes: NetworkUnresolvedNode[] = [];
  const hasProfileOnlyFilter = Boolean(
    filters.shortlistedOnly ||
      filters.multiPostOnly ||
      (filters.category && filters.category !== 'all') ||
      (filters.band && filters.band !== 'all') ||
      filters.rankedState === 'ranked' ||
      (filters.reviewStatus && filters.reviewStatus !== 'all')
  );

  if (!hasProfileOnlyFilter && run.unresolvedCommenters.length > 0) {
    const unresolvedByPost = new Map<string, typeof run.unresolvedCommenters>();
    for (const u of run.unresolvedCommenters) {
      if (!visiblePostIds.has(u.postId)) continue;
      const list = unresolvedByPost.get(u.postId) ?? [];
      list.push(u);
      unresolvedByPost.set(u.postId, list);
    }

    for (const [postId, items] of unresolvedByPost.entries()) {
      const postNode = postNodes.find((pn) => pn.postId === postId);
      if (!postNode) continue;
      const nodeId = `unresolved:${postId}`;
      const commentIds = items.map((i) => i.commentId);
      unresolvedNodes.push({
        id: nodeId,
        nodeType: 'unresolved_group',
        postId,
        unresolvedCommentCount: items.length,
        commentIds,
        note: `${items.length} comment event${items.length === 1 ? '' : 's'} with unresolved commenter identity (no invented profile).`,
        position: {
          x: 40,
          y: postNode.position.y + 132,
        },
      });
      edges.push({
        id: `edge:unresolved_${postId}`,
        relationshipId: `rel_unresolved_${postId}`,
        sourceNodeId: postNode.id,
        targetNodeId: nodeId,
        edgeKind: 'post_unresolved',
        postId,
        resolvedProfileId: null,
        commentIds,
        commentCount: items.length,
        comments: items.map((i) => ({
          commentId: i.commentId,
          sourceCommentId: i.sourceCommentId,
          publishedAt: i.publishedAt,
          content: i.content,
          parentCommentId: null,
        })),
        sourceName: postNode.sourceName,
        isSynthetic: run.isSynthetic,
      });
    }
  }

  const computedDurationMs = Number((performance.now() - startMs).toFixed(2));

  return {
    runId: run.runId,
    datasetId: run.datasetId,
    datasetName: run.datasetName,
    searchPhrase: run.searchPhrase,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    analysisAvailable: analysis !== null,
    completedAt: run.completedAt,
    computedDurationMs,
    postNodes,
    profileNodes,
    unresolvedNodes,
    edges,
    totalCounts: {
      posts: run.posts.length,
      profiles: run.profiles.length,
      relationships: run.relationships.length,
      unresolvedCommenters: run.unresolvedCommenters.length,
    },
    visibleCounts: {
      posts: postNodes.length,
      profiles: profileNodes.length,
      relationships: edges.filter((e) => e.edgeKind === 'post_profile').length,
      unresolvedGroups: unresolvedNodes.length,
    },
    displayLimit: {
      applied: displayLimitApplied,
      maxProfileNodes,
      matchedProfileCount,
      omittedProfileCount: Math.max(0, matchedProfileCount - profileNodes.length),
      notice: displayLimitApplied
        ? `Showing top ${profileNodes.length} of ${matchedProfileCount} matching resolved professionals for interactive canvas responsiveness. All ${run.profiles.length} profiles remain accessible in People Explorer and Exports.`
        : null,
    },
    metrics,
  };
}
