import {
  CATEGORY_LABELS,
  type ProfessionalCategoryId,
} from '../../shared/aiSchemas.ts';
import type {
  ClassificationEvaluation,
  EvaluationRecord,
  PerCategoryClassificationMetric,
} from '../../shared/evaluationSchemas.ts';
import type { ModelCandidatePrediction } from './types.ts';

const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS) as ProfessionalCategoryId[];

function round4(n: number): number {
  return Number(n.toFixed(4));
}

/**
 * Evaluates M3's semantic professional-category classifier separately from ranking metrics.
 *
 * Computes:
 * - Unambiguous primary category accuracy (on records marked primaryCategoryUnambiguous === true)
 * - Primary-in-supported accuracy (across all records, accepting any ground-truth supported category)
 * - Per-category precision, recall, F1, support, and low-support warning (< 5 support)
 * - Macro-F1 (over categories with support > 0) and Micro-F1
 * - Multi-label set precision, recall, F1, Jaccard, and exact-match rate (comparing predicted
 *   {primaryCategory} U secondaryCategories against ground-truth supportedCategories)
 * - Full primary-category confusion matrix (rows = ground-truth primary supportedCategories[0],
 *   columns = predicted primaryCategory)
 */
export function evaluateClassificationPerformance(params: {
  records: readonly EvaluationRecord[];
  m3Predictions: readonly ModelCandidatePrediction[];
}): ClassificationEvaluation {
  const { records, m3Predictions } = params;
  const predByRecordId = new Map(m3Predictions.map((p) => [p.recordId, p]));

  const categoryIndex = new Map<ProfessionalCategoryId, number>(
    ALL_CATEGORIES.map((c, idx) => [c, idx])
  );
  const confusion: number[][] = ALL_CATEGORIES.map(() => ALL_CATEGORIES.map(() => 0));

  const counts = new Map<
    ProfessionalCategoryId,
    { support: number; predicted: number; tp: number; fp: number; fn: number }
  >(
    ALL_CATEGORIES.map((c) => [c, { support: 0, predicted: 0, tp: 0, fp: 0, fn: 0 }])
  );

  let totalEvaluated = 0;
  let unambiguousSupport = 0;
  let unambiguousCorrect = 0;
  let anySupportedCorrect = 0;

  let multiLabelCount = 0;
  let mlPrecisionSum = 0;
  let mlRecallSum = 0;
  let mlF1Sum = 0;
  let mlJaccardSum = 0;
  let mlExactMatches = 0;

  for (const record of records) {
    const pred = predByRecordId.get(record.recordId);
    if (!pred || !pred.predictedCategory) continue;

    totalEvaluated += 1;
    const expectedPrimary = record.supportedCategories[0];
    const predictedPrimary = pred.predictedCategory;

    // Update confusion matrix using expectedPrimary vs predictedPrimary
    const rowIdx = categoryIndex.get(expectedPrimary);
    const colIdx = categoryIndex.get(predictedPrimary);
    if (rowIdx !== undefined && colIdx !== undefined) {
      confusion[rowIdx][colIdx] += 1;
    }

    // Any-supported primary accuracy
    if (record.supportedCategories.includes(predictedPrimary)) {
      anySupportedCorrect += 1;
    }

    // Strict unambiguous primary accuracy
    if (record.primaryCategoryUnambiguous) {
      unambiguousSupport += 1;
      if (predictedPrimary === expectedPrimary) {
        unambiguousCorrect += 1;
      }
    }

    // Per-category one-vs-rest counts for primary category (on expectedPrimary)
    const expStats = counts.get(expectedPrimary)!;
    const predStats = counts.get(predictedPrimary)!;
    expStats.support += 1;
    predStats.predicted += 1;
    if (predictedPrimary === expectedPrimary) {
      expStats.tp += 1;
    } else {
      expStats.fn += 1;
      predStats.fp += 1;
    }

    // Multi-label set comparison
    const expectedSet = new Set<ProfessionalCategoryId>(record.supportedCategories);
    const predictedSet = new Set<ProfessionalCategoryId>([
      predictedPrimary,
      ...pred.predictedSecondaryCategories,
    ]);

    let intersection = 0;
    for (const item of predictedSet) {
      if (expectedSet.has(item)) intersection += 1;
    }
    const union = new Set([...expectedSet, ...predictedSet]).size;

    const p = predictedSet.size > 0 ? intersection / predictedSet.size : 0;
    const r = expectedSet.size > 0 ? intersection / expectedSet.size : 0;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
    const jaccard = union > 0 ? intersection / union : 0;
    const exact = intersection === expectedSet.size && expectedSet.size === predictedSet.size;

    multiLabelCount += 1;
    mlPrecisionSum += p;
    mlRecallSum += r;
    mlF1Sum += f1;
    mlJaccardSum += jaccard;
    if (exact) mlExactMatches += 1;
  }

  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;

  const perCategory: PerCategoryClassificationMetric[] = ALL_CATEGORIES.map((categoryId) => {
    const s = counts.get(categoryId)!;
    totalTp += s.tp;
    totalFp += s.fp;
    totalFn += s.fn;

    const precision = s.predicted > 0 ? round4(s.tp / s.predicted) : null;
    const recall = s.support > 0 ? round4(s.tp / s.support) : null;
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? round4((2 * precision * recall) / (precision + recall))
        : s.support > 0 || s.predicted > 0
        ? 0
        : null;

    return {
      categoryId,
      categoryLabel: CATEGORY_LABELS[categoryId],
      support: s.support,
      predictedCount: s.predicted,
      truePositives: s.tp,
      falsePositives: s.fp,
      falseNegatives: s.fn,
      precision,
      recall,
      f1,
      lowSupportWarning: s.support > 0 && s.support < 5,
    };
  });

  const supportedCats = perCategory.filter((c) => c.support > 0 && c.f1 !== null);
  const macroF1 =
    supportedCats.length > 0
      ? round4(supportedCats.reduce((sum, c) => sum + (c.f1 ?? 0), 0) / supportedCats.length)
      : null;

  const microDenom = 2 * totalTp + totalFp + totalFn;
  const microF1 = microDenom > 0 ? round4((2 * totalTp) / microDenom) : null;

  return {
    evaluatedModel: 'M3',
    totalEvaluatedRecords: totalEvaluated,
    unambiguousPrimarySupport: unambiguousSupport,
    primaryCategoryAccuracy:
      unambiguousSupport > 0 ? round4(unambiguousCorrect / unambiguousSupport) : null,
    primaryCategoryAnySupportedAccuracy:
      totalEvaluated > 0 ? round4(anySupportedCorrect / totalEvaluated) : null,
    macroF1,
    microF1,
    multiLabel: {
      recordCount: multiLabelCount,
      meanPrecision: multiLabelCount > 0 ? round4(mlPrecisionSum / multiLabelCount) : null,
      meanRecall: multiLabelCount > 0 ? round4(mlRecallSum / multiLabelCount) : null,
      meanF1: multiLabelCount > 0 ? round4(mlF1Sum / multiLabelCount) : null,
      meanJaccard: multiLabelCount > 0 ? round4(mlJaccardSum / multiLabelCount) : null,
      exactMatchRate: multiLabelCount > 0 ? round4(mlExactMatches / multiLabelCount) : null,
    },
    perCategory,
    confusionMatrix: {
      categories: ALL_CATEGORIES,
      matrix: confusion,
      note: 'Rows represent ground-truth primary category (supportedCategories[0]); columns represent M3 predicted primaryCategory.',
    },
  };
}
