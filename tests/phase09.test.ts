import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildBenchmarkDatasetSummary,
  loadEvaluationCorpus,
  runLeakageAndIntegrityChecks,
} from '../server/evaluation/benchmarkLoader.ts';
import { evaluateClassificationPerformance } from '../server/evaluation/classificationMetrics.ts';
import {
  computeAveragePrecision,
  computeBootstrapInterval,
  computeF1AtK,
  computeNdcgAtK,
  computePrecisionAtK,
  computeRecallAtK,
  computeReciprocalRank,
} from '../server/evaluation/rankingMetrics.ts';
import { runCompleteEvaluation } from '../server/evaluation/evaluationRunner.ts';
import { EvaluationService } from '../server/evaluation/evaluationStore.ts';
import {
  EVALUATION_REPORTS_DIR,
  buildFrozenModelConfiguration,
  type ModelCandidatePrediction,
} from '../server/evaluation/types.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import { SlidingWindowRateLimiter } from '../server/security/rateLimiter.ts';
import {
  findForbiddenObjectKey,
  parseCanonicalHostHeader,
} from '../server/security/securityMiddleware.ts';

// ---------------------------------------------------------------------------
// 1. Unit Tests — Mathematically Verified Ranking Metrics (Hand-Calculated)
// ---------------------------------------------------------------------------

test('Phase 09 Unit: IR ranking metrics match hand-calculated values and handle cutoffs/edge cases cleanly', () => {
  // Ordered ground-truth grades: [3, 0, 2, 1, 0] -> binary relevant (grade >= 2) at positions 1 and 3
  const grades: (0 | 1 | 2 | 3)[] = [3, 0, 2, 1, 0];

  // Precision@5 = 2/5 = 0.4; Precision@10 = null (only 5 evaluable candidates)
  assert.equal(computePrecisionAtK(grades, 5), 0.4);
  assert.equal(computePrecisionAtK(grades, 10), null);

  // Recall@5 = 2/2 = 1.0; F1@5 = 2 * 0.4 * 1.0 / 1.4 = 0.5714
  assert.equal(computeRecallAtK(grades, 5), 1);
  assert.equal(computeF1AtK(0.4, 1), 0.5714);
  assert.equal(computeF1AtK(0, 0), 0);
  assert.equal(computeF1AtK(null, 1), null);

  // AP: relevant at rank 1 (P@1=1.0) and rank 3 (P@3=2/3) => (1 + 2/3) / 2 = 0.8333
  assert.equal(computeAveragePrecision(grades), 0.8333);

  // RR: first relevant at rank 1 => 1.0; shifted example => 0.5
  assert.equal(computeReciprocalRank(grades), 1);
  assert.equal(computeReciprocalRank([0, 2, 3, 0, 0]), 0.5);

  // NDCG@5 hand calculation:
  // Gains = 2^g - 1 => [7, 0, 3, 1, 0]
  // DCG@5 = 7/log2(2) + 0/log2(3) + 3/log2(4) + 1/log2(5) + 0/log2(6)
  //       = 7 + 0 + 1.5 + 1/2.32192809... = 8.930676558...
  // Ideal = [3, 2, 1, 0, 0] => gains [7, 3, 1, 0, 0]
  // IDCG@5 = 7/1 + 3/log2(3) + 1/2 = 7 + 1.89278926... + 0.5 = 9.39278926...
  // NDCG@5 = 8.930676558 / 9.39278926 = 0.9508
  assert.equal(computeNdcgAtK(grades, 5), 0.9508);

  // All-zero grades should never produce NaN or divide-by-zero
  const zeros: (0 | 1 | 2 | 3)[] = [0, 0, 0, 0, 0];
  assert.equal(computeRecallAtK(zeros, 5), null);
  assert.equal(computeNdcgAtK(zeros, 5), null);
  assert.equal(computeAveragePrecision(zeros), null);
  assert.equal(computeReciprocalRank(zeros), null);

  // Deterministic seeded bootstrap CI reproduces identically across calls
  const b1 = computeBootstrapInterval([0.7, 0.8, 0.9, 0.85, 0.75], 42, 500);
  const b2 = computeBootstrapInterval([0.7, 0.8, 0.9, 0.85, 0.75], 42, 500);
  assert.deepEqual(b1, b2);
  assert.ok(b1.mean !== null && b1.ci95Low !== null && b1.ci95High !== null);
  assert.ok(b1.ci95Low <= b1.mean && b1.mean <= b1.ci95High);
});

// ---------------------------------------------------------------------------
// 2. Unit Tests — Classification Metrics (Primary + Multi-Label + Confusion)
// ---------------------------------------------------------------------------

