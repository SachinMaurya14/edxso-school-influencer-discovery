import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CompareProfilesRequestSchema,
  type ProfileAiAnalysis,
} from '../shared/aiSchemas.ts';
import {
  MAX_REVIEW_NOTE_LENGTH,
  UpdateProfileReviewRequestSchema,
  type ProfileReviewDecision,
} from '../shared/schemas.ts';
import { BoundedAnalysisStore } from '../server/ai/analysisStore.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import { SemanticRankingService } from '../server/ai/rankingService.ts';
import {
  computePostAiSummaries,
  computeRankingsFacets,
  filterAndSortRankedItems,
  verifyEvidenceTraceability,
  type RankedProfileEntry,
  type RankingsSortKey,
} from '../server/ai/resultsIntelligence.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { DiscoveryService } from '../server/discovery/discoveryService.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';
import { isLiveExternalProfileUrl } from '../src/features/people/resultsTypes.ts';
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

  const sessionId = 'sess-phase07-k12';
  providerRegistry.testProvider.activateForSession(sessionId);

  const run = await discoveryService.executeDiscovery(sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  const analysis = await rankingService.analyseRun(sessionId, run.runId);
  const storedRun = runStore.getRun(sessionId, run.runId);
  assert.ok(storedRun, 'Stored discovery run must exist');

  const analysisByProfileId = new Map(
    analysis.profileAnalyses.map((item) => [item.resolvedProfileId, item])
  );
  const entries: RankedProfileEntry[] = run.profiles.map((profile) => ({
    profile,
    analysis: analysisByProfileId.get(profile.id) ?? null,
  }));

  return { run: storedRun, analysis, entries };
}

test('Phase 07 Test 1: Score reconciliation, rounding integrity, and evidence traceability verification on K12 B2B Sales run', async () => {
  const { run, analysis, entries } = await createRealK12AnalysedRun();

  let totalRefs = 0;
  let totalResolved = 0;
  let maxReconcileError = 0;

  for (const { profile, analysis: profileAnalysis } of entries) {
    assert.ok(profileAnalysis, `Expected AI analysis for profile ${profile.id}`);

    if (profileAnalysis.unroundedRelevanceScore !== null) {
      const contributionSum = profileAnalysis.dimensions.reduce(
        (sum, dim) => sum + dim.contribution,
        0
      );
      const diff = Math.abs(contributionSum - profileAnalysis.unroundedRelevanceScore);
      if (diff > maxReconcileError) {
        maxReconcileError = diff;
      }
      assert.ok(
        diff < 0.05,
        `Dimension sum (${contributionSum}) must reconcile with unrounded score (${profileAnalysis.unroundedRelevanceScore}) for ${profile.name}`
      );
      assert.equal(
        profileAnalysis.relevanceScore,
        Math.round(profileAnalysis.unroundedRelevanceScore),
        `Displayed integer relevanceScore must equal Math.round(unroundedRelevanceScore) for ${profile.name}`
      );
    } else {
      assert.equal(profileAnalysis.relevanceScore, null);
      assert.equal(profileAnalysis.rank, null);
    }

    const report = verifyEvidenceTraceability(run, profile, profileAnalysis);
    totalRefs += report.totalReferences;
    totalResolved += report.resolvedCount;
    assert.equal(
      report.allResolved,
      true,
      `Unresolved evidence references for ${profile.name}: ${JSON.stringify(
        report.items.filter((item) => !item.resolved)
      )}`
    );
    assert.equal(report.unresolvedCount, 0);
  }

  assert.ok(totalRefs >= 100, `Expected >= 100 evidence references, got ${totalRefs}`);
  assert.equal(totalResolved, totalRefs);
  assert.ok(maxReconcileError < 0.05, `Max reconciliation error ${maxReconcileError} exceeded threshold`);

  // Injecting a broken synthetic reference must surface unresolvedCount === 1 and explicit resolutionError
  const targetEntry = entries.find((e) => e.analysis && e.analysis.evidenceReferences.length > 0)!;
  const tamperedAnalysis: ProfileAiAnalysis = {
    ...targetEntry.analysis!,
    evidenceReferences: [
      ...targetEntry.analysis!.evidenceReferences,
      {
        id: 'ref-broken-999',
        sourceRecordType: 'comment',
        sourceRecordId: 'cmt-nonexistent-999',
        postId: 'post-nonexistent-999',
        sourceField: 'comment.content',
        excerpt: 'Orphaned excerpt',
        provenanceLabel: 'Synthetic Test Fixture',
        isSynthetic: true,
        supportedDimension: 'topic_engagement_relevance',
        claimType: 'explicit_source_fact',
      },
    ],
  };
  const tamperedReport = verifyEvidenceTraceability(run, targetEntry.profile, tamperedAnalysis);
  assert.equal(tamperedReport.allResolved, false);
  assert.equal(tamperedReport.unresolvedCount, 1);
  const brokenItem = tamperedReport.items.find((item) => item.referenceId === 'ref-broken-999');
  assert.ok(brokenItem);
  assert.equal(brokenItem.resolved, false);
  assert.ok(brokenItem.resolutionError && brokenItem.resolutionError.includes('cmt-nonexistent-999'));
  assert.equal(analysis.totalExtractedProfiles, 34);
});

