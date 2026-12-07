import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GitCompare,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CompleteEvaluationReport } from '../../../shared/evaluationSchemas';
import {
  downloadEvaluationArtifact,
  fetchEvaluationResults,
  fetchEvaluationStatus,
  triggerEvaluationRun,
  type EvaluationStatusPayload,
} from './evaluationApi';

function fmtMetric(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
  return val.toFixed(digits);
}

function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
  return `${(val * 100).toFixed(1)}%`;
}

export const EvaluationDashboard: React.FC = () => {
  const [statusData, setStatusData] = useState<EvaluationStatusPayload | null>(null);
  const [report, setReport] = useState<CompleteEvaluationReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [running, setRunning] = useState<boolean>(false);
  const [downloadingName, setDownloadingName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusPayload, resultsPayload] = await Promise.all([
        fetchEvaluationStatus(),
        fetchEvaluationResults(),
      ]);
      setStatusData(statusPayload);
      setReport(resultsPayload?.report ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evaluation dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunEvaluation = async (partition: 'heldout' | 'development' = 'heldout') => {
    setRunning(true);
    setError(null);
    try {
      const payload = await triggerEvaluationRun(partition);
      setReport(payload.report);
      const updatedStatus = await fetchEvaluationStatus();
      setStatusData(updatedStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute evaluation benchmark.');
    } finally {
      setRunning(false);
    }
  };

  const handleDownload = async (artifactName: string) => {
    setDownloadingName(artifactName);
    setError(null);
    try {
      await downloadEvaluationArtifact(artifactName);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to download ${artifactName}.`);
    } finally {
      setDownloadingName(null);
    }
  };

  const comparisonChartData = useMemo(() => {
    if (!report) return [];
    const m1 = report.modelComparison.find((m) => m.modelKey === 'M1');
    const m2 = report.modelComparison.find((m) => m.modelKey === 'M2');
    const m3 = report.modelComparison.find((m) => m.modelKey === 'M3');
    return [
      {
        metric: 'P@5',
        M1: m1?.macroMetrics.precisionAt5 ?? 0,
        M2: m2?.macroMetrics.precisionAt5 ?? 0,
        M3: m3?.macroMetrics.precisionAt5 ?? 0,
      },
      {
        metric: 'P@10',
        M1: m1?.macroMetrics.precisionAt10 ?? 0,
        M2: m2?.macroMetrics.precisionAt10 ?? 0,
        M3: m3?.macroMetrics.precisionAt10 ?? 0,
      },
      {
        metric: 'R@10',
        M1: m1?.macroMetrics.recallAt10 ?? 0,
        M2: m2?.macroMetrics.recallAt10 ?? 0,
        M3: m3?.macroMetrics.recallAt10 ?? 0,
      },
      {
        metric: 'F1@10',
        M1: m1?.macroMetrics.f1At10 ?? 0,
        M2: m2?.macroMetrics.f1At10 ?? 0,
        M3: m3?.macroMetrics.f1At10 ?? 0,
      },
      {
        metric: 'NDCG@10',
        M1: m1?.macroMetrics.ndcgAt10 ?? 0,
        M2: m2?.macroMetrics.ndcgAt10 ?? 0,
        M3: m3?.macroMetrics.ndcgAt10 ?? 0,
      },
      {
        metric: 'MAP',
        M1: m1?.macroMetrics.map ?? 0,
        M2: m2?.macroMetrics.map ?? 0,
        M3: m3?.macroMetrics.map ?? 0,
      },
      {
        metric: 'MRR',
        M1: m1?.macroMetrics.mrr ?? 0,
        M2: m2?.macroMetrics.mrr ?? 0,
        M3: m3?.macroMetrics.mrr ?? 0,
      },
    ];
  }, [report]);

  const scenarioOptions = useMemo(() => {
    if (!report) return [];
    const m3 = report.modelComparison.find((m) => m.modelKey === 'M3');
    return m3?.perScenario ?? [];
  }, [report]);

  const filteredScenarios = useMemo(() => {
    if (!report) return [];
    const m1 = report.modelComparison.find((m) => m.modelKey === 'M1');
    const m2 = report.modelComparison.find((m) => m.modelKey === 'M2');
    const m3 = report.modelComparison.find((m) => m.modelKey === 'M3');
    if (!m1 || !m2 || !m3) return [];

    return m3.perScenario
      .filter((s) => selectedScenarioId === 'all' || s.scenarioId === selectedScenarioId)
      .map((s3) => ({
        scenarioId: s3.scenarioId,
        scenarioTitle: s3.scenarioTitle,
        searchPhrase: s3.searchPhrase,
        candidateCount: s3.candidateCount,
        evaluableCount: s3.evaluableCount,
        relevantCount: s3.relevantCount,
        uncertainCount: s3.uncertainCount,
        m1: m1.perScenario.find((x) => x.scenarioId === s3.scenarioId),
        m2: m2.perScenario.find((x) => x.scenarioId === s3.scenarioId),
        m3: s3,
      }));
  }, [report, selectedScenarioId]);

  const modelInfo = report?.modelRuntime ?? statusData?.model ?? null;

  return (
    <div className="space-y-6 pb-10">
      {/* Header & Controls */}
      <header className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
            <FlaskConical className="w-4 h-4" aria-hidden="true" />
            <span>Independent AI Evaluation &amp; Benchmarking</span>
          </div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Independent Held-Out Model Evaluation
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Compares lexical BM25 (M1), pure Transformer cosine similarity (M2), and the frozen
            production EDXSO hybrid engine (M3) on a separately authored synthetic evaluation
            corpus with deterministic leakage verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || running}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleRunEvaluation('heldout')}
            disabled={running}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {running ? 'Running Held-Out Benchmark…' : 'Run Held-Out Benchmark'}
          </button>
        </div>
      </header>

      {/* Synthetic Provisional Provenance Disclosure Banner */}
      <div
        role="note"
        className="bg-amber-50/80 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-3 text-xs text-amber-950"
      >
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="font-semibold">
            Synthetic Rubric-Based Benchmark — Provisional Conclusions Only
          </p>
          <p className="text-amber-900/90 leading-relaxed">
            All 180 benchmark profiles are synthetic evaluation personas (
            <span className="font-mono">SYNTHETIC_EVALUATION_RECORD</span>) annotated with
            AI-authored rubric labels (<span className="font-mono">humanValidated: false</span>).
            Results are isolated from the K12 development fixture but do not establish real-world
            LinkedIn generalisation without independent human-expert annotation.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 text-xs text-rose-900"
        >
          {error}
        </div>
      )}

      {/* Section A: Model Runtime */}
      <section aria-labelledby="eval-section-runtime" className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <h2 id="eval-section-runtime" className="text-sm font-semibold text-slate-900">
              A. Frozen Production Model Runtime &amp; Smoke Test
            </h2>
          </div>
          {report && (
            <span className="text-xs font-mono text-slate-500">
              Config SHA-256: {report.frozenProductionConfig.configFingerprintSha256.slice(0, 16)}
            </span>
          )}
        </div>

        {modelInfo ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
              <div className="text-slate-500 uppercase tracking-wider text-[10px] font-semibold">
                Model Identifier
              </div>
              <div className="mt-1 font-mono font-semibold text-slate-900 break-all">
                {modelInfo.modelId}
              </div>
              <div className="mt-1 text-slate-600 font-mono text-[11px]">
                Rev: {modelInfo.modelRevision.slice(0, 12)}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
              <div className="text-slate-500 uppercase tracking-wider text-[10px] font-semibold">
                Runtime &amp; Quantisation
              </div>
              <div className="mt-1 font-semibold text-slate-900">
                @huggingface/transformers (ONNX)
              </div>
              <div className="mt-1 text-slate-600 tabular-nums">
                Dtype: {report?.frozenProductionConfig.onnxQuantization ?? 'q8'} · Dim:{' '}
                {modelInfo.embeddingDimension}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
              <div className="text-slate-500 uppercase tracking-wider text-[10px] font-semibold">
                Runtime Readiness
              </div>
              <div className="mt-1 font-semibold text-slate-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                <span>{modelInfo.readiness}</span>
              </div>
              <div className="mt-1 text-slate-600">
                Fallback mode: {modelInfo.isFallback ? 'Yes (Degraded)' : 'No (Primary Transformer)'}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
              <div className="text-slate-500 uppercase tracking-wider text-[10px] font-semibold">
                Inference Smoke Test
              </div>
              <div className="mt-1 font-semibold text-slate-900">
                {report?.smokeTest
                  ? report.smokeTest.passed
                    ? 'Passed (Verified)'
                    : 'Failed'
                  : 'Pending benchmark run'}
              </div>
              <div className="mt-1 text-slate-600 tabular-nums">
                {report?.smokeTest
                  ? `Repeatability Δ=${report.smokeTest.repeatabilityMaxAbsDiff.toFixed(4)} · ${report.smokeTest.pairwiseSimilarities.length} pairs verified`
                  : 'Run benchmark to execute smoke test'}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Loading model runtime metadata…</p>
        )}
      </section>

      {!report && !loading && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900">
            No held-out evaluation report is currently loaded.
          </p>
          <p className="text-xs text-slate-600 max-w-lg mx-auto">
            Click &ldquo;Run Held-Out Benchmark&rdquo; above or execute{' '}
            <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">npm run evaluate</code>{' '}
            to evaluate M1, M2, and M3 on the 130 held-out synthetic records across 8 scenarios.
          </p>
        </div>
      )}

      {report && (
        <>
          {/* Section B: Benchmark Dataset & Leakage */}
          <section
            aria-labelledby="eval-section-dataset"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <h2 id="eval-section-dataset" className="text-sm font-semibold text-slate-900">
                  B. Independent Benchmark Corpus &amp; Leakage Audit
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {report.benchmarkSummary.benchmarkVersion} · Dataset SHA-256:{' '}
                {report.benchmarkSummary.datasetFingerprintSha256.slice(0, 16)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500 text-[10px] font-semibold uppercase">Total Corpus</div>
                <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                  {report.benchmarkSummary.totalRecords}
                </div>
                <div className="text-[11px] text-slate-500">
                  {report.benchmarkSummary.scenarioCount} scenarios
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500 text-[10px] font-semibold uppercase">Development</div>
                <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                  {report.benchmarkSummary.developmentRecordCount}
                </div>
                <div className="text-[11px] text-slate-500">Isolated split</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3 bg-teal-50/40">
                <div className="text-teal-800 text-[10px] font-semibold uppercase">
                  Held-Out Evaluated
                </div>
                <div className="mt-1 text-lg font-semibold text-teal-950 tabular-nums">
                  {report.benchmarkSummary.heldoutRecordCount}
                </div>
                <div className="text-[11px] text-teal-800">
                  Partition: {report.partitionEvaluated}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500 text-[10px] font-semibold uppercase">
                  Held-Out Grades
                </div>
                <div className="mt-1 text-[11px] font-mono text-slate-800 leading-snug tabular-nums">
                  G3:{report.benchmarkSummary.heldoutGradeDistribution.grade3} · G2:
                  {report.benchmarkSummary.heldoutGradeDistribution.grade2}
                  <br />
                  G1:{report.benchmarkSummary.heldoutGradeDistribution.grade1} · G0:
                  {report.benchmarkSummary.heldoutGradeDistribution.grade0} · U:
                  {report.benchmarkSummary.heldoutGradeDistribution.uncertain}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500 text-[10px] font-semibold uppercase">
                  Human Validated
                </div>
                <div className="mt-1 text-sm font-semibold text-amber-800">
                  {report.benchmarkSummary.humanValidated ? 'Yes' : 'No (AI Rubric)'}
                </div>
                <div className="text-[11px] text-slate-500">Provisional labels</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500 text-[10px] font-semibold uppercase">
                  Leakage Audit
                </div>
                <div className="mt-1 text-sm font-semibold text-teal-800">
                  {report.benchmarkSummary.leakageCheck.passed ? 'Passed (0 Overlaps)' : 'Flagged'}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Max Jaccard: {report.benchmarkSummary.leakageCheck.maxCrossPartitionSimilarity}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
              <p className="font-medium text-slate-800">
                Separation from K12 Development Fixture:
              </p>
              <p>
                The offline K12 synthetic test dataset (21 posts, 54 profiles) is used strictly for
                end-to-end extraction regression. This benchmark uses 180 independently authored
                records with zero ID/name overlap (fixture overlaps:{' '}
                <span className="font-mono">
                  {report.benchmarkSummary.leakageCheck.fixtureIdOverlapCount}/
                  {report.benchmarkSummary.leakageCheck.fixtureNameOverlapCount}
                </span>
                ), zero verbatim prototype copies (
                <span className="font-mono">
                  {report.benchmarkSummary.leakageCheck.prototypeVerbatimCopyCount}
                </span>
                ), and zero shared <span className="font-mono">archetypeGroupId</span> across
                development and held-out partitions.
              </p>
            </div>
          </section>

          {/* Section C: Model Comparison */}
          <section
            aria-labelledby="eval-section-comparison"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <h2 id="eval-section-comparison" className="text-sm font-semibold text-slate-900">
                  C. Fair Held-Out Model Comparison (M1 vs M2 vs M3)
                </h2>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                Run {report.evaluationRunId} · Binary relevance threshold: Grade &ge;{' '}
                {report.binaryRelevanceThresholdGrade} · Total duration: {report.totalDurationMs} ms
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">Model</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">P@5</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">P@10</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">R@10</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">F1@10</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">NDCG@5</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">NDCG@10 (95% CI)</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">MAP</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">MRR</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">Coverage</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">Runtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {report.modelComparison.map((m) => (
                    <tr
                      key={m.modelKey}
                      className={m.modelKey === 'M3' ? 'bg-teal-50/35 font-medium' : ''}
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">
                          {m.modelKey} — {m.modelName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {m.algorithmVersion}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.precisionAt5)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.precisionAt10)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.recallAt10)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.f1At10)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.ndcgAt5)}</td>
                      <td className="py-2.5 px-2.5 text-right">
                        <div className="font-semibold text-slate-900">
                          {fmtMetric(m.macroMetrics.ndcgAt10)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          [{fmtMetric(m.bootstrapIntervals.ndcgAt10.ci95Low, 2)},{' '}
                          {fmtMetric(m.bootstrapIntervals.ndcgAt10.ci95High, 2)}]
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.map)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtMetric(m.macroMetrics.mrr)}</td>
                      <td className="py-2.5 px-2.5 text-right">{fmtPct(m.rankingCoverage)}</td>
                      <td className="py-2.5 px-2.5 text-right">
                        {m.totalRuntimeMs.toFixed(1)} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="h-64 w-full pt-2" role="img" aria-label="Grouped bar chart comparing macro ranking metrics for M1, M2, and M3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparisonChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? val.toFixed(3) : String(val)
                    }
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '6px',
                      borderColor: '#CBD5E1',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="M1" name="M1 Lexical BM25" fill="#94A3B8" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="M2" name="M2 Pure Transformer" fill="#0284C7" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="M3" name="M3 EDXSO Hybrid" fill="#0F766E" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Section D: Scenario-Level Evaluation */}
          <section
            aria-labelledby="eval-section-scenarios"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <h2 id="eval-section-scenarios" className="text-sm font-semibold text-slate-900">
                  D. Scenario-Level Evaluation Explorer
                </h2>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Scenario:</span>
                <select
                  value={selectedScenarioId}
                  onChange={(e) => setSelectedScenarioId(e.target.value)}
                  className="border border-slate-300 rounded-md px-2.5 py-1 text-xs bg-white text-slate-900"
                >
                  <option value="all">All 8 Scenarios</option>
                  {scenarioOptions.map((s) => (
                    <option key={s.scenarioId} value={s.scenarioId}>
                      {s.scenarioTitle} ({s.searchPhrase})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2 px-3 font-semibold">Scenario / Query</th>
                    <th className="py-2 px-2 font-semibold text-right">Eval / Rel</th>
                    <th className="py-2 px-2 font-semibold text-right">M1 NDCG@10</th>
                    <th className="py-2 px-2 font-semibold text-right">M2 NDCG@10</th>
                    <th className="py-2 px-2 font-semibold text-right">M3 NDCG@10</th>
                    <th className="py-2 px-2 font-semibold text-right">M1 MAP</th>
                    <th className="py-2 px-2 font-semibold text-right">M2 MAP</th>
                    <th className="py-2 px-2 font-semibold text-right">M3 MAP</th>
                    <th className="py-2 px-2 font-semibold text-right">M3 P@5</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredScenarios.map((row) => (
                    <tr key={row.scenarioId}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.scenarioTitle}</div>
                        <div className="text-[11px] text-slate-500">Query: &ldquo;{row.searchPhrase}&rdquo;</div>
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700">
                        {row.evaluableCount} / {row.relevantCount}
                      </td>
                      <td className="py-2.5 px-2 text-right">{fmtMetric(row.m1?.ndcgAt10)}</td>
                      <td className="py-2.5 px-2 text-right">{fmtMetric(row.m2?.ndcgAt10)}</td>
                      <td className="py-2.5 px-2 text-right font-semibold text-teal-900">
                        {fmtMetric(row.m3.ndcgAt10)}
                      </td>
                      <td className="py-2.5 px-2 text-right">{fmtMetric(row.m1?.averagePrecision)}</td>
                      <td className="py-2.5 px-2 text-right">{fmtMetric(row.m2?.averagePrecision)}</td>
                      <td className="py-2.5 px-2 text-right font-semibold text-teal-900">
                        {fmtMetric(row.m3.averagePrecision)}
                      </td>
                      <td className="py-2.5 px-2 text-right">{fmtMetric(row.m3.precisionAt5)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section E: Classification Evaluation */}
          <section
            aria-labelledby="eval-section-classification"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <h2 id="eval-section-classification" className="text-sm font-semibold text-slate-900">
                  E. Semantic Professional-Category Classification (M3)
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Evaluated separately from relevance ranking · n ={' '}
                {report.classificationEvaluation.totalEvaluatedRecords}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs tabular-nums">
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Primary Acc (Unambig.)
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtPct(report.classificationEvaluation.primaryCategoryAccuracy)}
                </div>
                <div className="text-[11px] text-slate-500">
                  n = {report.classificationEvaluation.unambiguousPrimarySupport}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Primary in Supported
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtPct(report.classificationEvaluation.primaryCategoryAnySupportedAccuracy)}
                </div>
                <div className="text-[11px] text-slate-500">Multi-role tolerant</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Macro-F1</div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtMetric(report.classificationEvaluation.macroF1)}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Micro-F1</div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtMetric(report.classificationEvaluation.microF1)}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Multi-Label Set F1
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtMetric(report.classificationEvaluation.multiLabel.meanF1)}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Multi-Label Jaccard
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtMetric(report.classificationEvaluation.multiLabel.meanJaccard)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2 px-3 font-semibold">Category</th>
                    <th className="py-2 px-2 font-semibold text-right">Support</th>
                    <th className="py-2 px-2 font-semibold text-right">Predicted</th>
                    <th className="py-2 px-2 font-semibold text-right">TP</th>
                    <th className="py-2 px-2 font-semibold text-right">Precision</th>
                    <th className="py-2 px-2 font-semibold text-right">Recall</th>
                    <th className="py-2 px-2 font-semibold text-right">F1</th>
                    <th className="py-2 px-3 font-semibold">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {report.classificationEvaluation.perCategory.map((cat) => (
                    <tr key={cat.categoryId}>
                      <td className="py-2 px-3 font-medium text-slate-900">{cat.categoryLabel}</td>
                      <td className="py-2 px-2 text-right">{cat.support}</td>
                      <td className="py-2 px-2 text-right">{cat.predictedCount}</td>
                      <td className="py-2 px-2 text-right">{cat.truePositives}</td>
                      <td className="py-2 px-2 text-right">{fmtMetric(cat.precision)}</td>
                      <td className="py-2 px-2 text-right">{fmtMetric(cat.recall)}</td>
                      <td className="py-2 px-2 text-right font-semibold">{fmtMetric(cat.f1)}</td>
                      <td className="py-2 px-3 text-slate-500">
                        {cat.lowSupportWarning
                          ? 'Low support (<5); interpret cautiously'
                          : cat.support === 0
                          ? 'No held-out primary support'
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Primary-Category Confusion Matrix */}
            <div className="space-y-1.5 pt-2">
              <div className="text-xs font-semibold text-slate-900">
                Primary-Category Confusion Matrix (Rows = Expected Primary, Columns = Predicted Primary)
              </div>
              <p className="text-[11px] text-slate-500">
                {report.classificationEvaluation.confusionMatrix.note}
              </p>
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-[11px] border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-1.5 px-2 text-left font-semibold">Expected \ Pred</th>
                      {report.classificationEvaluation.confusionMatrix.categories.map((c, idx) => (
                        <th key={c} className="py-1.5 px-1.5 text-center font-mono" title={c}>
                          C{idx + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.classificationEvaluation.confusionMatrix.categories.map((rowCat, rIdx) => (
                      <tr key={rowCat}>
                        <td className="py-1 px-2 font-mono text-slate-700 whitespace-nowrap">
                          C{rIdx + 1}: {rowCat.replace(/_/g, ' ')}
                        </td>
                        {report.classificationEvaluation.confusionMatrix.matrix[rIdx].map(
                          (count, cIdx) => (
                            <td
                              key={`${rowCat}-${cIdx}`}
                              className={`py-1 px-1.5 text-center ${
                                rIdx === cIdx && count > 0
                                  ? 'bg-teal-50 font-semibold text-teal-900'
                                  : count > 0
                                  ? 'bg-amber-50/70 text-amber-900'
                                  : 'text-slate-300'
                              }`}
                            >
                              {count}
                            </td>
                          )
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Section F: Robustness, Hard Negatives, Paraphrases & Abstention */}
          <section
            aria-labelledby="eval-section-robustness"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
          >
            <div className="border-b border-slate-100 pb-3">
              <h2 id="eval-section-robustness" className="text-sm font-semibold text-slate-900">
                F. Robustness Slices: Hard Negatives, Semantic Paraphrases, Conflicts &amp; Abstention
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Hard Negatives */}
              <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Hard Negatives (n = {report.robustnessEvaluation.hardNegatives.recordCount})
                  </h3>
                  <span className="text-[11px] text-slate-500">Lower FP rate is better</span>
                </div>
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 text-left">Model</th>
                      <th className="py-1.5 text-right">Mean Score</th>
                      <th className="py-1.5 text-right">FP Top-5</th>
                      <th className="py-1.5 text-right">FP Top-10</th>
                      <th className="py-1.5 text-right">High Band</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.robustnessEvaluation.hardNegatives.byModel.map((row) => (
                      <tr key={row.modelKey}>
                        <td className="py-1.5 font-semibold text-slate-800">{row.modelKey}</td>
                        <td className="py-1.5 text-right">{fmtMetric(row.meanScore, 1)}</td>
                        <td className="py-1.5 text-right">{fmtPct(row.falsePositiveTop5Rate)}</td>
                        <td className="py-1.5 text-right">{fmtPct(row.falsePositiveTop10Rate)}</td>
                        <td className="py-1.5 text-right">{fmtPct(row.highBandRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Semantic Paraphrases */}
              <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Semantic Paraphrases (n ={' '}
                    {report.robustnessEvaluation.semanticParaphrases.recordCount})
                  </h3>
                  <span className="text-[11px] text-slate-500">Higher capture is better</span>
                </div>
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 text-left">Model</th>
                      <th className="py-1.5 text-right">Mean Score</th>
                      <th className="py-1.5 text-right">Top-5 Capture</th>
                      <th className="py-1.5 text-right">Top-10 Capture</th>
                      <th className="py-1.5 text-right">Mean Rank</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.robustnessEvaluation.semanticParaphrases.byModel.map((row) => (
                      <tr key={row.modelKey}>
                        <td className="py-1.5 font-semibold text-slate-800">{row.modelKey}</td>
                        <td className="py-1.5 text-right">{fmtMetric(row.meanScore, 1)}</td>
                        <td className="py-1.5 text-right">{fmtPct(row.top5Rate)}</td>
                        <td className="py-1.5 text-right">{fmtPct(row.top10Rate)}</td>
                        <td className="py-1.5 text-right">
                          {fmtMetric(row.meanRankWithinScenario, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Abstention & Conflicting Evidence */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Correct Abstentions
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {report.robustnessEvaluation.abstentionAndMissingEvidence.correctAbstentionsOnInsufficient}{' '}
                  /{' '}
                  {report.robustnessEvaluation.abstentionAndMissingEvidence.actualInsufficientContextCount}
                </div>
                <div className="text-[11px] text-slate-500">Insufficient-context records</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Accidental Abstentions
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {report.robustnessEvaluation.abstentionAndMissingEvidence.incorrectAbstentionsOnAssessableRelevant}
                </div>
                <div className="text-[11px] text-slate-500">On assessable relevant records</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Conflicting Evidence Flagged
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {report.robustnessEvaluation.conflictingEvidence.flaggedForManualReviewCount} /{' '}
                  {report.robustnessEvaluation.conflictingEvidence.recordCount}
                </div>
                <div className="text-[11px] text-slate-500">Routed to manual review</div>
              </div>
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Scored / Unranked Coverage
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900">
                  {fmtPct(report.robustnessEvaluation.abstentionAndMissingEvidence.scoredPopulationCoverage)}{' '}
                  /{' '}
                  {fmtPct(report.robustnessEvaluation.abstentionAndMissingEvidence.unrankedPopulationCoverage)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Failed inference:{' '}
                  {report.robustnessEvaluation.abstentionAndMissingEvidence.failedAnalysisCount}
                </div>
              </div>
            </div>
          </section>

          {/* Section G: Evidence Integrity & Extraction Accuracy */}
          <section
            aria-labelledby="eval-section-integrity"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <h2 id="eval-section-integrity" className="text-sm font-semibold text-slate-900">
                G. Evidence Integrity, Score Reconciliation &amp; Extraction Accuracy
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs tabular-nums">
              <div className="border border-slate-200 rounded-md p-4 space-y-2">
                <h3 className="font-semibold text-slate-900">
                  M3 Grounding &amp; Reconciliation (n = {report.evidenceIntegrity.evaluatedAnalysesCount})
                </h3>
                <dl className="grid grid-cols-2 gap-y-1.5 text-slate-700">
                  <dt className="text-slate-500">Resolved evidence references</dt>
                  <dd className="text-right font-semibold">
                    {report.evidenceIntegrity.resolvedReferences} /{' '}
                    {report.evidenceIntegrity.totalEvidenceReferences}
                  </dd>
                  <dt className="text-slate-500">Unresolved / invalid excerpts</dt>
                  <dd className="text-right font-semibold">
                    {report.evidenceIntegrity.unresolvedReferences} /{' '}
                    {report.evidenceIntegrity.invalidSourceExcerpts}
                  </dd>
                  <dt className="text-slate-500">Score reconciliation errors (&gt;1e-4)</dt>
                  <dd className="text-right font-semibold">
                    {report.evidenceIntegrity.scoreReconciliationDiscrepancies} (max{' '}
                    {report.evidenceIntegrity.maxScoreReconciliationError})
                  </dd>
                  <dt className="text-slate-500">Missing-field fabrications detected</dt>
                  <dd className="text-right font-semibold">
                    {report.evidenceIntegrity.missingFieldFabricationsDetected}
                  </dd>
                  <dt className="text-slate-500">Comment-only relationship inflations</dt>
                  <dd className="text-right font-semibold">
                    {report.evidenceIntegrity.commentOnlyRelationshipClaimsDetected}
                  </dd>
                </dl>
              </div>

              <div className="border border-slate-200 rounded-md p-4 space-y-2">
                <h3 className="font-semibold text-slate-900">
                  Independent Extraction, Identity Resolution &amp; K12 Regression
                </h3>
                <dl className="grid grid-cols-2 gap-y-1.5 text-slate-700">
                  <dt className="text-slate-500">Post retrieval P / R (5-post cap)</dt>
                  <dd className="text-right font-semibold">
                    {fmtMetric(report.extractionAndIdentity.postRetrieval.precision)} /{' '}
                    {fmtMetric(report.extractionAndIdentity.postRetrieval.recall)}
                  </dd>
                  <dt className="text-slate-500">Identity resolution P / R / F1</dt>
                  <dd className="text-right font-semibold">
                    {fmtMetric(report.extractionAndIdentity.identityResolution.pairwisePrecision)} /{' '}
                    {fmtMetric(report.extractionAndIdentity.identityResolution.pairwiseRecall)} /{' '}
                    {fmtMetric(report.extractionAndIdentity.identityResolution.pairwiseF1)}
                  </dd>
                  <dt className="text-slate-500">False merges / Missed merges</dt>
                  <dd className="text-right font-semibold">
                    {report.extractionAndIdentity.identityResolution.falseMerges} /{' '}
                    {report.extractionAndIdentity.identityResolution.missedMerges}
                  </dd>
                  <dt className="text-slate-500">Referential integrity errors</dt>
                  <dd className="text-right font-semibold">
                    {report.extractionAndIdentity.identityResolution.referentialIntegrityErrors}
                  </dd>
                  <dt className="text-slate-500">K12 B2B Sales regression baseline</dt>
                  <dd className="text-right font-semibold text-teal-800">
                    {report.extractionAndIdentity.k12BaselineRegression.matchesExpectedBaseline
                      ? `PASS (${report.extractionAndIdentity.k12BaselineRegression.rankedProfiles} ranked, ${report.extractionAndIdentity.k12BaselineRegression.supportedCoverageNumerator}/${report.extractionAndIdentity.k12BaselineRegression.supportedCoverageDenominator})`
                      : 'DEVIATION DETECTED'}
                  </dd>
                </dl>
              </div>
            </div>
          </section>

          {/* Section H: Evaluation Downloads */}
          <section
            aria-labelledby="eval-section-downloads"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <h2 id="eval-section-downloads" className="text-sm font-semibold text-slate-900">
                  H. Machine-Readable Benchmark Artifacts (Synthetic Evaluation Only)
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Allowlisted files under reports/evaluation/ · Zero user session data
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.availableArtifacts.map((artifact) => (
                <div
                  key={artifact.name}
                  className="border border-slate-200 rounded-md p-3 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-900">
                      {artifact.format === 'csv' ? (
                        <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{artifact.name}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      {artifact.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDownload(artifact.name)}
                    disabled={downloadingName === artifact.name}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" aria-hidden="true" />
                    {downloadingName === artifact.name ? 'Saving…' : 'Download'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Section I: Methodology and Limitations */}
          <section
            aria-labelledby="eval-section-methodology"
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs text-slate-700"
          >
            <h2 id="eval-section-methodology" className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
              I. Methodology, Abstention Policy &amp; Known Limitations
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <h3 className="font-semibold text-slate-900">Abstention &amp; Cutoff Policy</h3>
                <p className="leading-relaxed">{report.abstentionRankingPolicy}</p>
                <p className="leading-relaxed text-slate-600">{report.cutoffHandlingPolicy}</p>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-semibold text-slate-900">Explicit Scientific Limitations</h3>
                <ul className="list-disc pl-4 space-y-1 leading-relaxed">
                  {report.limitations.map((lim, idx) => (
                    <li key={idx}>{lim}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