test('Phase 09 Unit: Classification evaluator computes unambiguous accuracy, multi-label set F1, and confusion matrix', () => {
  const corpus = loadEvaluationCorpus();
  const sample = corpus.developmentRecords.slice(0, 4);

  const syntheticPreds: ModelCandidatePrediction[] = sample.map((rec, idx) => ({
    modelKey: 'M3',
    scenarioId: rec.scenarioId,
    recordId: rec.recordId,
    score: 80 - idx * 10,
    abstained: false,
    failed: false,
    rank: idx + 1,
    fullPopulationPosition: idx + 1,
    predictedCategory: idx < 3 ? rec.supportedCategories[0] : 'unrelated_business_professional',
    predictedSecondaryCategories: rec.supportedCategories.slice(1),
    predictedBand: 'high',
    evidenceConfidenceIndex: 82,
    evidenceConfidenceBand: 'high',
    manualReviewRecommended: false,
    runtimeMs: 1.5,
  }));

  const evalRes = evaluateClassificationPerformance({
    records: sample,
    m3Predictions: syntheticPreds,
  });

  assert.equal(evalRes.totalEvaluatedRecords, 4);
  assert.ok(evalRes.microF1 !== null && evalRes.microF1 >= 0.75);
  assert.ok(evalRes.multiLabel.meanF1 !== null && evalRes.multiLabel.meanF1 >= 0.75);
  assert.equal(evalRes.confusionMatrix.matrix.length, evalRes.confusionMatrix.categories.length);
  const totalMatrixEntries = evalRes.confusionMatrix.matrix
    .flat()
    .reduce((sum, n) => sum + n, 0);
  assert.equal(totalMatrixEntries, 4);
});

// ---------------------------------------------------------------------------
// 3. Frozen Production Config & Corpus Integrity / Leakage Prevention
// ---------------------------------------------------------------------------

test('Phase 09 Integrity: Frozen production configuration fingerprint is deterministic', () => {
  const f1 = buildFrozenModelConfiguration('2026-04-01T00:00:00.000Z');
  const f2 = buildFrozenModelConfiguration('2026-04-01T00:00:00.000Z');
  assert.equal(f1.configFingerprintSha256, f2.configFingerprintSha256);
  assert.equal(f1.modelId, 'Xenova/all-MiniLM-L6-v2');
  assert.equal(f1.embeddingDimension, 384);
  assert.equal(f1.onnxQuantization, 'q8');
});

test('Phase 09 Integrity: Independent evaluation corpus passes schema validation and zero-leakage checks', () => {
  const corpus = loadEvaluationCorpus();
  assert.equal(corpus.scenarios.length, 8);
  assert.equal(corpus.allRecords.length, 180);
  assert.equal(corpus.developmentRecords.length, 50);
  assert.equal(corpus.heldoutRecords.length, 130);

  // Every record must be explicitly marked synthetic and AI-rubric non-human-validated
  for (const rec of corpus.allRecords) {
    assert.equal(rec.syntheticLabel, 'SYNTHETIC_EVALUATION_RECORD');
    assert.equal(rec.annotationSource, 'ai_authored_rubric_synthetic');
    assert.equal(rec.humanVerified, false);
  }

  const leakage = runLeakageAndIntegrityChecks(corpus);
  assert.equal(leakage.passed, true, `Leakage check failed: ${leakage.details.join('; ')}`);
  assert.equal(leakage.fixtureIdOverlapCount, 0);
  assert.equal(leakage.fixtureNameOverlapCount, 0);
  assert.equal(leakage.fixtureNearDuplicateCount, 0);
  assert.equal(leakage.prototypeVerbatimCopyCount, 0);
  assert.equal(leakage.crossPartitionIdOverlapCount, 0);
  assert.equal(leakage.crossPartitionArchetypeOverlapCount, 0);
  assert.equal(leakage.crossPartitionNearDuplicateCount, 0);

  const summary = buildBenchmarkDatasetSummary(corpus, leakage);
  assert.equal(summary.humanValidated, false);
  assert.ok(summary.heldoutGradeDistribution.grade3 > 0);
  assert.ok(summary.heldoutGradeDistribution.grade0 > 0);
  assert.ok(summary.heldoutGradeDistribution.uncertain > 0);
});

// ---------------------------------------------------------------------------
// 4. Security Controls Unit Tests (Prototype Pollution, Host Header, Rate Limiter, Artifact Allowlist)
// ---------------------------------------------------------------------------

test('Phase 09 Security: Prototype-pollution detector catches nested forbidden keys and accepts clean objects', () => {
  assert.equal(findForbiddenObjectKey({ a: 1, nested: { b: [1, 2, { c: 'ok' }] } }), null);
  assert.equal(
    findForbiddenObjectKey(JSON.parse('{"safe":true,"nested":{"__proto__":{"polluted":true}}}')),
    '__proto__'
  );
  assert.equal(
    findForbiddenObjectKey({ items: [{ constructor: { prototype: {} } }] }),
    'constructor'
  );
  assert.equal(findForbiddenObjectKey({ prototype: 'bad' }), 'prototype');
});

test('Phase 09 Security: Host header validation rejects comma-spoofed and malformed host headers', () => {
  assert.equal(parseCanonicalHostHeader('localhost:3000'), 'localhost:3000');
  assert.equal(parseCanonicalHostHeader('EDXSO.example.com'), 'edxso.example.com');
  assert.equal(parseCanonicalHostHeader('evil.com, localhost:3000'), null);
  assert.equal(parseCanonicalHostHeader('localhost:3000/../../etc'), null);
  assert.equal(parseCanonicalHostHeader(''), null);
});

