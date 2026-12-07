import { z } from 'zod';

export const DEFAULT_EVALUATION_PHRASE = 'K12 B2B Sales';
export const MAX_SEARCH_PHRASE_LENGTH = 160;
export const TARGET_POST_LIMIT = 5;
export const DEFAULT_HIGH_RELEVANCE_THRESHOLD = 75;

export const PipelineStageIdSchema = z.enum([
  'phrase_input',
  'post_discovery',
  'commenter_extraction',
  'ai_analysis',
  'ranking',
  'results',
]);

export type PipelineStageId = z.infer<typeof PipelineStageIdSchema>;

export const PipelineStageStatusSchema = z.enum([
  'idle',
  'ready',
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
  'unavailable',
]);

export type PipelineStageStatus = z.infer<typeof PipelineStageStatusSchema>;

export const DataSourceTypeSchema = z.enum([
  'synthetic_test',
  'authorised_import',
  'official_api',
  'licensed_provider',
]);

export type DataSourceType = z.infer<typeof DataSourceTypeSchema>;

export const ProviderPreferenceSchema = z.enum([
  'labelled_test_dataset',
  'authorised_import',
  'authorised_api',
]);

export type ProviderPreference = z.infer<typeof ProviderPreferenceSchema>;

export const RecencyWindowSchema = z.enum(['7d', '30d', '90d', 'custom']);

export type RecencyWindow = z.infer<typeof RecencyWindowSchema>;

export const CustomDateRangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  })
  .refine((val) => val.from <= val.to, {
    message: 'Start date must be on or before end date.',
  });

export type CustomDateRange = z.infer<typeof CustomDateRangeSchema>;

export const SearchPhraseSchema = z
  .string()
  .transform((val) => val.trim().replace(/\s+/g, ' '))
  .refine((val) => val.length > 0, {
    message: 'Enter a topic search phrase to configure discovery.',
  })
  .refine((val) => Array.from(val).length <= MAX_SEARCH_PHRASE_LENGTH, {
    message: `Search phrase must be ${MAX_SEARCH_PHRASE_LENGTH} characters or fewer.`,
  });

