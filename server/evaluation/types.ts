import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AI_EMBEDDING_ALGORITHM,
  AI_EMBEDDING_DIMENSION,
  AI_PRIMARY_MODEL_DTYPE,
  AI_PRIMARY_MODEL_ID,
  AI_PRIMARY_MODEL_REVISION,
  PROTOTYPE_LIBRARY_VERSION,
  RANKING_CONFIG_VERSION,
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
  type ProfileAiAnalysis,
  type ProfessionalCategoryId,
} from '../../shared/aiSchemas.ts';
import type {
  EvaluationRecord,
  EvaluationScenario,
  FrozenModelConfiguration,
} from '../../shared/evaluationSchemas.ts';
import { CATEGORY_PROTOTYPES, DIMENSION_PROTOTYPES } from '../ai/prototypes.ts';
import { CLASSIFICATION_THRESHOLDS } from '../ai/semanticClassifier.ts';

export const EVALUATION_DATA_DIR = path.resolve(process.cwd(), 'data/evaluation');
export const EVALUATION_REPORTS_DIR = path.resolve(process.cwd(), 'reports/evaluation');
export const FIXTURE_DATASET_PATH = path.resolve(
  process.cwd(),
  'data/fixtures/k12-discovery-test-dataset.json'
);

export const BINARY_RELEVANCE_THRESHOLD_GRADE = 2 as const;

export interface ModelCandidatePrediction {
  modelKey: 'M1' | 'M2' | 'M3';
  scenarioId: string;
  recordId: string;
  score: number | null;
  abstained: boolean;
  failed: boolean;
  rank: number | null;
  /** Full-population deterministic position (abstained/failed placed after scored candidates) */
  fullPopulationPosition: number;
  predictedCategory: ProfessionalCategoryId | null;
  predictedSecondaryCategories: ProfessionalCategoryId[];
  predictedBand: string | null;
  evidenceConfidenceIndex: number | null;
  evidenceConfidenceBand: 'high' | 'moderate' | 'limited' | null;
  manualReviewRecommended: boolean;
  runtimeMs: number;
  analysis?: ProfileAiAnalysis;
}

export interface LoadedEvaluationCorpus {
  benchmarkVersion: string;
  annotationVersion: string;
  frozenAt: string;
  datasetFingerprintSha256: string;
  scenarios: EvaluationScenario[];
  developmentRecords: EvaluationRecord[];
  heldoutRecords: EvaluationRecord[];
  allRecords: EvaluationRecord[];
}

function readTransformersPackageVersion(): string {
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    return pkg.dependencies?.['@huggingface/transformers'] ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Captures and deterministically fingerprints the exact frozen production model,
 * prototype library, thresholds, weights, and ranking policy before benchmark execution.
 */
export function buildFrozenModelConfiguration(
  capturedAt: string = new Date().toISOString()
): FrozenModelConfiguration {
  const runtimePackageVersion = readTransformersPackageVersion();

  const corePayload = {
    modelId: AI_PRIMARY_MODEL_ID,
    modelRevision: AI_PRIMARY_MODEL_REVISION,
    runtimePackage: '@huggingface/transformers',
    runtimePackageVersion,
    onnxQuantization: AI_PRIMARY_MODEL_DTYPE,
    embeddingDimension: AI_EMBEDDING_DIMENSION,
    embeddingAlgorithm: AI_EMBEDDING_ALGORITHM,
    taxonomyVersion: PROTOTYPE_LIBRARY_VERSION,
    prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
    rankingConfigVersion: RANKING_CONFIG_VERSION,
    relevanceWeights: { ...RANKING_DIMENSION_WEIGHTS },
    similarityTransformation: {
      contrastiveDimensions: {
        posFloor: 0.24,
        posCeil: 0.66,
        marginFloor: -0.06,
        marginCeil: 0.28,
        posWeight: 0.45,
        marginWeight: 0.55,
        negativeMarginPenaltyMultiplier: 0.55,
        negativeMarginSlope: 3.5,
      },
      targetRoleDimension: {
        posFloor: 0.28,
        posCeil: 0.68,
        marginFloor: -0.05,
        marginCeil: 0.25,
        nonTargetPenaltyFactor: 0.5,
      },
      topicEngagementDimension: {
        floor: 0.14,
        ceil: 0.62,
      },
    },
    classificationThresholds: {
      minPositiveSimilarity: CLASSIFICATION_THRESHOLDS.minPositiveSimilarity,
      minPositiveOverNegativeMargin: CLASSIFICATION_THRESHOLDS.minPositiveOverNegativeMargin,
      secondaryPositiveFloor: CLASSIFICATION_THRESHOLDS.secondaryPositiveFloor,
      secondaryDeltaFromPrimary: CLASSIFICATION_THRESHOLDS.secondaryDeltaFromPrimary,
      ambiguityMarginBand: CLASSIFICATION_THRESHOLDS.ambiguityMarginBand,
      negativeFloor: 0.25,
    },
    evidenceConfidenceMethodology:
      'Heuristic 0–100 evidence-quality index: field availability (40 pts) + substantive char depth up to 180 chars (25 pts) + assessed dimensions (20 pts) + contrastive margin clarity (15 pts) minus 18 pts for unresolved conflicts; capped at 25 when professional context gate fails. Not a calibrated probability.',
    relevanceBandThresholds: { ...RELEVANCE_BAND_THRESHOLDS },
    missingContextAbstentionPolicy:
      'Profiles lacking at least one core occupational descriptor (currentRole, headlineOrSummary, or professionalEvidence) or having < 12 non-generic characters abstain with relevanceScore=null, rank=null, and status=insufficient_evidence.',
    scoreAdjustmentAndGatingRules:
      'Negative contrastive margin applies penaltyFactor=clamp01(1+margin*3.5)*0.55. Non-target primary category scales D4 by 0.5x. Missing D5 comment text contributes 0 without redistributing weight; supportedScoreRange exposes [min, max] uncertainty.',
    rankingTieBreakingPolicy:
      '1) Assessable completed profiles strictly before unranked profiles; 2) descending unroundedRelevanceScore (1e-9 epsilon); 3) descending evidenceConfidence.index; 4) ascending resolvedProfileId.',
    prototypeContentDigest: crypto
      .createHash('sha256')
      .update(JSON.stringify({ CATEGORY_PROTOTYPES, DIMENSION_PROTOTYPES }))
      .digest('hex'),
  };

  const configFingerprintSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(corePayload))
    .digest('hex');

  const { prototypeContentDigest: _omit, ...publicConfig } = corePayload;

  return {
    capturedAt,
    configFingerprintSha256,
    ...publicConfig,
  };
}
