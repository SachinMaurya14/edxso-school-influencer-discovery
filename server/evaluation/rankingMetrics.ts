import type {
  BootstrapInterval,
  EvaluationGrade,
  EvaluationRecord,
  EvaluationScenario,
  ModelEvaluationSummary,
  ScenarioModelMetrics,
} from '../../shared/evaluationSchemas.ts';
import {
  BINARY_RELEVANCE_THRESHOLD_GRADE,
  type ModelCandidatePrediction,
} from './types.ts';

export function isNumericGrade(grade: EvaluationGrade): grade is 0 | 1 | 2 | 3 {
  return typeof grade === 'number';
}

export function isBinaryRelevant(grade: EvaluationGrade): boolean {
  return typeof grade === 'number' && grade >= BINARY_RELEVANCE_THRESHOLD_GRADE;
}

function roundMetric(val: number): number {
  return Number(val.toFixed(4));
}

/**
 * Computes mathematically verified Precision@K on an ordered list of evaluable items
 * (excluding `uncertain` labels from ranking denominators).
 * Returns `null` when evaluableCount < k so small scenarios never distort P@K.
 */
export function computePrecisionAtK(
  orderedGrades: readonly (0 | 1 | 2 | 3)[],
  k: number
): number | null {
  if (orderedGrades.length < k) return null;
  let relevantInTopK = 0;
  for (let i = 0; i < k; i += 1) {
    if (orderedGrades[i] >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
      relevantInTopK += 1;
    }
  }
  return roundMetric(relevantInTopK / k);
}

/**
 * Computes Recall@K on an ordered list of evaluable items.
 * Returns `null` when evaluableCount < k or totalRelevant === 0.
 */
export function computeRecallAtK(
  orderedGrades: readonly (0 | 1 | 2 | 3)[],
  k: number
): number | null {
  if (orderedGrades.length < k) return null;
  const totalRelevant = orderedGrades.filter((g) => g >= BINARY_RELEVANCE_THRESHOLD_GRADE).length;
  if (totalRelevant === 0) return null;
  let relevantInTopK = 0;
  for (let i = 0; i < k; i += 1) {
    if (orderedGrades[i] >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
      relevantInTopK += 1;
    }
  }
  return roundMetric(relevantInTopK / totalRelevant);
}

export function computeF1AtK(precision: number | null, recall: number | null): number | null {
  if (precision === null || recall === null) return null;
  if (precision + recall === 0) return 0;
  return roundMetric((2 * precision * recall) / (precision + recall));
}

/**
 * Computes standard graded NDCG@K using exponential gain (2^rel - 1) / log2(rank + 1).
 * Returns `null` when evaluableCount < k or IDCG@K === 0.
 */
export function computeNdcgAtK(
  orderedGrades: readonly (0 | 1 | 2 | 3)[],
  k: number
): number | null {
  if (orderedGrades.length < k) return null;

  let dcg = 0;
  for (let i = 0; i < k; i += 1) {
    const rel = orderedGrades[i];
    dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }

  const idealGrades = [...orderedGrades].sort((a, b) => b - a);
  let idcg = 0;
  for (let i = 0; i < k; i += 1) {
    const rel = idealGrades[i];
    idcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }

  if (idcg === 0) return null;
  return roundMetric(dcg / idcg);
}

/**
 * Computes Average Precision (AP) over all evaluable items using binary threshold grade >= 2.
 */
export function computeAveragePrecision(
  orderedGrades: readonly (0 | 1 | 2 | 3)[]
): number | null {
  const totalRelevant = orderedGrades.filter((g) => g >= BINARY_RELEVANCE_THRESHOLD_GRADE).length;
  if (totalRelevant === 0) return null;

  let hits = 0;
  let sumPrecision = 0;
  for (let i = 0; i < orderedGrades.length; i += 1) {
    if (orderedGrades[i] >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
      hits += 1;
      sumPrecision += hits / (i + 1);
    }
  }
  return roundMetric(sumPrecision / totalRelevant);
}

/**
 * Computes Reciprocal Rank (RR) of the first relevant item (grade >= 2).
 */
