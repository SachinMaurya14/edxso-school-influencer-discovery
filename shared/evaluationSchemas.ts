import { z } from 'zod';
import {
  DimensionKeySchema,
  ModelRuntimeInfoSchema,
  ModelSmokeTestReportSchema,
  ProfessionalCategoryIdSchema,
  RelevanceBandSchema,
} from './aiSchemas.ts';

export const EVALUATION_BENCHMARK_VERSION = 'edxso-eval-benchmark-v1.0.0' as const;
export const EVALUATION_ANNOTATION_VERSION = 'rubric-v1.0.0' as const;
export const EVALUATION_REPORT_SCHEMA_VERSION = '1.0.0' as const;

export const EvaluationGradeSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal('uncertain'),
]);

export type EvaluationGrade = z.infer<typeof EvaluationGradeSchema>;

export const EvaluationSliceTagSchema = z.enum([
  'standard_positive',
  'semantic_paraphrase',
  'hard_negative',
  'standard_negative',
  'boundary_weak',
  'insufficient_context',
  'conflicting_evidence',
]);

export type EvaluationSliceTag = z.infer<typeof EvaluationSliceTagSchema>;

export const ExpectedMissingBehaviourSchema = z.enum([
  'score_normally',
  'abstain_insufficient_context',
  'flag_conflicting_evidence',
  'flag_limited_evidence',
]);

export type ExpectedMissingBehaviour = z.infer<typeof ExpectedMissingBehaviourSchema>;

export const EvaluationScenarioSchema = z.object({
  scenarioId: z.string().min(1),
  title: z.string().min(1),
  searchPhrase: z.string().min(1),
  targetDescription: z.string().min(1),
  domainFocus: z.string().min(1),
});

export type EvaluationScenario = z.infer<typeof EvaluationScenarioSchema>;

export const EvaluationFieldConflictInputSchema = z.object({
  field: z.enum(['name', 'currentRole', 'organisation', 'location', 'headlineOrSummary']),
  chosenValue: z.string().min(1),
  alternateValue: z.string().min(1),
  note: z.string().min(1),
});

export const EvaluationRecordSchema = z.object({
  recordId: z.string().min(1),
  scenarioId: z.string().min(1),
  partition: z.enum(['development', 'heldout']),
  archetypeGroupId: z.string().min(1),
  syntheticLabel: z.literal('SYNTHETIC_EVALUATION_RECORD'),
  displayName: z.string().min(1),
  profileUrl: z.string().nullable(),
  currentRole: z.string().nullable(),
  organisation: z.string().nullable(),
  location: z.string().nullable(),
  headlineOrSummary: z.string().nullable(),
  professionalEvidence: z.string().nullable(),
  commentText: z.string().nullable(),
  fieldConflicts: z.array(EvaluationFieldConflictInputSchema).default([]),
  expectedRelevanceGrade: EvaluationGradeSchema,
  supportedCategories: z.array(ProfessionalCategoryIdSchema).min(1),
  primaryCategoryUnambiguous: z.boolean(),
  sliceTags: z.array(EvaluationSliceTagSchema).min(1),
  annotationRationale: z.string().min(1),
  relevantEvidenceExcerpts: z.array(z.string()),
  expectedMissingInfoBehaviour: ExpectedMissingBehaviourSchema,
  annotationSource: z.literal('ai_authored_rubric_synthetic'),
  annotationVersion: z.string().min(1),
  humanVerified: z.boolean(),
});

export type EvaluationRecord = z.infer<typeof EvaluationRecordSchema>;

export const EvaluationPartitionFileSchema = z.object({
  benchmarkVersion: z.string().min(1),
  partition: z.enum(['development', 'heldout']),
  syntheticNotice: z.string().min(1),
  annotationProvenance: z.string().min(1),
  humanValidated: z.boolean(),
  frozenAt: z.string().min(1),
  scenarios: z.array(EvaluationScenarioSchema).min(1),
  records: z.array(EvaluationRecordSchema).min(1),
});

