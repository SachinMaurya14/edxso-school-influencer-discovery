import assert from 'node:assert/strict';
import test from 'node:test';
import { parse as parseCsvSync } from 'csv-parse/sync';
import {
  EXPORT_SCHEMA_VERSION,
  ExportRequestSchema,
  MAX_EXPORT_BYTES,
} from '../shared/exportSchemas.ts';
import type { ProfileReviewDecision } from '../shared/schemas.ts';
import { BoundedAnalysisStore } from '../server/ai/analysisStore.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import { SemanticRankingService } from '../server/ai/rankingService.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { validateCsvImport } from '../server/data/importService.ts';
import { DiscoveryService } from '../server/discovery/discoveryService.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import {
  neutralizeCsvFormula,
  serializeCsvTable,
} from '../server/exports/csvSerializer.ts';
import {
  generateExportArtifact,
  previewExport,
} from '../server/exports/exportService.ts';
import {
  ExportConcurrencyGuard,
  ExportServiceError,
  assertExportWithinSizeLimit,
  buildSafeExportFilename,
} from '../server/exports/exportValidation.ts';
import { buildAnalyticsResponse } from '../server/intelligence/analyticsService.ts';
import {
  buildNetworkGraphResponse,
  computeNetworkMetrics,
} from '../server/intelligence/networkService.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';
import {
  createInitialWorkspaceState,
  workspaceReducer,
} from '../src/features/session/sessionLogic.ts';

const sharedModelRegistry = new AiModelRegistry();

async function createRealK12AnalysedRun() {
  const datasetStore = new BoundedDatasetStore();
  const providerRegistry = new ProviderRegistry(datasetStore);
  const runStore = new BoundedRunStore(datasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, datasetStore, runStore);
  const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);
  const rankingService = new SemanticRankingService(
    sharedModelRegistry,
    datasetStore,
    runStore,
    analysisStore
  );

  const sessionId = 'sess-phase08-k12';
  providerRegistry.testProvider.activateForSession(sessionId);

  const runSummary = await discoveryService.executeDiscovery(sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const analysis = await rankingService.analyseRun(sessionId, runSummary.runId);
  const run = runStore.getRun(sessionId, runSummary.runId);
  assert.ok(run, 'Stored K12 B2B Sales discovery run must exist');

  return { run, analysis, datasetStore, providerRegistry, runStore, discoveryService, rankingService };
}

