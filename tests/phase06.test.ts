import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_EMBEDDING_DIMENSION,
  AI_PRIMARY_MODEL_ID,
  RANKING_DIMENSION_WEIGHTS,
  isPositiveCategory,
  type ProfileAiAnalysis,
} from '../shared/aiSchemas.ts';
import type {
  DiscoveryRunResult,
  ResolvedProfessionalProfile,
} from '../shared/discoverySchemas.ts';
import { BoundedAnalysisStore } from '../server/ai/analysisStore.ts';
import { buildProfessionalContext } from '../server/ai/contextBuilder.ts';
import { computeEvidenceConfidence } from '../server/ai/evidenceConfidence.ts';
import {
  buildEvidenceReferences,
  buildGroundedExplanation,
} from '../server/ai/explanationBuilder.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import {
  CATEGORY_PROTOTYPES,
  DIMENSION_PROTOTYPES,
  clearPrototypeEmbeddingCache,
  getEmbeddedPrototypeBank,
} from '../server/ai/prototypes.ts';
import {
  SemanticRankingService,
  compareProfileAnalysesForRanking,
  toActiveAnalysisSummary,
} from '../server/ai/rankingService.ts';
import { computeMultidimensionalRelevance } from '../server/ai/relevanceScoring.ts';
import { classifyProfessionalEmbedding } from '../server/ai/semanticClassifier.ts';
import {
  AiEngineError,
  assertValidNormalizedVector,
  chunkTextForEmbedding,
  cosineSimilarity,
  meanPoolVectors,
  normalizeVector,
  type EmbeddingProvider,
} from '../server/ai/types.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { validateCsvImport, validateJsonImport } from '../server/data/importService.ts';
import { DiscoveryService, toActiveRunSummary } from '../server/discovery/discoveryService.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';
import {
  createInitialWorkspaceState,
  deriveDataReadiness,
  deriveOverviewMetrics,
  workspaceReducer,
} from '../src/features/session/sessionLogic.ts';

// ============================================================================
// Helper Fixtures & Deterministic Mock Embedding Provider (Unit Tests Only)
// ============================================================================

