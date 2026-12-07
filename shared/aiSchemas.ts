import { z } from 'zod';
import {
  CompletenessBasisSchema,
  DataSourceTypeSchema,
  EvidenceConfidenceSchema,
  StageExecutionStateSchema,
} from './schemas.ts';

// ============================================================================
// Versioned Model, Taxonomy & Ranking Constants
// ============================================================================

export const AI_PRIMARY_MODEL_ID = 'Xenova/all-MiniLM-L6-v2' as const;
export const AI_PRIMARY_MODEL_REVISION = '751bff37182d3f1213fa05d7196b954e230abad9' as const;
export const AI_PRIMARY_MODEL_DTYPE = 'q8' as const;
export const AI_EMBEDDING_DIMENSION = 384 as const;
export const AI_EMBEDDING_ALGORITHM = 'transformers_js_onnx_mean_l2' as const;
export const PROTOTYPE_LIBRARY_VERSION = 'taxonomy-v1.0.0' as const;
export const RANKING_CONFIG_VERSION = 'ranking-v1.0.0' as const;

export const RANKING_DIMENSION_WEIGHTS = {
  school_ecosystem_relevance: 0.35,
  decision_maker_access: 0.25,
  multi_school_involvement: 0.2,
  target_role_alignment: 0.15,
  topic_engagement_relevance: 0.05,
} as const;

export const RELEVANCE_BAND_THRESHOLDS = {
  highMin: 75,
  moderateMin: 50,
} as const;

// ============================================================================
// Taxonomy & Category Schemas (Section 10)
// ============================================================================

export const PositiveCategoryIdSchema = z.enum([
  'school_education_consultant',
  'former_principal_headteacher',
  'school_director_leader',
  'school_owner_proprietor',
  'education_trustee_governance',
  'education_entrepreneur',
  'school_network_partnerships',
  'multi_school_advisor',
  'school_procurement_decision_support',
  'other_school_ecosystem_professional',
]);

export type PositiveCategoryId = z.infer<typeof PositiveCategoryIdSchema>;

export const NegativeOrUncertainCategoryIdSchema = z.enum([
  'unrelated_sales_professional',
  'unrelated_technology_professional',
  'student_early_career',
  'individual_tutor',
  'unrelated_business_professional',
  'insufficient_professional_context',
  'conflicting_professional_evidence',
]);

export type NegativeOrUncertainCategoryId = z.infer<typeof NegativeOrUncertainCategoryIdSchema>;

export const ProfessionalCategoryIdSchema = z.union([
  PositiveCategoryIdSchema,
  NegativeOrUncertainCategoryIdSchema,
]);

export type ProfessionalCategoryId = z.infer<typeof ProfessionalCategoryIdSchema>;

export const POSITIVE_CATEGORY_IDS: readonly PositiveCategoryId[] = [
  'school_education_consultant',
  'former_principal_headteacher',
  'school_director_leader',
  'school_owner_proprietor',
  'education_trustee_governance',
  'education_entrepreneur',
  'school_network_partnerships',
  'multi_school_advisor',
  'school_procurement_decision_support',
  'other_school_ecosystem_professional',
];

export const CATEGORY_LABELS: Record<ProfessionalCategoryId, string> = {
  school_education_consultant: 'School / Education Consultant',
  former_principal_headteacher: 'Former Principal / Headteacher',
  school_director_leader: 'School Director / Institutional Leader',
  school_owner_proprietor: 'School Owner / Proprietor',
  education_trustee_governance: 'Education Trustee / Governance',
  education_entrepreneur: 'Education Entrepreneur',
  school_network_partnerships: 'School Network / Partnerships',
  multi_school_advisor: 'Multi-School Academic / Ops Advisor',
  school_procurement_decision_support: 'School Procurement / Decision Support',
  other_school_ecosystem_professional: 'Other School Ecosystem Professional',
  unrelated_sales_professional: 'Unrelated Sales Professional',
  unrelated_technology_professional: 'Unrelated Technology Professional',
  student_early_career: 'Student / Early-Career Learner',
  individual_tutor: 'Individual Tutor (Non-Institutional)',
  unrelated_business_professional: 'Unrelated Business Professional',
  insufficient_professional_context: 'Insufficient Professional Context',
  conflicting_professional_evidence: 'Conflicting Professional Evidence',
};

export function isPositiveCategory(category: ProfessionalCategoryId): category is PositiveCategoryId {
  return (POSITIVE_CATEGORY_IDS as readonly string[]).includes(category);
}

// ============================================================================
// Multidimensional Relevance & Evidence Confidence Schemas (Sections 13–18)
// ============================================================================

export const DimensionKeySchema = z.enum([
  'school_ecosystem_relevance',
  'decision_maker_access',
  'multi_school_involvement',
  'target_role_alignment',
  'topic_engagement_relevance',
]);