test('Phase 08.1 — Network Intelligence graph builds exact bipartite topology, metrics, filters, display limits, and unresolved groups', async () => {
  const { run, analysis } = await createRealK12AnalysedRun();
  const shortlistedIds = new Set(run.profiles.slice(0, 3).map((p) => p.id));
  const reviewDecisions: Record<string, ProfileReviewDecision> = {
    [run.profiles[0].id]: {
      profileId: run.profiles[0].id,
      status: 'relevant_for_review',
      note: 'Strong K-12 procurement leadership',
      updatedAt: new Date().toISOString(),
    },
  };

  const graph = buildNetworkGraphResponse({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
  });

  // Exact full-run topology
  assert.equal(graph.postNodes.length, run.posts.length);
  assert.equal(graph.profileNodes.length, run.profiles.length);
  assert.equal(graph.totalCounts.posts, run.posts.length);
  assert.equal(graph.totalCounts.profiles, run.profiles.length);
  assert.equal(graph.totalCounts.relationships, run.relationships.length);

  // Unique node and edge IDs
  const allNodeIds = [
    ...graph.postNodes.map((n) => n.id),
    ...graph.profileNodes.map((n) => n.id),
    ...graph.unresolvedNodes.map((n) => n.id),
  ];
  assert.equal(new Set(allNodeIds).size, allNodeIds.length, 'Node IDs must be unique');
  const allEdgeIds = graph.edges.map((e) => e.id);
  assert.equal(new Set(allEdgeIds).size, allEdgeIds.length, 'Edge IDs must be unique');

  // Strict bipartite invariant: every edge connects a post node to a profile or unresolved_group node
  const postNodeIdSet = new Set(graph.postNodes.map((n) => n.id));
  const profileNodeIdSet = new Set(graph.profileNodes.map((n) => n.id));
  const unresolvedNodeIdSet = new Set(graph.unresolvedNodes.map((n) => n.id));
  for (const edge of graph.edges) {
    assert.ok(postNodeIdSet.has(edge.sourceNodeId), `Edge source must be a post node: ${edge.sourceNodeId}`);
    if (edge.edgeKind === 'post_profile') {
      assert.ok(profileNodeIdSet.has(edge.targetNodeId), 'post_profile edge target must be a profile node');
    } else {
      assert.ok(unresolvedNodeIdSet.has(edge.targetNodeId), 'post_unresolved edge target must be an unresolved node');
    }
  }

  // Distinct post participation vs comment count separation
  const metrics = computeNetworkMetrics(run);
  assert.equal(metrics.totalPostNodes, run.posts.length);
  assert.equal(metrics.totalProfileNodes, run.profiles.length);
  assert.equal(metrics.totalRelationshipEdges, run.relationships.length);
  assert.ok(metrics.multiPostProfileCount >= 1, 'K12 fixture should include multi-post professionals');
  assert.equal(
    metrics.multiPostProfileCount + metrics.singlePostProfileCount,
    run.profiles.length
  );

  // Multi-post filter
  const multiOnly = buildNetworkGraphResponse({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    filters: { multiPostOnly: true },
  });
  assert.equal(multiOnly.profileNodes.length, metrics.multiPostProfileCount);
  assert.ok(multiOnly.profileNodes.every((p) => p.distinctPostCount >= 2));

  // Display limit enforcement (minimum clamped display limit is 10)
  const limited = buildNetworkGraphResponse({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    filters: { maxProfileNodes: 10 },
  });
  assert.equal(limited.displayLimit.applied, true);
  assert.equal(limited.profileNodes.length, 10);
  assert.equal(limited.displayLimit.omittedProfileCount, run.profiles.length - 10);
  assert.ok(limited.displayLimit.notice && limited.displayLimit.notice.includes('10'));
});