function makeMockEmbeddingProvider(options: {
  failInit?: boolean;
  failOnSubstring?: string;
} = {}): EmbeddingProvider {
  const dim = 16;
  const keywordVectors: Array<{ pattern: RegExp; vec: number[] }> = [
    {
      pattern: /school|academy|headteacher|principal|trust|governor|mat|k-?12|curriculum|education|superintendent|district/i,
      vec: [1, 0.9, 0.8, 0.7, 0.6, 0.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    {
      pattern: /multi-school|network|trusts|group of schools|federation|multiple schools|advis|consult/i,
      vec: [0.7, 1, 0.9, 0.6, 0.8, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    {
      pattern: /maritime|oil|freight|crypto|fintech|logistics|video game|gaming|student|undergraduate|tutor/i,
      vec: [0, 0, 0, 0, 0, 0, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0, 0, 0, 0],
    },
  ];

  let readiness: 'uninitialized' | 'ready' | 'unavailable' = 'uninitialized';

  return {
    modelId: 'mock/unit-test-embedder',
    modelRevision: 'unit-test-rev-001',
    algorithm: 'mock_deterministic_unit',
    runtime: 'in-memory unit mock',
    dtype: 'fp32',
    embeddingDimension: dim,
    license: 'MIT',
    isFallback: true,
    getReadiness: () => readiness,
    getRuntimeInfo: () => ({
      modelId: 'mock/unit-test-embedder',
      modelRevision: 'unit-test-rev-001',
      algorithm: 'mock_deterministic_unit',
      runtime: 'in-memory unit mock',
      dtype: 'fp32',
      embeddingDimension: dim,
      license: 'MIT',
      isFallback: true,
      readiness,
      initializedAt: readiness === 'ready' ? new Date().toISOString() : null,
      initializationDurationMs: 1,
      memoryRssMb: 50,
      lastError: null,
      prototypeLibraryVersion: 'taxonomy-v1.0.0',
      rankingConfigVersion: 'ranking-v1.0.0',
      localOnlyInferenceDisclosure: 'Unit test mock provider.',
    }),
    initialize: async () => {
      if (options.failInit) {
        readiness = 'unavailable';
        throw new AiEngineError(
          'MODEL_UNAVAILABLE',
          'Simulated model initialization failure for unit test.',
          503
        );
      }
      readiness = 'ready';
    },
    embedText: async (text: string) => {
      if (options.failInit) {
        throw new AiEngineError('MODEL_UNAVAILABLE', 'Mock provider unavailable.', 503);
      }
      if (options.failOnSubstring && text.toLowerCase().includes(options.failOnSubstring.toLowerCase())) {
        throw new Error(`Simulated per-profile inference failure on "${options.failOnSubstring}"`);
      }
      const acc = new Float32Array(dim);
      const isNegative =
        /maritime|oil|freight|crypto|fintech|logistics|video game|gaming|student|undergraduate|private.*tutor|one-to-one tutor|unrelated|non-school|e-commerce|retail|generic b2b|software engineer|backend engineer|insufficient|conflicting/i.test(
          text
        );
      if (isNegative) {
        for (let i = 0; i < dim; i++) acc[i] += keywordVectors[2].vec[i];
      } else {
        let matched = false;
        for (const entry of keywordVectors.slice(0, 2)) {
          if (entry.pattern.test(text)) {
            matched = true;
            for (let i = 0; i < dim; i++) acc[i] += entry.vec[i];
          }
        }
        if (!matched) {
          acc[12] = 0.7;
          acc[13] = 0.7;
        }
      }
      return normalizeVector(acc);
    },
    embedTexts: async function (texts: string[]) {
      const out: Float32Array[] = [];
      for (const t of texts) {
        out.push(await this.embedText(t));
      }
      return out;
    },
    runSmokeTest: async () => ({
      executedAt: new Date().toISOString(),
      passed: true,
      modelId: 'mock/unit-test-embedder',
      modelRevision: 'unit-test-rev-001',
      embeddingDimension: dim,
      initializationDurationMs: 1,
      inferenceDurationMs: 1,
      repeatabilityMaxAbsDiff: 0,
      examples: [],
      pairwiseSimilarities: [],
      disclaimer: 'Mock unit test smoke report.',
      error: null,
    }),
  };
}

function makeSampleProfile(
  overrides: Partial<ResolvedProfessionalProfile> = {}
): ResolvedProfessionalProfile {
  return {
    id: 'rp-unit-01',
    extractionOrder: 1,
    sourceRecordIds: ['prof-1'],
    sourceProfileIds: ['src-1'],
    name: 'Dr. Hannah Mercer',
    canonicalProfileUrl: 'https://linkedin.invalid/in/hannah-mercer',
    originalProfileUrls: ['https://linkedin.invalid/in/hannah-mercer'],
    currentRole: 'Independent School Improvement Consultant',
    organisation: 'Northbridge Education Advisory',
    location: 'Manchester, UK',
    headlineOrSummary:
      'Former secondary headteacher advising 14 multi-academy trusts on procurement and leadership governance.',
    professionalEvidence:
      'Chairs regional principal roundtable for academy directors and school business managers.',
    dataCompleteness: {
      hasRole: true,
      hasOrganisation: true,
      hasLocation: true,
      hasSummary: true,
      missingFields: [],
    },
    fieldConflicts: [],
    associatedPostIds: ['post-1'],
    associatedCommentIds: ['cmt-1'],
    commentCount: 1,
    distinctPostCount: 1,
    identityEvidence: {
      matchBasis: 'single_record',
      mergedRecordCount: 1,
      sourceRecordIds: ['prof-1'],
      sourceProfileIds: ['src-1'],
      canonicalProfileUrl: 'https://linkedin.invalid/in/hannah-mercer',
      originalProfileUrls: ['https://linkedin.invalid/in/hannah-mercer'],
      note: 'Single profile record.',
    },
    provenance: {
      sourceType: 'synthetic_test',
      providerId: 'labelled_test_dataset',
      providerLabel: 'Synthetic Test Fixture',
      sourceName: 'Unit Test Synthetic Fixture',
      isSynthetic: true,
      authorisationStatus: 'synthetic_test',
      authorisationNote: 'Unit test synthetic fixture.',
      completenessBasis: 'synthetic_fixture_declared',
      ingestedAt: '2026-12-01T12:00:00.000Z',
      sourceRetrievedAt: '2026-12-01T12:00:00.000Z',
    },
    aiAnalysisStatus: 'pending_phase_06',
    semanticRelevanceScore: null,
    evidenceConfidence: null,
    rankingExplanation: null,
    targetCategory: null,
    ...overrides,
  };
}

// ============================================================================
// SUITE A — DETERMINISTIC UNIT TESTS
// ============================================================================

test('Phase 06 Unit 1: Vector normalization, cosine similarity, mean pooling, and chunking', () => {
  const v1 = normalizeVector(new Float32Array([3, 4, 0]));
  assertValidNormalizedVector(v1, 3);
  assert.ok(Math.abs(v1[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(v1[1] - 0.8) < 1e-6);

  const v2 = normalizeVector(new Float32Array([0, 4, 3]));
  assert.ok(Math.abs(cosineSimilarity(v1, v1) - 1) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity(v1, v2) - 0.64) < 1e-6);

  const pooled = meanPoolVectors([v1, v2]);
  assertValidNormalizedVector(pooled, 3);

  const longText = Array.from({ length: 120 }, (_, i) => `token${i}`).join(' ');
  const chunks = chunkTextForEmbedding(longText, 120, 20);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.length <= 120));
});

test('Phase 06 Unit 2: Professional context builder excludes PII, isolates commenter comments, and abstains on location-only profiles', () => {
  const profile = makeSampleProfile();
  const comments: DiscoveryRunResult['comments'] = [
    {
      id: 'cmt-1',
      sourceCommentId: 'sc-1',
      postId: 'post-1',
      commenterProfileId: 'prof-1',
      commenterSourceId: 'src-1',
      resolvedProfileId: 'rp-unit-01',
      identityStatus: 'resolved',
      publishedAt: '2026-11-28T10:00:00.000Z',
      content: 'Trust procurement teams evaluate multi-year school outcomes closely.',
      parentCommentId: null,
      provenance: profile.provenance,
    },
    {
      id: 'cmt-dup',
      sourceCommentId: 'sc-2',
      postId: 'post-1',
      commenterProfileId: 'prof-1',
      commenterSourceId: 'src-1',
      resolvedProfileId: 'rp-unit-01',
      identityStatus: 'resolved',
      publishedAt: '2026-11-28T10:05:00.000Z',
      content: 'Trust procurement teams evaluate multi-year school outcomes closely.',
      parentCommentId: null,
      provenance: profile.provenance,
    },
    {
      id: 'cmt-other',
      sourceCommentId: 'sc-3',
      postId: 'post-1',
      commenterProfileId: 'prof-other',
      commenterSourceId: 'src-other',
      resolvedProfileId: 'rp-other',
      identityStatus: 'resolved',
      publishedAt: '2026-11-28T10:10:00.000Z',
      content: 'Unrelated commenter text that must never leak into Hannah Mercer context.',
      parentCommentId: null,
      provenance: profile.provenance,
    },
  ];

  const ctx = buildProfessionalContext({
    profile,
    comments,
    postsById: new Map(),
  });

  assert.equal(ctx.hasSubstantiveProfessionalContext, true);
  // PII exclusion checks: person name, URL, and location must NOT appear in occupationalText
  assert.ok(!ctx.occupationalText.includes('Hannah Mercer'));
  assert.ok(!ctx.occupationalText.includes('linkedin.invalid'));
  assert.ok(!ctx.occupationalText.includes('rp-unit-01'));
  assert.ok(!ctx.occupationalText.includes('Manchester, UK'));
  // Only commenter's own deduplicated comment appears in engagementText
  assert.equal(ctx.engagementFragments.length, 1);
  assert.ok(ctx.engagementText.includes('Trust procurement teams'));
  assert.ok(!ctx.engagementText.includes('must never leak'));

  // Missing-context profile (name + location only) must abstain from scoring
  const bareProfile = makeSampleProfile({
    id: 'rp-bare',
    currentRole: null,
    organisation: null,
    headlineOrSummary: null,
    professionalEvidence: null,
    location: 'London, UK',
    dataCompleteness: {
      hasRole: false,
      hasOrganisation: false,
      hasLocation: true,
      hasSummary: false,
      missingFields: ['currentRole', 'organisation', 'headlineOrSummary', 'professionalEvidence'],
    },
  });
  const bareCtx = buildProfessionalContext({
    profile: bareProfile,
    comments: [],
    postsById: new Map(),
  });
  assert.equal(bareCtx.hasSubstantiveProfessionalContext, false);
  assert.equal(bareCtx.occupationalText, '');
  assert.equal(bareCtx.availableProfessionalFieldCount, 0);
});

test('Phase 06 Unit 3: Scoring weights sum to 1.0, missing evidence stays conservative, confidence stays separate from comment repetition', async () => {
  const weightSum = Object.values(RANKING_DIMENSION_WEIGHTS).reduce((acc, w) => acc + w, 0);
  assert.ok(Math.abs(weightSum - 1.0) < 1e-9, `Expected weight sum 1.0, got ${weightSum}`);

  clearPrototypeEmbeddingCache();
  const mockProvider = makeMockEmbeddingProvider();
  await mockProvider.initialize();
  const bank = await getEmbeddedPrototypeBank(mockProvider);

  assert.ok(CATEGORY_PROTOTYPES.length >= 15);
  assert.ok(DIMENSION_PROTOTYPES.length === 3);

  const profile = makeSampleProfile();
  const ctxWithOneComment = buildProfessionalContext({
    profile,
    comments: [
      {
        id: 'cmt-1',
        sourceCommentId: 'sc-1',
        postId: 'post-1',
        commenterProfileId: 'prof-1',
        commenterSourceId: 'src-1',
        resolvedProfileId: profile.id,
        identityStatus: 'resolved',
        publishedAt: '2026-11-28T10:00:00.000Z',
        content: 'K12 B2B sales succeeds when vendors respect headteacher leadership cycles.',
        parentCommentId: null,
        provenance: profile.provenance,
      },
    ],
    postsById: new Map(),
  });

  const occVec = await mockProvider.embedText(ctxWithOneComment.occupationalText);
  const engVec = await mockProvider.embedText(ctxWithOneComment.engagementText);
  const queryVec = await mockProvider.embedText('K12 B2B Sales');

  const refs = buildEvidenceReferences({ profile, context: ctxWithOneComment });
  assert.ok(refs.evidenceReferences.length > 0);
  assert.ok(
    refs.evidenceReferences.every(
      (r) =>
        r.claimType === 'explicit_source_fact' || r.claimType === 'semantic_inference'
    )
  );

  const classification = classifyProfessionalEmbedding({
    context: ctxWithOneComment,
    occupationalVector: occVec,
    prototypeBank: bank,
  });
  assert.equal(classification.abstained, false);
  assert.ok(isPositiveCategory(classification.primaryCategory));

  const scoring = computeMultidimensionalRelevance({
    context: ctxWithOneComment,
    occupationalVector: occVec,
    engagementVector: engVec,
    searchPhraseVector: queryVec,
    classification,
    prototypeBank: bank,
    professionalEvidenceRefIds: refs.professionalEvidenceRefIds,
    engagementEvidenceRefIds: refs.engagementEvidenceRefIds,
  });

  assert.equal(scoring.dimensions.length, 5);
  assert.ok(scoring.unroundedRelevanceScore !== null);
  const contributionSum = scoring.dimensions.reduce((s, d) => s + d.contribution, 0);
  assert.ok(
    Math.abs(contributionSum - (scoring.unroundedRelevanceScore as number)) < 0.1,
    `Dimension contributions (${contributionSum}) must match unrounded score (${scoring.unroundedRelevanceScore})`
  );

  // Missing engagement text => topic_engagement_relevance marked unknown with 0 contribution and bounded supportedScoreRange
  const scoringNoEng = computeMultidimensionalRelevance({
    context: ctxWithOneComment,
    occupationalVector: occVec,
    engagementVector: null,
    searchPhraseVector: queryVec,
    classification,
    prototypeBank: bank,
    professionalEvidenceRefIds: refs.professionalEvidenceRefIds,
    engagementEvidenceRefIds: [],
  });
  const engDim = scoringNoEng.dimensions.find((d) => d.key === 'topic_engagement_relevance');
  assert.equal(engDim?.status, 'unknown');
  assert.equal(engDim?.contribution, 0);
  assert.ok(scoringNoEng.supportedScoreRange !== null);
  assert.ok(
    Math.abs(
      (scoringNoEng.supportedScoreRange?.max ?? 0) -
        (scoringNoEng.supportedScoreRange?.min ?? 0) -
        5
    ) < 0.2
  );

  // Evidence confidence does NOT inflate when a user repeats the same comment 5 times
  const confOne = computeEvidenceConfidence({
    context: ctxWithOneComment,
    classification,
    dimensions: scoring.dimensions,
  });
  const repeatedComments = Array.from({ length: 5 }, (_, idx) => ({
    id: `cmt-r-${idx}`,
    sourceCommentId: `sc-r-${idx}`,
    postId: 'post-1',
    commenterProfileId: 'prof-1',
    commenterSourceId: 'src-1',
    resolvedProfileId: profile.id,
    identityStatus: 'resolved' as const,
    publishedAt: '2026-11-28T10:00:00.000Z',
    content: 'K12 B2B sales succeeds when vendors respect headteacher leadership cycles.',
    parentCommentId: null,
    provenance: profile.provenance,
  }));
  const ctxRepeated = buildProfessionalContext({
    profile: { ...profile, commentCount: 5 },
    comments: repeatedComments,
    postsById: new Map(),
  });
  const confRepeated = computeEvidenceConfidence({
    context: ctxRepeated,
    classification,
    dimensions: scoring.dimensions,
  });
  assert.equal(confRepeated.index, confOne.index);

  // Conflicting profile fields lower confidence and trigger manualReviewRecommended
  const conflictingProfile = makeSampleProfile({
    fieldConflicts: [
      {
        field: 'currentRole',
        chosenValue: 'School Consultant',
        conflictingValues: [
          { value: 'Logistics Account Manager', sourceRecordId: 'prof-alt', sourceProfileId: null },
        ],
        note: 'Role mismatch across merged source records.',
      },
    ],
  });
  const ctxConflict = buildProfessionalContext({
    profile: conflictingProfile,
    comments: [],
    postsById: new Map(),
  });
  const confConflict = computeEvidenceConfidence({
    context: ctxConflict,
    classification,
    dimensions: scoring.dimensions,
  });
  assert.equal(confConflict.hasFieldConflicts, true);
  assert.equal(confConflict.manualReviewRecommended, true);
  assert.ok(confConflict.index < confOne.index);

  const explanation = buildGroundedExplanation({
    profile: conflictingProfile,
    context: ctxConflict,
    classification,
    dimensions: scoring.dimensions,
    relevanceScore: scoring.relevanceScore,
    relevanceBand: scoring.relevanceBand,
    evidenceConfidence: confConflict,
    searchPhrase: 'K12 B2B Sales',
  });
  assert.ok(explanation.includes('merged source records contain conflicting professional fields'));
});

test('Phase 06 Unit 4: Deterministic ranking tie-breaking and unranked ordering', () => {
  const base: ProfileAiAnalysis = {
    analysisId: 'a1',
    runId: 'run-1',
    datasetId: 'ds-1',
    resolvedProfileId: 'rp-b',
    modelId: 'mock',
    modelRevision: 'r1',
    embeddingAlgorithm: 'mock',
    prototypeLibraryVersion: 'taxonomy-v1.0.0',
    rankingConfigVersion: 'ranking-v1.0.0',
    status: 'completed',
    primaryCategory: 'school_education_consultant',
    primaryCategoryLabel: 'School / Education Consultant',
    secondaryCategories: [],
    competingNegativeCategory: null,
    classificationAmbiguous: false,
    topCategoryDiagnostics: [],
    dimensions: [
      {
        key: 'school_ecosystem_relevance',
        label: 'School Ecosystem Relevance',
        weight: 0.35,
        status: 'assessed',
        rawPositiveSimilarity: 0.7,
        rawNegativeSimilarity: 0.1,
        contrastiveMargin: 0.6,
        normalizedValue: 0.9,
        contribution: 31.5,
        evidenceRefIds: [],
        note: 'Assessed',
      },
      {
        key: 'decision_maker_access',
        label: 'Decision-Maker Access',
        weight: 0.25,
        status: 'assessed',
        rawPositiveSimilarity: 0.7,
        rawNegativeSimilarity: 0.1,
        contrastiveMargin: 0.6,
        normalizedValue: 0.8,
        contribution: 20,
        evidenceRefIds: [],
        note: 'Assessed',
      },
      {
        key: 'multi_school_involvement',
        label: 'Multi-School Involvement',
        weight: 0.2,
        status: 'assessed',
        rawPositiveSimilarity: 0.7,
        rawNegativeSimilarity: 0.1,
        contrastiveMargin: 0.6,
        normalizedValue: 0.8,
        contribution: 16,
        evidenceRefIds: [],
        note: 'Assessed',
      },
      {
        key: 'target_role_alignment',
        label: 'Target Role Alignment',
        weight: 0.15,
        status: 'assessed',
        rawPositiveSimilarity: 0.7,
        rawNegativeSimilarity: 0.1,
        contrastiveMargin: 0.6,
        normalizedValue: 0.8,
        contribution: 12,
        evidenceRefIds: [],
        note: 'Assessed',
      },
      {
        key: 'topic_engagement_relevance',
        label: 'Topic Engagement Relevance',
        weight: 0.05,
        status: 'assessed',
        rawPositiveSimilarity: 0.7,
        rawNegativeSimilarity: null,
        contrastiveMargin: null,
        normalizedValue: 0.8,
        contribution: 4,
        evidenceRefIds: [],
        note: 'Assessed',
      },
    ],
    unroundedRelevanceScore: 83.5,
    relevanceScore: 83.5,
    supportedScoreRange: { min: 83.5, max: 83.5 },
    relevanceBand: 'high',
    evidenceConfidence: {
      index: 80,
      band: 'high',
      availableFieldCount: 4,
      totalExpectedFields: 4,
      assessedDimensionCount: 5,
      classificationAmbiguous: false,
      hasFieldConflicts: false,
      missingEvidence: [],
      conflictWarnings: [],
      manualReviewRecommended: false,
      manualReviewReasons: [],
      methodologyNote: 'Heuristic.',
    },
    explanation: 'Grounded.',
    evidenceReferences: [],
    missingInformationWarnings: [],
    conflictWarnings: [],
    manualReviewRecommended: false,
    rank: null,
    analysedAt: '2026-12-01T12:00:00.000Z',
    processingDurationMs: 2,
    error: null,
  };

  const higherScore = { ...base, resolvedProfileId: 'rp-z', unroundedRelevanceScore: 84.1, relevanceScore: 84.1 };
  const tieHigherConf = {
    ...base,
    resolvedProfileId: 'rp-c',
    evidenceConfidence: { ...base.evidenceConfidence, index: 90 },
  };
  const tieLowerId = { ...base, resolvedProfileId: 'rp-a' };
  const unrankedInsuff = {
    ...base,
    resolvedProfileId: 'rp-0',
    status: 'insufficient_evidence' as const,
    unroundedRelevanceScore: null,
    relevanceScore: null,
    relevanceBand: 'insufficient_evidence' as const,
  };
  const unrankedFailed = {
    ...base,
    resolvedProfileId: 'rp-f',
    status: 'failed' as const,
    unroundedRelevanceScore: null,
    relevanceScore: null,
    relevanceBand: 'analysis_failed' as const,
  };

  const sorted = [unrankedFailed, tieLowerId, unrankedInsuff, base, higherScore, tieHigherConf].sort(
    compareProfileAnalysesForRanking
  );
  assert.deepEqual(
    sorted.map((s) => s.resolvedProfileId),
    ['rp-z', 'rp-c', 'rp-a', 'rp-b', 'rp-0', 'rp-f']
  );
});

test('Phase 06 Unit 5: BoundedAnalysisStore isolation, dataset invalidation, concurrency lock, partial failure isolation, and model unavailability', async () => {
  const datasetStore = new BoundedDatasetStore();
  const providerRegistry = new ProviderRegistry(datasetStore);
  const runStore = new BoundedRunStore(datasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, datasetStore, runStore);
  const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);

  const sessionA = 'sess-p6-a';
  const sessionB = 'sess-p6-b';
  providerRegistry.testProvider.activateForSession(sessionA);
  providerRegistry.testProvider.activateForSession(sessionB);

  const runA = await discoveryService.executeDiscovery(sessionA, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });

  // 5a. Controlled model unavailability preserves Phase 05 run cleanly
  const unavailableRegistry = new AiModelRegistry(makeMockEmbeddingProvider({ failInit: true }));
  const unavailableService = new SemanticRankingService(
    unavailableRegistry,
    datasetStore,
    runStore,
    analysisStore
  );
  await assert.rejects(
    () => unavailableService.analyseRun(sessionA, runA.runId),
    (err: unknown) => err instanceof AiEngineError && err.code === 'MODEL_UNAVAILABLE'
  );
  assert.ok(runStore.getRun(sessionA, runA.runId) !== null);
  assert.equal(analysisStore.getAnalysisForRun(sessionA, runA.runId), null);

  // 5b. Per-profile inference error isolates failed profile without aborting other profiles
  const partialRegistry = new AiModelRegistry(
    makeMockEmbeddingProvider({ failOnSubstring: 'multi-academy' })
  );
  const partialService = new SemanticRankingService(
    partialRegistry,
    datasetStore,
    runStore,
    analysisStore
  );
  const partialAnalysis = await partialService.analyseRun(sessionA, runA.runId, {
    forceReanalyse: true,
  });
  assert.equal(partialAnalysis.totalExtractedProfiles, runA.profiles.length);
  assert.ok(partialAnalysis.failedAnalysisCount > 0);
  assert.ok(partialAnalysis.analysedSuccessCount > 0);
  assert.equal(partialAnalysis.status, 'partial');
  assert.equal(
    partialAnalysis.analysedSuccessCount +
      partialAnalysis.insufficientEvidenceCount +
      partialAnalysis.failedAnalysisCount,
    runA.profiles.length
  );

  // 5c. Session isolation: Session B cannot access Session A's analysis
  assert.equal(analysisStore.getAnalysisForRun(sessionB, runA.runId), null);

  // 5d. Concurrency lock prevents overlapping analysis on same session
  analysisStore.acquireAnalysisLock(sessionA);
  assert.throws(
    () => analysisStore.acquireAnalysisLock(sessionA),
    (err: unknown) => err instanceof AiEngineError && err.code === 'ANALYSIS_IN_PROGRESS'
  );
  analysisStore.releaseAnalysisLock(sessionA);

  // 5e. Dataset removal invalidates stored analysis
  datasetStore.deleteActiveDataset(sessionA);
  assert.equal(analysisStore.getAnalysisForRun(sessionA, runA.runId), null);

  // 5f. Frontend sessionLogic derives metrics honestly from activeAnalysis and resets on dataset change
  const initialState = createInitialWorkspaceState('sess-ui');
  const activeRunSummary = toActiveRunSummary(runA);
  const activeAnalysisSummary = toActiveAnalysisSummary(partialAnalysis);
  const withAnalysis = {
    ...initialState,
    activeRunId: runA.runId,
    activeRun: activeRunSummary,
    activeAnalysis: activeAnalysisSummary,
  };
  const metrics = deriveOverviewMetrics(withAnalysis);
  assert.equal(metrics.highRelevanceProfiles, String(activeAnalysisSummary.highRelevanceCount));
  const readiness = deriveDataReadiness(withAnalysis);
  const aiReadiness = readiness.find((r) => r.id === 'ai_ranking');
  assert.ok(aiReadiness && aiReadiness.statusLabel !== 'Pending Phase 06');

  const cleared = workspaceReducer(withAnalysis, {
    type: 'SET_ACTIVE_DATASET',
    dataset: null,
  });
  assert.equal(cleared.activeAnalysis, null);
  assert.equal(cleared.activeRun, null);
});

// ============================================================================
// SUITE B — GENUINE PRETRAINED TRANSFORMER INTEGRATION TESTS
// ============================================================================

const sharedRealModelRegistry = new AiModelRegistry();

test('Phase 06 Integration 1: Real Xenova/all-MiniLM-L6-v2 smoke test verifies 384-dim embeddings, determinism, and semantic separation', async () => {
  clearPrototypeEmbeddingCache();
  const report = await sharedRealModelRegistry.runSmokeTest(true);
  assert.equal(report.passed, true, `Smoke test failed: ${report.error ?? 'unknown'}`);
  assert.equal(report.modelId, AI_PRIMARY_MODEL_ID);
  assert.equal(report.embeddingDimension, AI_EMBEDDING_DIMENSION);
  assert.equal(report.repeatabilityMaxAbsDiff, 0);

  const simAB = report.pairwiseSimilarities.find((p) => p.pair === 'A vs B')?.cosineSimilarity ?? 0;
  const simAC = report.pairwiseSimilarities.find((p) => p.pair === 'A vs C')?.cosineSimilarity ?? 0;
  const simAD = report.pairwiseSimilarities.find((p) => p.pair === 'A vs D')?.cosineSimilarity ?? 0;
  assert.ok(
    simAB > simAC && simAB > simAD,
    `Expected sim(A,B)=${simAB} > sim(A,C)=${simAC} and sim(A,D)=${simAD}`
  );
  console.log(
    `[Phase 06 Smoke Test] model=${report.modelId} dim=${report.embeddingDimension} init=${report.initializationDurationMs}ms infer=${report.inferenceDurationMs}ms sim(A,B)=${simAB} sim(A,C)=${simAC} sim(A,D)=${simAD}`
  );
});

test('Phase 06 Integration 2 (Section 31 Mandatory E2E): Real K12 B2B Sales 6-stage discovery & semantic AI ranking on synthetic fixture', async () => {
  const datasetStore = new BoundedDatasetStore();
  const providerRegistry = new ProviderRegistry(datasetStore);
  const runStore = new BoundedRunStore(datasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, datasetStore, runStore);
  const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);
  const rankingService = new SemanticRankingService(
    sharedRealModelRegistry,
    datasetStore,
    runStore,
    analysisStore
  );

  const sessionId = 'sess-e2e-k12';
  providerRegistry.testProvider.activateForSession(sessionId);

  const run = await discoveryService.executeDiscovery(sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });

  // Verify Phase 05 baseline counts remain 100% untouched
  assert.equal(run.counts.eligibleMatchingPosts, 6);
  assert.equal(run.counts.selectedDiscoveredPosts, 5);
  assert.equal(run.counts.retrievedCommentEvents, 41);
  assert.equal(run.counts.duplicateCommentEvents, 0);
  assert.equal(run.counts.resolvedUniqueProfiles, 34);
  assert.equal(run.counts.identityMergeCount, 2);
  assert.equal(run.counts.unresolvedCommenterRecords, 0);
  assert.equal(run.counts.relationshipCount, 39);
  assert.equal(run.status, 'partial');

  // Execute genuine Transformer semantic AI analysis
  const analysis = await rankingService.analyseRun(sessionId, run.runId);
  assert.equal(analysis.modelId, AI_PRIMARY_MODEL_ID);
  assert.equal(analysis.isFallbackModel, false);
  assert.equal(analysis.embeddingDimension, AI_EMBEDDING_DIMENSION);
  assert.equal(analysis.totalExtractedProfiles, 34);
  assert.equal(analysis.failedAnalysisCount, 0);
  assert.equal(
    analysis.analysedSuccessCount +
      analysis.insufficientEvidenceCount +
      analysis.failedAnalysisCount,
    34
  );
  assert.equal(analysis.rankedProfileCount, analysis.analysedSuccessCount);

  // Stage 01-03 preserved, Stage 04-06 updated
  assert.equal(analysis.stages.length, 6);
  assert.equal(analysis.stages[3].status, 'completed');
  assert.equal(analysis.stages[4].status, 'completed');
  // Stage 06 remains partial because Phase 05 source comment coverage is partial!
  assert.equal(analysis.stages[5].status, 'partial');

  // Verify contiguous ranks 1..rankedProfileCount & monotonic non-increasing unrounded scores
  const ranked = analysis.profileAnalyses.filter((p) => p.rank !== null);
  const unranked = analysis.profileAnalyses.filter((p) => p.rank === null);
  assert.equal(ranked.length, analysis.rankedProfileCount);
  for (let i = 0; i < ranked.length; i++) {
    assert.equal(ranked[i].rank, i + 1);
    assert.ok(ranked[i].unroundedRelevanceScore !== null);
    if (i > 0) {
      assert.ok(
        (ranked[i - 1].unroundedRelevanceScore as number) >=
          (ranked[i].unroundedRelevanceScore as number) - 1e-9,
        `Ranking must be monotonically non-increasing at index ${i}`
      );
    }
    // Every ranked item must have verifiable evidence references and explanation
    assert.ok(ranked[i].explanation.length > 20);
    assert.ok(ranked[i].evidenceReferences.length > 0);
  }
  for (const item of unranked) {
    assert.equal(item.relevanceScore, null);
    assert.equal(item.manualReviewRecommended, true);
  }

  // Repeated analysis determinism check (Section 32.10)
  const cachedRepeat = await rankingService.analyseRun(sessionId, run.runId, {
    forceReanalyse: false,
  });
  assert.equal(cachedRepeat.analysisRunId, analysis.analysisRunId);

  const forcedRepeat = await rankingService.analyseRun(sessionId, run.runId, {
    forceReanalyse: true,
  });
  assert.notEqual(forcedRepeat.analysisRunId, analysis.analysisRunId);
  assert.deepEqual(
    forcedRepeat.profileAnalyses.map((p) => ({
      id: p.resolvedProfileId,
      rank: p.rank,
      score: p.relevanceScore,
      cat: p.primaryCategory,
    })),
    analysis.profileAnalyses.map((p) => ({
      id: p.resolvedProfileId,
      rank: p.rank,
      score: p.relevanceScore,
      cat: p.primaryCategory,
    }))
  );

  // Print honest top 10 and bottom 5 results from the genuine Transformer run
  const profileById = new Map(run.profiles.map((p) => [p.id, p]));
  console.log(
    `\n[Phase 06 E2E K12 B2B Sales] ranked=${analysis.rankedProfileCount} insuff=${analysis.insufficientEvidenceCount} high=${analysis.highRelevanceCount} mod=${analysis.moderateRelevanceCount} low=${analysis.lowRelevanceCount} manualReview=${analysis.manualReviewCount} inferMs=${analysis.inferenceDurationMs} totalMs=${analysis.totalAnalysisDurationMs}`
  );
  console.log('--- TOP 10 RANKED ---');
  for (const item of analysis.profileAnalyses.slice(0, 10)) {
    const prof = profileById.get(item.resolvedProfileId);
    console.log(
      `#${item.rank ?? '-'} | ${item.relevanceScore?.toFixed(1) ?? 'UNR'} (${item.relevanceBand}) | conf=${item.evidenceConfidence.index} (${item.evidenceConfidence.band}) | ${item.primaryCategory} | ${prof?.name} — ${prof?.currentRole ?? 'n/a'} @ ${prof?.organisation ?? 'n/a'}`
    );
  }
  console.log('--- BOTTOM 6 ---');
  for (const item of analysis.profileAnalyses.slice(-6)) {
    const prof = profileById.get(item.resolvedProfileId);
    console.log(
      `#${item.rank ?? '-'} | ${item.relevanceScore?.toFixed(1) ?? 'UNR'} (${item.relevanceBand}) | conf=${item.evidenceConfidence.index} (${item.evidenceConfidence.band}) | ${item.primaryCategory} | ${prof?.name} — ${prof?.currentRole ?? 'n/a'} @ ${prof?.organisation ?? 'n/a'}`
    );
  }
});

