import type {
  EvaluationRecord,
  RobustnessEvaluation,
} from '../../shared/evaluationSchemas.ts';
import {
  BINARY_RELEVANCE_THRESHOLD_GRADE,
  type ModelCandidatePrediction,
} from './types.ts';
import { isBinaryRelevant, isNumericGrade } from './rankingMetrics.ts';

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round4(sorted[mid]);
  return round4((sorted[mid - 1] + sorted[mid]) / 2);
}

function summarizeSliceByModel(params: {
  modelKey: 'M1' | 'M2' | 'M3';
  sliceRecordIds: ReadonlySet<string>;
  predictions: readonly ModelCandidatePrediction[];
  isNegativeSlice: boolean;
}) {
  const { modelKey, sliceRecordIds, predictions, isNegativeSlice } = params;
  const subset = predictions.filter((p) => sliceRecordIds.has(p.recordId));
  const recordCount = subset.length;
  const scored = subset.filter((p) => !p.abstained && !p.failed && p.score !== null);
  const abstainedCount = subset.filter((p) => p.abstained || p.failed).length;
  const scores = scored.map((p) => p.score as number);
  const ranks = scored.map((p) => p.rank as number).filter((r) => typeof r === 'number');

  const inTop5 = subset.filter((p) => p.rank !== null && p.rank <= 5).length;
  const inTop10 = subset.filter((p) => p.rank !== null && p.rank <= 10).length;
  const inHighBand = subset.filter((p) => p.predictedBand === 'high').length;

  return {
    modelKey,
    recordCount,
    scoredCount: scored.length,
    abstainedCount,
    meanScore: scores.length > 0 ? round4(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    medianScore: median(scores),
    meanRankWithinScenario:
      ranks.length > 0 ? round4(ranks.reduce((a, b) => a + b, 0) / ranks.length) : null,
    top5Rate: recordCount > 0 ? round4(inTop5 / recordCount) : null,
    top10Rate: recordCount > 0 ? round4(inTop10 / recordCount) : null,
    falsePositiveTop5Rate: isNegativeSlice && recordCount > 0 ? round4(inTop5 / recordCount) : null,
    falsePositiveTop10Rate:
      isNegativeSlice && recordCount > 0 ? round4(inTop10 / recordCount) : null,
    highBandRate: recordCount > 0 ? round4(inHighBand / recordCount) : null,
  };
}

export function evaluateRobustnessAndAbstention(params: {
  records: readonly EvaluationRecord[];
  predictionsByModel: Record<'M1' | 'M2' | 'M3', readonly ModelCandidatePrediction[]>;
}): RobustnessEvaluation {
  const { records, predictionsByModel } = params;
  const recordById = new Map(records.map((r) => [r.recordId, r]));

  const hardNegativeIds = new Set(
    records.filter((r) => r.sliceTags.includes('hard_negative')).map((r) => r.recordId)
  );
  const paraphraseIds = new Set(
    records.filter((r) => r.sliceTags.includes('semantic_paraphrase')).map((r) => r.recordId)
  );
  const conflictingRecords = records.filter((r) =>
    r.sliceTags.includes('conflicting_evidence') || r.fieldConflicts.length > 0
  );

  const m3Preds = predictionsByModel.M3;
  const m3ById = new Map(m3Preds.map((p) => [p.recordId, p]));

  // Conflicting evidence evaluation on M3
  let flaggedForManualReviewCount = 0;
  let conflictWarningEmittedCount = 0;
  const conflictConfidenceValues: number[] = [];

  for (const rec of conflictingRecords) {
    const pred = m3ById.get(rec.recordId);
    if (!pred) continue;
    if (pred.manualReviewRecommended) flaggedForManualReviewCount += 1;
    if ((pred.analysis?.conflictWarnings.length ?? 0) > 0) {
      conflictWarningEmittedCount += 1;
    }
    if (typeof pred.evidenceConfidenceIndex === 'number') {
      conflictConfidenceValues.push(pred.evidenceConfidenceIndex);
    }
  }

  // Abstention & missing evidence evaluation on M3
  let actualInsufficientContextCount = 0;
  let correctAbstentionsOnInsufficient = 0;
  let missedAbstentionsOnInsufficient = 0;
  let incorrectAbstentionsOnAssessableRelevant = 0;
  let unsupportedConfidentClassifications = 0;

  let scoredPopulationCount = 0;
  let unrankedPopulationCount = 0;
  let failedAnalysisCount = 0;

  const bandBuckets: Record<
    'high' | 'moderate' | 'limited',
    {
      recordCount: number;
      evaluableCount: number;
      relevantCount: number;
      scores: number[];
      highBandPredictions: number;
      highBandTruePositives: number;
    }
  > = {
    high: {
      recordCount: 0,
      evaluableCount: 0,
      relevantCount: 0,
      scores: [],
      highBandPredictions: 0,
      highBandTruePositives: 0,
    },
    moderate: {
      recordCount: 0,
      evaluableCount: 0,
      relevantCount: 0,
      scores: [],
      highBandPredictions: 0,
      highBandTruePositives: 0,
    },
    limited: {
      recordCount: 0,
      evaluableCount: 0,
      relevantCount: 0,
      scores: [],
      highBandPredictions: 0,
      highBandTruePositives: 0,
    },
  };

  for (const pred of m3Preds) {
    const rec = recordById.get(pred.recordId);
    if (!rec) continue;

    if (pred.failed) {
      failedAnalysisCount += 1;
      unrankedPopulationCount += 1;
    } else if (pred.abstained) {
      unrankedPopulationCount += 1;
    } else {
      scoredPopulationCount += 1;
    }

    const isExpectedAbstain =
      rec.expectedMissingInfoBehaviour === 'abstain_insufficient_context' ||
      rec.sliceTags.includes('insufficient_context');

    if (isExpectedAbstain) {
      actualInsufficientContextCount += 1;
      if (pred.abstained) {
        correctAbstentionsOnInsufficient += 1;
      } else {
        missedAbstentionsOnInsufficient += 1;
        if (
          pred.predictedCategory &&
          pred.predictedCategory !== 'insufficient_professional_context' &&
          !pred.predictedCategory.startsWith('unrelated_') &&
          !pred.manualReviewRecommended
        ) {
          unsupportedConfidentClassifications += 1;
        }
      }
    } else if (isBinaryRelevant(rec.expectedRelevanceGrade) && pred.abstained) {
      incorrectAbstentionsOnAssessableRelevant += 1;
    }

    const band = pred.evidenceConfidenceBand ?? 'limited';
    const bucket = bandBuckets[band];
    bucket.recordCount += 1;
    if (isNumericGrade(rec.expectedRelevanceGrade)) {
      bucket.evaluableCount += 1;
      if (rec.expectedRelevanceGrade >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
        bucket.relevantCount += 1;
      }
      if (pred.predictedBand === 'high') {
        bucket.highBandPredictions += 1;
        if (rec.expectedRelevanceGrade >= BINARY_RELEVANCE_THRESHOLD_GRADE) {
          bucket.highBandTruePositives += 1;
        }
      }
    }
    if (typeof pred.score === 'number') {
      bucket.scores.push(pred.score);
    }
  }

  const totalM3 = Math.max(1, m3Preds.length);

  return {
    hardNegatives: {
      recordCount: hardNegativeIds.size,
      description:
        'Professionals using overlapping education/K12/EdTech/procurement keywords (or commenting enthusiastically on K12 posts) whose occupational role is outside the target school-ecosystem scope (e.g., higher-ed, corporate L&D, retail software, hospital procurement, school-district catering/facility vendor). Lower top-5/top-10 false-positive rates and lower mean scores indicate stronger precision.',
      byModel: (['M1', 'M2', 'M3'] as const).map((modelKey) =>
        summarizeSliceByModel({
          modelKey,
          sliceRecordIds: hardNegativeIds,
          predictions: predictionsByModel[modelKey],
          isNegativeSlice: true,
        })
      ),
    },
    semanticParaphrases: {
      recordCount: paraphraseIds.size,
      description:
        'Relevant school leaders, MAT/trust executives, bursars, curriculum leads, and education partnerships professionals described with indirect or UK/international phrasing that avoids literal search-phrase keywords. Higher top-5/top-10 capture rates and lower (better) mean ranks indicate stronger semantic recall.',
      byModel: (['M1', 'M2', 'M3'] as const).map((modelKey) =>
        summarizeSliceByModel({
          modelKey,
          sliceRecordIds: paraphraseIds,
          predictions: predictionsByModel[modelKey],
          isNegativeSlice: false,
        })
      ),
    },
    conflictingEvidence: {
      recordCount: conflictingRecords.length,
      flaggedForManualReviewCount,
      conflictWarningEmittedCount,
      meanEvidenceConfidenceIndex:
        conflictConfidenceValues.length > 0
          ? round4(
              conflictConfidenceValues.reduce((a, b) => a + b, 0) /
                conflictConfidenceValues.length
            )
          : null,
    },
    abstentionAndMissingEvidence: {
      actualInsufficientContextCount,
      correctAbstentionsOnInsufficient,
      missedAbstentionsOnInsufficient,
      incorrectAbstentionsOnAssessableRelevant,
      unsupportedConfidentClassifications,
      scoredPopulationCount,
      unrankedPopulationCount,
      failedAnalysisCount,
      scoredPopulationCoverage: round4(scoredPopulationCount / totalM3),
      unrankedPopulationCoverage: round4(unrankedPopulationCount / totalM3),
      byConfidenceBand: (['high', 'moderate', 'limited'] as const).map((band) => {
        const b = bandBuckets[band];
        return {
          band,
          recordCount: b.recordCount,
          evaluableCount: b.evaluableCount,
          relevantCount: b.relevantCount,
          meanRelevanceScore:
            b.scores.length > 0
              ? round4(b.scores.reduce((sum, v) => sum + v, 0) / b.scores.length)
              : null,
          highRelevancePrecision:
            b.highBandPredictions > 0
              ? round4(b.highBandTruePositives / b.highBandPredictions)
              : null,
        };
      }),
      note: 'Separately tracks abstention discipline on sparse/insufficient-context profiles vs. accidental abstention on assessable relevant profiles, alongside precision stratified by evidence-confidence band.',
    },
  };
}
