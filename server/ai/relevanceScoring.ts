import {
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
  isPositiveCategory,
  type DimensionAssessment,
  type DimensionKey,
  type RelevanceBand,
} from '../../shared/aiSchemas.ts';
import type { ProfessionalContextRepresentation } from './contextBuilder.ts';
import type { EmbeddedDimensionAnchors, EmbeddedPrototypeBank } from './prototypes.ts';
import type { SemanticClassificationResult } from './semanticClassifier.ts';
import { AiEngineError, cosineSimilarity } from './types.ts';

export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  school_ecosystem_relevance: 'School Ecosystem Relevance',
  decision_maker_access: 'Decision-Maker Access & Authority',
  multi_school_involvement: 'Multi-School Involvement',
  target_role_alignment: 'Target Professional-Role Alignment',
  topic_engagement_relevance: 'Topic Engagement Relevance',
};

export interface RelevanceScoringOutput {
  dimensions: DimensionAssessment[];
  unroundedRelevanceScore: number | null;
  relevanceScore: number | null;
  supportedScoreRange: { min: number; max: number } | null;
  relevanceBand: RelevanceBand;
  unknownWeightSum: number;
}

export function validateRankingWeights(
  weights: Record<DimensionKey, number> = RANKING_DIMENSION_WEIGHTS
): void {
  const entries = Object.entries(weights);
  let sum = 0;
  for (const [key, w] of entries) {
    if (!Number.isFinite(w) || w < 0 || w > 1) {
      throw new AiEngineError(
        'INVALID_RANKING_WEIGHTS',
        `Ranking weight for "${key}" must be between 0 and 1.`,
        500
      );
    }
    sum += w;
  }
  if (Math.abs(sum - 1) > 1e-6) {
    throw new AiEngineError(
      'INVALID_RANKING_WEIGHTS',
      `Ranking dimension weights must sum to 1.0 (received ${sum.toFixed(6)}).`,
      500
    );
  }
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function computeAnchorSimilarity(
  vec: Float32Array,
  anchors: readonly Float32Array[],
  centroid: Float32Array
): number {
  const sims = anchors.map((a) => cosineSimilarity(vec, a)).sort((a, b) => b - a);
  const topK = sims.slice(0, Math.min(2, sims.length));
  const topMean = topK.reduce((s, v) => s + v, 0) / Math.max(1, topK.length);
  const cent = cosineSimilarity(vec, centroid);
  return 0.6 * topMean + 0.4 * cent;
}

/**
 * Transforms raw positive & negative cosine similarities into a calibrated [0, 1]
 * dimension value using BOTH absolute positive similarity AND contrastive margin.
 *
 * Rationale (Section 12 & 14):
 * - Sentence-transformer embeddings commonly exhibit baseline cosine similarity ~0.15–0.30
 *   even for unrelated descriptions. Pure raw cosine would inflate unrelated profiles.
 * - Combining positive-strength ramp ([posFloor, posCeil]) with contrastive-margin ramp
 *   ([marginFloor, marginCeil]) yields:
 *     - Clear positive school-ecosystem match (pos ~0.55–0.70, margin +0.18..+0.35) => ~0.78–0.98
 *     - Moderate/partial alignment (pos ~0.42–0.52, margin +0.05..+0.15) => ~0.45–0.74
 *     - Unrelated or negative-leaning profile (margin <= 0) => strongly dampened (~0.00–0.22)
 */
export function calibrateContrastiveDimension(params: {
  posSim: number;
  negSim: number;
  posFloor?: number;
  posCeil?: number;
  marginFloor?: number;
  marginCeil?: number;
}): { normalizedValue: number; contrastiveMargin: number } {
  const {
    posSim,
    negSim,
    posFloor = 0.24,
    posCeil = 0.66,
    marginFloor = -0.06,
    marginCeil = 0.28,
  } = params;

  const margin = posSim - negSim;
  const posComponent = clamp01((posSim - posFloor) / (posCeil - posFloor));
  const marginComponent = clamp01((margin - marginFloor) / (marginCeil - marginFloor));

  let combined = 0.45 * posComponent + 0.55 * marginComponent;

  // Strong negative evidence dampener: if negative prototype exceeds positive, cap contribution tightly
  if (margin < 0) {
    const penaltyFactor = clamp01(1 + margin * 3.5);
    combined *= penaltyFactor * 0.55;
  }

  return {
    normalizedValue: Number(clamp01(combined).toFixed(6)),
    contrastiveMargin: Number(margin.toFixed(4)),
  };
}

/**
 * Calibrates Dimension 5 (Topic Engagement Relevance) from the commenter's OWN
 * comment vector against the search phrase vector (never post text).
 */
export function calibrateTopicEngagementSimilarity(rawCosine: number): number {
  return Number(clamp01((rawCosine - 0.14) / (0.62 - 0.14)).toFixed(6));
}

export function deriveRelevanceBand(
  score: number | null,
  status: 'completed' | 'insufficient_evidence' | 'failed',
  highThreshold: number = RELEVANCE_BAND_THRESHOLDS.highMin,
  moderateThreshold: number = RELEVANCE_BAND_THRESHOLDS.moderateMin
): RelevanceBand {
  if (status === 'failed') return 'analysis_failed';
  if (status === 'insufficient_evidence' || score === null) {
    return 'insufficient_evidence';
  }
  const rounded = Math.round(score);
  if (rounded >= highThreshold) return 'high';
  if (rounded >= moderateThreshold) return 'moderate';
  return 'low';
}

function buildContrastiveDimension(params: {
  key: Exclude<DimensionKey, 'target_role_alignment' | 'topic_engagement_relevance'>;
  weight: number;
  occupationalVector: Float32Array;
  anchors: EmbeddedDimensionAnchors;
  hasFieldConflicts: boolean;
  evidenceRefIds: string[];
}): DimensionAssessment {
  const { key, weight, occupationalVector, anchors, hasFieldConflicts, evidenceRefIds } = params;
  const rawPos = computeAnchorSimilarity(
    occupationalVector,
    anchors.positiveVectors,
    anchors.positiveCentroid
  );
  const rawNeg = computeAnchorSimilarity(
    occupationalVector,
    anchors.negativeVectors,
    anchors.negativeCentroid
  );

  const { normalizedValue, contrastiveMargin } = calibrateContrastiveDimension({
    posSim: rawPos,
    negSim: rawNeg,
  });

  const contribution = 100 * weight * normalizedValue;

  let note: string;
  if (contrastiveMargin >= 0.15) {
    note = `Strong positive semantic alignment over competing non-school context (margin +${contrastiveMargin.toFixed(2)}).`;
  } else if (contrastiveMargin >= 0.03) {
    note = `Moderate positive semantic alignment in available occupational text (margin +${contrastiveMargin.toFixed(2)}).`;
  } else if (contrastiveMargin > -0.04) {
    note = `Ambiguous or weak semantic evidence for ${DIMENSION_LABELS[key].toLowerCase()} (margin ${contrastiveMargin >= 0 ? '+' : ''}${contrastiveMargin.toFixed(2)}).`;
  } else {
    note = `Available context aligns closer to non-target occupational baselines than ${DIMENSION_LABELS[key].toLowerCase()} (margin ${contrastiveMargin.toFixed(2)}).`;
  }

  return {
    key,
    label: DIMENSION_LABELS[key],
    weight,
    status: hasFieldConflicts ? 'conflicting' : 'assessed',
    rawPositiveSimilarity: Number(rawPos.toFixed(4)),
    rawNegativeSimilarity: Number(rawNeg.toFixed(4)),
    contrastiveMargin,
    normalizedValue,
    contribution,
    evidenceRefIds,
    note,
  };
}

/**
 * Computes transparent, deterministic multidimensional relevance scoring:
 *   S = 100 * (0.35*d1 + 0.25*d2 + 0.20*d3 + 0.15*d4 + 0.05*d5)
 *
 * Conservative Missing-Evidence Policy (Section 14):
 * - If professional context fails the substantive evidence gate, returns null score
 *   (never fabricates a numerical relevance score or converts missing to 0).
 * - Unknown dimensions (e.g., missing comment text for d5) contribute 0 to the point
 *   estimate without redistributing weight to remaining dimensions; supportedScoreRange
 *   exposes the exact uncertainty band [min, max].
 */
export function computeMultidimensionalRelevance(params: {
  context: ProfessionalContextRepresentation;
  occupationalVector: Float32Array | null;
  engagementVector: Float32Array | null;
  searchPhraseVector: Float32Array | null;
  classification: SemanticClassificationResult;
  prototypeBank: EmbeddedPrototypeBank;
  professionalEvidenceRefIds: string[];
  engagementEvidenceRefIds: string[];
  highRelevanceThreshold?: number;
  moderateRelevanceThreshold?: number;
}): RelevanceScoringOutput {
  validateRankingWeights(RANKING_DIMENSION_WEIGHTS);

  const {
    context,
    occupationalVector,
    engagementVector,
    searchPhraseVector,
    classification,
    prototypeBank,
    professionalEvidenceRefIds,
    engagementEvidenceRefIds,
    highRelevanceThreshold = RELEVANCE_BAND_THRESHOLDS.highMin,
    moderateRelevanceThreshold = RELEVANCE_BAND_THRESHOLDS.moderateMin,
  } = params;

  // Evidence Gate: profiles without meaningful professional context cannot receive a confident score
  if (!context.hasSubstantiveProfessionalContext || !occupationalVector) {
    const topicAssessed = Boolean(engagementVector && searchPhraseVector);
    const topicCosine =
      topicAssessed && engagementVector && searchPhraseVector
        ? cosineSimilarity(engagementVector, searchPhraseVector)
        : null;
    const topicNorm =
      topicCosine !== null ? calibrateTopicEngagementSimilarity(topicCosine) : null;

    const dimensions: DimensionAssessment[] = [
      {
        key: 'school_ecosystem_relevance',
        label: DIMENSION_LABELS.school_ecosystem_relevance,
        weight: RANKING_DIMENSION_WEIGHTS.school_ecosystem_relevance,
        status: 'unknown',
        rawPositiveSimilarity: null,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: null,
        contribution: 0,
        evidenceRefIds: [],
        note: 'Insufficient professional context in source record to evaluate school ecosystem alignment.',
      },
      {
        key: 'decision_maker_access',
        label: DIMENSION_LABELS.decision_maker_access,
        weight: RANKING_DIMENSION_WEIGHTS.decision_maker_access,
        status: 'unknown',
        rawPositiveSimilarity: null,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: null,
        contribution: 0,
        evidenceRefIds: [],
        note: 'No supplied occupational role or summary to evaluate decision-maker authority or access.',
      },
      {
        key: 'multi_school_involvement',
        label: DIMENSION_LABELS.multi_school_involvement,
        weight: RANKING_DIMENSION_WEIGHTS.multi_school_involvement,
        status: 'unknown',
        rawPositiveSimilarity: null,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: null,
        contribution: 0,
        evidenceRefIds: [],
        note: 'No supplied professional context to evaluate multi-school involvement.',
      },
      {
        key: 'target_role_alignment',
        label: DIMENSION_LABELS.target_role_alignment,
        weight: RANKING_DIMENSION_WEIGHTS.target_role_alignment,
        status: 'unknown',
        rawPositiveSimilarity: null,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: null,
        contribution: 0,
        evidenceRefIds: [],
        note: 'Classification abstained because substantive professional fields are missing.',
      },
      {
        key: 'topic_engagement_relevance',
        label: DIMENSION_LABELS.topic_engagement_relevance,
        weight: RANKING_DIMENSION_WEIGHTS.topic_engagement_relevance,
        status: topicAssessed ? 'assessed' : 'unknown',
        rawPositiveSimilarity: topicCosine !== null ? Number(topicCosine.toFixed(4)) : null,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: topicNorm,
        contribution: 0, // Held at 0 because overall profile fails professional-evidence gate
        evidenceRefIds: topicAssessed ? engagementEvidenceRefIds : [],
        note: topicAssessed
          ? 'Comment text was observed, but topical engagement alone cannot establish professional relevance without occupational context.'
          : 'No substantive comment text available to evaluate topical engagement.',
      },
    ];

    return {
      dimensions,
      unroundedRelevanceScore: null,
      relevanceScore: null,
      supportedScoreRange: null,
      relevanceBand: 'insufficient_evidence',
      unknownWeightSum: topicAssessed ? 0.95 : 1,
    };
  }

  // Dimensions 1–3 from dedicated contrastive dimension anchors
  const d1 = buildContrastiveDimension({
    key: 'school_ecosystem_relevance',
    weight: RANKING_DIMENSION_WEIGHTS.school_ecosystem_relevance,
    occupationalVector,
    anchors: prototypeBank.dimensions.get('school_ecosystem_relevance')!,
    hasFieldConflicts: context.hasFieldConflicts,
    evidenceRefIds: professionalEvidenceRefIds,
  });

  const d2 = buildContrastiveDimension({
    key: 'decision_maker_access',
    weight: RANKING_DIMENSION_WEIGHTS.decision_maker_access,
    occupationalVector,
    anchors: prototypeBank.dimensions.get('decision_maker_access')!,
    hasFieldConflicts: context.hasFieldConflicts,
    evidenceRefIds: professionalEvidenceRefIds,
  });

  const d3 = buildContrastiveDimension({
    key: 'multi_school_involvement',
    weight: RANKING_DIMENSION_WEIGHTS.multi_school_involvement,
    occupationalVector,
    anchors: prototypeBank.dimensions.get('multi_school_involvement')!,
    hasFieldConflicts: context.hasFieldConflicts,
    evidenceRefIds: professionalEvidenceRefIds,
  });

  // Dimension 4: Target Professional-Role Alignment from semantic taxonomy classification
  const bestPosSim = classification.bestPositiveScore?.combinedSimilarity ?? 0;
  const bestNegSim = classification.bestNegativeScore?.combinedSimilarity ?? 0;
  const d4Calibrated = calibrateContrastiveDimension({
    posSim: bestPosSim,
    negSim: bestNegSim,
    posFloor: 0.28,
    posCeil: 0.68,
    marginFloor: -0.05,
    marginCeil: 0.25,
  });

  const d4Value = isPositiveCategory(classification.primaryCategory)
    ? d4Calibrated.normalizedValue
    : Number((d4Calibrated.normalizedValue * 0.5).toFixed(6));

  const d4: DimensionAssessment = {
    key: 'target_role_alignment',
    label: DIMENSION_LABELS.target_role_alignment,
    weight: RANKING_DIMENSION_WEIGHTS.target_role_alignment,
    status: context.hasFieldConflicts ? 'conflicting' : 'assessed',
    rawPositiveSimilarity: Number(bestPosSim.toFixed(4)),
    rawNegativeSimilarity: Number(bestNegSim.toFixed(4)),
    contrastiveMargin: d4Calibrated.contrastiveMargin,
    normalizedValue: d4Value,
    contribution: 100 * RANKING_DIMENSION_WEIGHTS.target_role_alignment * d4Value,
    evidenceRefIds: professionalEvidenceRefIds,
    note: isPositiveCategory(classification.primaryCategory)
      ? `Primary semantic alignment with "${classification.primaryCategoryLabel}" (positive-vs-negative margin ${classification.positiveVsNegativeMargin >= 0 ? '+' : ''}${classification.positiveVsNegativeMargin.toFixed(2)}).`
      : `Closer to "${classification.primaryCategoryLabel}" than target school-ecosystem categories.`,
  };

  // Dimension 5: Topic Engagement Relevance (strictly 5% weight, from commenter's own text)
  let d5: DimensionAssessment;
  if (engagementVector && searchPhraseVector && context.engagementText.length > 0) {
    const rawTopicCosine = cosineSimilarity(engagementVector, searchPhraseVector);
    const topicNorm = calibrateTopicEngagementSimilarity(rawTopicCosine);
    d5 = {
      key: 'topic_engagement_relevance',
      label: DIMENSION_LABELS.topic_engagement_relevance,
      weight: RANKING_DIMENSION_WEIGHTS.topic_engagement_relevance,
      status: 'assessed',
      rawPositiveSimilarity: Number(rawTopicCosine.toFixed(4)),
      rawNegativeSimilarity: null,
      contrastiveMargin: null,
      normalizedValue: topicNorm,
      contribution: 100 * RANKING_DIMENSION_WEIGHTS.topic_engagement_relevance * topicNorm,
      evidenceRefIds: engagementEvidenceRefIds,
      note: `Semantic alignment between commenter's own comment statements and the search phrase (capped at 5% weight).`,
    };
  } else {
    d5 = {
      key: 'topic_engagement_relevance',
      label: DIMENSION_LABELS.topic_engagement_relevance,
      weight: RANKING_DIMENSION_WEIGHTS.topic_engagement_relevance,
      status: 'unknown',
      rawPositiveSimilarity: null,
      rawNegativeSimilarity: null,
      contrastiveMargin: null,
      normalizedValue: null,
      contribution: 0,
      evidenceRefIds: [],
      note: 'No substantive comment text available to assess individual topical engagement (weight not redistributed).',
    };
  }

  const dimensions: DimensionAssessment[] = [d1, d2, d3, d4, d5];

  const unroundedRaw = dimensions.reduce((sum, d) => sum + d.contribution, 0);
  const unroundedRelevanceScore = Number(Math.max(0, Math.min(100, unroundedRaw)).toFixed(6));
  const relevanceScore = Math.round(unroundedRelevanceScore);

  const unknownWeightSum = dimensions
    .filter((d) => d.status === 'unknown')
    .reduce((sum, d) => sum + d.weight, 0);

  const supportedScoreRange = {
    min: Number(unroundedRelevanceScore.toFixed(1)),
    max: Number(Math.min(100, unroundedRelevanceScore + 100 * unknownWeightSum).toFixed(1)),
  };

  const relevanceBand = deriveRelevanceBand(
    unroundedRelevanceScore,
    'completed',
    highRelevanceThreshold,
    moderateRelevanceThreshold
  );

  return {
    dimensions,
    unroundedRelevanceScore,
    relevanceScore,
    supportedScoreRange,
    relevanceBand,
    unknownWeightSum,
  };
}