export function computeReciprocalRank(
  orderedGrades: readonly (0 | 1 | 2 | 3)[]
): number | null {
  const totalRelevant = orderedGrades.filter((g) => g >= BINARY_RELEVANCE_THRESHOLD_GRADE).length;
  if (totalRelevant === 0) return null;

  for (let i = 0; i < orderedGrades.length; i += 1) {
    if (orderedGrades[i] >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
      return roundMetric(1 / (i + 1));
    }
  }
  return 0;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible scenario-level bootstrap CIs.
 */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeBootstrapInterval(
  values: readonly (number | null)[],
  seed = 20260909,
  resamples = 2000
): BootstrapInterval {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) {
    return {
      mean: null,
      ci95Low: null,
      ci95High: null,
      resamples: 0,
      seed,
      note: 'No valid scenario values available for bootstrap resampling.',
    };
  }

  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  if (valid.length === 1) {
    return {
      mean: roundMetric(mean),
      ci95Low: roundMetric(mean),
      ci95High: roundMetric(mean),
      resamples: 0,
      seed,
      note: 'Single scenario available; confidence interval requires multiple scenarios.',
    };
  }

  const rng = createSeededRng(seed);
  const sampleMeans: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let sum = 0;
    for (let i = 0; i < valid.length; i += 1) {
      const idx = Math.floor(rng() * valid.length);
      sum += valid[idx];
    }
    sampleMeans.push(sum / valid.length);
  }

  sampleMeans.sort((a, b) => a - b);
  const lowIdx = Math.floor(0.025 * (resamples - 1));
  const highIdx = Math.ceil(0.975 * (resamples - 1));

  return {
    mean: roundMetric(mean),
    ci95Low: roundMetric(sampleMeans[lowIdx]),
    ci95High: roundMetric(sampleMeans[highIdx]),
    resamples,
    seed,
    note: `Deterministic percentile bootstrap (${resamples} resamples, seed=${seed}) across ${valid.length} scenarios. Small scenario count yields wide intervals; treat comparative conclusions as provisional.`,
  };
}

