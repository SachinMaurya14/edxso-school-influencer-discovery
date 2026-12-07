import { z } from 'zod';
import {
  DimensionKeySchema,
  ProfessionalCategoryIdSchema,
  RelevanceBandSchema,
} from './aiSchemas.ts';
import {
  CommentCompletenessSchema,
  DataSourceTypeSchema,
  EvidenceConfidenceSchema,
  ReviewDecisionStatusSchema,
} from './schemas.ts';

// ============================================================================
// Network Intelligence Contracts (Phase 08)
// ============================================================================

export const DEFAULT_MAX_NETWORK_PROFILE_NODES = 150;
export const HARD_MAX_NETWORK_PROFILE_NODES = 250;

export const NetworkPostNodeSchema = z.object({
  id: z.string().min(1),
  nodeType: z.literal('post'),
  postId: z.string().min(1),
  sourcePostId: z.string().nullable(),
  retrievalOrder: z.number().int().positive(),
  authorName: z.string().min(1),
  publishedAt: z.string().min(1),
  contentSnippet: z.string().min(1),
  originalUrl: z.string().min(1),
  canonicalUrl: z.string().nullable(),
  retrievedCommentCount: z.number().int().nonnegative(),
  uniqueResolvedCommenterCount: z.number().int().nonnegative(),
  unresolvedCommentCount: z.number().int().nonnegative(),
  knownCommentTotal: z.number().int().nonnegative().nullable(),
  commentCompleteness: CommentCompletenessSchema,
  coverageWarning: z.string().nullable(),
  sourceName: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  position: z.object({ x: z.number(), y: z.number() }),
});

export type NetworkPostNode = z.infer<typeof NetworkPostNodeSchema>;

export const NetworkProfileNodeSchema = z.object({
  id: z.string().min(1),
  nodeType: z.literal('profile'),
  profileId: z.string().min(1),
  name: z.string().min(1),
  initials: z.string().min(1).max(4),
  currentRole: z.string().nullable(),
  organisation: z.string().nullable(),
  location: z.string().nullable(),
  canonicalProfileUrl: z.string().nullable(),
  primaryCategory: ProfessionalCategoryIdSchema.nullable(),
  primaryCategoryLabel: z.string().nullable(),
  relevanceScore: z.number().min(0).max(100).nullable(),
  unroundedRelevanceScore: z.number().min(0).max(100).nullable(),
  relevanceBand: RelevanceBandSchema.nullable(),
  rank: z.number().int().positive().nullable(),
  evidenceConfidenceIndex: z.number().min(0).max(100).nullable(),
  evidenceConfidenceBand: EvidenceConfidenceSchema.nullable(),
  manualReviewRecommended: z.boolean(),
  isShortlisted: z.boolean(),
  reviewStatus: ReviewDecisionStatusSchema,
  distinctPostCount: z.number().int().positive(),
  commentCount: z.number().int().positive(),
  associatedPostIds: z.array(z.string().min(1)),
  position: z.object({ x: z.number(), y: z.number() }),
});

export type NetworkProfileNode = z.infer<typeof NetworkProfileNodeSchema>;

export const NetworkUnresolvedNodeSchema = z.object({
  id: z.string().min(1),
  nodeType: z.literal('unresolved_group'),
  postId: z.string().min(1),
  unresolvedCommentCount: z.number().int().positive(),
  commentIds: z.array(z.string().min(1)),
  note: z.string().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
});

export type NetworkUnresolvedNode = z.infer<typeof NetworkUnresolvedNodeSchema>;

export const NetworkCommentSnippetSchema = z.object({
  commentId: z.string().min(1),
  sourceCommentId: z.string().nullable(),
  publishedAt: z.string().nullable(),
  content: z.string().min(1),
  parentCommentId: z.string().nullable(),
});

export type NetworkCommentSnippet = z.infer<typeof NetworkCommentSnippetSchema>;