test('Phase 07 Test 2: Full-population facets and combined filtering before pagination', async () => {
  const { run, entries } = await createRealK12AnalysedRun();

  const sortedDefault = filterAndSortRankedItems(entries, { sort: 'rank_asc' }, new Set(), {});
  const topProfile = sortedDefault[0].profile;
  const secondProfile = sortedDefault[1].profile;
  const unrankedEntry = sortedDefault.find((e) => e.analysis?.relevanceScore === null);
  assert.ok(unrankedEntry, 'Expected at least one unranked insufficient-context profile in fixture');

  const shortlistedIds = new Set<string>([topProfile.id, secondProfile.id]);
  const reviewDecisions: Record<string, ProfileReviewDecision> = {
    [topProfile.id]: {
      profileId: topProfile.id,
      status: 'relevant_for_review',
      note: 'Strong K-12 partnership governance evidence.',
      updatedAt: '2026-12-05T12:00:00.000Z',
    },
    [secondProfile.id]: {
      profileId: secondProfile.id,
      status: 'needs_evidence',
      note: 'Verify current multi-school advisory remit.',
      updatedAt: '2026-12-05T12:01:00.000Z',
    },
  };

  // Facets must cover the complete unfiltered population
  const facets = computeRankingsFacets(entries, shortlistedIds, reviewDecisions);
  assert.equal(facets.totalProfiles, entries.length);
  assert.equal(facets.rankedCount + facets.unrankedCount, entries.length);
  assert.equal(facets.shortlistedCount, 2);
  assert.equal(facets.byReviewStatus.relevant_for_review, 1);
  assert.equal(facets.byReviewStatus.needs_evidence, 1);
  assert.equal(facets.byReviewStatus.not_reviewed, entries.length - 2);
  assert.equal(
    facets.withProfileUrlCount + facets.withoutProfileUrlCount,
    entries.length
  );
  assert.equal(
    facets.missingContextCount + facets.completeContextCount,
    entries.length
  );

  // Combined filters operate over complete population before pagination
  const highAndShortlisted = filterAndSortRankedItems(
    entries,
    {
      band: 'high',
      shortlistedOnly: true,
      minScore: 75,
      reviewStatus: 'relevant_for_review',
    },
    shortlistedIds,
    reviewDecisions
  );
  assert.equal(highAndShortlisted.length, 1);
  assert.equal(highAndShortlisted[0].profile.id, topProfile.id);

  // Search query matches manual review notes and occupational fields
  const noteSearch = filterAndSortRankedItems(
    entries,
    { q: 'advisory remit' },
    shortlistedIds,
    reviewDecisions
  );
  assert.equal(noteSearch.length, 1);
  assert.equal(noteSearch[0].profile.id, secondProfile.id);

  // Filter by source post ID
  const firstPostId = run.posts[0].id;
  const byPost = filterAndSortRankedItems(
    entries,
    { postId: firstPostId },
    shortlistedIds,
    reviewDecisions
  );
  assert.ok(byPost.length > 0);
  assert.ok(byPost.every((e) => e.profile.associatedPostIds.includes(firstPostId)));

  // Filter by unranked / insufficient only
  const unrankedFiltered = filterAndSortRankedItems(
    entries,
    { rankedState: 'unranked', insufficientOnly: true },
    shortlistedIds,
    reviewDecisions
  );
  assert.equal(unrankedFiltered.length, 1);
  assert.equal(unrankedFiltered[0].profile.id, unrankedEntry.profile.id);

  // Filter by score range excludes null-score profiles
  const scoreRangeFiltered = filterAndSortRankedItems(
    entries,
    { minScore: 0, maxScore: 100 },
    shortlistedIds,
    reviewDecisions
  );
  assert.equal(scoreRangeFiltered.length, facets.rankedCount);
  assert.ok(scoreRangeFiltered.every((e) => e.analysis?.relevanceScore !== null));

  // Secondary category matching toggle
  const entryWithSecondary = entries.find(
    (e) => e.analysis && e.analysis.secondaryCategories.length > 0
  );
  if (entryWithSecondary?.analysis) {
    const secCatId = entryWithSecondary.analysis.secondaryCategories[0].categoryId;
    const primaryOnly = filterAndSortRankedItems(
      entries,
      { category: secCatId, includeSecondary: false },
      shortlistedIds,
      reviewDecisions
    );
    const withSecondary = filterAndSortRankedItems(
      entries,
      { category: secCatId, includeSecondary: true },
      shortlistedIds,
      reviewDecisions
    );
    assert.ok(withSecondary.length >= primaryOnly.length);
    assert.ok(withSecondary.some((e) => e.profile.id === entryWithSecondary.profile.id));
  }

  // Pagination slice verification across page sizes 10, 25, 50
  for (const pageSize of [10, 25, 50]) {
    const totalPages = Math.max(1, Math.ceil(sortedDefault.length / pageSize));
    let seen = 0;
    for (let page = 1; page <= totalPages; page++) {
      const slice = sortedDefault.slice((page - 1) * pageSize, page * pageSize);
      seen += slice.length;
    }
    assert.equal(seen, sortedDefault.length);
  }
});