test('Phase 08.2 — Discovery Analytics computes exact bins, null-score separation, 34/47 known-total coverage, dimensions, and symmetric overlap matrix', async () => {
  const { run, analysis } = await createRealK12AnalysedRun();
  const shortlistedIds = new Set(run.profiles.slice(0, 4).map((p) => p.id));

  const analytics = buildAnalyticsResponse({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
  });

  // Run summary & score bins
  assert.equal(analytics.runSummary.selectedPosts, run.posts.length);
  assert.equal(analytics.runSummary.uniqueResolvedProfiles, run.profiles.length);
  assert.equal(
    analytics.relevanceDistribution.rankedCount + analytics.relevanceDistribution.unrankedCount,
    run.profiles.length
  );
  const binSum = analytics.relevanceDistribution.bins.reduce((acc, b) => acc + b.count, 0);
  assert.equal(
    binSum,
    analytics.relevanceDistribution.rankedCount,
    'Mutually exclusive score bins must sum strictly to rankedCount (excluding null/unranked)'
  );
  assert.ok(
    analytics.relevanceDistribution.meanScore !== null &&
      analytics.relevanceDistribution.medianScore !== null
  );

  // Primary category reconciliation vs multi-label secondary
  const primarySum = analytics.categoryDistribution.items.reduce((acc, c) => acc + c.primaryCount, 0);
  assert.equal(primarySum, analytics.categoryDistribution.analysedCount);
  assert.equal(
    analytics.categoryDistribution.positivePrimaryTotal +
      analytics.categoryDistribution.negativeOrUncertainPrimaryTotal,
    analytics.categoryDistribution.analysedCount
  );

  // Scatter plot omits unranked profiles
  assert.equal(
    analytics.evidenceConfidence.scatterPoints.length,
    analytics.relevanceDistribution.rankedCount
  );
  assert.equal(
    analytics.evidenceConfidence.unrankedExcludedFromScatter,
    analytics.relevanceDistribution.unrankedCount
  );

  // 5-dimension scoring weights sum to 1.0
  assert.equal(analytics.dimensionAnalytics.dimensions.length, 5);
  const weightSum = analytics.dimensionAnalytics.dimensions.reduce((acc, d) => acc + d.weight, 0);
  assert.ok(Math.abs(weightSum - 1.0) < 0.001);
  for (const dim of analytics.dimensionAnalytics.dimensions) {
    assert.equal(
      dim.assessableCount + dim.missingOrUnknownCount,
      analytics.dimensionAnalytics.rankedPopulationCount
    );
  }

  // Dynamic supported coverage derivation (34/47 across the 4 known-total posts; 1 unknown-total post excluded)
  assert.equal(analytics.postCoverage.knownTotalPostsIncluded, 4);
  assert.equal(analytics.postCoverage.knownTotalPostsExcluded, 1);
  assert.equal(analytics.postCoverage.supportedRetrievedNumerator, 34);
  assert.equal(analytics.postCoverage.supportedKnownDenominator, 47);
  assert.equal(analytics.postCoverage.supportedCoveragePercent, 72.3);

  // Symmetric overlap matrix with diagonal equal to each post's uniqueResolvedCommenterCount
  const { posts: matrixPosts, cells } = analytics.crossPostParticipation.overlapMatrix;
  assert.equal(matrixPosts.length, run.posts.length);
  for (let i = 0; i < matrixPosts.length; i += 1) {
    assert.equal(cells[i][i], matrixPosts[i].uniqueProfileCount);
    for (let j = 0; j < matrixPosts.length; j += 1) {
      assert.equal(cells[i][j], cells[j][i], 'Overlap matrix must be symmetric');
    }
  }

  // Shortlisted scope filter
  const shortlistAnalytics = buildAnalyticsResponse({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    filters: { scope: 'shortlisted' },
  });
  assert.equal(shortlistAnalytics.appliedFilters.isFiltered, true);
  assert.equal(shortlistAnalytics.appliedFilters.filteredProfileCount, 4);
  assert.equal(shortlistAnalytics.runSummary.uniqueResolvedProfiles, run.profiles.length);
});