test('Phase 09 Security: SlidingWindowRateLimiter enforces request ceiling and resets after window', () => {
  const limiter = new SlidingWindowRateLimiter({
    name: 'test-endpoint',
    windowMs: 10_000,
    maxRequests: 3,
  });

  const t0 = 1_000_000;
  assert.equal(limiter.check('sid:abc', t0).allowed, true);
  assert.equal(limiter.check('sid:abc', t0 + 100).allowed, true);
  assert.equal(limiter.check('sid:abc', t0 + 200).allowed, true);

  const blocked = limiter.check('sid:abc', t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Separate session remains unaffected
  assert.equal(limiter.check('sid:other', t0 + 300).allowed, true);

  // Window expiration allows requests again
  assert.equal(limiter.check('sid:abc', t0 + 10_500).allowed, true);
});

test('Phase 09 Security: EvaluationService blocks path traversal and non-allowlisted artifact reads', () => {
  const svc = new EvaluationService(new AiModelRegistry(), EVALUATION_REPORTS_DIR);
  assert.equal(svc.readArtifact('../../package.json'), null);
  assert.equal(svc.readArtifact('../.env'), null);
  assert.equal(svc.readArtifact('nonexistent-file.json'), null);
  assert.equal(svc.readArtifact('evaluation-results.json/../../server.ts'), null);
});

// ---------------------------------------------------------------------------
// 5. Real Model Inference & End-to-End Held-Out Benchmark Verification
// ---------------------------------------------------------------------------

test('Phase 09 Real Inference: Held-out benchmark runs M1, M2, M3 fairly with zero evidence/reconciliation/extraction errors', async () => {
  const report = await runCompleteEvaluation({
    partition: 'heldout',
    writeArtifacts: true,
  });

  // Verify real Transformer runtime (not fallback)
  assert.equal(report.modelRuntime.isFallback, false);
  assert.equal(report.smokeTest?.passed, true);
  assert.equal(report.benchmarkSummary.leakageCheck.passed, true);

  // Fair comparison: all three models evaluate exact same 130 held-out records
  assert.equal(report.modelComparison.length, 3);
  for (const model of report.modelComparison) {
    assert.equal(model.totalCandidates, 130);
    assert.equal(model.failedCount, 0);
    assert.ok(model.macroMetrics.ndcgAt10 !== null && Number.isFinite(model.macroMetrics.ndcgAt10));
    assert.ok(model.macroMetrics.map !== null && Number.isFinite(model.macroMetrics.map));
    assert.ok(model.macroMetrics.precisionAt5 !== null);
    assert.ok(model.macroMetrics.precisionAt10 !== null);
  }

  // Abstention & evidence integrity checks
  assert.equal(report.evidenceIntegrity.unresolvedReferences, 0);
  assert.equal(report.evidenceIntegrity.invalidSourceExcerpts, 0);
  assert.equal(report.evidenceIntegrity.scoreReconciliationDiscrepancies, 0);
  assert.ok(report.evidenceIntegrity.maxScoreReconciliationError <= 1e-4);
  assert.equal(report.evidenceIntegrity.missingFieldFabricationsDetected, 0);
  assert.equal(report.evidenceIntegrity.commentOnlyRelationshipClaimsDetected, 0);
  assert.equal(
    report.robustnessEvaluation.abstentionAndMissingEvidence.correctAbstentionsOnInsufficient,
    report.robustnessEvaluation.abstentionAndMissingEvidence.actualInsufficientContextCount
  );
  assert.equal(
    report.robustnessEvaluation.abstentionAndMissingEvidence.incorrectAbstentionsOnAssessableRelevant,
    0
  );

  // Extraction & Identity resolution + K12 baseline regression
  assert.equal(report.extractionAndIdentity.postRetrieval.fivePostCapEnforced, true);
  assert.equal(report.extractionAndIdentity.postRetrieval.recencyBoundaryVerified, true);
  assert.equal(report.extractionAndIdentity.postRetrieval.zeroMatchHandled, true);
  assert.equal(report.extractionAndIdentity.postRetrieval.insufficientPostsHandled, true);
  assert.equal(report.extractionAndIdentity.postRetrieval.paginationVerified, true);
  assert.equal(report.extractionAndIdentity.identityResolution.falseMerges, 0);
  assert.equal(report.extractionAndIdentity.identityResolution.missedMerges, 0);
  assert.equal(report.extractionAndIdentity.identityResolution.pairwiseF1, 1);
  assert.equal(report.extractionAndIdentity.identityResolution.referentialIntegrityErrors, 0);
  assert.equal(report.extractionAndIdentity.k12BaselineRegression.matchesExpectedBaseline, true);

  // All 8 machine-readable artifacts exist on disk with non-zero size
  for (const artifact of report.availableArtifacts) {
    const filePath = path.join(EVALUATION_REPORTS_DIR, artifact.name);
    assert.ok(fs.existsSync(filePath), `Missing expected artifact ${artifact.name}`);
    assert.ok(fs.statSync(filePath).size > 0, `Empty artifact ${artifact.name}`);
  }
});
