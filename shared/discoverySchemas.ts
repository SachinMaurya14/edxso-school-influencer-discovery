import { z } from 'zod';
import {
  CanonicalSourceProvenanceSchema,
  ProfileDataCompletenessSchema,
} from './providerSchemas.ts';
import {
  CommentCompletenessSchema,
  CompletenessBasisSchema,
  CustomDateRangeSchema,
  DataSourceTypeSchema,
  MAX_SEARCH_PHRASE_LENGTH,
  ProviderPreferenceSchema,
  RecencyWindowSchema,
  StageExecutionStateSchema,
  TARGET_POST_LIMIT,
  normalizeSearchPhrase,
} from './schemas.ts';

export const EXTRACTION_ALGORITHM_VERSION = 'phase05-v1.0.0' as const;

export const MatchingModeSchema = z.enum(['strict_phrase', 'related_terms']);
export type MatchingMode = z.infer<typeof MatchingModeSchema>;

export const DiscoveryRunStatusSchema = z.enum([
  'running',
  'extraction_complete',
  'partial',
  'failed',
]);
export type DiscoveryRunStatus = z.infer<typeof DiscoveryRunStatusSchema>;

export const DiscoveryRunRequestSchema = z
  .object({
    searchPhrase: z
      .string()
      .transform((val) => normalizeSearchPhrase(val.normalize('NFC')))
      .refine((val) => val.length > 0, {
        message: 'Enter a nonempty topic search phrase to execute discovery.',
      })
      .refine((val) => Array.from(val).length <= MAX_SEARCH_PHRASE_LENGTH, {
        message: `Search phrase must be ${MAX_SEARCH_PHRASE_LENGTH} characters or fewer.`,
      }),
    providerPreference: ProviderPreferenceSchema,
    datasetId: z.string().min(1).max(160).nullable().optional().default(null),
    recencyWindow: RecencyWindowSchema.default('30d'),
    customDateRange: CustomDateRangeSchema.nullable().optional().default(null),
    targetPostCount: z.number().int().min(1).max(TARGET_POST_LIMIT).default(TARGET_POST_LIMIT),
    matchingMode: MatchingModeSchema.optional().default('strict_phrase'),
    runAiAnalysis: z.boolean().optional().default(true),
    requestId: z.string().min(1).max(128).nullable().optional().default(null),
  })
  .superRefine((val, ctx) => {
    if (val.recencyWindow === 'custom' && !val.customDateRange) {
      ctx.addIssue({
        code: 'custom',
        path: ['customDateRange'],
        message: 'Select both start and end dates for a custom recency window.',
      });
    }
  });

export type DiscoveryRunRequest = z.infer<typeof DiscoveryRunRequestSchema>;

export const PostMatchEvidenceSchema = z.object({
  strategy: MatchingModeSchema,
  normalizedQuery: z.string().min(1),
  matchedText: z.string().nullable(),
  matchedTerms: z.array(z.string()),
  supportingSnippet: z.string().min(1),
  matchStatus: z.enum(['exact_phrase', 'related_terms']),
  lexicalScore: z.number().nonnegative().nullable(),
  qualificationReason: z.string().min(1),
});

export type PostMatchEvidence = z.infer<typeof PostMatchEvidenceSchema>;

export const DiscoveredPostRecordSchema = z.object({
  id: z.string().min(1),
  sourcePostId: z.string().nullable(),
  originalUrl: z.string().min(1),
  canonicalUrl: z.string().nullable(),
  authorName: z.string().min(1),
  authorProfileUrl: z.string().nullable(),
  publishedAt: z.string().min(1),
  contentSnippet: z.string().min(1),
  retrievalOrder: z.number().int().positive(),
  matchEvidence: PostMatchEvidenceSchema,
  retrievedCommentCount: z.number().int().nonnegative(),
  duplicateCommentCount: z.number().int().nonnegative(),
  uniqueResolvedCommenterCount: z.number().int().nonnegative(),
  unresolvedCommentCount: z.number().int().nonnegative(),
  knownCommentTotal: z.number().int().nonnegative().nullable(),
  commentCompleteness: CommentCompletenessSchema,
  completenessNote: z.string().nullable(),
  coverageWarning: z.string().nullable(),
  provenance: CanonicalSourceProvenanceSchema,
});

export type DiscoveredPostRecord = z.infer<typeof DiscoveredPostRecordSchema>;