export type DimensionKey = z.infer<typeof DimensionKeySchema>;

export const DimensionStatusSchema = z.enum(['assessed', 'unknown', 'conflicting']);
export type DimensionStatus = z.infer<typeof DimensionStatusSchema>;

export const DimensionAssessmentSchema = z.object({
  key: DimensionKeySchema,
  label: z.string().min(1),
  weight: z.number().min(0).max(1),
  status: DimensionStatusSchema,
  rawPositiveSimilarity: z.number().min(-1).max(1).nullable(),
  rawNegativeSimilarity: z.number().min(-1).max(1).nullable(),
  contrastiveMargin: z.number().min(-2).max(2).nullable(),
  normalizedValue: z.number().min(0).max(1).nullable(),
  contribution: z.number().min(0).max(100),
  evidenceRefIds: z.array(z.string()),
  note: z.string().min(1),
});

export type DimensionAssessment = z.infer<typeof DimensionAssessmentSchema>;

export const RelevanceBandSchema = z.enum([
  'high',
  'moderate',
  'low',
  'insufficient_evidence',
  'analysis_failed',
]);

export type RelevanceBand = z.infer<typeof RelevanceBandSchema>;

export const ProfileAnalysisStatusSchema = z.enum([
  'completed',
  'insufficient_evidence',
  'failed',
]);

export type ProfileAnalysisStatus = z.infer<typeof ProfileAnalysisStatusSchema>;

export const EvidenceReferenceSchema = z.object({
  id: z.string().min(1),
  sourceRecordType: z.enum(['profile', 'comment']),
  sourceRecordId: z.string().min(1),
  sourceField: z.enum([
    'currentRole',
    'organisation',
    'headlineOrSummary',
    'professionalEvidence',
    'comment.content',
    'fieldConflicts',
  ]),
  excerpt: z.string().min(1),
  postId: z.string().nullable(),
  provenanceLabel: z.string().min(1),
  isSynthetic: z.boolean(),
  supportedDimension: DimensionKeySchema,
  claimType: z.enum(['explicit_source_fact', 'semantic_inference']),
});

export type EvidenceReference = z.infer<typeof EvidenceReferenceSchema>;

export const CategorySimilarityScoreSchema = z.object({
  categoryId: ProfessionalCategoryIdSchema,
  categoryLabel: z.string().min(1),
  polarity: z.enum(['positive', 'negative']),
  topKSimilarity: z.number().min(-1).max(1),
  centroidSimilarity: z.number().min(-1).max(1),
  combinedSimilarity: z.number().min(-1).max(1),
});

export type CategorySimilarityScore = z.infer<typeof CategorySimilarityScoreSchema>;

export const EvidenceConfidenceAssessmentSchema = z.object({
  index: z.number().min(0).max(100),
  band: EvidenceConfidenceSchema,
  availableFieldCount: z.number().int().nonnegative(),
  totalExpectedFields: z.number().int().positive(),
  assessedDimensionCount: z.number().int().nonnegative(),
  classificationAmbiguous: z.boolean(),
  hasFieldConflicts: z.boolean(),
  missingEvidence: z.array(z.string()),
  conflictWarnings: z.array(z.string()),
  manualReviewRecommended: z.boolean(),
  manualReviewReasons: z.array(z.string()),
  methodologyNote: z.string().min(1),
});

export type EvidenceConfidenceAssessment = z.infer<typeof EvidenceConfidenceAssessmentSchema>;

export const ProfileAiAnalysisSchema = z.object({
  analysisId: z.string().min(1),
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  resolvedProfileId: z.string().min(1),
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  embeddingAlgorithm: z.string().min(1),
  prototypeLibraryVersion: z.string().min(1),
  rankingConfigVersion: z.string().min(1),
  status: ProfileAnalysisStatusSchema,
  primaryCategory: ProfessionalCategoryIdSchema,
  primaryCategoryLabel: z.string().min(1),
  secondaryCategories: z.array(
    z.object({
      categoryId: ProfessionalCategoryIdSchema,
      categoryLabel: z.string().min(1),
      similarity: z.number().min(-1).max(1),
    })
  ),
  competingNegativeCategory: z
    .object({
      categoryId: NegativeOrUncertainCategoryIdSchema,
      categoryLabel: z.string().min(1),
      similarity: z.number().min(-1).max(1),
    })
    .nullable(),
  classificationAmbiguous: z.boolean(),
  topCategoryDiagnostics: z.array(CategorySimilarityScoreSchema),
  dimensions: z.array(DimensionAssessmentSchema).length(5),
  unroundedRelevanceScore: z.number().min(0).max(100).nullable(),
  relevanceScore: z.number().min(0).max(100).nullable(),
  supportedScoreRange: z
    .object({
      min: z.number().min(0).max(100),
      max: z.number().min(0).max(100),
    })
    .nullable(),
  relevanceBand: RelevanceBandSchema,
  evidenceConfidence: EvidenceConfidenceAssessmentSchema,
  explanation: z.string().min(1),
  evidenceReferences: z.array(EvidenceReferenceSchema),
  missingInformationWarnings: z.array(z.string()),
  conflictWarnings: z.array(z.string()),
  manualReviewRecommended: z.boolean(),
  rank: z.number().int().positive().nullable(),
  analysedAt: z.string().min(1),
  processingDurationMs: z.number().nonnegative(),
  error: z.string().nullable(),
});

