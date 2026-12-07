import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  CompleteEvaluationReportSchema,
  EVALUATION_REPORT_SCHEMA_VERSION,
  type CompleteEvaluationReport,
  type EvaluationRecord,
  type ScenarioModelMetrics,
} from '../../shared/evaluationSchemas.ts';
import { AiModelRegistry } from '../ai/modelRegistry.ts';
import type { EmbeddingProvider } from '../ai/types.ts';
import { serializeCsvTable } from '../exports/csvSerializer.ts';
import {
  buildBenchmarkDatasetSummary,
  getRecordsForScenario,
  loadEvaluationCorpus,
  runLeakageAndIntegrityChecks,
} from './benchmarkLoader.ts';
import { evaluateClassificationPerformance } from './classificationMetrics.ts';
import { evaluatePureEmbeddingBaselineForScenario } from './embeddingBaseline.ts';
import {
  evaluateEvidenceIntegrity,
  evaluateExtractionAndIdentity,
} from './evidenceMetrics.ts';
import {
  evaluateProductionHybridForScenario,
  type EvaluationConvertedProfile,
} from './hybridEvaluator.ts';
import { evaluateKeywordBaselineForScenario } from './keywordBaseline.ts';
import {
  aggregateModelEvaluationSummary,
  computeScenarioRankingMetrics,
} from './rankingMetrics.ts';
import { evaluateRobustnessAndAbstention } from './robustnessMetrics.ts';
import {
  BINARY_RELEVANCE_THRESHOLD_GRADE,
  EVALUATION_DATA_DIR,
  EVALUATION_REPORTS_DIR,
  buildFrozenModelConfiguration,
  type ModelCandidatePrediction,
} from './types.ts';

export const EVALUATION_ARTIFACT_SPECS = [
  {
    name: 'evaluation-results.json',
    format: 'json' as const,
    description: 'Complete structured Phase 09 evaluation report including frozen config, metrics, slices, and integrity checks.',
  },
  {
    name: 'model-comparison.csv',
    format: 'csv' as const,
    description: 'Macro ranking metrics (P@K, R@K, F1@K, NDCG@K, MAP, MRR, CIs, runtime) comparing M1, M2, and M3.',
  },
  {
    name: 'per-scenario-metrics.csv',
    format: 'csv' as const,
    description: 'Per-scenario ranking metrics for all 8 discovery scenarios across M1, M2, and M3.',
  },
  {
    name: 'classification-results.csv',
    format: 'csv' as const,
    description: 'M3 per-category precision, recall, F1, support, and low-support indicators.',
  },
  {
    name: 'predictions.csv',
    format: 'csv' as const,
    description: 'Candidate-level predictions, scores, ranks, abstentions, and ground-truth labels for all models.',
  },
  {
    name: 'evidence-validation.json',
    format: 'json' as const,
    description: 'Automated grounding, excerpt verification, score reconciliation, and 12-record structured sample review.',
  },
  {
    name: 'extraction-validation.json',
    format: 'json' as const,
    description: 'Independent post-selection, comment deduplication, pairwise identity-resolution, and K12 regression results.',
  },
  {
    name: 'benchmark-manifest.json',
    format: 'json' as const,
    description: 'Frozen production configuration fingerprint, dataset SHA-256 hash, partition summary, and leakage report.',
  },
] as const;

export const ALLOWED_EVALUATION_ARTIFACTS = new Set<string>(
  EVALUATION_ARTIFACT_SPECS.map((a) => a.name)
);

export interface RunEvaluationOptions {
  partition?: 'heldout' | 'development';
  modelRegistry?: AiModelRegistry;
  providerOverride?: EmbeddingProvider;
  dataDir?: string;
  reportsDir?: string;
  writeArtifacts?: boolean;
}