export const ExtractedCommentEventSchema = z.object({
  id: z.string().min(1),
  sourceCommentId: z.string().nullable(),
  postId: z.string().min(1),
  commenterProfileId: z.string().nullable(),
  commenterSourceId: z.string().nullable(),
  resolvedProfileId: z.string().nullable(),
  identityStatus: z.enum(['resolved', 'unresolved']),
  publishedAt: z.string().nullable(),
  content: z.string().min(1),
  parentCommentId: z.string().nullable(),
  provenance: CanonicalSourceProvenanceSchema,
});

export type ExtractedCommentEvent = z.infer<typeof ExtractedCommentEventSchema>;

export const FieldConflictSchema = z.object({
  field: z.enum(['name', 'currentRole', 'organisation', 'location', 'headlineOrSummary']),
  chosenValue: z.string(),
  conflictingValues: z.array(
    z.object({
      value: z.string(),
      sourceRecordId: z.string(),
      sourceProfileId: z.string().nullable(),
    })
  ),
  note: z.string(),
});

export type FieldConflict = z.infer<typeof FieldConflictSchema>;

export const IdentityResolutionEvidenceSchema = z.object({
  matchBasis: z.enum(['canonical_url', 'source_profile_id', 'single_record']),
  mergedRecordCount: z.number().int().positive(),
  sourceRecordIds: z.array(z.string().min(1)),
  sourceProfileIds: z.array(z.string()),
  canonicalProfileUrl: z.string().nullable(),
  originalProfileUrls: z.array(z.string()),
  note: z.string().min(1),
});

export type IdentityResolutionEvidence = z.infer<typeof IdentityResolutionEvidenceSchema>;

export const IdentityConflictRecordSchema = z.object({
  code: z.enum([
    'CONFLICTING_URLS_FOR_SOURCE_ID',
    'TRANSITIVE_MERGE_BLOCKED',
    'CONFLICTING_FIELD_VALUES',
  ]),
  message: z.string().min(1),
  involvedSourceRecordIds: z.array(z.string()),
  involvedSourceProfileIds: z.array(z.string()),
  involvedUrls: z.array(z.string()),
  resolutionAction: z.string().min(1),
});

export type IdentityConflictRecord = z.infer<typeof IdentityConflictRecordSchema>;

export const ResolvedProfessionalProfileSchema = z.object({
  id: z.string().min(1),
  extractionOrder: z.number().int().positive(),
  sourceRecordIds: z.array(z.string().min(1)),
  sourceProfileIds: z.array(z.string()),
  name: z.string().min(1),
  canonicalProfileUrl: z.string().nullable(),
  originalProfileUrls: z.array(z.string()),
  currentRole: z.string().nullable(),
  organisation: z.string().nullable(),
  location: z.string().nullable(),
  headlineOrSummary: z.string().nullable(),
  professionalEvidence: z.string().nullable(),
  dataCompleteness: ProfileDataCompletenessSchema,
  fieldConflicts: z.array(FieldConflictSchema),
  associatedPostIds: z.array(z.string().min(1)),
  associatedCommentIds: z.array(z.string().min(1)),
  commentCount: z.number().int().positive(),
  distinctPostCount: z.number().int().positive(),
  identityEvidence: IdentityResolutionEvidenceSchema,
  provenance: CanonicalSourceProvenanceSchema,
  // Explicitly prepared for Phase 06 without populating invented AI scores
  aiAnalysisStatus: z.literal('pending_phase_06'),
  semanticRelevanceScore: z.null(),
  evidenceConfidence: z.null(),
  rankingExplanation: z.null(),
  targetCategory: z.null(),
});

export type ResolvedProfessionalProfile = z.infer<typeof ResolvedProfessionalProfileSchema>;

export const UnresolvedCommenterRecordSchema = z.object({
  commentId: z.string().min(1),
  sourceCommentId: z.string().nullable(),
  postId: z.string().min(1),
  commenterProfileId: z.string().nullable(),
  commenterSourceId: z.string().nullable(),
  publishedAt: z.string().nullable(),
  content: z.string().min(1),
  reason: z.string().min(1),
  provenance: CanonicalSourceProvenanceSchema,
});

export type UnresolvedCommenterRecord = z.infer<typeof UnresolvedCommenterRecordSchema>;

export const DiscoveryRelationshipRecordSchema = z.object({
  postId: z.string().min(1),
  resolvedProfileId: z.string().min(1),
  commentIds: z.array(z.string().min(1)),
  commentCount: z.number().int().positive(),
});

export type DiscoveryRelationshipRecord = z.infer<typeof DiscoveryRelationshipRecordSchema>;