export const NetworkRelationshipEdgeSchema = z.object({
  id: z.string().min(1),
  relationshipId: z.string().min(1),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  edgeKind: z.enum(['post_profile', 'post_unresolved']),
  postId: z.string().min(1),
  resolvedProfileId: z.string().nullable(),
  commentIds: z.array(z.string().min(1)),
  commentCount: z.number().int().positive(),
  comments: z.array(NetworkCommentSnippetSchema),
  sourceName: z.string().min(1),
  isSynthetic: z.boolean(),
});

export type NetworkRelationshipEdge = z.infer<typeof NetworkRelationshipEdgeSchema>;

export const NetworkMetricsSchema = z.object({
  totalPostNodes: z.number().int().nonnegative(),
  totalProfileNodes: z.number().int().nonnegative(),
  totalRelationshipEdges: z.number().int().nonnegative(),
  totalCommentEvents: z.number().int().nonnegative(),
  unresolvedCommenterCount: z.number().int().nonnegative(),
  multiPostProfileCount: z.number().int().nonnegative(),
  singlePostProfileCount: z.number().int().nonnegative(),
  maxDistinctPostParticipation: z.number().int().nonnegative(),
  averageDistinctPostParticipation: z.number().nonnegative(),
  postParticipationSummary: z.array(
    z.object({
      postId: z.string().min(1),
      retrievalOrder: z.number().int().positive(),
      authorName: z.string().min(1),
      uniqueProfileCount: z.number().int().nonnegative(),
      retrievedCommentCount: z.number().int().nonnegative(),
      unresolvedCommentCount: z.number().int().nonnegative(),
      commentCompleteness: CommentCompletenessSchema,
    })
  ),
  engagementDisclaimer: z.string().min(1),
});

export type NetworkMetrics = z.infer<typeof NetworkMetricsSchema>;

export const NetworkResponseSchema = z.object({
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  searchPhrase: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  analysisAvailable: z.boolean(),
  completedAt: z.string().min(1),
  computedDurationMs: z.number().nonnegative(),
  postNodes: z.array(NetworkPostNodeSchema),
  profileNodes: z.array(NetworkProfileNodeSchema),
  unresolvedNodes: z.array(NetworkUnresolvedNodeSchema),
  edges: z.array(NetworkRelationshipEdgeSchema),
  totalCounts: z.object({
    posts: z.number().int().nonnegative(),
    profiles: z.number().int().nonnegative(),
    relationships: z.number().int().nonnegative(),
    unresolvedCommenters: z.number().int().nonnegative(),
  }),
  visibleCounts: z.object({
    posts: z.number().int().nonnegative(),
    profiles: z.number().int().nonnegative(),
    relationships: z.number().int().nonnegative(),
    unresolvedGroups: z.number().int().nonnegative(),
  }),
  displayLimit: z.object({
    applied: z.boolean(),
    maxProfileNodes: z.number().int().positive(),
    matchedProfileCount: z.number().int().nonnegative(),
    omittedProfileCount: z.number().int().nonnegative(),
    notice: z.string().nullable(),
  }),
  metrics: NetworkMetricsSchema,
});

export type NetworkResponse = z.infer<typeof NetworkResponseSchema>;

// ============================================================================
// Discovery Analytics Contracts (Phase 08)
// ============================================================================

export const AnalyticsScopeSchema = z.enum(['all', 'ranked', 'shortlisted']);
export type AnalyticsScope = z.infer<typeof AnalyticsScopeSchema>;

export const ScoreBinSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  min: z.number().int().min(0).max(100),
  max: z.number().int().min(0).max(100),
  count: z.number().int().nonnegative(),
});

export type ScoreBin = z.infer<typeof ScoreBinSchema>;

export const CategoryDistributionItemSchema = z.object({
  categoryId: ProfessionalCategoryIdSchema,
  label: z.string().min(1),
  isPositiveTarget: z.boolean(),
  primaryCount: z.number().int().nonnegative(),
  secondaryCount: z.number().int().nonnegative(),
  anyMentionCount: z.number().int().nonnegative(),
});