test('Phase 08.3 — Complete, Shortlist, and Extraction-only JSON exports enforce schema v1.0.0, referential closure, review-note privacy, and zero secret leaks', async () => {
  const { run, analysis } = await createRealK12AnalysedRun();
  const shortlistedIds = new Set(run.profiles.slice(0, 2).map((p) => p.id));
  const secretNote = 'Internal analyst note — do not export unless opted in';
  const reviewDecisions: Record<string, ProfileReviewDecision> = {
    [run.profiles[0].id]: {
      profileId: run.profiles[0].id,
      status: 'relevant_for_review',
      note: secretNote,
      updatedAt: new Date().toISOString(),
    },
  };

  // 1. Complete JSON (default: review notes excluded)
  const completeArtifact = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    request: ExportRequestSchema.parse({
      format: 'json',
      scope: 'complete',
      recordType: 'bundle',
    }),
  });
  const completeText = completeArtifact.buffer.toString('utf8');
  assert.ok(!completeText.includes(secretNote), 'Review notes must be excluded by default');
  assert.ok(!completeText.includes('edxso_sid'), 'Session cookies must never appear in export');
  assert.ok(
    !completeText.includes('"embeddingVector"') && !completeText.includes('"embeddings"'),
    'Raw embedding vectors must never appear in export'
  );

  const parsedComplete = JSON.parse(completeText);
  assert.equal(parsedComplete.schemaVersion, EXPORT_SCHEMA_VERSION);
  assert.equal(parsedComplete.posts.length, run.posts.length);
  assert.equal(parsedComplete.professionals.length, run.profiles.length);
  assert.equal(parsedComplete.comments.length, run.comments.length);
  assert.equal(parsedComplete.relationships.length, run.relationships.length);
  assert.equal(parsedComplete.analysisResults.length, analysis.profileAnalyses.length);
  assert.equal(parsedComplete.exportMetadata.includeReviewNotes, false);

  // Verify internal referential integrity in complete JSON
  const postIds = new Set(parsedComplete.posts.map((p: { postId: string }) => p.postId));
  const profIds = new Set(
    parsedComplete.professionals.map((p: { profileId: string }) => p.profileId)
  );
  for (const rel of parsedComplete.relationships) {
    assert.ok(postIds.has(rel.postId), 'Relationship postId must exist in exported posts');
    assert.ok(
      profIds.has(rel.resolvedProfileId),
      'Relationship resolvedProfileId must exist in exported professionals'
    );
  }

  // 2. Shortlist JSON with review notes opted in — verify strict subset closure
  const shortlistArtifact = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    request: ExportRequestSchema.parse({
      format: 'json',
      scope: 'shortlist',
      recordType: 'bundle',
      includeReviewNotes: true,
    }),
  });
  const shortlistText = shortlistArtifact.buffer.toString('utf8');
  assert.ok(shortlistText.includes(secretNote), 'Review note should be included when opted in');
  const parsedShortlist = JSON.parse(shortlistText);
  assert.equal(parsedShortlist.exportMetadata.isSubset, true);
  assert.equal(parsedShortlist.professionals.length, 2);
  assert.equal(
    parsedShortlist.extractionSummary.wholeRunCounts.resolvedUniqueProfiles,
    run.profiles.length
  );
  assert.equal(parsedShortlist.exportMetadata.recordCounts.exportedProfessionals, 2);
  const subProfIds = new Set(
    parsedShortlist.professionals.map((p: { profileId: string }) => p.profileId)
  );
  for (const c of parsedShortlist.comments) {
    assert.ok(
      subProfIds.has(c.resolvedProfileId),
      'Shortlist JSON comments must belong strictly to shortlisted profiles'
    );
  }

  // 3. Extraction-only JSON when analysis is null
  const extractionOnly = generateExportArtifact({
    run,
    analysis: null,
    shortlistedIds,
    reviewDecisions,
    request: ExportRequestSchema.parse({
      format: 'json',
      scope: 'complete',
      recordType: 'bundle',
    }),
  });
  const parsedExtraction = JSON.parse(extractionOnly.buffer.toString('utf8'));
  assert.equal(parsedExtraction.analysisSummary.status, 'unavailable');
  assert.equal(parsedExtraction.modelMetadata, null);
  assert.equal(parsedExtraction.analysisResults.length, 0);
  assert.equal(parsedExtraction.professionals.length, run.profiles.length);
});