export type EvaluationPartitionFile = z.infer<typeof EvaluationPartitionFileSchema>;

export const FrozenModelConfigurationSchema = z.object({
  capturedAt: z.string().min(1),
  configFingerprintSha256: z.string().min(16),
  modelId: z.string().min(1),
  modelRevision: z.string().min(1),
  runtimePackage: z.string().min(1),
  runtimePackageVersion: z.string().min(1),
  onnxQuantization: z.string().min(1),
  embeddingDimension: z.number().int().positive(),
  embeddingAlgorithm: z.string().min(1),
  taxonomyVersion: z.string().min(1),
  prototypeLibraryVersion: z.string().min(1),
  rankingConfigVersion: z.string().min(1),
  relevanceWeights: z.record(DimensionKeySchema, z.number()),
  similarityTransformation: z.object({
    contrastiveDimensions: z.object({
      posFloor: z.number(),
      posCeil: z.number(),
      marginFloor: z.number(),
      marginCeil: z.number(),
      posWeight: z.number(),
      marginWeight: z.number(),
      negativeMarginPenaltyMultiplier: z.number(),
      negativeMarginSlope: z.number(),
    }),
    targetRoleDimension: z.object({
      posFloor: z.number(),
      posCeil: z.number(),
      marginFloor: z.number(),
      marginCeil: z.number(),
      nonTargetPenaltyFactor: z.number(),
    }),
    topicEngagementDimension: z.object({
      floor: z.number(),
      ceil: z.number(),
    }),
  }),
  classificationThresholds: z.object({
    minPositiveSimilarity: z.number(),
    minPositiveOverNegativeMargin: z.number(),
    secondaryPositiveFloor: z.number(),
    secondaryDeltaFromPrimary: z.number(),
    ambiguityMarginBand: z.number(),
    negativeFloor: z.number(),
  }),
  evidenceConfidenceMethodology: z.string().min(1),
  relevanceBandThresholds: z.object({
    highMin: z.number(),
    moderateMin: z.number(),
  }),
  missingContextAbstentionPolicy: z.string().min(1),
  scoreAdjustmentAndGatingRules: z.string().min(1),
  rankingTieBreakingPolicy: z.string().min(1),
});

export type FrozenModelConfiguration = z.infer<typeof FrozenModelConfigurationSchema>;

export const LeakageCheckReportSchema = z.object({
  passed: z.boolean(),
  checkedAt: z.string().min(1),
  methodology: z.string().min(1),
  nearDuplicateJaccardThreshold: z.number(),
  fixtureIdOverlapCount: z.number().int().nonnegative(),
  fixtureNameOverlapCount: z.number().int().nonnegative(),
  fixtureNearDuplicateCount: z.number().int().nonnegative(),
  prototypeVerbatimCopyCount: z.number().int().nonnegative(),
  crossPartitionIdOverlapCount: z.number().int().nonnegative(),
  crossPartitionArchetypeOverlapCount: z.number().int().nonnegative(),
  crossPartitionNearDuplicateCount: z.number().int().nonnegative(),
  maxFixtureSimilarity: z.number().min(0).max(1),
  maxCrossPartitionSimilarity: z.number().min(0).max(1),
  details: z.array(z.string()),
});

export type LeakageCheckReport = z.infer<typeof LeakageCheckReportSchema>;