export type CategoryDistributionItem = z.infer<typeof CategoryDistributionItemSchema>;

export const DimensionAggregateSchema = z.object({
  key: DimensionKeySchema,
  label: z.string().min(1),
  weight: z.number().min(0).max(1),
  maxPoints: z.number().min(0).max(100),
  assessableCount: z.number().int().nonnegative(),
  missingOrUnknownCount: z.number().int().nonnegative(),
  averageNormalizedValue: z.number().min(0).max(1).nullable(),
  averageContributionAssessable: z.number().min(0).max(100).nullable(),
  averageContributionAllRanked: z.number().min(0).max(100).nullable(),
});

export type DimensionAggregate = z.infer<typeof DimensionAggregateSchema>;

export const ScatterProfilePointSchema = z.object({
  profileId: z.string().min(1),
  name: z.string().min(1),
  currentRole: z.string().nullable(),
  primaryCategoryLabel: z.string(),
  relevanceScore: z.number().min(0).max(100),
  unroundedRelevanceScore: z.number().min(0).max(100),
  relevanceBand: RelevanceBandSchema,
  confidenceIndex: z.number().min(0).max(100),
  confidenceBand: EvidenceConfidenceSchema,
  rank: z.number().int().positive().nullable(),
  isShortlisted: z.boolean(),
  manualReviewRecommended: z.boolean(),
});

export type ScatterProfilePoint = z.infer<typeof ScatterProfilePointSchema>;

export const PostCoverageAnalyticsItemSchema = z.object({
  postId: z.string().min(1),
  retrievalOrder: z.number().int().positive(),
  shortLabel: z.string().min(1),
  authorName: z.string().min(1),
  publishedAt: z.string().min(1),
  retrievedCommentCount: z.number().int().nonnegative(),
  uniqueResolvedCommenterCount: z.number().int().nonnegative(),
  unresolvedCommentCount: z.number().int().nonnegative(),
  knownCommentTotal: z.number().int().nonnegative().nullable(),
  commentCompleteness: CommentCompletenessSchema,
  highRelevanceCount: z.number().int().nonnegative(),
  moderateRelevanceCount: z.number().int().nonnegative(),
  lowRelevanceCount: z.number().int().nonnegative(),
  unrankedCount: z.number().int().nonnegative(),
});

export type PostCoverageAnalyticsItem = z.infer<typeof PostCoverageAnalyticsItemSchema>;

