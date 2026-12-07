/**
 * Reproducible CLI entrypoint for EDXSO Phase 09 Independent AI & Extraction Benchmarking.
 *
 * Usage:
 *   npm run evaluate
 *   npx tsx scripts/runEvaluation.ts --partition=heldout
 *   npx tsx scripts/runEvaluation.ts --partition=development
 */
import { runCompleteEvaluation } from '../server/evaluation/evaluationRunner.ts';

async function main() {
  const partitionArg = process.argv.find((a) => a.startsWith('--partition='));
  const partition =
    partitionArg?.split('=')[1] === 'development' ? 'development' : 'heldout';

  console.log(`[EDXSO Evaluate] Starting frozen benchmark on partition="${partition}"...`);
  const report = await runCompleteEvaluation({ partition, writeArtifacts: true });

  console.log('\n=== EDXSO Phase 09 Benchmark Summary ===');
  console.log(`Run ID:            ${report.evaluationRunId}`);
  console.log(`Partition:         ${report.partitionEvaluated} (${report.benchmarkSummary.heldoutRecordCount} held-out / ${report.benchmarkSummary.developmentRecordCount} dev)`);
  console.log(`Config Hash:       ${report.frozenProductionConfig.configFingerprintSha256.slice(0, 16)}`);
  console.log(`Dataset Hash:      ${report.benchmarkSummary.datasetFingerprintSha256.slice(0, 16)}`);
  console.log(`Leakage Check:     ${report.benchmarkSummary.leakageCheck.passed ? 'PASS' : 'FAIL'}`);
  console.log(`Smoke Test:        ${report.smokeTest?.passed ? 'PASS' : 'FAIL'} (${report.modelRuntime.modelId})`);
  console.log(`Total Duration:    ${report.totalDurationMs} ms\n`);

  for (const m of report.modelComparison) {
    console.log(
      `${m.modelKey} (${m.modelName}): P@5=${m.macroMetrics.precisionAt5} P@10=${m.macroMetrics.precisionAt10} R@10=${m.macroMetrics.recallAt10} NDCG@5=${m.macroMetrics.ndcgAt5} NDCG@10=${m.macroMetrics.ndcgAt10} MAP=${m.macroMetrics.map} MRR=${m.macroMetrics.mrr} runtime=${m.totalRuntimeMs}ms`
    );
  }

  console.log(
    `\nM3 Classification: primaryAcc(unambig)=${report.classificationEvaluation.primaryCategoryAccuracy} primaryAcc(any)=${report.classificationEvaluation.primaryCategoryAnySupportedAccuracy} macroF1=${report.classificationEvaluation.macroF1} microF1=${report.classificationEvaluation.microF1} multiLabelF1=${report.classificationEvaluation.multiLabel.meanF1}`
  );
  console.log(
    `Evidence Integrity: refs=${report.evidenceIntegrity.resolvedReferences}/${report.evidenceIntegrity.totalEvidenceReferences} invalidExcerpts=${report.evidenceIntegrity.invalidSourceExcerpts} scoreErrs=${report.evidenceIntegrity.scoreReconciliationDiscrepancies} maxErr=${report.evidenceIntegrity.maxScoreReconciliationError}`
  );
  console.log(
    `Extraction & ID:   postP=${report.extractionAndIdentity.postRetrieval.precision} postR=${report.extractionAndIdentity.postRetrieval.recall} idF1=${report.extractionAndIdentity.identityResolution.pairwiseF1} k12Baseline=${report.extractionAndIdentity.k12BaselineRegression.matchesExpectedBaseline ? 'PASS' : 'FAIL'}`
  );
  console.log(`Artifacts written to reports/evaluation/ (${report.availableArtifacts.length} files).`);
}

main().catch((err) => {
  console.error('[EDXSO Evaluate] Fatal error:', err);
  process.exit(1);
});