export const BenchmarkDatasetSummarySchema = z.object({
  benchmarkVersion: z.string().min(1),
  annotationVersion: z.string().min(1),
  datasetFingerprintSha256: z.string().min(16),
  frozenAt: z.string().min(1),
  totalRecords: z.number().int().nonnegative(),
  developmentRecordCount: z.number().int().nonnegative(),
  heldoutRecordCount: z.number().int().nonnegative(),
  scenarioCount: z.number().int().positive(),
  gradeDistribution: z.object({
    grade3: z.number().int().nonnegative(),
    grade2: z.number().int().nonnegative(),
    grade1: z.number().int().nonnegative(),
    grade0: z.number().int().nonnegative(),
    uncertain: z.number().int().nonnegative(),
  }),
  heldoutGradeDistribution: z.object({
    grade3: z.number().int().nonnegative(),
    grade2: z.number().int().nonnegative(),
    grade1: z.number().int().nonnegative(),
    grade0: z.number().int().nonnegative(),
    uncertain: z.number().int().nonnegative(),
  }),
  sliceCountsHeldout: z.record(z.string(), z.number().int().nonnegative()),
  labelProvenance: z.string().min(1),
  humanValidated: z.boolean(),
  limitations: z.array(z.string()),
  leakageCheck: LeakageCheckReportSchema,
});

export type BenchmarkDatasetSummary = z.infer<typeof BenchmarkDatasetSummarySchema>;

export const BootstrapIntervalSchema = z.object({
  mean: z.number().nullable(),
  ci95Low: z.number().nullable(),
  ci95High: z.number().nullable(),
  resamples: z.number().int().nonnegative(),
  seed: z.number().int(),
  note: z.string().min(1),
});

export type BootstrapInterval = z.infer<typeof BootstrapIntervalSchema>;

export const ScenarioModelMetricsSchema = z.object({
  scenarioId: z.string().min(1),
  scenarioTitle: z.string().min(1),
  searchPhrase: z.string().min(1),
  candidateCount: z.number().int().nonnegative(),
  evaluableCount: z.number().int().nonnegative(),
  uncertainCount: z.number().int().nonnegative(),
  relevantCount: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  abstainedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  rankingCoverage: z.number().min(0).max(1),
  precisionAt5: z.number().min(0).max(1).nullable(),
  precisionAt10: z.number().min(0).max(1).nullable(),
  precisionAt20: z.number().min(0).max(1).nullable(),
  recallAt5: z.number().min(0).max(1).nullable(),
  recallAt10: z.number().min(0).max(1).nullable(),
  recallAt20: z.number().min(0).max(1).nullable(),
  f1At5: z.number().min(0).max(1).nullable(),
  f1At10: z.number().min(0).max(1).nullable(),
  f1At20: z.number().min(0).max(1).nullable(),
  ndcgAt5: z.number().min(0).max(1).nullable(),
  ndcgAt10: z.number().min(0).max(1).nullable(),
  ndcgAt20: z.number().min(0).max(1).nullable(),
  averagePrecision: z.number().min(0).max(1).nullable(),
  reciprocalRank: z.number().min(0).max(1).nullable(),
  runtimeMs: z.number().nonnegative(),
});

export type ScenarioModelMetrics = z.infer<typeof ScenarioModelMetricsSchema>;

export const ModelEvaluationSummarySchema = z.object({
  modelKey: z.enum(['M1', 'M2', 'M3']),
  modelName: z.string().min(1),
  algorithmVersion: z.string().min(1),
  description: z.string().min(1),
  usesTransformerInference: z.boolean(),
  totalCandidates: z.number().int().nonnegative(),
  evaluableCandidates: z.number().int().nonnegative(),
  uncertainCandidates: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  abstainedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  rankingCoverage: z.number().min(0).max(1),
  macroMetrics: z.object({
    precisionAt5: z.number().min(0).max(1).nullable(),
    precisionAt10: z.number().min(0).max(1).nullable(),
    precisionAt20: z.number().min(0).max(1).nullable(),
    recallAt5: z.number().min(0).max(1).nullable(),
    recallAt10: z.number().min(0).max(1).nullable(),
    recallAt20: z.number().min(0).max(1).nullable(),
    f1At5: z.number().min(0).max(1).nullable(),
    f1At10: z.number().min(0).max(1).nullable(),
    f1At20: z.number().min(0).max(1).nullable(),
    ndcgAt5: z.number().min(0).max(1).nullable(),
    ndcgAt10: z.number().min(0).max(1).nullable(),
    ndcgAt20: z.number().min(0).max(1).nullable(),
    map: z.number().min(0).max(1).nullable(),
    mrr: z.number().min(0).max(1).nullable(),
  }),
  bootstrapIntervals: z.object({
    ndcgAt10: BootstrapIntervalSchema,
    map: BootstrapIntervalSchema,
    precisionAt10: BootstrapIntervalSchema,
  }),
  totalRuntimeMs: z.number().nonnegative(),
  meanMsPerRecord: z.number().nonnegative(),
  perScenario: z.array(ScenarioModelMetricsSchema),
});