export type ProfileAiAnalysis = z.infer<typeof ProfileAiAnalysisSchema>;

// ============================================================================
// Run-Level AI Analysis Summary & Result Schemas
// ============================================================================

export const RunAnalysisStatusSchema = z.enum([
  'completed',
  'partial',
  'unavailable',
  'failed',
]);

export type RunAnalysisStatus = z.infer<typeof RunAnalysisStatusSchema>;

export const ModelReadinessStateSchema = z.enum([
  'uninitialized',
  'initializing',
  'ready',
  'unavailable',
  'error',
]);

export type ModelReadinessState = z.infer<typeof ModelReadinessStateSchema>;

export const ModelRuntimeInfoSchema = z.object({
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  algorithm: z.string().min(1),
  runtime: z.string().min(1),
  dtype: z.string().min(1),
  embeddingDimension: z.number().int().positive(),
  license: z.string().min(1),
  isFallback: z.boolean(),
  readiness: ModelReadinessStateSchema,
  initializedAt: z.string().nullable(),
  initializationDurationMs: z.number().nonnegative().nullable(),
  memoryRssMb: z.number().nonnegative().nullable(),
  lastError: z.string().nullable(),
  prototypeLibraryVersion: z.string().min(1),
  rankingConfigVersion: z.string().min(1),
  localOnlyInferenceDisclosure: z.string().min(1),
});

export type ModelRuntimeInfo = z.infer<typeof ModelRuntimeInfoSchema>;

export const SmokeTestExampleResultSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  text: z.string(),
  embedded: z.boolean(),
  dimension: z.number().int().nonnegative(),
  allFinite: z.boolean(),
  l2Norm: z.number().nullable(),
  note: z.string(),
});

export const SmokeTestPairwiseSimilaritySchema = z.object({
  pair: z.string().min(1),
  description: z.string().min(1),
  cosineSimilarity: z.number().min(-1).max(1),
});

export const ModelSmokeTestReportSchema = z.object({
  executedAt: z.string().min(1),
  passed: z.boolean(),
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  embeddingDimension: z.number().int().positive(),
  initializationDurationMs: z.number().nonnegative(),
  inferenceDurationMs: z.number().nonnegative(),
  repeatabilityMaxAbsDiff: z.number().nonnegative(),
  examples: z.array(SmokeTestExampleResultSchema),
  pairwiseSimilarities: z.array(SmokeTestPairwiseSimilaritySchema),
  disclaimer: z.string().min(1),
  error: z.string().nullable(),
});

export type ModelSmokeTestReport = z.infer<typeof ModelSmokeTestReportSchema>;

export const RunAnalysisSummarySchema = z.object({
  analysisRunId: z.string().min(1),
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  searchPhrase: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  completenessBasis: CompletenessBasisSchema,
  extractionCoverageDisclosure: z.string().min(1),
  extractionStatus: z.enum(['running', 'extraction_complete', 'partial', 'failed']),
  status: RunAnalysisStatusSchema,
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  embeddingAlgorithm: z.string().min(1),
  embeddingDimension: z.number().int().positive(),
  modelReadiness: ModelReadinessStateSchema,
  isFallbackModel: z.boolean(),
  prototypeLibraryVersion: z.string().min(1),
  rankingConfigVersion: z.string().min(1),
  totalExtractedProfiles: z.number().int().nonnegative(),
  submittedProfileCount: z.number().int().nonnegative(),
  analysedSuccessCount: z.number().int().nonnegative(),
  insufficientEvidenceCount: z.number().int().nonnegative(),
  failedAnalysisCount: z.number().int().nonnegative(),
  rankedProfileCount: z.number().int().nonnegative(),
  highRelevanceCount: z.number().int().nonnegative(),
  moderateRelevanceCount: z.number().int().nonnegative(),
  lowRelevanceCount: z.number().int().nonnegative(),
  manualReviewCount: z.number().int().nonnegative(),
  highRelevanceThreshold: z.number().min(0).max(100),
  moderateRelevanceThreshold: z.number().min(0).max(100),
  modelInitDurationMs: z.number().nonnegative(),
  inferenceDurationMs: z.number().nonnegative(),
  totalAnalysisDurationMs: z.number().nonnegative(),
  startedAt: z.string().min(1),
  completedAt: z.string().min(1),
  warnings: z.array(z.string()),
  error: z.string().nullable(),
});