export const AnalyticsResponseSchema = z.object({
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  searchPhrase: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  completedAt: z.string().min(1),
  analysisAvailable: z.boolean(),
  modelId: z.string().nullable(),
  rankingConfigVersion: z.string().nullable(),
  computedDurationMs: z.number().nonnegative(),
  appliedFilters: z.object({
    scope: AnalyticsScopeSchema,
    category: z.string(),
    band: z.string(),
    postId: z.string(),
    isFiltered: z.boolean(),
    filteredProfileCount: z.number().int().nonnegative(),
    totalRunProfileCount: z.number().int().nonnegative(),
  }),
  runSummary: z.object({
    selectedPosts: z.number().int().nonnegative(),
    retrievedCommentEvents: z.number().int().nonnegative(),
    uniqueResolvedProfiles: z.number().int().nonnegative(),
    unresolvedCommenters: z.number().int().nonnegative(),
    rankedProfiles: z.number().int().nonnegative(),
    unrankedProfiles: z.number().int().nonnegative(),
    highRelevanceProfiles: z.number().int().nonnegative(),
    moderateRelevanceProfiles: z.number().int().nonnegative(),
    lowRelevanceProfiles: z.number().int().nonnegative(),
    manualReviewProfiles: z.number().int().nonnegative(),
    uniqueRelationships: z.number().int().nonnegative(),
    multiPostProfiles: z.number().int().nonnegative(),
    shortlistSize: z.number().int().nonnegative(),
    reviewedProfiles: z.number().int().nonnegative(),
  }),
  relevanceDistribution: z.object({
    populationCount: z.number().int().nonnegative(),
    rankedCount: z.number().int().nonnegative(),
    unrankedCount: z.number().int().nonnegative(),
    meanScore: z.number().min(0).max(100).nullable(),
    medianScore: z.number().min(0).max(100).nullable(),
    bins: z.array(ScoreBinSchema),
    bandCounts: z.object({
      high: z.number().int().nonnegative(),
      moderate: z.number().int().nonnegative(),
      low: z.number().int().nonnegative(),
      insufficient_evidence: z.number().int().nonnegative(),
      analysis_failed: z.number().int().nonnegative(),
      unanalysed: z.number().int().nonnegative(),
    }),
    interpretationNote: z.string().min(1),
  }),
  categoryDistribution: z.object({
    populationCount: z.number().int().nonnegative(),
    analysedCount: z.number().int().nonnegative(),
    unanalysedCount: z.number().int().nonnegative(),
    positivePrimaryTotal: z.number().int().nonnegative(),
    negativeOrUncertainPrimaryTotal: z.number().int().nonnegative(),
    totalSecondaryAssignments: z.number().int().nonnegative(),
    items: z.array(CategoryDistributionItemSchema),
    multiLabelNote: z.string().min(1),
  }),
  evidenceConfidence: z.object({
    populationCount: z.number().int().nonnegative(),
    analysedCount: z.number().int().nonnegative(),
    bandCounts: z.object({
      high: z.number().int().nonnegative(),
      moderate: z.number().int().nonnegative(),
      limited: z.number().int().nonnegative(),
    }),
    missingContextCount: z.number().int().nonnegative(),
    conflictingFieldsCount: z.number().int().nonnegative(),
    manualReviewRecommendedCount: z.number().int().nonnegative(),
    scatterPoints: z.array(ScatterProfilePointSchema),
    unrankedExcludedFromScatter: z.number().int().nonnegative(),
    methodologyNote: z.string().min(1),
  }),
  dimensionAnalytics: z.object({
    rankedPopulationCount: z.number().int().nonnegative(),
    missingPolicyNote: z.string().min(1),
    dimensions: z.array(DimensionAggregateSchema),
  }),
  postCoverage: z.object({
    scopeLabel: z.literal('full_discovery_run'),
    totalPosts: z.number().int().nonnegative(),
    postsComplete: z.number().int().nonnegative(),
    postsPartial: z.number().int().nonnegative(),
    postsUnknown: z.number().int().nonnegative(),
    postsUnavailable: z.number().int().nonnegative(),
    knownTotalPostsIncluded: z.number().int().nonnegative(),
    knownTotalPostsExcluded: z.number().int().nonnegative(),
    supportedRetrievedNumerator: z.number().int().nonnegative(),
    supportedKnownDenominator: z.number().int().nonnegative().nullable(),
    supportedCoveragePercent: z.number().min(0).max(100).nullable(),
    coverageDisclosure: z.string().min(1),
    posts: z.array(PostCoverageAnalyticsItemSchema),
  }),
  crossPostParticipation: z.object({
    scopeLabel: z.literal('full_discovery_run'),
    onePostCount: z.number().int().nonnegative(),
    twoPostsCount: z.number().int().nonnegative(),
    threeOrMorePostsCount: z.number().int().nonnegative(),
    maxDistinctPosts: z.number().int().nonnegative(),
    averageDistinctPosts: z.number().nonnegative(),
    buckets: z.array(
      z.object({
        label: z.string().min(1),
        count: z.number().int().nonnegative(),
      })
    ),
    overlapMatrix: z.object({
      posts: z.array(
        z.object({
          postId: z.string().min(1),
          shortLabel: z.string().min(1),
          authorName: z.string().min(1),
          uniqueProfileCount: z.number().int().nonnegative(),
        })
      ),
      cells: z.array(z.array(z.number().int().nonnegative())),
      disclaimer: z.string().min(1),
    }),
  }),
});

export type AnalyticsResponse = z.infer<typeof AnalyticsResponseSchema>;