export type ModelEvaluationSummary = z.infer<typeof ModelEvaluationSummarySchema>;

export const PerCategoryClassificationMetricSchema = z.object({
  categoryId: ProfessionalCategoryIdSchema,
  categoryLabel: z.string().min(1),
  support: z.number().int().nonnegative(),
  predictedCount: z.number().int().nonnegative(),
  truePositives: z.number().int().nonnegative(),
  falsePositives: z.number().int().nonnegative(),
  falseNegatives: z.number().int().nonnegative(),
  precision: z.number().min(0).max(1).nullable(),
  recall: z.number().min(0).max(1).nullable(),
  f1: z.number().min(0).max(1).nullable(),
  lowSupportWarning: z.boolean(),
});

export type PerCategoryClassificationMetric = z.infer<
  typeof PerCategoryClassificationMetricSchema
>;

export const ClassificationEvaluationSchema = z.object({
  evaluatedModel: z.literal('M3'),
  totalEvaluatedRecords: z.number().int().nonnegative(),
  unambiguousPrimarySupport: z.number().int().nonnegative(),
  primaryCategoryAccuracy: z.number().min(0).max(1).nullable(),
  primaryCategoryAnySupportedAccuracy: z.number().min(0).max(1).nullable(),
  macroF1: z.number().min(0).max(1).nullable(),
  microF1: z.number().min(0).max(1).nullable(),
  multiLabel: z.object({
    recordCount: z.number().int().nonnegative(),
    meanPrecision: z.number().min(0).max(1).nullable(),
    meanRecall: z.number().min(0).max(1).nullable(),
    meanF1: z.number().min(0).max(1).nullable(),
    meanJaccard: z.number().min(0).max(1).nullable(),
    exactMatchRate: z.number().min(0).max(1).nullable(),
  }),
  perCategory: z.array(PerCategoryClassificationMetricSchema),
  confusionMatrix: z.object({
    categories: z.array(ProfessionalCategoryIdSchema),
    matrix: z.array(z.array(z.number().int().nonnegative())),
    note: z.string().min(1),
  }),
});

export type ClassificationEvaluation = z.infer<typeof ClassificationEvaluationSchema>;

export const SliceModelPerformanceSchema = z.object({
  modelKey: z.enum(['M1', 'M2', 'M3']),
  recordCount: z.number().int().nonnegative(),
  scoredCount: z.number().int().nonnegative(),
  abstainedCount: z.number().int().nonnegative(),
  meanScore: z.number().nullable(),
  medianScore: z.number().nullable(),
  meanRankWithinScenario: z.number().nullable(),
  top5Rate: z.number().min(0).max(1).nullable(),
  top10Rate: z.number().min(0).max(1).nullable(),
  falsePositiveTop5Rate: z.number().min(0).max(1).nullable(),
  falsePositiveTop10Rate: z.number().min(0).max(1).nullable(),
  highBandRate: z.number().min(0).max(1).nullable(),
});