export const DiscoveryCountsSchema = z.object({
  sourceDatasetPosts: z.number().int().nonnegative(),
  eligibleMatchingPosts: z.number().int().nonnegative(),
  selectedDiscoveredPosts: z.number().int().nonnegative(),
  availableSourceCommentsForSelectedPosts: z.number().int().nonnegative().nullable(),
  retrievedCommentEvents: z.number().int().nonnegative(),
  duplicateCommentEvents: z.number().int().nonnegative(),
  resolvedUniqueProfiles: z.number().int().nonnegative(),
  uniqueProfilesWithUrl: z.number().int().nonnegative(),
  unresolvedCommenterRecords: z.number().int().nonnegative(),
  identityMergeCount: z.number().int().nonnegative(),
  identityConflictCount: z.number().int().nonnegative(),
  relationshipCount: z.number().int().nonnegative(),
  postsCompleteCoverage: z.number().int().nonnegative(),
  postsPartialCoverage: z.number().int().nonnegative(),
  postsUnknownCoverage: z.number().int().nonnegative(),
  postsUnavailableComments: z.number().int().nonnegative(),
});

export type DiscoveryCounts = z.infer<typeof DiscoveryCountsSchema>;

export const DiscoveryCoverageSummarySchema = z.object({
  completenessBasis: CompletenessBasisSchema,
  isSyntheticFixture: z.boolean(),
  paginationComplete: z.boolean(),
  postsEvaluatedPages: z.number().int().nonnegative(),
  commentsEvaluatedPages: z.number().int().nonnegative(),
  profilesEvaluatedPages: z.number().int().nonnegative(),
  knownTotalPostsIncluded: z.number().int().nonnegative(),
  knownTotalPostsExcluded: z.number().int().nonnegative(),
  knownTotalDenominator: z.number().int().nonnegative().nullable(),
  retrievedWithinKnownDenominator: z.number().int().nonnegative(),
  supportedCoveragePercent: z.number().min(0).max(100).nullable(),
  coverageDisclosure: z.string().min(1),
});

export type DiscoveryCoverageSummary = z.infer<typeof DiscoveryCoverageSummarySchema>;

export const DiscoveryRunSummarySchema = z.object({
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  providerId: ProviderPreferenceSchema,
  providerLabel: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  searchPhrase: z.string().min(1),
  matchingMode: MatchingModeSchema,
  recencyWindow: RecencyWindowSchema,
  customDateRange: CustomDateRangeSchema.nullable(),
  targetPostCount: z.number().int().min(1).max(TARGET_POST_LIMIT),
  referenceTimestamp: z.string().min(1),
  referenceClockLabel: z.string().min(1),
  startedAt: z.string().min(1),
  completedAt: z.string().min(1),
  durationMs: z.number().nonnegative(),
  status: DiscoveryRunStatusSchema,
  extractionAlgorithmVersion: z.string().min(1),
  counts: DiscoveryCountsSchema,
  coverage: DiscoveryCoverageSummarySchema,
  warnings: z.array(z.string()),
  error: z.string().nullable(),
});

export type DiscoveryRunSummary = z.infer<typeof DiscoveryRunSummarySchema>;

export const DiscoveryRunResultSchema = DiscoveryRunSummarySchema.extend({
  posts: z.array(DiscoveredPostRecordSchema),
  comments: z.array(ExtractedCommentEventSchema),
  profiles: z.array(ResolvedProfessionalProfileSchema),
  unresolvedCommenters: z.array(UnresolvedCommenterRecordSchema),
  relationships: z.array(DiscoveryRelationshipRecordSchema),
  identityConflicts: z.array(IdentityConflictRecordSchema),
  stages: z.array(StageExecutionStateSchema).length(6),
});

export type DiscoveryRunResult = z.infer<typeof DiscoveryRunResultSchema>;

export function toDiscoveryRunSummary(run: DiscoveryRunResult): DiscoveryRunSummary {
  return {
    runId: run.runId,
    datasetId: run.datasetId,
    datasetName: run.datasetName,
    providerId: run.providerId,
    providerLabel: run.providerLabel,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    searchPhrase: run.searchPhrase,
    matchingMode: run.matchingMode,
    recencyWindow: run.recencyWindow,
    customDateRange: run.customDateRange,
    targetPostCount: run.targetPostCount,
    referenceTimestamp: run.referenceTimestamp,
    referenceClockLabel: run.referenceClockLabel,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    durationMs: run.durationMs,
    status: run.status,
    extractionAlgorithmVersion: run.extractionAlgorithmVersion,
    counts: run.counts,
    coverage: run.coverage,
    warnings: run.warnings,
    error: run.error,
  };
}