test('Phase 06 Integration 3 (Section 32 Edge Cases): Alternate phrase, zero-match, JSON & CSV imports, missing context, misleading keyword vs semantic non-keyword, and conflicting roles', async () => {
  const datasetStore = new BoundedDatasetStore();
  const providerRegistry = new ProviderRegistry(datasetStore);
  const runStore = new BoundedRunStore(datasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, datasetStore, runStore);
  const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);
  const rankingService = new SemanticRankingService(
    sharedRealModelRegistry,
    datasetStore,
    runStore,
    analysisStore
  );

  // 1. Alternate phrase on synthetic fixture (related_terms)
  const sessAlt = 'sess-e2e-alt';
  providerRegistry.testProvider.activateForSession(sessAlt);
  const altRun = await discoveryService.executeDiscovery(sessAlt, {
    searchPhrase: 'school procurement',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '90d',
    matchingMode: 'related_terms',
  });
  const altAnalysis = await rankingService.analyseRun(sessAlt, altRun.runId);
  assert.equal(altAnalysis.totalExtractedProfiles, altRun.profiles.length);
  assert.equal(altAnalysis.failedAnalysisCount, 0);

  // 2. Zero-match query completes cleanly without running inference
  const zeroRun = await discoveryService.executeDiscovery(sessAlt, {
    searchPhrase: 'quantum spacecraft propulsion',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  assert.equal(zeroRun.profiles.length, 0);
  const zeroAnalysis = await rankingService.analyseRun(sessAlt, zeroRun.runId);
  assert.equal(zeroAnalysis.totalExtractedProfiles, 0);
  assert.equal(zeroAnalysis.rankedProfileCount, 0);
  assert.equal(zeroAnalysis.inferenceDurationMs, 0);
  assert.equal(zeroAnalysis.status, 'completed');

  // 3. Valid JSON import testing: semantic non-keyword relevant vs misleading-keyword unrelated vs missing-context vs conflicting-role
  const sessJson = 'sess-e2e-json';
  const jsonPayload = {
    schemaVersion: '1.0.0',
    datasetName: 'Phase 06 Semantic Edge-Case JSON',
    sourceName: 'Phase 06 Automated Test Source',
    sourceRetrievedAt: '2026-12-01T12:00:00.000Z',
    posts: [
      {
        id: 'jp-1',
        postUrl: 'https://linkedin.invalid/posts/jp-1',
        authorName: 'School Leadership Forum',
        publishedAt: '2026-11-29T10:00:00.000Z',
        contentSnippet:
          'Discussion on K12 B2B Sales, trust procurement governance, and multi-school partnerships.',
        knownCommentTotal: 5,
        commentCompleteness: 'complete',
      },
    ],
    profiles: [
      {
        id: 'jprof-semantic',
        name: 'Alistair Finch',
        profileUrl: 'https://linkedin.invalid/in/alistair-finch',
        currentRole: 'Former Headteacher & Trust Governance Mentor',
        organisation: 'Midlands Academy Governors Collective',
        location: 'Birmingham, UK',
        headlineOrSummary:
          'Mentoring headteachers and academy trustees across 16 secondary and primary schools on institutional strategy.',
        professionalEvidence:
          'Advises board chairs and executive principals across a multi-academy network.',
      },
      {
        id: 'jprof-misleading',
        name: 'Derek Vance',
        profileUrl: 'https://linkedin.invalid/in/derek-vance',
        currentRole: 'Enterprise Account Executive',
        organisation: 'PetroFreight Maritime Logistics',
        location: 'Houston, TX',
        headlineOrSummary:
          'B2B SaaS outbound sales leader closing offshore freight, refinery telemetry, and tanker routing contracts.',
        professionalEvidence:
          'Focused exclusively on maritime shipping and oilfield supply chain enterprise software.',
      },
      {
        id: 'jprof-missing',
        name: 'Jordan Patel',
        profileUrl: 'https://linkedin.invalid/in/jordan-patel',
        currentRole: null,
        organisation: null,
        location: 'Bristol, UK',
        headlineOrSummary: null,
        professionalEvidence: null,
      },
      {
        id: 'jprof-conflict-1',
        name: 'Morgan Shaw',
        profileUrl: 'https://linkedin.invalid/in/morgan-shaw',
        currentRole: 'Education Partnerships Advisor',
        organisation: 'Bridge School Network',
        location: 'Leeds, UK',
        headlineOrSummary: 'Working with school directors across 6 independent academies.',
      },
      {
        id: 'jprof-conflict-2',
        name: 'Morgan Shaw',
        profileUrl: 'https://linkedin.invalid/in/morgan-shaw?trk=feed',
        currentRole: 'Freelance Graphic Designer',
        organisation: 'PixelCraft Studio',
        location: 'Leeds, UK',
        headlineOrSummary: 'Working with school directors across 6 independent academies.',
      },
    ],
    comments: [
      {
        id: 'jc-1',
        postId: 'jp-1',
        commenterProfileId: 'jprof-semantic',
        publishedAt: '2026-11-29T11:00:00.000Z',
        content: 'Governors always prioritise safeguarding, continuity, and headteacher trust.',
      },
      {
        id: 'jc-2',
        postId: 'jp-1',
        commenterProfileId: 'jprof-misleading',
        publishedAt: '2026-11-29T11:05:00.000Z',
        content: 'Great K12 B2B Sales playbook — cold calling frameworks apply in maritime too!',
      },
      {
        id: 'jc-3',
        postId: 'jp-1',
        commenterProfileId: 'jprof-missing',
        publishedAt: '2026-11-29T11:10:00.000Z',
        content: 'Thanks for sharing this post.',
      },
      {
        id: 'jc-4',
        postId: 'jp-1',
        commenterProfileId: 'jprof-conflict-1',
        publishedAt: '2026-11-29T11:15:00.000Z',
        content: 'Multi-school alignment makes procurement smoother.',
      },
      {
        id: 'jc-5',
        postId: 'jp-1',
        commenterProfileId: 'jprof-conflict-2',
        publishedAt: '2026-11-29T11:20:00.000Z',
        content: 'Happy to connect with academy leaders.',
      },
    ],
  };

  const validatedJson = validateJsonImport({
    format: 'json',
    fileName: 'phase06-semantic-edge-cases.json',
    datasetName: 'Phase 06 Semantic Edge-Case JSON',
    content: JSON.stringify(jsonPayload),
    authorisationConfirmed: true,
    authorisationNote: 'Automated Phase 06 integration test fixture',
  });
  assert.equal(
    validatedJson.report.valid,
    true,
    `JSON validation failed: ${JSON.stringify(validatedJson.report.diagnostics)}`
  );
  assert.ok(validatedJson.dataset);
  const stagedJson = datasetStore.storeValidationCandidate(
    sessJson,
    validatedJson.dataset,
    validatedJson.report
  );
  datasetStore.commitValidationCandidate(sessJson, stagedJson.validationToken, true);

  const jsonRun = await discoveryService.executeDiscovery(sessJson, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'authorised_import',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const jsonAnalysis = await rankingService.analyseRun(sessJson, jsonRun.runId);
  const byName = new Map(
    jsonRun.profiles.map((p) => [
      p.name,
      {
        profile: p,
        analysis: jsonAnalysis.profileAnalyses.find((a) => a.resolvedProfileId === p.id)!,
      },
    ])
  );

  const semanticHit = byName.get('Alistair Finch')!;
  const misleadingHit = byName.get('Derek Vance')!;
  const missingHit = byName.get('Jordan Patel')!;
  const conflictHit = byName.get('Morgan Shaw')!;

  // Semantic non-keyword relevant profile beats misleading-keyword unrelated profile by a wide margin
  assert.ok(isPositiveCategory(semanticHit.analysis.primaryCategory));
  assert.ok(semanticHit.analysis.relevanceScore !== null);
  assert.ok(misleadingHit.analysis.relevanceScore !== null);
  assert.ok(
    (semanticHit.analysis.relevanceScore as number) >
      (misleadingHit.analysis.relevanceScore as number) + 20,
    `Expected Alistair Finch (${semanticHit.analysis.relevanceScore}) to significantly outscore Derek Vance (${misleadingHit.analysis.relevanceScore})`
  );
  assert.ok(
    (semanticHit.analysis.rank as number) < (misleadingHit.analysis.rank as number)
  );

  // Missing-context profile stays unranked with manualReviewRecommended
  assert.equal(missingHit.analysis.status, 'insufficient_evidence');
  assert.equal(missingHit.analysis.relevanceScore, null);
  assert.equal(missingHit.analysis.rank, null);
  assert.equal(missingHit.analysis.manualReviewRecommended, true);

  // Conflicting-role profile surfaces field conflict warning and manual review flag
  assert.ok(conflictHit.profile.fieldConflicts.length > 0);
  assert.equal(conflictHit.analysis.evidenceConfidence.hasFieldConflicts, true);
  assert.equal(conflictHit.analysis.manualReviewRecommended, true);
  assert.ok(conflictHit.analysis.conflictWarnings.length > 0);

  // 4. Valid CSV import runs end-to-end through extraction + semantic AI ranking
  const sessCsv = 'sess-e2e-csv';
  const csvRows = [
    'post_id,post_url,post_author,post_published_at,post_snippet,comment_id,comment_text,comment_published_at,profile_id,profile_url,profile_name,role,organisation,location,professional_summary,source_name,comment_completeness,known_comment_total',
    'cp-1,https://linkedin.invalid/posts/cp-1,EdTech Forum,2026-11-28T10:00:00Z,"K12 B2B Sales strategy for multi-academy trusts",cc-1,"School boards review district adoption carefully.",2026-11-28T11:00:00Z,cprof-1,https://linkedin.invalid/in/clara-hughes,Dr. Clara Hughes,School Trustee & Former Principal,Oakridge Schools Trust,Oxford UK,"Former principal advising 10 schools on curriculum and procurement.",Phase 06 CSV,complete,2',
    'cp-1,https://linkedin.invalid/posts/cp-1,EdTech Forum,2026-11-28T10:00:00Z,"K12 B2B Sales strategy for multi-academy trusts",cc-2,"Interesting thread.",2026-11-28T11:30:00Z,cprof-2,https://linkedin.invalid/in/samir-rao,Samir Rao,Backend Rust Engineer,CloudCrypto Exchange,Berlin DE,"Distributed ledger infrastructure engineer building DeFi nodes.",Phase 06 CSV,complete,2',
  ].join('\n');

  const validatedCsv = validateCsvImport({
    format: 'csv',
    fileName: 'phase06-csv-integration.csv',
    datasetName: 'Phase 06 CSV Integration Test',
    content: csvRows,
    authorisationConfirmed: true,
    authorisationNote: 'Automated Phase 06 CSV test',
  });
  assert.equal(
    validatedCsv.report.valid,
    true,
    `CSV validation failed: ${JSON.stringify(validatedCsv.report.diagnostics)}`
  );
  assert.ok(validatedCsv.dataset);
  const stagedCsv = datasetStore.storeValidationCandidate(
    sessCsv,
    validatedCsv.dataset,
    validatedCsv.report
  );
  datasetStore.commitValidationCandidate(sessCsv, stagedCsv.validationToken, true);

  const csvRun = await discoveryService.executeDiscovery(sessCsv, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'authorised_import',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const csvAnalysis = await rankingService.analyseRun(sessCsv, csvRun.runId);
  assert.equal(csvAnalysis.rankedProfileCount, 2);
  const topProfile = csvRun.profiles.find(
    (p) => p.id === csvAnalysis.profileAnalyses[0].resolvedProfileId
  );
  assert.equal(topProfile?.name, 'Dr. Clara Hughes');
  assert.ok(
    (csvAnalysis.profileAnalyses[0].relevanceScore as number) >
      (csvAnalysis.profileAnalyses[1].relevanceScore as number) + 20
  );
});