export const RobustnessEvaluationSchema = z.object({
  hardNegatives: z.object({
    recordCount: z.number().int().nonnegative(),
    description: z.string().min(1),
    byModel: z.array(SliceModelPerformanceSchema),
  }),
  semanticParaphrases: z.object({
    recordCount: z.number().int().nonnegative(),
    description: z.string().min(1),
    byModel: z.array(SliceModelPerformanceSchema),
  }),
  conflictingEvidence: z.object({
    recordCount: z.number().int().nonnegative(),
    flaggedForManualReviewCount: z.number().int().nonnegative(),
    conflictWarningEmittedCount: z.number().int().nonnegative(),
    meanEvidenceConfidenceIndex: z.number().nullable(),
  }),
  abstentionAndMissingEvidence: z.object({
    actualInsufficientContextCount: z.number().int().nonnegative(),
    correctAbstentionsOnInsufficient: z.number().int().nonnegative(),
    missedAbstentionsOnInsufficient: z.number().int().nonnegative(),
    incorrectAbstentionsOnAssessableRelevant: z.number().int().nonnegative(),
    unsupportedConfidentClassifications: z.number().int().nonnegative(),
    scoredPopulationCount: z.number().int().nonnegative(),
    unrankedPopulationCount: z.number().int().nonnegative(),
    failedAnalysisCount: z.number().int().nonnegative(),
    scoredPopulationCoverage: z.number().min(0).max(1),
    unrankedPopulationCoverage: z.number().min(0).max(1),
    byConfidenceBand: z.array(
      z.object({
        band: z.enum(['high', 'moderate', 'limited']),
        recordCount: z.number().int().nonnegative(),
        evaluableCount: z.number().int().nonnegative(),
        relevantCount: z.number().int().nonnegative(),
        meanRelevanceScore: z.number().nullable(),
        highRelevancePrecision: z.number().min(0).max(1).nullable(),
      })
    ),
    note: z.string().min(1),
  }),
});

export type RobustnessEvaluation = z.infer<typeof RobustnessEvaluationSchema>;

export const ExplanationSampleReviewSchema = z.object({
  recordId: z.string().min(1),
  scenarioId: z.string().min(1),
  expectedGrade: EvaluationGradeSchema,
  predictedBand: RelevanceBandSchema,
  predictedScore: z.number().nullable(),
  predictedCategory: z.string().min(1),
  evidenceConfidenceIndex: z.number(),
  explanation: z.string().min(1),
  referenceCount: z.number().int().nonnegative(),
  allReferencesResolved: z.boolean(),
  scoreReconciled: z.boolean(),
  automatedObservation: z.string().min(1),
});

export const EvidenceIntegrityEvaluationSchema = z.object({
  evaluatedAnalysesCount: z.number().int().nonnegative(),
  totalEvidenceReferences: z.number().int().nonnegative(),
  resolvedReferences: z.number().int().nonnegative(),
  unresolvedReferences: z.number().int().nonnegative(),
  invalidSourceExcerpts: z.number().int().nonnegative(),
  scoreReconciliationDiscrepancies: z.number().int().nonnegative(),
  maxScoreReconciliationError: z.number().nonnegative(),
  unsupportedStructuredClaimsDetected: z.number().int().nonnegative(),
  missingFieldFabricationsDetected: z.number().int().nonnegative(),
  commentOnlyRelationshipClaimsDetected: z.number().int().nonnegative(),
  recordsRequiringManualExplanationReview: z.number().int().nonnegative(),
  sampleReview: z.array(ExplanationSampleReviewSchema),
  methodologyNote: z.string().min(1),
});

export type EvidenceIntegrityEvaluation = z.infer<typeof EvidenceIntegrityEvaluationSchema>;