export async function runCompleteEvaluation(
  options: RunEvaluationOptions = {}
): Promise<CompleteEvaluationReport> {
  const startPerf = performance.now();
  const partition = options.partition ?? 'heldout';
  const dataDir = options.dataDir ?? EVALUATION_DATA_DIR;
  const reportsDir = options.reportsDir ?? EVALUATION_REPORTS_DIR;
  const writeArtifacts = options.writeArtifacts ?? true;

  const registry = options.modelRegistry ?? new AiModelRegistry();
  const provider = options.providerOverride ?? registry.getPrimaryProvider();

  // 1. Freeze and deterministically fingerprint production configuration BEFORE evaluation
  const frozenProductionConfig = buildFrozenModelConfiguration();

  // 2. Load frozen corpus and execute deterministic leakage & near-duplicate checks
  const corpus = loadEvaluationCorpus(dataDir);
  const leakageCheck = runLeakageAndIntegrityChecks(corpus);
  const benchmarkSummary = buildBenchmarkDatasetSummary(corpus, leakageCheck);

  const activeRecords: EvaluationRecord[] =
    partition === 'heldout' ? corpus.heldoutRecords : corpus.developmentRecords;

  // 3. Initialize actual Transformer model and run real inference smoke test
  await provider.initialize();
  const smokeTest = await registry.runSmokeTest();
  const modelRuntime = registry.getModelInfo();

  // Public synthetic benchmark embedding cache ONLY (never stores user/session personal data)
  const benchmarkEmbeddingCache = new Map<string, Float32Array>();

  const m1PerScenario: ScenarioModelMetrics[] = [];
  const m2PerScenario: ScenarioModelMetrics[] = [];
  const m3PerScenario: ScenarioModelMetrics[] = [];

  const allPredictions: Record<'M1' | 'M2' | 'M3', ModelCandidatePrediction[]> = {
    M1: [],
    M2: [],
    M3: [],
  };
  const allConvertedByRecordId = new Map<string, EvaluationConvertedProfile>();

  // 4. Execute M1, M2, M3 fairly across every scenario in the evaluated partition
  for (const scenario of corpus.scenarios) {
    const scenarioRecords = getRecordsForScenario(activeRecords, scenario);

    const m1 = evaluateKeywordBaselineForScenario({
      scenario,
      records: scenarioRecords,
    });
    allPredictions.M1.push(...m1.predictions);
    m1PerScenario.push(
      computeScenarioRankingMetrics({
        scenario,
        records: scenarioRecords,
        predictions: m1.predictions,
        runtimeMs: m1.runtimeMs,
      })
    );

    const m2 = await evaluatePureEmbeddingBaselineForScenario({
      scenario,
      records: scenarioRecords,
      provider,
      benchmarkEmbeddingCache,
    });
    allPredictions.M2.push(...m2.predictions);
    m2PerScenario.push(
      computeScenarioRankingMetrics({
        scenario,
        records: scenarioRecords,
        predictions: m2.predictions,
        runtimeMs: m2.runtimeMs,
      })
    );

    const m3 = await evaluateProductionHybridForScenario({
      scenario,
      records: scenarioRecords,
      provider,
      benchmarkEmbeddingCache,
    });
    allPredictions.M3.push(...m3.predictions);
    for (const [recId, conv] of m3.convertedByRecordId.entries()) {
      allConvertedByRecordId.set(recId, conv);
    }
    m3PerScenario.push(
      computeScenarioRankingMetrics({
        scenario,
        records: scenarioRecords,
        predictions: m3.predictions,
        runtimeMs: m3.runtimeMs,
      })
    );
  }

  const m1Summary = aggregateModelEvaluationSummary({
    modelKey: 'M1',
    modelName: 'Lexical / BM25 Baseline',
    algorithmVersion: 'bm25-lexical-v1.0.0',
    description:
      'Okapi BM25 lexical scoring over occupational fields (78%) and comment text (22%) against scenario query, neutral target description, and school-ecosystem vocabulary, with identical missing-context abstention gate.',
    usesTransformerInference: false,
    perScenario: m1PerScenario,
  });

  const m2Summary = aggregateModelEvaluationSummary({
    modelKey: 'M2',
    modelName: 'Pure Transformer Semantic Baseline',
    algorithmVersion: `${provider.modelId}@${provider.modelRevision.slice(0, 8)}-cosine-only`,
    description:
      'Direct cosine similarity using the frozen Transformer embedding model (all-MiniLM-L6-v2, q8) against scenario search phrase and target description without contrastive negative margins or 5-dimension hybrid scoring.',
    usesTransformerInference: true,
    perScenario: m2PerScenario,
  });

  const m3Summary = aggregateModelEvaluationSummary({
    modelKey: 'M3',
    modelName: 'EDXSO Production Hybrid Semantic Engine',
    algorithmVersion: `${frozenProductionConfig.rankingConfigVersion} + ${frozenProductionConfig.prototypeLibraryVersion}`,
    description:
      'Actual frozen production EDXSO pipeline: Transformer embeddings + contrastive positive/negative prototype classification + 5-dimension weighted scoring + non-target gating + evidence-confidence tie-breaking.',
    usesTransformerInference: true,
    perScenario: m3PerScenario,
  });

  // 5. Evaluate M3 classification, robustness/abstention, evidence integrity, and extraction/identity
  const classificationEvaluation = evaluateClassificationPerformance({
    records: activeRecords,
    m3Predictions: allPredictions.M3,
  });

  const robustnessEvaluation = evaluateRobustnessAndAbstention({
    records: activeRecords,
    predictionsByModel: allPredictions,
  });

  const evidenceIntegrity = evaluateEvidenceIntegrity({
    records: activeRecords,
    m3Predictions: allPredictions.M3,
    convertedByRecordId: allConvertedByRecordId,
  });

  const extractionAndIdentity = await evaluateExtractionAndIdentity({
    provider,
  });

  const warnings: string[] = [];
  if (!leakageCheck.passed) {
    warnings.push(
      'Leakage or near-duplicate check flagged potential overlap; inspect benchmarkSummary.leakageCheck.details.'
    );
  }
  if (!smokeTest.passed) {
    warnings.push('Transformer runtime smoke test reported a failure.');
  }
  if (provider.isFallback) {
    warnings.push(
      'Evaluation ran on a fallback provider rather than the primary Transformer ONNX runtime.'
    );
  }
  if (
    classificationEvaluation.perCategory.some((c) => c.lowSupportWarning)
  ) {
    warnings.push(
      'One or more professional taxonomy categories have fewer than 5 held-out support records; interpret per-category F1 cautiously.'
    );
  }
  if (!extractionAndIdentity.k12BaselineRegression.matchesExpectedBaseline) {
    warnings.push('K12 B2B Sales baseline regression deviated from Phase 04–08 expected counts.');
  }

  const executedAt = new Date().toISOString();
  const evaluationRunId = `eval-${crypto.randomBytes(6).toString('hex')}`;
  const totalDurationMs = Number(Math.max(0, performance.now() - startPerf).toFixed(2));

  const report: CompleteEvaluationReport = CompleteEvaluationReportSchema.parse({
    schemaVersion: EVALUATION_REPORT_SCHEMA_VERSION,
    evaluationRunId,
    executedAt,
    partitionEvaluated: partition,
    binaryRelevanceThresholdGrade: BINARY_RELEVANCE_THRESHOLD_GRADE,
    abstentionRankingPolicy:
      'Consistent across M1, M2, and M3: profiles failing the substantive occupational-context gate abstain (rank=null, score=null) and are placed deterministically after scored candidates. Ground-truth uncertain records are excluded from ranking denominators and evaluated separately in the abstention audit. Inappropriate abstention on assessable relevant records penalizes Recall@K, NDCG@K, AP, and MRR.',
    cutoffHandlingPolicy:
      'Precision@K, Recall@K, F1@K, and NDCG@K are computed only when a scenario has at least K evaluable (grade 0–3) candidates; otherwise the scenario metric is null and excluded from macro averaging at cutoff K.',
    syntheticDisclaimer:
      'All evaluation personas, comments, and relevance/category labels are synthetic (SYNTHETIC_EVALUATION_RECORD, annotationSource: ai_authored_rubric_synthetic, humanValidated: false). Benchmark findings are provisional until validated by independent multi-annotator human review.',
    frozenProductionConfig,
    modelRuntime,
    smokeTest,
    benchmarkSummary,
    modelComparison: [m1Summary, m2Summary, m3Summary],
    classificationEvaluation,
    robustnessEvaluation,
    evidenceIntegrity,
    extractionAndIdentity,
    warnings,
    limitations: [
      'Ground-truth grades and category labels are AI-authored synthetic rubric labels (humanValidated: false); no independent human inter-annotator agreement study has been run yet.',
      'Benchmark covers 8 synthetic K12 discovery scenarios (130 held-out records); bootstrap 95% confidence intervals across 8 scenarios remain wide.',
      'Live LinkedIn API retrieval is unconfigured by design; extraction and identity evaluation reflects synthetic and authorised-import datasets rather than live social network feeds.',
      'Evidence-confidence index (0–100) is a deterministic heuristic quality signal rather than a statistically calibrated probability.',
    ],
    totalDurationMs,
    availableArtifacts: [...EVALUATION_ARTIFACT_SPECS],
  });

  if (writeArtifacts) {
    writeEvaluationArtifacts({
      reportsDir,
      report,
      records: activeRecords,
      allPredictions,
    });
  }

  return report;
}