test('Phase 07 Test 3: All sort modes preserve AI rank immutability and place null scores after ranked profiles', async () => {
  const { entries } = await createRealK12AnalysedRun();
  const originalRanks = new Map(
    entries.map((e) => [e.profile.id, e.analysis?.rank ?? null])
  );
  const originalScores = new Map(
    entries.map((e) => [e.profile.id, e.analysis?.relevanceScore ?? null])
  );

  const allSorts: RankingsSortKey[] = [
    'rank_asc',
    'score_desc',
    'score_asc',
    'confidence_desc',
    'confidence_asc',
    'name_asc',
    'name_desc',
    'org_asc',
    'org_desc',
    'posts_desc',
    'posts_asc',
    'comments_desc',
    'comments_asc',
  ];

  for (const sort of allSorts) {
    const sorted = filterAndSortRankedItems(entries, { sort }, new Set(), {});
    assert.equal(sorted.length, entries.length);

    // AI rank and relevanceScore must never be mutated
    for (const item of sorted) {
      assert.equal(item.analysis?.rank ?? null, originalRanks.get(item.profile.id));
      assert.equal(item.analysis?.relevanceScore ?? null, originalScores.get(item.profile.id));
    }

    // Score sorts keep null-score profiles strictly after ranked profiles
    if (sort === 'score_desc' || sort === 'score_asc') {
      const firstNullIdx = sorted.findIndex((item) => item.analysis?.unroundedRelevanceScore === null);
      assert.ok(firstNullIdx > 0, `Expected ranked items before unranked items for ${sort}`);
      for (let i = firstNullIdx; i < sorted.length; i++) {
        assert.equal(sorted[i].analysis?.unroundedRelevanceScore ?? null, null);
      }
      const rankedOnly = sorted.slice(0, firstNullIdx);
      for (let i = 1; i < rankedOnly.length; i++) {
        const prev = rankedOnly[i - 1].analysis!.unroundedRelevanceScore!;
        const curr = rankedOnly[i].analysis!.unroundedRelevanceScore!;
        if (sort === 'score_desc') {
          assert.ok(prev >= curr - 1e-9);
        } else {
          assert.ok(prev <= curr + 1e-9);
        }
      }
    }
  }
});

test('Phase 07 Test 4: Per-post AI summaries report exact counts without fabricating post-level AI scores', async () => {
  const { run, analysis } = await createRealK12AnalysedRun();

  const summaries = computePostAiSummaries(run, analysis);
  assert.equal(Object.keys(summaries).length, run.posts.length);

  for (const post of run.posts) {
    const summary = summaries[post.id];
    assert.ok(summary, `Missing summary for post ${post.id}`);
    assert.equal(summary.postId, post.id);
    assert.equal(
      summary.rankedCount + summary.unrankedCount,
      summary.associatedProfileCount
    );
    assert.equal(
      summary.highRelevanceCount +
        summary.moderateRelevanceCount +
        summary.lowRelevanceCount,
      summary.rankedCount
    );
    assert.equal('postScore' in (summary as Record<string, unknown>), false);
  }

  // Without AI analysis, all associated profiles count cleanly as unranked
  const noAiSummaries = computePostAiSummaries(run, null);
  for (const post of run.posts) {
    const summary = noAiSummaries[post.id];
    assert.equal(summary.rankedCount, 0);
    assert.equal(summary.unrankedCount, summary.associatedProfileCount);
    assert.equal(summary.manualReviewCount, 0);
  }
});