export function normalizeSearchPhrase(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export const DiscoveryConfigSchema = z
  .object({
    searchPhrase: z.string().max(MAX_SEARCH_PHRASE_LENGTH * 2),
    targetPostCount: z.literal(TARGET_POST_LIMIT),
    recencyWindow: RecencyWindowSchema,
    customDateRange: CustomDateRangeSchema.nullable(),
    providerPreference: ProviderPreferenceSchema,
    highRelevanceThreshold: z.number().min(0).max(100),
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

export type DiscoveryConfig = z.infer<typeof DiscoveryConfigSchema>;

export const StageExecutionStateSchema = z.object({
  stageId: PipelineStageIdSchema,
  status: PipelineStageStatusSchema,
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  recordCount: z.number().int().nonnegative().nullable(),
  sourceMetadata: z.string().nullable(),
  completenessNote: z.string().nullable(),
  warning: z.string().nullable(),
  error: z.string().nullable(),
  retryEligible: z.boolean(),
});

export type StageExecutionState = z.infer<typeof StageExecutionStateSchema>;

export const CommentCompletenessSchema = z.enum([
  'complete',
  'partial',
  'unknown',
  'unavailable',
]);

export type CommentCompleteness = z.infer<typeof CommentCompletenessSchema>;

export const TargetCategorySchema = z.enum([
  'consultant_advisor',
  'former_principal',
  'director_trustee',
  'ed_entrepreneur',
  'network_professional',
  'multi_school_operator',
  'decision_maker_ally',
]);

export type TargetCategory = z.infer<typeof TargetCategorySchema>;

export const SourceMetadataSchema = z.object({
  sourceType: DataSourceTypeSchema,
  providerLabel: z.string().min(1),
  isIllustrativeSample: z.boolean(),
  retrievedAt: z.string().min(1),
});

export type SourceMetadata = z.infer<typeof SourceMetadataSchema>;

export const DiscoveryPostSchema = z.object({
  id: z.string().min(1),
  postUrl: z.string().min(1),
  author: z.string().min(1),
  publicationDate: z.string().min(1),
  contentSnippet: z.string().min(1),
  sourceInfo: SourceMetadataSchema,
  commentCompleteness: CommentCompletenessSchema,
  extractedCommentCount: z.number().int().nonnegative(),
});

export type DiscoveryPost = z.infer<typeof DiscoveryPostSchema>;

export const SchoolEcosystemIndicatorSchema = z.object({
  label: z.string().min(1),
  evidenceType: z.enum(['role_context', 'comment_signal', 'network_overlap']),
  sourcePostId: z.string().min(1),
});

export const SupportingEvidenceSchema = z.object({
  excerpt: z.string().min(1),
  sourcePostId: z.string().min(1),
  signalNote: z.string().min(1),
});

export const EvidenceConfidenceSchema = z.enum(['high', 'moderate', 'limited']);

export type EvidenceConfidence = z.infer<typeof EvidenceConfidenceSchema>;

export const CommenterProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  profileUrl: z.string().min(1),
  currentRole: z.string().min(1),
  organisation: z.string().min(1),
  location: z.string().nullable(),
  targetCategory: TargetCategorySchema,
  categoryLabel: z.string().min(1),
  ecosystemIndicators: z.array(SchoolEcosystemIndicatorSchema),
  semanticRelevanceScore: z.number().min(0).max(100).nullable(),
  evidenceConfidence: EvidenceConfidenceSchema,
  rankingExplanation: z.string().min(1),
  supportingEvidence: z.array(SupportingEvidenceSchema),
  associatedPostIds: z.array(z.string().min(1)),
  isIllustrative: z.boolean(),
});

export type CommenterProfile = z.infer<typeof CommenterProfileSchema>;

export const PostCommenterRelationshipSchema = z.object({
  postId: z.string().min(1),
  profileId: z.string().min(1),
  commentCount: z.number().int().positive(),
});

export type PostCommenterRelationship = z.infer<typeof PostCommenterRelationshipSchema>;

export const DiscoverySessionSnapshotSchema = z.object({
  sessionId: z.string().min(1),
  searchPhrase: z.string().min(1),
  dataNotice: z.string().min(1),
  activeStage: PipelineStageIdSchema,
  posts: z.array(DiscoveryPostSchema).max(TARGET_POST_LIMIT),
  profiles: z.array(CommenterProfileSchema),
});

export type DiscoverySessionSnapshot = z.infer<typeof DiscoverySessionSnapshotSchema>;

export const AuthorisationStatusSchema = z.enum([
  'synthetic_test',
  'user_asserted',
  'provider_verified',
]);

export type AuthorisationStatus = z.infer<typeof AuthorisationStatusSchema>;

export const CompletenessBasisSchema = z.enum([
  'synthetic_fixture_declared',
  'source_reported',
  'user_asserted',
  'provider_verified',
]);

export type CompletenessBasis = z.infer<typeof CompletenessBasisSchema>;

export const CompletenessBreakdownSchema = z.object({
  complete: z.number().int().nonnegative(),
  partial: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
  unavailable: z.number().int().nonnegative(),
});

export type CompletenessBreakdown = z.infer<typeof CompletenessBreakdownSchema>;

export const ActiveDatasetSummarySchema = z.object({
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  schemaVersion: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  providerId: ProviderPreferenceSchema,
  providerLabel: z.string().min(1),
  isSynthetic: z.boolean(),
  authorisationStatus: AuthorisationStatusSchema,
  completenessBasis: CompletenessBasisSchema,
  importedAt: z.string().min(1),
  postCount: z.number().int().nonnegative(),
  commentCount: z.number().int().nonnegative(),
  profileCount: z.number().int().nonnegative(),
  completenessBreakdown: CompletenessBreakdownSchema,
  validationStatus: z.enum(['valid', 'valid_with_warnings']),
  warningCount: z.number().int().nonnegative(),
});

export type ActiveDatasetSummary = z.infer<typeof ActiveDatasetSummarySchema>;

export const ActiveRunSummarySchema = z.object({
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  providerId: ProviderPreferenceSchema,
  providerLabel: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  searchPhrase: z.string().min(1),
  matchingMode: z.enum(['strict_phrase', 'related_terms']),
  recencyWindow: RecencyWindowSchema,
  customDateRange: CustomDateRangeSchema.nullable(),
  targetPostCount: z.number().int().min(1).max(TARGET_POST_LIMIT),
  referenceTimestamp: z.string().min(1),
  referenceClockLabel: z.string().min(1),
  startedAt: z.string().min(1),
  completedAt: z.string().min(1),
  durationMs: z.number().nonnegative(),
  status: z.enum(['running', 'extraction_complete', 'partial', 'failed']),
  selectedDiscoveredPosts: z.number().int().nonnegative(),
  eligibleMatchingPosts: z.number().int().nonnegative(),
  retrievedCommentEvents: z.number().int().nonnegative(),
  duplicateCommentEvents: z.number().int().nonnegative(),
  resolvedUniqueProfiles: z.number().int().nonnegative(),
  uniqueProfilesWithUrl: z.number().int().nonnegative(),
  unresolvedCommenterRecords: z.number().int().nonnegative(),
  identityMergeCount: z.number().int().nonnegative(),
  relationshipCount: z.number().int().nonnegative(),
  postsCompleteCoverage: z.number().int().nonnegative(),
  postsPartialCoverage: z.number().int().nonnegative(),
  postsUnknownCoverage: z.number().int().nonnegative(),
  postsUnavailableComments: z.number().int().nonnegative(),
  supportedCoveragePercent: z.number().min(0).max(100).nullable(),
  coverageDisclosure: z.string().min(1),
  warningCount: z.number().int().nonnegative(),
});

export type ActiveRunSummary = z.infer<typeof ActiveRunSummarySchema>;

export const ActiveAnalysisSummarySchema = z.object({
  analysisRunId: z.string().min(1),
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  status: z.enum(['completed', 'partial', 'unavailable', 'failed']),
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  embeddingAlgorithm: z.string().min(1),
  embeddingDimension: z.number().int().positive(),
  isFallbackModel: z.boolean(),
  rankingConfigVersion: z.string().min(1),
  prototypeLibraryVersion: z.string().min(1),
  totalExtractedProfiles: z.number().int().nonnegative(),
  analysedSuccessCount: z.number().int().nonnegative(),
  insufficientEvidenceCount: z.number().int().nonnegative(),
  failedAnalysisCount: z.number().int().nonnegative(),
  rankedProfileCount: z.number().int().nonnegative(),
  highRelevanceCount: z.number().int().nonnegative(),
  moderateRelevanceCount: z.number().int().nonnegative(),
  lowRelevanceCount: z.number().int().nonnegative(),
  manualReviewCount: z.number().int().nonnegative(),
  highRelevanceThreshold: z.number().min(0).max(100),
  inferenceDurationMs: z.number().nonnegative(),
  totalAnalysisDurationMs: z.number().nonnegative(),
  completedAt: z.string().min(1),
  error: z.string().nullable(),
});

export type ActiveAnalysisSummary = z.infer<typeof ActiveAnalysisSummarySchema>;

export const MAX_REVIEW_NOTE_LENGTH = 500;

export const ReviewDecisionStatusSchema = z.enum([
  'not_reviewed',
  'relevant_for_review',
  'needs_evidence',
  'not_shortlisted',
]);

export type ReviewDecisionStatus = z.infer<typeof ReviewDecisionStatusSchema>;

export const ProfileReviewDecisionSchema = z.object({
  profileId: z.string().min(1),
  status: ReviewDecisionStatusSchema,
  note: z.string().max(MAX_REVIEW_NOTE_LENGTH).default(''),
  updatedAt: z.string(),
});

export type ProfileReviewDecision = z.infer<typeof ProfileReviewDecisionSchema>;

export const UpdateProfileReviewRequestSchema = z.object({
  status: ReviewDecisionStatusSchema,
  note: z.string().max(MAX_REVIEW_NOTE_LENGTH).optional().default(''),
});

export type UpdateProfileReviewRequest = z.infer<typeof UpdateProfileReviewRequestSchema>;

export const WorkspaceSessionStateSchema = z.object({
  sessionId: z.string().min(1),
  config: DiscoveryConfigSchema,
  activeDataset: ActiveDatasetSummarySchema.nullable().default(null),
  activeRunId: z.string().nullable(),
  activeRun: ActiveRunSummarySchema.nullable().default(null),
  activeAnalysis: ActiveAnalysisSummarySchema.nullable().default(null),
  pipelineStatus: PipelineStageStatusSchema,
  stages: z.array(StageExecutionStateSchema).length(6),
  posts: z.array(DiscoveryPostSchema).max(TARGET_POST_LIMIT),
  profiles: z.array(CommenterProfileSchema),
  relationships: z.array(PostCommenterRelationshipSchema),
  sourceMetadata: SourceMetadataSchema.nullable(),
  shortlistedIds: z.array(z.string().min(1)),
  reviewDecisions: z.record(z.string(), ProfileReviewDecisionSchema).default({}),
  warnings: z.array(z.string()),
  errors: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type WorkspaceSessionState = z.infer<typeof WorkspaceSessionStateSchema>;

export const UpdateSessionConfigPayloadSchema = z.object({
  searchPhrase: z.string().max(MAX_SEARCH_PHRASE_LENGTH * 2).optional(),
  recencyWindow: RecencyWindowSchema.optional(),
  customDateRange: CustomDateRangeSchema.nullable().optional(),
  providerPreference: ProviderPreferenceSchema.optional(),
});

export type UpdateSessionConfigPayload = z.infer<typeof UpdateSessionConfigPayloadSchema>;

export const OperatingModeSchema = z.enum([
  'public_synthetic_demo',
  'local_authorised_research',
]);

export type OperatingMode = z.infer<typeof OperatingModeSchema>;

export const HealthStatusSchema = z.object({
  status: z.literal('ok'),
  application: z.literal('EDXSO'),
  phase: z.enum([
    'phase-01',
    'phase-02',
    'phase-03',
    'phase-04',
    'phase-05',
    'phase-06',
    'phase-07',
    'phase-08',
    'phase-09',
    'phase-10',
  ]),
  operatingMode: OperatingModeSchema.optional(),
  userImportsAllowed: z.boolean().optional(),
  authEnabled: z.literal(false),
  activeSessions: z.number().int().nonnegative(),
  timestamp: z.string(),
});

export type HealthStatus = z.infer<typeof HealthStatusSchema>;