function writeEvaluationArtifacts(params: {
  reportsDir: string;
  report: CompleteEvaluationReport;
  records: readonly EvaluationRecord[];
  allPredictions: Record<'M1' | 'M2' | 'M3', readonly ModelCandidatePrediction[]>;
}): void {
  const { reportsDir, report, records, allPredictions } = params;
  fs.mkdirSync(reportsDir, { recursive: true });

  // 1. evaluation-results.json
  fs.writeFileSync(
    path.join(reportsDir, 'evaluation-results.json'),
    JSON.stringify(report, null, 2) + '\n',
    'utf8'
  );

  // 2. model-comparison.csv
  const modelComparisonCsv = serializeCsvTable({
    headers: [
      'evaluation_run_id',
      'partition',
      'model_key',
      'model_name',
      'algorithm_version',
      'uses_transformer',
      'total_candidates',
      'evaluable_candidates',
      'scored_count',
      'abstained_count',
      'ranking_coverage',
      'p_at_5',
      'p_at_10',
      'p_at_20',
      'r_at_5',
      'r_at_10',
      'r_at_20',
      'f1_at_5',
      'f1_at_10',
      'f1_at_20',
      'ndcg_at_5',
      'ndcg_at_10',
      'ndcg_at_20',
      'map',
      'mrr',
      'ndcg10_ci95_low',
      'ndcg10_ci95_high',
      'map_ci95_low',
      'map_ci95_high',
      'total_runtime_ms',
      'mean_ms_per_record',
    ],
    rows: report.modelComparison.map((m) => [
      { kind: 'text', value: report.evaluationRunId },
      { kind: 'text', value: report.partitionEvaluated },
      { kind: 'text', value: m.modelKey },
      { kind: 'text', value: m.modelName },
      { kind: 'text', value: m.algorithmVersion },
      { kind: 'boolean', value: m.usesTransformerInference },
      { kind: 'number', value: m.totalCandidates },
      { kind: 'number', value: m.evaluableCandidates },
      { kind: 'number', value: m.scoredCount },
      { kind: 'number', value: m.abstainedCount },
      { kind: 'number', value: m.rankingCoverage, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.precisionAt5, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.precisionAt10, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.precisionAt20, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.recallAt5, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.recallAt10, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.recallAt20, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.f1At5, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.f1At10, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.f1At20, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.ndcgAt5, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.ndcgAt10, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.ndcgAt20, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.map, decimals: 4 },
      { kind: 'number', value: m.macroMetrics.mrr, decimals: 4 },
      { kind: 'number', value: m.bootstrapIntervals.ndcgAt10.ci95Low, decimals: 4 },
      { kind: 'number', value: m.bootstrapIntervals.ndcgAt10.ci95High, decimals: 4 },
      { kind: 'number', value: m.bootstrapIntervals.map.ci95Low, decimals: 4 },
      { kind: 'number', value: m.bootstrapIntervals.map.ci95High, decimals: 4 },
      { kind: 'number', value: m.totalRuntimeMs, decimals: 2 },
      { kind: 'number', value: m.meanMsPerRecord, decimals: 3 },
    ]),
    includeBom: true,
  });
  fs.writeFileSync(path.join(reportsDir, 'model-comparison.csv'), modelComparisonCsv, 'utf8');

  // 3. per-scenario-metrics.csv
  const perScenarioRows = report.modelComparison.flatMap((m) =>
    m.perScenario.map((s) => [
      { kind: 'text' as const, value: report.evaluationRunId },
      { kind: 'text' as const, value: m.modelKey },
      { kind: 'text' as const, value: s.scenarioId },
      { kind: 'text' as const, value: s.scenarioTitle },
      { kind: 'text' as const, value: s.searchPhrase },
      { kind: 'number' as const, value: s.candidateCount },
      { kind: 'number' as const, value: s.evaluableCount },
      { kind: 'number' as const, value: s.uncertainCount },
      { kind: 'number' as const, value: s.relevantCount },
      { kind: 'number' as const, value: s.scoredCount },
      { kind: 'number' as const, value: s.abstainedCount },
      { kind: 'number' as const, value: s.rankingCoverage, decimals: 4 },
      { kind: 'number' as const, value: s.precisionAt5, decimals: 4 },
      { kind: 'number' as const, value: s.precisionAt10, decimals: 4 },
      { kind: 'number' as const, value: s.precisionAt20, decimals: 4 },
      { kind: 'number' as const, value: s.recallAt5, decimals: 4 },
      { kind: 'number' as const, value: s.recallAt10, decimals: 4 },
      { kind: 'number' as const, value: s.recallAt20, decimals: 4 },
      { kind: 'number' as const, value: s.ndcgAt5, decimals: 4 },
      { kind: 'number' as const, value: s.ndcgAt10, decimals: 4 },
      { kind: 'number' as const, value: s.ndcgAt20, decimals: 4 },
      { kind: 'number' as const, value: s.averagePrecision, decimals: 4 },
      { kind: 'number' as const, value: s.reciprocalRank, decimals: 4 },
      { kind: 'number' as const, value: s.runtimeMs, decimals: 2 },
    ])
  );
  const perScenarioCsv = serializeCsvTable({
    headers: [
      'evaluation_run_id',
      'model_key',
      'scenario_id',
      'scenario_title',
      'search_phrase',
      'candidate_count',
      'evaluable_count',
      'uncertain_count',
      'relevant_count',
      'scored_count',
      'abstained_count',
      'ranking_coverage',
      'p_at_5',
      'p_at_10',
      'p_at_20',
      'r_at_5',
      'r_at_10',
      'r_at_20',
      'ndcg_at_5',
      'ndcg_at_10',
      'ndcg_at_20',
      'average_precision',
      'reciprocal_rank',
      'runtime_ms',
    ],
    rows: perScenarioRows,
    includeBom: true,
  });
  fs.writeFileSync(path.join(reportsDir, 'per-scenario-metrics.csv'), perScenarioCsv, 'utf8');

  // 4. classification-results.csv
  const classificationCsv = serializeCsvTable({
    headers: [
      'evaluation_run_id',
      'category_id',
      'category_label',
      'support',
      'predicted_count',
      'true_positives',
      'false_positives',
      'false_negatives',
      'precision',
      'recall',
      'f1',
      'low_support_warning',
    ],
    rows: report.classificationEvaluation.perCategory.map((c) => [
      { kind: 'text', value: report.evaluationRunId },
      { kind: 'text', value: c.categoryId },
      { kind: 'text', value: c.categoryLabel },
      { kind: 'number', value: c.support },
      { kind: 'number', value: c.predictedCount },
      { kind: 'number', value: c.truePositives },
      { kind: 'number', value: c.falsePositives },
      { kind: 'number', value: c.falseNegatives },
      { kind: 'number', value: c.precision, decimals: 4 },
      { kind: 'number', value: c.recall, decimals: 4 },
      { kind: 'number', value: c.f1, decimals: 4 },
      { kind: 'boolean', value: c.lowSupportWarning },
    ]),
    includeBom: true,
  });
  fs.writeFileSync(path.join(reportsDir, 'classification-results.csv'), classificationCsv, 'utf8');

  // 5. predictions.csv
  const recordById = new Map(records.map((r) => [r.recordId, r]));
  const predictionRows = (['M1', 'M2', 'M3'] as const).flatMap((key) =>
    allPredictions[key].map((p) => {
      const rec = recordById.get(p.recordId);
      return [
        { kind: 'text' as const, value: report.evaluationRunId },
        { kind: 'text' as const, value: p.modelKey },
        { kind: 'text' as const, value: p.scenarioId },
        { kind: 'text' as const, value: p.recordId },
        { kind: 'text' as const, value: rec ? String(rec.expectedRelevanceGrade) : '' },
        { kind: 'text' as const, value: rec ? rec.supportedCategories.join(' | ') : '' },
        { kind: 'text' as const, value: rec ? rec.sliceTags.join(' | ') : '' },
        { kind: 'number' as const, value: p.score, decimals: 4 },
        { kind: 'number' as const, value: p.rank },
        { kind: 'number' as const, value: p.fullPopulationPosition },
        { kind: 'boolean' as const, value: p.abstained },
        { kind: 'text' as const, value: p.predictedCategory ?? '' },
        { kind: 'text' as const, value: p.predictedBand ?? '' },
        { kind: 'number' as const, value: p.evidenceConfidenceIndex },
        { kind: 'boolean' as const, value: p.manualReviewRecommended },
        { kind: 'number' as const, value: p.runtimeMs, decimals: 3 },
      ];
    })
  );
  const predictionsCsv = serializeCsvTable({
    headers: [
      'evaluation_run_id',
      'model_key',
      'scenario_id',
      'record_id',
      'expected_grade',
      'expected_supported_categories',
      'slice_tags',
      'predicted_score',
      'predicted_rank',
      'full_population_position',
      'abstained',
      'predicted_category',
      'predicted_band',
      'evidence_confidence_index',
      'manual_review_recommended',
      'runtime_ms',
    ],
    rows: predictionRows,
    includeBom: true,
  });
  fs.writeFileSync(path.join(reportsDir, 'predictions.csv'), predictionsCsv, 'utf8');

  // 6. evidence-validation.json
  fs.writeFileSync(
    path.join(reportsDir, 'evidence-validation.json'),
    JSON.stringify(
      {
        evaluationRunId: report.evaluationRunId,
        executedAt: report.executedAt,
        partitionEvaluated: report.partitionEvaluated,
        evidenceIntegrity: report.evidenceIntegrity,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  // 7. extraction-validation.json
  fs.writeFileSync(
    path.join(reportsDir, 'extraction-validation.json'),
    JSON.stringify(
      {
        evaluationRunId: report.evaluationRunId,
        executedAt: report.executedAt,
        extractionAndIdentity: report.extractionAndIdentity,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  // 8. benchmark-manifest.json
  fs.writeFileSync(
    path.join(reportsDir, 'benchmark-manifest.json'),
    JSON.stringify(
      {
        evaluationRunId: report.evaluationRunId,
        executedAt: report.executedAt,
        partitionEvaluated: report.partitionEvaluated,
        frozenProductionConfig: report.frozenProductionConfig,
        benchmarkSummary: report.benchmarkSummary,
        availableArtifacts: report.availableArtifacts,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
}