export const ExtractionAndIdentityEvaluationSchema = z.object({
  executedAt: z.string().min(1),
  suiteName: z.string().min(1),
  postRetrieval: z.object({
    expectedRelevantPosts: z.number().int().nonnegative(),
    retrievedRelevantPosts: z.number().int().nonnegative(),
    totalRetrievedPosts: z.number().int().nonnegative(),
    precision: z.number().min(0).max(1),
    recall: z.number().min(0).max(1),
    fivePostCapEnforced: z.boolean(),
    insufficientPostsHandled: z.boolean(),
    zeroMatchHandled: z.boolean(),
    recencyBoundaryVerified: z.boolean(),
    paginationVerified: z.boolean(),
  }),
  commentExtraction: z.object({
    accessibleSourceComments: z.number().int().nonnegative(),
    retrievedUniqueComments: z.number().int().nonnegative(),
    duplicateEventsRemoved: z.number().int().nonnegative(),
    availableCommentRecall: z.number().min(0).max(1),
    partialCoveragePreserved: z.boolean(),
  }),
  identityResolution: z.object({
    expectedSameEntityPairs: z.number().int().nonnegative(),
    predictedSameEntityPairs: z.number().int().nonnegative(),
    truePositivePairs: z.number().int().nonnegative(),
    falseMerges: z.number().int().nonnegative(),
    missedMerges: z.number().int().nonnegative(),
    pairwisePrecision: z.number().min(0).max(1),
    pairwiseRecall: z.number().min(0).max(1),
    pairwiseF1: z.number().min(0).max(1),
    urlVariantsResolved: z.boolean(),
    distinctNamesakesSeparated: z.boolean(),
    conflictingIdsIsolated: z.boolean(),
    unresolvedIdentitiesSeparated: z.boolean(),
    referentialIntegrityErrors: z.number().int().nonnegative(),
  }),
  k12BaselineRegression: z.object({
    sourcePosts: z.number().int().nonnegative(),
    sourceComments: z.number().int().nonnegative(),
    sourceProfiles: z.number().int().nonnegative(),
    selectedPosts: z.number().int().nonnegative(),
    retrievedComments: z.number().int().nonnegative(),
    resolvedProfiles: z.number().int().nonnegative(),
    relationships: z.number().int().nonnegative(),
    rankedProfiles: z.number().int().nonnegative(),
    unrankedProfiles: z.number().int().nonnegative(),
    supportedCoverageNumerator: z.number().int().nonnegative(),
    supportedCoverageDenominator: z.number().int().nonnegative(),
    supportedCoveragePercent: z.number().nullable(),
    status: z.string().min(1),
    matchesExpectedBaseline: z.boolean(),
  }),
  methodologyNote: z.string().min(1),
});

export type ExtractionAndIdentityEvaluation = z.infer<
  typeof ExtractionAndIdentityEvaluationSchema
>;

export const CompleteEvaluationReportSchema = z.object({
  schemaVersion: z.literal(EVALUATION_REPORT_SCHEMA_VERSION),
  evaluationRunId: z.string().min(1),
  executedAt: z.string().min(1),
  partitionEvaluated: z.enum(['heldout', 'development']),
  binaryRelevanceThresholdGrade: z.literal(2),
  abstentionRankingPolicy: z.string().min(1),
  cutoffHandlingPolicy: z.string().min(1),
  syntheticDisclaimer: z.string().min(1),
  frozenProductionConfig: FrozenModelConfigurationSchema,
  modelRuntime: ModelRuntimeInfoSchema,
  smokeTest: ModelSmokeTestReportSchema.nullable(),
  benchmarkSummary: BenchmarkDatasetSummarySchema,
  modelComparison: z.array(ModelEvaluationSummarySchema).length(3),
  classificationEvaluation: ClassificationEvaluationSchema,
  robustnessEvaluation: RobustnessEvaluationSchema,
  evidenceIntegrity: EvidenceIntegrityEvaluationSchema,
  extractionAndIdentity: ExtractionAndIdentityEvaluationSchema,
  warnings: z.array(z.string()),
  limitations: z.array(z.string()),
  totalDurationMs: z.number().nonnegative(),
  availableArtifacts: z.array(
    z.object({
      name: z.string().min(1),
      format: z.enum(['json', 'csv']),
      description: z.string().min(1),
    })
  ),
});

export type CompleteEvaluationReport = z.infer<typeof CompleteEvaluationReportSchema>;