test('Phase 08.4 — All 4 CSV tables parse cleanly with csv-parse/sync, preserve relational joins, BOM, null cells, and formula-injection neutralization', async () => {
  const { run, analysis } = await createRealK12AnalysedRun();
  const shortlistedIds = new Set(run.profiles.slice(0, 3).map((p) => p.id));

  // Formula neutralization unit checks (untrusted text vs numeric literals)
  assert.equal(neutralizeCsvFormula('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(neutralizeCsvFormula('+cmd|\' /C calc\'!A0'), "'+cmd|' /C calc'!A0");
  assert.equal(neutralizeCsvFormula('-2+3'), "'-2+3");
  assert.equal(neutralizeCsvFormula('@HYPERLINK("http://evil")'), '\'@HYPERLINK("http://evil")');
  assert.equal(neutralizeCsvFormula('   =1+1'), "'   =1+1");
  assert.equal(neutralizeCsvFormula('\t=1+1'), "'\t=1+1");
  assert.equal(neutralizeCsvFormula('\r=1+1'), "'\r=1+1");
  assert.equal(neutralizeCsvFormula('Dr. Elena Vance'), 'Dr. Elena Vance');

  // Verify numeric cells remain unprefixed numbers while tricky Unicode/quoted/multiline text round-trips
  const syntheticCsv = serializeCsvTable({
    headers: ['name', 'score', 'missing_score', 'comment'],
    rows: [
      [
        { kind: 'text', value: '=HYPERLINK("bad")' },
        { kind: 'number', value: 88 },
        { kind: 'number', value: null },
        { kind: 'text', value: 'Line 1, "quoted" & café\nLine 2' },
      ],
      [
        { kind: 'text', value: 'Regular Name' },
        { kind: 'number', value: 0 },
        { kind: 'number', value: null },
        { kind: 'text', value: '+123456' },
      ],
    ],
    includeBom: true,
  });
  assert.ok(syntheticCsv.startsWith('\uFEFF'), 'UTF-8 BOM must be prepended when includeBom is true');
  const parsedSynthetic = parseCsvSync(syntheticCsv, {
    columns: true,
    bom: true,
    relax_column_count: false,
  }) as Array<Record<string, string>>;
  assert.equal(parsedSynthetic.length, 2);
  assert.equal(parsedSynthetic[0].name, '\'=HYPERLINK("bad")');
  assert.equal(parsedSynthetic[0].score, '88');
  assert.equal(parsedSynthetic[0].missing_score, '');
  assert.equal(parsedSynthetic[0].comment, 'Line 1, "quoted" & café\nLine 2');
  assert.equal(parsedSynthetic[1].score, '0');
  assert.equal(parsedSynthetic[1].comment, "'+123456");

  // Generate and parse all 4 real K12 CSV tables + Shortlist CSV
  const professionalsCsv = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'professionals',
      includeBom: true,
    }),
  });
  const postsCsv = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'posts',
      includeBom: true,
    }),
  });
  const commentsCsv = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'comments',
      includeBom: false,
    }),
  });
  const relationshipsCsv = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'relationships',
      includeBom: true,
    }),
  });
  const shortlistCsv = generateExportArtifact({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'shortlist',
      recordType: 'professionals',
      includeBom: true,
    }),
  });

  assert.ok(professionalsCsv.buffer.toString('utf8').startsWith('\uFEFF'));
  assert.ok(!commentsCsv.buffer.toString('utf8').startsWith('\uFEFF'));

  const profRows = parseCsvSync(professionalsCsv.buffer.toString('utf8'), {
    columns: true,
    bom: true,
    relax_column_count: false,
  }) as Array<Record<string, string>>;
  const postRows = parseCsvSync(postsCsv.buffer.toString('utf8'), {
    columns: true,
    bom: true,
    relax_column_count: false,
  }) as Array<Record<string, string>>;
  const commentRows = parseCsvSync(commentsCsv.buffer.toString('utf8'), {
    columns: true,
    bom: false,
    relax_column_count: false,
  }) as Array<Record<string, string>>;
  const relRows = parseCsvSync(relationshipsCsv.buffer.toString('utf8'), {
    columns: true,
    bom: true,
    relax_column_count: false,
  }) as Array<Record<string, string>>;
  const shortRows = parseCsvSync(shortlistCsv.buffer.toString('utf8'), {
    columns: true,
    bom: true,
    relax_column_count: false,
  }) as Array<Record<string, string>>;

  assert.equal(profRows.length, run.profiles.length);
  assert.equal(postRows.length, run.posts.length);
  assert.equal(commentRows.length, run.comments.length);
  assert.equal(relRows.length, run.relationships.length);
  assert.equal(shortRows.length, 3);

  // Verify relational join keys across all 4 CSV tables
  const postIdSet = new Set(postRows.map((r) => r.post_id));
  const profIdSet = new Set(profRows.map((r) => r.profile_id));
  for (const rel of relRows) {
    assert.equal(rel.discovery_run_id, run.runId);
    assert.ok(postIdSet.has(rel.post_id), 'Relationships CSV post_id must join to Posts CSV');
    assert.ok(
      profIdSet.has(rel.resolved_profile_id),
      'Relationships CSV resolved_profile_id must join to Professionals CSV profile_id'
    );
  }

  // Verify unranked profile has empty string relevance_score (not "0")
  const unrankedAnalysis = analysis.profileAnalyses.find((a) => a.relevanceScore === null);
  if (unrankedAnalysis) {
    const matchingRow = profRows.find(
      (r) => r.profile_id === unrankedAnalysis.resolvedProfileId
    );
    assert.ok(matchingRow, 'Unranked profile must remain in Professionals CSV');
    assert.equal(matchingRow.relevance_score, '');
    assert.equal(matchingRow.rank, '');
  }
});