export type RunAnalysisSummary = z.infer<typeof RunAnalysisSummarySchema>;

export const RunAnalysisResultSchema = RunAnalysisSummarySchema.extend({
  profileAnalyses: z.array(ProfileAiAnalysisSchema),
  stages: z.array(StageExecutionStateSchema).length(6),
});

export type RunAnalysisResult = z.infer<typeof RunAnalysisResultSchema>;

export const AnalyseRunRequestSchema = z.object({
  forceReanalyse: z.boolean().optional().default(false),
});

export type AnalyseRunRequest = z.infer<typeof AnalyseRunRequestSchema>;

export function toRunAnalysisSummary(result: RunAnalysisResult): RunAnalysisSummary {
  const { profileAnalyses: _pa, stages: _st, ...summary } = result;
  return summary;
}

// =========================================================================
// Phase 07 — Results Intelligence, Facets, Traceability & Comparison Schemas
// =========================================================================

export const RankingsFacetCountsSchema = z.object({
  totalProfiles: z.number().int().nonnegative(),
  rankedCount: z.number().int().nonnegative(),
  unrankedCount: z.number().int().nonnegative(),
  positiveCategoryCount: z.number().int().nonnegative(),
  negativeOrUncertainCount: z.number().int().nonnegative(),
  byPrimaryCategory: z.record(z.string(), z.number().int().nonnegative()),
  bySecondaryCategory: z.record(z.string(), z.number().int().nonnegative()),
  byRelevanceBand: z.object({
    high: z.number().int().nonnegative(),
    moderate: z.number().int().nonnegative(),
    low: z.number().int().nonnegative(),
    insufficient_evidence: z.number().int().nonnegative(),
    analysis_failed: z.number().int().nonnegative(),
  }),
  byConfidenceBand: z.object({
    high: z.number().int().nonnegative(),
    moderate: z.number().int().nonnegative(),
    limited: z.number().int().nonnegative(),
  }),
  withProfileUrlCount: z.number().int().nonnegative(),
  withoutProfileUrlCount: z.number().int().nonnegative(),
  missingContextCount: z.number().int().nonnegative(),
  completeContextCount: z.number().int().nonnegative(),
  hasConflictsCount: z.number().int().nonnegative(),
  manualReviewCount: z.number().int().nonnegative(),
  shortlistedCount: z.number().int().nonnegative(),
  byReviewStatus: z.object({
    not_reviewed: z.number().int().nonnegative(),
    relevant_for_review: z.number().int().nonnegative(),
    needs_evidence: z.number().int().nonnegative(),
    not_shortlisted: z.number().int().nonnegative(),
  }),
});

export type RankingsFacetCounts = z.infer<typeof RankingsFacetCountsSchema>;

export const EvidenceReferenceResolutionSchema = z.object({
  referenceId: z.string().min(1),
  sourceRecordType: z.enum(['profile', 'comment', 'post']),
  sourceRecordId: z.string().min(1),
  resolved: z.boolean(),
  targetPostId: z.string().nullable(),
  targetCommentId: z.string().nullable(),
  resolutionError: z.string().nullable(),
});

export type EvidenceReferenceResolution = z.infer<typeof EvidenceReferenceResolutionSchema>;

export const EvidenceTraceabilityReportSchema = z.object({
  totalReferences: z.number().int().nonnegative(),
  resolvedCount: z.number().int().nonnegative(),
  unresolvedCount: z.number().int().nonnegative(),
  allResolved: z.boolean(),
  items: z.array(EvidenceReferenceResolutionSchema),
});

export type EvidenceTraceabilityReport = z.infer<typeof EvidenceTraceabilityReportSchema>;

export const CompareProfilesRequestSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(2).max(3),
});

export type CompareProfilesRequest = z.infer<typeof CompareProfilesRequestSchema>;

export const PostAiSummarySchema = z.object({
  postId: z.string().min(1),
  associatedProfileCount: z.number().int().nonnegative(),
  rankedCount: z.number().int().nonnegative(),
  highRelevanceCount: z.number().int().nonnegative(),
  moderateRelevanceCount: z.number().int().nonnegative(),
  lowRelevanceCount: z.number().int().nonnegative(),
  unrankedCount: z.number().int().nonnegative(),
  manualReviewCount: z.number().int().nonnegative(),
});

export type PostAiSummary = z.infer<typeof PostAiSummarySchema>;