function meanOfNonNull(values: readonly (number | null)[]): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  return roundMetric(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

/**
 * Evaluates a single model's ranked predictions for one scenario.
 *
 * Consistent Abstention Policy:
 * - Predictions are already ordered deterministically with scored candidates first and
 *   abstained/failed candidates appended deterministically after scored candidates.
 * - `uncertain` ground-truth records are excluded from ranking metric denominators (reported separately).
 * - If an assessable ground-truth record (grade 0–3) was abstained by the model, it remains
 *   at its post-scored position so inappropriate abstention on relevant profiles properly
 *   penalizes Recall@K, NDCG@K, AP, and MRR rather than inflating metrics by hiding misses.
 */
export function computeScenarioRankingMetrics(params: {
  scenario: EvaluationScenario;
  records: readonly EvaluationRecord[];
  predictions: readonly ModelCandidatePrediction[];
  runtimeMs: number;
}): ScenarioModelMetrics {
  const { scenario, records, predictions, runtimeMs } = params;
  const recordById = new Map(records.map((r) => [r.recordId, r]));

  const ordered = [...predictions].sort(
    (a, b) => a.fullPopulationPosition - b.fullPopulationPosition
  );

  const orderedEvaluableGrades: (0 | 1 | 2 | 3)[] = [];
  let uncertainCount = 0;
  let scoredCount = 0;
  let abstainedCount = 0;
  let failedCount = 0;

  for (const pred of ordered) {
    if (pred.failed) failedCount += 1;
    else if (pred.abstained) abstainedCount += 1;
    else scoredCount += 1;

    const rec = recordById.get(pred.recordId);
    if (!rec) continue;
    if (isNumericGrade(rec.expectedRelevanceGrade)) {
      orderedEvaluableGrades.push(rec.expectedRelevanceGrade);
    } else {
      uncertainCount += 1;
    }
  }

  const candidateCount = ordered.length;
  const evaluableCount = orderedEvaluableGrades.length;
  const relevantCount = orderedEvaluableGrades.filter(
    (g) => g >= BINARY_RELEVANCE_THRESHOLD_GRADE
  ).length;
  const rankingCoverage = candidateCount > 0 ? roundMetric(scoredCount / candidateCount) : 0;

  const p5 = computePrecisionAtK(orderedEvaluableGrades, 5);
  const p10 = computePrecisionAtK(orderedEvaluableGrades, 10);
  const p20 = computePrecisionAtK(orderedEvaluableGrades, 20);
  const r5 = computeRecallAtK(orderedEvaluableGrades, 5);
  const r10 = computeRecallAtK(orderedEvaluableGrades, 10);
  const r20 = computeRecallAtK(orderedEvaluableGrades, 20);

  return {
    scenarioId: scenario.scenarioId,
    scenarioTitle: scenario.title,
    searchPhrase: scenario.searchPhrase,
    candidateCount,
    evaluableCount,
    uncertainCount,
    relevantCount,
    scoredCount,
    abstainedCount,
    failedCount,
    rankingCoverage,
    precisionAt5: p5,
    precisionAt10: p10,
    precisionAt20: p20,
    recallAt5: r5,
    recallAt10: r10,
    recallAt20: r20,
    f1At5: computeF1AtK(p5, r5),
    f1At10: computeF1AtK(p10, r10),
    f1At20: computeF1AtK(p20, r20),
    ndcgAt5: computeNdcgAtK(orderedEvaluableGrades, 5),
    ndcgAt10: computeNdcgAtK(orderedEvaluableGrades, 10),
    ndcgAt20: computeNdcgAtK(orderedEvaluableGrades, 20),
    averagePrecision: computeAveragePrecision(orderedEvaluableGrades),
    reciprocalRank: computeReciprocalRank(orderedEvaluableGrades),
    runtimeMs: Number(runtimeMs.toFixed(2)),
  };
}

export function aggregateModelEvaluationSummary(params: {
  modelKey: 'M1' | 'M2' | 'M3';
  modelName: string;
  algorithmVersion: string;
  description: string;
  usesTransformerInference: boolean;
  perScenario: readonly ScenarioModelMetrics[];
}): ModelEvaluationSummary {
  const {
    modelKey,
    modelName,
    algorithmVersion,
    description,
    usesTransformerInference,
    perScenario,
  } = params;

  const totalCandidates = perScenario.reduce((s, x) => s + x.candidateCount, 0);
  const evaluableCandidates = perScenario.reduce((s, x) => s + x.evaluableCount, 0);
  const uncertainCandidates = perScenario.reduce((s, x) => s + x.uncertainCount, 0);
  const scoredCount = perScenario.reduce((s, x) => s + x.scoredCount, 0);
  const abstainedCount = perScenario.reduce((s, x) => s + x.abstainedCount, 0);
  const failedCount = perScenario.reduce((s, x) => s + x.failedCount, 0);
  const totalRuntimeMs = Number(perScenario.reduce((s, x) => s + x.runtimeMs, 0).toFixed(2));
  const meanMsPerRecord =
    totalCandidates > 0 ? Number((totalRuntimeMs / totalCandidates).toFixed(3)) : 0;

  return {
    modelKey,
    modelName,
    algorithmVersion,
    description,
    usesTransformerInference,
    totalCandidates,
    evaluableCandidates,
    uncertainCandidates,
    scoredCount,
    abstainedCount,
    failedCount,
    rankingCoverage: totalCandidates > 0 ? roundMetric(scoredCount / totalCandidates) : 0,
    macroMetrics: {
      precisionAt5: meanOfNonNull(perScenario.map((s) => s.precisionAt5)),
      precisionAt10: meanOfNonNull(perScenario.map((s) => s.precisionAt10)),
      precisionAt20: meanOfNonNull(perScenario.map((s) => s.precisionAt20)),
      recallAt5: meanOfNonNull(perScenario.map((s) => s.recallAt5)),
      recallAt10: meanOfNonNull(perScenario.map((s) => s.recallAt10)),
      recallAt20: meanOfNonNull(perScenario.map((s) => s.recallAt20)),
      f1At5: meanOfNonNull(perScenario.map((s) => s.f1At5)),
      f1At10: meanOfNonNull(perScenario.map((s) => s.f1At10)),
      f1At20: meanOfNonNull(perScenario.map((s) => s.f1At20)),
      ndcgAt5: meanOfNonNull(perScenario.map((s) => s.ndcgAt5)),
      ndcgAt10: meanOfNonNull(perScenario.map((s) => s.ndcgAt10)),
      ndcgAt20: meanOfNonNull(perScenario.map((s) => s.ndcgAt20)),
      map: meanOfNonNull(perScenario.map((s) => s.averagePrecision)),
      mrr: meanOfNonNull(perScenario.map((s) => s.reciprocalRank)),
    },
    bootstrapIntervals: {
      ndcgAt10: computeBootstrapInterval(
        perScenario.map((s) => s.ndcgAt10),
        20260901
      ),
      map: computeBootstrapInterval(
        perScenario.map((s) => s.averagePrecision),
        20260902
      ),
      precisionAt10: computeBootstrapInterval(
        perScenario.map((s) => s.precisionAt10),
        20260903
      ),
    },
    totalRuntimeMs,
    meanMsPerRecord,
    perScenario: [...perScenario],
  };
}