test('Phase 07 Test 5: Review decision schema, comparison contract, URL safety helper, and session reducer lifecycle', () => {
  // Review note bounded to 500 characters
  const validReview = UpdateProfileReviewRequestSchema.safeParse({
    status: 'relevant_for_review',
    note: 'Verified multi-academy advisory role from source summary.',
  });
  assert.equal(validReview.success, true);

  const oversizedReview = UpdateProfileReviewRequestSchema.safeParse({
    status: 'needs_evidence',
    note: 'x'.repeat(MAX_REVIEW_NOTE_LENGTH + 1),
  });
  assert.equal(oversizedReview.success, false);

  // Comparison request requires 2 to 3 profile IDs
  assert.equal(CompareProfilesRequestSchema.safeParse({ profileIds: ['rp-1'] }).success, false);
  assert.equal(
    CompareProfilesRequestSchema.safeParse({ profileIds: ['rp-1', 'rp-2'] }).success,
    true
  );
  assert.equal(
    CompareProfilesRequestSchema.safeParse({ profileIds: ['rp-1', 'rp-2', 'rp-3'] }).success,
    true
  );
  assert.equal(
    CompareProfilesRequestSchema.safeParse({ profileIds: ['rp-1', 'rp-2', 'rp-3', 'rp-4'] }).success,
    false
  );

  // Safe external profile URL detection
  assert.equal(isLiveExternalProfileUrl('https://linkedin.invalid/in/omar-farooq'), false);
  assert.equal(isLiveExternalProfileUrl('https://example.invalid/in/test'), false);
  assert.equal(isLiveExternalProfileUrl('javascript:alert(1)'), false);
  assert.equal(isLiveExternalProfileUrl(null), false);
  assert.equal(isLiveExternalProfileUrl('https://www.linkedin.com/in/example-profile'), true);

  // Session reducer: SET_REVIEW_DECISION, CLEAR_SHORTLIST, and automatic reset on dataset replacement
  const validIds = new Set(['rp-1', 'rp-2', 'rp-3']);
  let state = createInitialWorkspaceState('sess-reducer-p7');
  state = workspaceReducer(state, {
    type: 'TOGGLE_SHORTLIST',
    profileId: 'rp-1',
    validProfileIds: validIds,
  });
  state = workspaceReducer(state, {
    type: 'TOGGLE_SHORTLIST',
    profileId: 'rp-2',
    validProfileIds: validIds,
  });
  assert.deepEqual(state.shortlistedIds, ['rp-1', 'rp-2']);

  state = workspaceReducer(state, {
    type: 'SET_REVIEW_DECISION',
    profileId: 'rp-1',
    decision: {
      profileId: 'rp-1',
      status: 'relevant_for_review',
      note: 'Reviewed in session.',
      updatedAt: '2026-12-05T12:00:00.000Z',
    },
  });
  assert.equal(state.reviewDecisions['rp-1']?.status, 'relevant_for_review');

  // Clearing shortlist clears shortlist without destroying review decisions
  state = workspaceReducer(state, { type: 'CLEAR_SHORTLIST' });
  assert.deepEqual(state.shortlistedIds, []);
  assert.equal(state.reviewDecisions['rp-1']?.status, 'relevant_for_review');

  // Deleting review decision via null removes entry
  state = workspaceReducer(state, {
    type: 'SET_REVIEW_DECISION',
    profileId: 'rp-1',
    decision: null,
  });
  assert.equal(state.reviewDecisions['rp-1'], undefined);

  // Replacing dataset clears both shortlist and review decisions
  state = workspaceReducer(state, {
    type: 'TOGGLE_SHORTLIST',
    profileId: 'rp-3',
    validProfileIds: validIds,
  });
  state = workspaceReducer(state, {
    type: 'SET_REVIEW_DECISION',
    profileId: 'rp-3',
    decision: {
      profileId: 'rp-3',
      status: 'not_shortlisted',
      note: 'Outside K-12 remit.',
      updatedAt: '2026-12-05T12:05:00.000Z',
    },
  });
  state = workspaceReducer(state, { type: 'SET_ACTIVE_DATASET', dataset: null });
  assert.deepEqual(state.shortlistedIds, []);
  assert.deepEqual(state.reviewDecisions, {});
});
