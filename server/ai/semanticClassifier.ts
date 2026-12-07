import {
  CATEGORY_LABELS,
  type CategorySimilarityScore,
  type NegativeOrUncertainCategoryId,
  type ProfessionalCategoryId,
} from '../../shared/aiSchemas.ts';
import type { ProfessionalContextRepresentation } from './contextBuilder.ts';
import type { EmbeddedCategoryPrototype, EmbeddedPrototypeBank } from './prototypes.ts';
import { cosineSimilarity } from './types.ts';

export interface SemanticClassificationResult {
  abstained: boolean;
  primaryCategory: ProfessionalCategoryId;
  primaryCategoryLabel: string;
  secondaryCategories: Array<{
    categoryId: ProfessionalCategoryId;
    categoryLabel: string;
    similarity: number;
  }>;
  competingNegativeCategory: {
    categoryId: NegativeOrUncertainCategoryId;
    categoryLabel: string;
    similarity: number;
  } | null;
  bestPositiveScore: CategorySimilarityScore | null;
  bestNegativeScore: CategorySimilarityScore | null;
  positiveVsNegativeMargin: number;
  classificationAmbiguous: boolean;
  topCategoryDiagnostics: CategorySimilarityScore[];
}

export const CLASSIFICATION_THRESHOLDS = {
  /** Minimum combined positive similarity required to assign a positive school-ecosystem category */
  minPositiveSimilarity: 0.34,
  /** Positive category must exceed best negative category by at least this margin to win cleanly */
  minPositiveOverNegativeMargin: 0.03,
  /** Threshold for secondary positive categories (must be close to top positive & above floor) */
  secondaryPositiveFloor: 0.38,
  secondaryDeltaFromPrimary: 0.08,
  /** Ambiguity band when best positive and best negative are within +/- 0.06 */
  ambiguityMarginBand: 0.06,
} as const;

function scoreCategory(
  profileVec: Float32Array,
  category: EmbeddedCategoryPrototype
): CategorySimilarityScore {
  const sims = category.vectors
    .map((v) => cosineSimilarity(profileVec, v))
    .sort((a, b) => b - a);
  const topKCount = Math.min(2, sims.length);
  const topKSimilarity =
    topKCount > 0
      ? sims.slice(0, topKCount).reduce((s, v) => s + v, 0) / topKCount
      : 0;
  const centroidSimilarity = cosineSimilarity(profileVec, category.centroid);
  // Balanced aggregation: 60% top-2 prototype match + 40% category centroid
  const combinedSimilarity = 0.6 * topKSimilarity + 0.4 * centroidSimilarity;

  return {
    categoryId: category.categoryId,
    categoryLabel: category.label,
    polarity: category.polarity,
    topKSimilarity: Number(topKSimilarity.toFixed(4)),
    centroidSimilarity: Number(centroidSimilarity.toFixed(4)),
    combinedSimilarity: Number(combinedSimilarity.toFixed(4)),
  };
}

/**
 * Classifies a professional context vector against positive and negative
 * taxonomy prototypes using contrastive positive-vs-negative comparison.
 *
 * Cosine similarities are NEVER interpreted as calibrated probabilities.
 */
export function classifyProfessionalEmbedding(params: {
  context: ProfessionalContextRepresentation;
  occupationalVector: Float32Array | null;
  prototypeBank: EmbeddedPrototypeBank;
}): SemanticClassificationResult {
  const { context, occupationalVector, prototypeBank } = params;

  if (!context.hasSubstantiveProfessionalContext || !occupationalVector) {
    return {
      abstained: true,
      primaryCategory: 'insufficient_professional_context',
      primaryCategoryLabel: CATEGORY_LABELS.insufficient_professional_context,
      secondaryCategories: [],
      competingNegativeCategory: null,
      bestPositiveScore: null,
      bestNegativeScore: null,
      positiveVsNegativeMargin: 0,
      classificationAmbiguous: true,
      topCategoryDiagnostics: [],
    };
  }

  const positiveScores = prototypeBank.positiveCategories
    .map((cat) => scoreCategory(occupationalVector, cat))
    .sort(
      (a, b) =>
        b.combinedSimilarity - a.combinedSimilarity ||
        a.categoryId.localeCompare(b.categoryId)
    );

  const negativeScores = prototypeBank.negativeCategories
    .map((cat) => scoreCategory(occupationalVector, cat))
    .sort(
      (a, b) =>
        b.combinedSimilarity - a.combinedSimilarity ||
        a.categoryId.localeCompare(b.categoryId)
    );

  const bestPositive = positiveScores[0] ?? null;
  const bestNegative = negativeScores[0] ?? null;

  const posSim = bestPositive?.combinedSimilarity ?? 0;
  const negSim = bestNegative?.combinedSimilarity ?? 0;
  const margin = Number((posSim - negSim).toFixed(4));

  const isAmbiguousMargin =
    Math.abs(margin) <= CLASSIFICATION_THRESHOLDS.ambiguityMarginBand;

  let primaryCategory: ProfessionalCategoryId;
  const secondaryCategories: Array<{
    categoryId: ProfessionalCategoryId;
    categoryLabel: string;
    similarity: number;
  }> = [];

  if (
    bestPositive &&
    posSim >= CLASSIFICATION_THRESHOLDS.minPositiveSimilarity &&
    margin >= CLASSIFICATION_THRESHOLDS.minPositiveOverNegativeMargin
  ) {
    primaryCategory = bestPositive.categoryId;

    // Multi-label support: include up to 2 additional positive categories backed by strong similarity
    for (const candidate of positiveScores.slice(1)) {
      if (secondaryCategories.length >= 2) break;
      if (
        candidate.combinedSimilarity >= CLASSIFICATION_THRESHOLDS.secondaryPositiveFloor &&
        posSim - candidate.combinedSimilarity <=
          CLASSIFICATION_THRESHOLDS.secondaryDeltaFromPrimary &&
        candidate.combinedSimilarity > negSim
      ) {
        secondaryCategories.push({
          categoryId: candidate.categoryId,
          categoryLabel: candidate.categoryLabel,
          similarity: candidate.combinedSimilarity,
        });
      }
    }
  } else if (bestNegative && negSim >= 0.25) {
    primaryCategory = bestNegative.categoryId;
  } else if (context.hasFieldConflicts) {
    primaryCategory = 'conflicting_professional_evidence';
  } else {
    primaryCategory = 'insufficient_professional_context';
  }

  const competingNegativeCategory = bestNegative
    ? {
        categoryId: bestNegative.categoryId as NegativeOrUncertainCategoryId,
        categoryLabel: bestNegative.categoryLabel,
        similarity: bestNegative.combinedSimilarity,
      }
    : null;

  const topCategoryDiagnostics = [...positiveScores.slice(0, 4), ...negativeScores.slice(0, 2)].sort(
    (a, b) =>
      b.combinedSimilarity - a.combinedSimilarity ||
      a.categoryId.localeCompare(b.categoryId)
  );

  return {
    abstained: primaryCategory === 'insufficient_professional_context',
    primaryCategory,
    primaryCategoryLabel: CATEGORY_LABELS[primaryCategory],
    secondaryCategories,
    competingNegativeCategory,
    bestPositiveScore: bestPositive,
    bestNegativeScore: bestNegative,
    positiveVsNegativeMargin: margin,
    classificationAmbiguous: isAmbiguousMargin || context.hasFieldConflicts,
    topCategoryDiagnostics,
  };
}