test('Phase 08.5 — Security validation, staleness 409, empty shortlist 400, size cap 413, concurrency 429, zero-match run, and custom import', async () => {
  const { run, analysis, datasetStore, runStore, discoveryService } =
    await createRealK12AnalysedRun();

  // Invalid format/recordType combinations rejected by Zod
  assert.equal(
    ExportRequestSchema.safeParse({ format: 'json', scope: 'complete', recordType: 'posts' }).success,
    false
  );
  assert.equal(
    ExportRequestSchema.safeParse({ format: 'csv', scope: 'complete', recordType: 'bundle' }).success,
    false
  );

  // Safe filename generation strips unsafe characters
  const safeName = buildSafeExportFilename({
    format: 'csv',
    scope: 'complete',
    recordType: 'professionals',
    runId: '../run_bad;name/../../etc',
    timestampIso: '2026-12-06T12:00:00.000Z',
  });
  assert.ok(!safeName.includes('..') && !safeName.includes('/') && safeName.endsWith('.csv'));

  // Staleness 409 on mismatched datasetId or analysisRunId
  assert.throws(
    () =>
      generateExportArtifact({
        run,
        analysis,
        shortlistedIds: new Set(),
        reviewDecisions: {},
        request: ExportRequestSchema.parse({
          format: 'csv',
          scope: 'complete',
          recordType: 'professionals',
          expectedDatasetId: 'stale-dataset-id',
        }),
      }),
    (err: unknown) => err instanceof ExportServiceError && err.statusCode === 409
  );
  assert.throws(
    () =>
      generateExportArtifact({
        run,
        analysis,
        shortlistedIds: new Set(),
        reviewDecisions: {},
        request: ExportRequestSchema.parse({
          format: 'json',
          scope: 'complete',
          recordType: 'bundle',
          expectedAnalysisRunId: 'stale-analysis-id',
        }),
      }),
    (err: unknown) => err instanceof ExportServiceError && err.statusCode === 409
  );

  // Empty shortlist export rejected with 400
  assert.throws(
    () =>
      generateExportArtifact({
        run,
        analysis,
        shortlistedIds: new Set(),
        reviewDecisions: {},
        request: ExportRequestSchema.parse({
          format: 'csv',
          scope: 'shortlist',
          recordType: 'professionals',
        }),
      }),
    (err: unknown) =>
      err instanceof ExportServiceError &&
      err.statusCode === 400 &&
      err.code === 'EMPTY_SHORTLIST_EXPORT'
  );

  // Export size cap (10 MiB) throws 413
  assert.throws(
    () => assertExportWithinSizeLimit(MAX_EXPORT_BYTES + 1, MAX_EXPORT_BYTES),
    (err: unknown) => err instanceof ExportServiceError && err.statusCode === 413
  );

  // Concurrency guard throws 429 on overlapping export in same session and releases cleanly
  const guard = new ExportConcurrencyGuard();
  guard.acquire('sess-lock-test');
  assert.throws(
    () => guard.acquire('sess-lock-test'),
    (err: unknown) => err instanceof ExportServiceError && err.statusCode === 429
  );
  guard.release('sess-lock-test');
  assert.doesNotThrow(() => guard.acquire('sess-lock-test'));
  guard.release('sess-lock-test');

  // Zero-match discovery run -> valid analytics & documented metadata-only JSON / header-only CSV
  const zeroSummary = await discoveryService.executeDiscovery('sess-phase08-k12', {
    searchPhrase: 'Nonexistent Quantum Aerospace Phrase 9999',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const zeroRun = runStore.getRun('sess-phase08-k12', zeroSummary.runId);
  assert.ok(zeroRun && zeroRun.posts.length === 0);

  const zeroAnalytics = buildAnalyticsResponse({
    run: zeroRun,
    analysis: null,
    shortlistedIds: new Set(),
    reviewDecisions: {},
  });
  assert.equal(zeroAnalytics.runSummary.selectedPosts, 0);
  assert.equal(zeroAnalytics.postCoverage.supportedKnownDenominator, null);

  const zeroPreview = previewExport({
    run: zeroRun,
    analysis: null,
    shortlistedIds: new Set(),
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'professionals',
    }),
  });
  assert.ok(zeroPreview.emptyExportWarning && zeroPreview.counts.exportedRows === 0);

  const zeroCsv = generateExportArtifact({
    run: zeroRun,
    analysis: null,
    shortlistedIds: new Set(),
    reviewDecisions: {},
    request: ExportRequestSchema.parse({
      format: 'csv',
      scope: 'complete',
      recordType: 'professionals',
    }),
  });
  const zeroCsvRows = parseCsvSync(zeroCsv.buffer.toString('utf8'), {
    columns: true,
    bom: true,
  });
  assert.equal(zeroCsvRows.length, 0);

  // Custom CSV import with fewer than 5 posts (2 posts) + multi-post professional -> works end-to-end
  const importSession = 'sess-phase08-import';
  const recentIso1 = new Date(Date.now() - 2 * 86400000).toISOString();
  const recentIso2 = new Date(Date.now() - 3 * 86400000).toISOString();
  const commentIso1 = new Date(Date.now() - 86400000).toISOString();
  const commentIso2 = new Date(Date.now() - 80000000).toISOString();
  const customCsv = [
    'post_id,post_url,post_author,post_published_at,post_snippet,comment_id,comment_text,comment_published_at,profile_id,profile_url,profile_name,role,organisation,location,summary,source_name,comment_completeness,known_comment_total',
    `imp-post-1,https://www.linkedin.invalid/feed/update/imp-1,R. Patel,${recentIso1},"Discussion on K12 B2B Sales across multi-academy trusts.",imp-c-1,"Our academy trust evaluates EdTech vendors every spring.",${commentIso1},imp-prof-1,https://www.linkedin.invalid/in/maya-lin,Maya Lin,Director of Curriculum,Northstar Schools Trust,"Chicago, IL",Advising 8 K-12 schools on curriculum procurement.,Authorised Export Fixture,partial,2`,
    `imp-post-2,https://www.linkedin.invalid/feed/update/imp-2,S. Kim,${recentIso2},"K12 B2B Sales procurement budget cycle notes.",imp-c-3,"Following up on multi-school district procurement.",${commentIso2},imp-prof-1,https://www.linkedin.invalid/in/maya-lin,Maya Lin,Director of Curriculum,Northstar Schools Trust,"Chicago, IL",Advising 8 K-12 schools on curriculum procurement.,Authorised Export Fixture,complete,1`,
  ].join('\n');

  const validated = validateCsvImport({
    format: 'csv',
    fileName: 'mini-import.csv',
    datasetName: 'Phase08 Mini Authorised Import',
    content: customCsv,
    authorisationConfirmed: true,
    authorisationNote: 'User-owned authorised CSV fixture for Phase 08 testing.',
  });
  assert.ok(validated.dataset, `Expected valid CSV import; diagnostics: ${JSON.stringify(validated.report.diagnostics)}`);
  datasetStore.setActiveDataset(importSession, validated.dataset);
  const importRunSummary = await discoveryService.executeDiscovery(importSession, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'authorised_import',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const importRun = runStore.getRun(importSession, importRunSummary.runId);
  assert.ok(importRun);
  assert.equal(importRun.posts.length, 2);
  assert.equal(importRun.profiles.length, 1);

  const importGraph = buildNetworkGraphResponse({
    run: importRun,
    analysis: null,
    shortlistedIds: new Set(),
    reviewDecisions: {},
  });
  assert.equal(importGraph.postNodes.length, 2);
  assert.equal(importGraph.profileNodes.length, 1);
  assert.equal(importGraph.profileNodes[0].distinctPostCount, 2);

  // Bulk shortlist removal reducer state test
  const baseState = {
    ...createInitialWorkspaceState('sess-reducer'),
    shortlistedIds: ['p1', 'p2', 'p3'],
  };
  const afterBulk = workspaceReducer(baseState, {
    type: 'BULK_REMOVE_SHORTLIST',
    profileIds: ['p1', 'p3'],
  });
  assert.deepEqual(afterBulk.shortlistedIds, ['p2']);
});
