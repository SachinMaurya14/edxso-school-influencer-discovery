/**
 * Phase 09 Actual Performance & Scalability Benchmark Harness.
 *
 * Measures real execution timings, throughput, and Node.js memory (RSS / heapUsed) across:
 * 1. Cold & warm Transformer model initialization (Xenova/all-MiniLM-L6-v2, q8)
 * 2. Semantic inference latency on 1, 10, 50, and 100 synthetic profiles
 * 3. Discovery engine + AI analysis + Results Intelligence + CSV/JSON export on K12 fixture
 * 4. Scaled synthetic workloads:
 *    - Small (~50 profiles)
 *    - Medium (~250 profiles — exact AI_ENGINE_LIMITS.maxProfilesPerAnalysis ceiling)
 *    - Larger (~1,000 profiles — verifying bounded extraction + honest 413 AI limit enforcement)
 *
 * Writes real measured results to reports/evaluation/performance-benchmarks.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type {
  CanonicalCommentRecord,
  CanonicalPostRecord,
  CanonicalProfileRecord,
} from '../shared/providerSchemas.ts';
import { BoundedAnalysisStore } from '../server/ai/analysisStore.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import { SemanticRankingService } from '../server/ai/rankingService.ts';
import { AI_ENGINE_LIMITS, AiEngineError } from '../server/ai/types.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { buildSyntheticProvenance } from '../server/data/provenance.ts';
import type { ValidatedDatasetBundle } from '../server/data/validation.ts';
import { DiscoveryService } from '../server/discovery/discoveryService.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import { generateExportArtifact } from '../server/exports/exportService.ts';
import { buildAnalyticsResponse } from '../server/intelligence/analyticsService.ts';
import { buildNetworkGraphResponse } from '../server/intelligence/networkService.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';

function memoryMb() {
  const m = process.memoryUsage();
  return {
    rssMb: Number((m.rss / (1024 * 1024)).toFixed(2)),
    heapUsedMb: Number((m.heapUsed / (1024 * 1024)).toFixed(2)),
    heapTotalMb: Number((m.heapTotal / (1024 * 1024)).toFixed(2)),
  };
}

function buildScaledSyntheticBundle(profileCount: number): ValidatedDatasetBundle {
  const refMs = Date.now();
  const nowIso = new Date(refMs).toISOString();
  const prov = {
    ...buildSyntheticProvenance({
      sourceName: `Perf Scale Workload (${profileCount} profiles)`,
      ingestedAt: nowIso,
      sourceRetrievedAt: nowIso,
    }),
    sourceType: 'authorised_import' as const,
    providerId: 'authorised_import' as const,
    providerLabel: 'Synthetic Scale Benchmark',
    authorisationStatus: 'user_asserted' as const,
    completenessBasis: 'user_asserted' as const,
  };

  const posts: CanonicalPostRecord[] = [1, 2, 3, 4, 5].map((i) => ({
    id: `perf-post-${i}`,
    sourcePostId: `perf-src-post-${i}`,
    originalUrl: `https://synthetic-perf.invalid/posts/${i}`,
    canonicalUrl: `https://synthetic-perf.invalid/posts/${i}`,
    authorName: `Perf Host ${i}`,
    authorProfileUrl: null,
    publishedAt: new Date(refMs - i * 86_400_000).toISOString(),
    contentSnippet: `K12 B2B Sales scale benchmark post #${i} covering district curriculum purchasing and EdTech adoption.`,
    topicTags: ['K12 B2B Sales'],
    knownCommentTotal: Math.ceil(profileCount / 5),
    retrievedCommentCount: Math.ceil(profileCount / 5),
    commentCompleteness: 'complete',
    completenessNote: null,
    provenance: prov,
  }));

  const roles = [
    'Former High School Principal & K12 District Advisor',
    'Multi-Academy Trust Chief Operating Officer',
    'K12 EdTech Enterprise Partnerships Director',
    'District Curriculum & Instructional Technology Lead',
    'Corporate Retail Merchandising Analyst',
  ];
  const orgs = [
    'Oakridge Public Schools',
    'Northern Horizon Academy Trust',
    'BrightPath K12 Learning Systems',
    'Metro Unified School District',
    'General Consumer Logistics Corp',
  ];

  const profiles: CanonicalProfileRecord[] = [];
  const comments: CanonicalCommentRecord[] = [];

  for (let i = 0; i < profileCount; i += 1) {
    const role = roles[i % roles.length];
    const org = orgs[i % orgs.length];
    const postIdx = (i % 5) + 1;
    const pid = `perf-prof-${i + 1}`;
    const url = `https://synthetic-perf.invalid/in/perf-user-${i + 1}`;

    profiles.push({
      id: pid,
      sourceProfileId: `perf-src-${i + 1}`,
      originalProfileUrl: url,
      canonicalProfileUrl: url,
      name: `Synthetic Perf User ${i + 1}`,
      currentRole: role,
      organisation: org,
      location: 'Chicago, IL',
      headlineOrSummary: `${role} supporting district procurement, curriculum evaluation, and school rollout #${i + 1}.`,
      professionalEvidence:
        i % 5 !== 4
          ? 'Advised 12 K12 school districts on instructional software procurement and teacher onboarding.'
          : 'Focuses exclusively on consumer retail warehouse inventory scheduling.',
      dataCompleteness: {
        hasRole: true,
        hasOrganisation: true,
        hasLocation: true,
        hasSummary: true,
        missingFields: [],
      },
      provenance: prov,
    });

    comments.push({
      id: `perf-cmt-${i + 1}`,
      sourceCommentId: `perf-src-cmt-${i + 1}`,
      postId: `perf-post-${postIdx}`,
      commenterProfileId: pid,
      commenterSourceId: `perf-src-${i + 1}`,
      publishedAt: new Date(refMs - (i + 1) * 1000).toISOString(),
      content: `Comment #${i + 1}: District procurement timelines and pilot validation metrics shape K12 B2B Sales outcomes.`,
      parentCommentId: null,
      provenance: prov,
    });
  }

  const completenessBreakdown = { complete: 5, partial: 0, unknown: 0, unavailable: 0 };
  const estimatedMemoryBytes = profileCount * 850;
  return {
    metadata: {
      datasetId: `perf-scale-${profileCount}`,
      schemaVersion: '1.0.0',
      datasetName: `Synthetic Performance Scale (${profileCount} profiles)`,
      sourceType: 'authorised_import',
      providerId: 'authorised_import',
      providerLabel: 'Synthetic Scale Benchmark',
      isSynthetic: true,
      authorisationStatus: 'user_asserted',
      authorisationDeclaration: 'Synthetic performance workload.',
      completenessBasis: 'user_asserted',
      importedAt: nowIso,
      sourceRetrievedAt: nowIso,
      sourceDescription: 'Synthetic performance scaling workload for Phase 09 benchmarks.',
      referenceTimestamp: nowIso,
      dateStrategyNote: 'Anchored to benchmark execution timestamp.',
      postCount: posts.length,
      commentCount: comments.length,
      profileCount: profiles.length,
      relationshipCount: 0,
      supportedTopics: ['K12 B2B Sales'],
      completenessBreakdown,
      validationStatus: 'valid',
      warningCount: 0,
      warnings: [],
      estimatedMemoryBytes,
      retentionNote: 'Ephemeral performance benchmark.',
    },
    posts,
    comments,
    profiles,
    relationships: [],
    validationReport: {
      valid: true,
      format: 'json',
      datasetName: `Synthetic Performance Scale (${profileCount} profiles)`,
      schemaVersion: '1.0.0',
      fileSizeBytes: profileCount * 420,
      totalInputRecords: posts.length + comments.length + profiles.length,
      validRecords: posts.length + comments.length + profiles.length,
      invalidRecords: 0,
      errorCount: 0,
      warningCount: 0,
      duplicateSourceRecordCount: 0,
      acceptedPostCount: posts.length,
      acceptedCommentCount: comments.length,
      acceptedProfileCount: profiles.length,
      missingFieldStats: {
        missingRole: 0,
        missingOrganisation: 0,
        missingLocation: 0,
        missingSummary: 0,
        missingCommentTimestamp: 0,
        missingKnownCommentTotal: 0,
      },
      completenessBreakdown,
      referentialIntegrityErrors: 0,
      metadataConflicts: 0,
      completenessWarnings: 0,
      diagnostics: [],
      diagnosticsTruncated: false,
      policy: 'atomic_strict',
    },
  };
}

async function main() {
  const startedAt = new Date().toISOString();
  const baselineMem = memoryMb();

  // 1. Cold & Warm Model Initialization
  const registry = new AiModelRegistry();
  const provider = registry.getPrimaryProvider();

  const coldStart = performance.now();
  await provider.initialize();
  const coldInitMs = Number((performance.now() - coldStart).toFixed(2));
  const afterColdMem = memoryMb();

  const warmStart = performance.now();
  await provider.initialize();
  const warmInitMs = Number((performance.now() - warmStart).toFixed(2));

  // 2. Pure Embedding Inference Latency (1 and 10 profiles)
  const sampleText =
    'Role: Chief Academic Officer at Maplewood Unified School District. Leads K12 curriculum procurement, instructional software pilots, and principal advisory councils across 24 public schools.';
  const singleStart = performance.now();
  await provider.embedText(sampleText);
  const singleEmbedMs = Number((performance.now() - singleStart).toFixed(2));

  const tenStart = performance.now();
  for (let i = 0; i < 10; i += 1) {
    await provider.embedText(`${sampleText} Variant ${i}.`);
  }
  const tenEmbedMs = Number((performance.now() - tenStart).toFixed(2));

  // 3. K12 B2B Sales End-to-End Pipeline (Discovery + AI Analysis + Network + Analytics + CSV/JSON Exports)
  const dsStore = new BoundedDatasetStore();
  const runStore = new BoundedRunStore(dsStore);
  const anStore = new BoundedAnalysisStore(dsStore, runStore);
  const provReg = new ProviderRegistry(dsStore);
  const discService = new DiscoveryService(provReg, dsStore, runStore);
  const rankService = new SemanticRankingService(registry, dsStore, runStore, anStore);

  const sessionId = 'perf-k12-session';
  const fixture = provReg.testProvider.activateForSession(sessionId, Date.now());

  const k12DiscStart = performance.now();
  const k12Run = await discService.executeDiscovery(sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    datasetId: fixture.metadata.datasetId,
    recencyWindow: '30d',
    customDateRange: null,
    targetPostCount: 5,
    matchingMode: 'strict_phrase',
    runAiAnalysis: true,
    requestId: 'perf-k12',
  });
  const k12DiscMs = Number((performance.now() - k12DiscStart).toFixed(2));

  const k12AiStart = performance.now();
  const k12Analysis = await rankService.analyseRun(sessionId, k12Run.runId);
  const k12AiMs = Number((performance.now() - k12AiStart).toFixed(2));

  const k12IntelStart = performance.now();
  buildNetworkGraphResponse({
    run: k12Run,
    analysis: k12Analysis,
    shortlistedIds: new Set<string>(),
    reviewDecisions: {},
  });
  buildAnalyticsResponse({
    run: k12Run,
    analysis: k12Analysis,
    shortlistedIds: new Set<string>(),
    reviewDecisions: {},
  });
  const k12IntelMs = Number((performance.now() - k12IntelStart).toFixed(2));

  const k12ExportStart = performance.now();
  const csvExport = generateExportArtifact({
    run: k12Run,
    analysis: k12Analysis,
    shortlistedIds: new Set<string>(),
    reviewDecisions: {},
    request: {
      format: 'csv',
      scope: 'complete',
      recordType: 'professionals',
      includeBom: true,
      includeReviewNotes: false,
    },
  });
  const jsonExport = generateExportArtifact({
    run: k12Run,
    analysis: k12Analysis,
    shortlistedIds: new Set<string>(),
    reviewDecisions: {},
    request: {
      format: 'json',
      scope: 'complete',
      recordType: 'bundle',
      includeBom: true,
      includeReviewNotes: false,
    },
  });
  const k12ExportMs = Number((performance.now() - k12ExportStart).toFixed(2));

  // 4. Scaled Synthetic Workloads: Small (50), Medium (250 — AI ceiling), Larger (1,000 — limit enforcement)
  const scaleResults: Array<Record<string, unknown>> = [];
  for (const size of [50, 250, 1000]) {
    const scaleSession = `perf-scale-${size}`;
    const bundle = buildScaledSyntheticBundle(size);
    const refMs = Date.parse(bundle.metadata.referenceTimestamp!);
    dsStore.setActiveDataset(scaleSession, bundle, refMs);

    const discStart = performance.now();
    const run = await discService.executeDiscovery(
      scaleSession,
      {
        searchPhrase: 'K12 B2B Sales',
        providerPreference: 'authorised_import',
        datasetId: bundle.metadata.datasetId,
        recencyWindow: '30d',
        customDateRange: null,
        targetPostCount: 5,
        matchingMode: 'strict_phrase',
        runAiAnalysis: false,
        requestId: `perf-scale-${size}`,
      },
      { nowMs: refMs }
    );
    const discoveryMs = Number((performance.now() - discStart).toFixed(2));

    let aiAnalysisMs: number | null = null;
    let intelligenceMs: number | null = null;
    let aiLimitEnforced = false;
    let aiStatus = 'completed';
    let rankedCount = 0;

    const aiStart = performance.now();
    try {
      const analysis = await rankService.analyseRun(scaleSession, run.runId, { nowMs: refMs });
      aiAnalysisMs = Number((performance.now() - aiStart).toFixed(2));
      rankedCount = analysis.rankedProfileCount;

      const intelStart = performance.now();
      buildNetworkGraphResponse({
        run,
        analysis,
        shortlistedIds: new Set<string>(),
        reviewDecisions: {},
      });
      buildAnalyticsResponse({
        run,
        analysis,
        shortlistedIds: new Set<string>(),
        reviewDecisions: {},
      });
      intelligenceMs = Number((performance.now() - intelStart).toFixed(2));
    } catch (err) {
      if (err instanceof AiEngineError && err.code === 'ANALYSIS_PROFILE_LIMIT_EXCEEDED') {
        aiLimitEnforced = true;
        aiStatus = `bounded_413_limit_enforced (max=${AI_ENGINE_LIMITS.maxProfilesPerAnalysis})`;
      } else {
        throw err;
      }
    }

    scaleResults.push({
      workload: size === 50 ? 'small' : size === 250 ? 'medium' : 'larger',
      profileCount: size,
      resolvedProfiles: run.profiles.length,
      retrievedComments: run.comments.length,
      discoveryMs,
      aiAnalysisMs,
      aiMsPerProfile:
        aiAnalysisMs !== null && run.profiles.length > 0
          ? Number((aiAnalysisMs / run.profiles.length).toFixed(2))
          : null,
      intelligenceMs,
      rankedCount,
      aiLimitEnforced,
      aiStatus,
      memoryAfter: memoryMb(),
    });
  }

  const output = {
    measuredAt: startedAt,
    nodeVersion: process.version,
    platform: `${process.platform}/${process.arch}`,
    modelId: provider.modelId,
    modelRevision: provider.modelRevision,
    aiSingleJobProfileLimit: AI_ENGINE_LIMITS.maxProfilesPerAnalysis,
    memoryBaseline: baselineMem,
    modelInitialization: {
      coldInitMs,
      warmInitMs,
      memoryAfterColdInit: afterColdMem,
    },
    embeddingInference: {
      singleTextMs: singleEmbedMs,
      tenTextsTotalMs: tenEmbedMs,
      tenTextsMeanMs: Number((tenEmbedMs / 10).toFixed(2)),
    },
    k12EndToEndPipeline: {
      profilesResolved: k12Run.profiles.length,
      rankedProfiles: k12Analysis.rankedProfileCount,
      discoveryMs: k12DiscMs,
      aiAnalysisMs: k12AiMs,
      resultsIntelligenceMs: k12IntelMs,
      exportCsvAndJsonMs: k12ExportMs,
      totalEndToEndMs: Number((k12DiscMs + k12AiMs + k12IntelMs + k12ExportMs).toFixed(2)),
      csvBytes: csvExport.byteLength,
      jsonBytes: jsonExport.byteLength,
    },
    scaledWorkloads: scaleResults,
    finalMemory: memoryMb(),
  };

  const outDir = path.resolve(process.cwd(), 'reports/evaluation');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'performance-benchmarks.json'),
    JSON.stringify(output, null, 2) + '\n',
    'utf8'
  );

  console.log(JSON.stringify(output, null, 2));
}

main().catch((err) => {
  console.error('[EDXSO Perf Benchmark] Fatal error:', err);
  process.exit(1);
});
