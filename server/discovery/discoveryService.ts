import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  DiscoveryRunRequestSchema,
  DiscoveryRunResultSchema,
  EXTRACTION_ALGORITHM_VERSION,
  type DiscoveredPostRecord,
  type DiscoveryCounts,
  type DiscoveryCoverageSummary,
  type DiscoveryRunRequest,
  type DiscoveryRunResult,
  type DiscoveryRunStatus,
} from '../../shared/discoverySchemas.ts';
import type {
  ActiveRunSummary,
  CompletenessBasis,
  StageExecutionState,
} from '../../shared/schemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import type { ProviderRegistry } from '../providers/providerRegistry.ts';
import { ProviderUnsupportedError, type DataProvider } from '../providers/types.ts';
import { extractCommentsForPosts } from './commentExtraction.ts';
import { resolveCommenterIdentities } from './identityResolution.ts';
import { selectEligiblePosts } from './postSelection.ts';
import { buildPostCommenterRelationships } from './relationshipBuilder.ts';
import type { BoundedRunStore } from './runStore.ts';
import { DiscoveryEngineError } from './types.ts';

export function toActiveRunSummary(run: DiscoveryRunResult): ActiveRunSummary {
  return {
    runId: run.runId,
    datasetId: run.datasetId,
    datasetName: run.datasetName,
    providerId: run.providerId,
    providerLabel: run.providerLabel,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    searchPhrase: run.searchPhrase,
    matchingMode: run.matchingMode,
    recencyWindow: run.recencyWindow,
    customDateRange: run.customDateRange,
    targetPostCount: run.targetPostCount,
    referenceTimestamp: run.referenceTimestamp,
    referenceClockLabel: run.referenceClockLabel,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    durationMs: run.durationMs,
    status: run.status,
    selectedDiscoveredPosts: run.counts.selectedDiscoveredPosts,
    eligibleMatchingPosts: run.counts.eligibleMatchingPosts,
    retrievedCommentEvents: run.counts.retrievedCommentEvents,
    duplicateCommentEvents: run.counts.duplicateCommentEvents,
    resolvedUniqueProfiles: run.counts.resolvedUniqueProfiles,
    uniqueProfilesWithUrl: run.counts.uniqueProfilesWithUrl,
    unresolvedCommenterRecords: run.counts.unresolvedCommenterRecords,
    identityMergeCount: run.counts.identityMergeCount,
    relationshipCount: run.counts.relationshipCount,
    postsCompleteCoverage: run.counts.postsCompleteCoverage,
    postsPartialCoverage: run.counts.postsPartialCoverage,
    postsUnknownCoverage: run.counts.postsUnknownCoverage,
    postsUnavailableComments: run.counts.postsUnavailableComments,
    supportedCoveragePercent: run.coverage.supportedCoveragePercent,
    coverageDisclosure: run.coverage.coverageDisclosure,
    warningCount: run.warnings.length,
  };
}

function buildCoverageSummary(params: {
  posts: DiscoveredPostRecord[];
  completenessBasis: CompletenessBasis;
  isSyntheticFixture: boolean;
  postsEvaluatedPages: number;
  commentsEvaluatedPages: number;
  profilesEvaluatedPages: number;
  paginationComplete: boolean;
}): DiscoveryCoverageSummary {
  const {
    posts,
    completenessBasis,
    isSyntheticFixture,
    postsEvaluatedPages,
    commentsEvaluatedPages,
    profilesEvaluatedPages,
    paginationComplete,
  } = params;

  let knownTotalPostsIncluded = 0;
  let knownTotalPostsExcluded = 0;
  let knownTotalDenominatorSum = 0;
  let retrievedWithinKnownDenominator = 0;

  for (const post of posts) {
    if (
      post.knownCommentTotal !== null &&
      post.commentCompleteness !== 'unknown'
    ) {
      knownTotalPostsIncluded += 1;
      knownTotalDenominatorSum += post.knownCommentTotal;
      retrievedWithinKnownDenominator += post.retrievedCommentCount;
    } else {
      knownTotalPostsExcluded += 1;
    }
  }

  const hasKnownDenominator = knownTotalPostsIncluded > 0 && knownTotalDenominatorSum > 0;
  const supportedCoveragePercent = hasKnownDenominator
    ? Number(
        Math.min(
          100,
          (retrievedWithinKnownDenominator / knownTotalDenominatorSum) * 100
        ).toFixed(1)
      )
    : null;

  let coverageDisclosure: string;
  const basisLabel = isSyntheticFixture
    ? 'synthetic fixture declared totals'
    : completenessBasis === 'user_asserted'
    ? 'user-asserted imported totals (not independently verified)'
    : 'source-reported totals';

  if (posts.length === 0) {
    coverageDisclosure = 'No posts were selected; comment coverage is not applicable.';
  } else if (supportedCoveragePercent !== null) {
    coverageDisclosure =
      knownTotalPostsExcluded > 0
        ? `${supportedCoveragePercent}% (${retrievedWithinKnownDenominator}/${knownTotalDenominatorSum} comments) across ${knownTotalPostsIncluded} selected post${knownTotalPostsIncluded === 1 ? '' : 's'} with known denominators (${knownTotalPostsExcluded} post${knownTotalPostsExcluded === 1 ? '' : 's'} with unknown totals excluded); based on ${basisLabel}.`
        : `${supportedCoveragePercent}% (${retrievedWithinKnownDenominator}/${knownTotalDenominatorSum} comments) across all ${knownTotalPostsIncluded} selected posts; based on ${basisLabel}.`;
  } else {
    coverageDisclosure = `Global coverage percentage unavailable because no selected post has a positive known comment denominator (${knownTotalPostsExcluded} post${knownTotalPostsExcluded === 1 ? '' : 's'} excluded); based on ${basisLabel}.`;
  }

  return {
    completenessBasis,
    isSyntheticFixture,
    paginationComplete,
    postsEvaluatedPages,
    commentsEvaluatedPages,
    profilesEvaluatedPages,
    knownTotalPostsIncluded,
    knownTotalPostsExcluded,
    knownTotalDenominator: knownTotalPostsIncluded > 0 ? knownTotalDenominatorSum : null,
    retrievedWithinKnownDenominator,
    supportedCoveragePercent,
    coverageDisclosure,
  };
}

export interface ExecuteDiscoveryOptions {
  nowMs?: number;
  pageSize?: number;
  maxPages?: number;
  providerOverride?: DataProvider;
}

export class DiscoveryService {
  private readonly providerRegistry: ProviderRegistry;
  private readonly datasetStore: BoundedDatasetStore;
  private readonly runStore: BoundedRunStore;

  constructor(
    providerRegistry: ProviderRegistry,
    datasetStore: BoundedDatasetStore,
    runStore: BoundedRunStore
  ) {
    this.providerRegistry = providerRegistry;
    this.datasetStore = datasetStore;
    this.runStore = runStore;
  }

  /**
   * Executes Phases 05 Stages 01–03 genuinely through the active DataProvider:
   * 01. Phrase Input (validated immutable snapshot)
   * 02. Post Discovery (bounded pagination, recency, deterministic phrase matching, up to 5 posts)
   * 03. Commenter Extraction (all available comment pages, identity resolution, relationship graph)
   * Stages 04–06 remain explicitly Pending Phase 06 (no fabricated AI scores).
   */
  async executeDiscovery(
    sessionId: string,
    rawRequest: unknown,
    options: ExecuteDiscoveryOptions = {}
  ): Promise<DiscoveryRunResult> {
    const parsed = DiscoveryRunRequestSchema.safeParse(rawRequest);
    if (!parsed.success) {
      throw new DiscoveryEngineError(
        'INVALID_DISCOVERY_REQUEST',
        parsed.error.issues[0]?.message ?? 'Invalid discovery run request.',
        400,
        parsed.error.issues.map((i) => i.message)
      );
    }

    const request: DiscoveryRunRequest = parsed.data;
    const provider =
      options.providerOverride ?? this.providerRegistry.getProvider(request.providerPreference);

    // Explicitly reject unconfigured licensed/official API provider without synthetic fallback
    if (provider.id === 'authorised_api' && !options.providerOverride) {
      throw new ProviderUnsupportedError({
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: 'authorised_api',
        operation: 'executeDiscovery',
        message:
          'Licensed or official API provider is not configured. Live LinkedIn discovery is unavailable and EDXSO never falls back to synthetic test data.',
        statusCode: 501,
      });
    }

    const nowMs = options.nowMs ?? Date.now();
    const activeBundle = this.datasetStore.getActiveDataset(sessionId, nowMs);
    if (!activeBundle) {
      throw new DiscoveryEngineError(
        'NO_ACTIVE_DATASET',
        'No active dataset is loaded in this session. Activate the Labelled Test Dataset or commit an authorised JSON/CSV import in Data Sources before running discovery.',
        409
      );
    }

    if (activeBundle.metadata.providerId !== request.providerPreference && !options.providerOverride) {
      throw new DiscoveryEngineError(
        'PROVIDER_DATASET_MISMATCH',
        `Active session dataset belongs to "${activeBundle.metadata.providerLabel}" (${activeBundle.metadata.providerId}), which does not match requested provider "${request.providerPreference}".`,
        409
      );
    }

    if (request.datasetId && request.datasetId !== activeBundle.metadata.datasetId) {
      throw new DiscoveryEngineError(
        'DATASET_VERSION_MISMATCH',
        'The requested dataset identifier does not match the currently active session dataset. Refresh and try again.',
        409
      );
    }

    // Acquire exclusive per-session run lock to prevent concurrent duplicate executions
    this.runStore.acquireRunLock(sessionId);

    const perfStart = performance.now();
    const startedAt = new Date(nowMs).toISOString();
    const runId = `run-${crypto.randomBytes(8).toString('hex')}`;
    const lockedDatasetId = activeBundle.metadata.datasetId;

    try {
      const metadata =
        (await provider.getDatasetMetadata(sessionId)) ?? activeBundle.metadata;

      // Stage 01: Phrase Input (completed with immutable request snapshot)
      const stage1FinishedAt = new Date(Date.now()).toISOString();
      const stage1: StageExecutionState = {
        stageId: 'phrase_input',
        status: 'completed',
        startedAt,
        finishedAt: stage1FinishedAt,
        recordCount: 1,
        sourceMetadata: `${metadata.providerLabel} · ${metadata.datasetName}`,
        completenessNote: `Query "${request.searchPhrase}" (${request.matchingMode === 'strict_phrase' ? 'strict phrase' : 'related terms'})`,
        warning: null,
        error: null,
        retryEligible: false,
      };

      // Stage 02: Post Discovery
      const stage2Start = new Date(Date.now()).toISOString();
      const postSelection = await selectEligiblePosts({
        provider,
        sessionId,
        metadata,
        searchPhrase: request.searchPhrase,
        matchingMode: request.matchingMode,
        recencyWindow: request.recencyWindow,
        customDateRange: request.customDateRange,
        targetPostCount: request.targetPostCount,
        nowMs,
        pageSize: options.pageSize,
        maxPages: options.maxPages,
      });
      const stage2End = new Date(Date.now()).toISOString();

      const stage2Status = !postSelection.paginationComplete
        ? 'partial'
        : 'completed';
      const stage2: StageExecutionState = {
        stageId: 'post_discovery',
        status: stage2Status,
        startedAt: stage2Start,
        finishedAt: stage2End,
        recordCount: postSelection.selectedCandidates.length,
        sourceMetadata: `${postSelection.eligibleMatchingPosts} eligible matches from ${postSelection.deduplicatedSourcePosts} source posts`,
        completenessNote:
          postSelection.selectedCandidates.length === 0
            ? 'Completed with 0 matching posts'
            : `Selected ${postSelection.selectedCandidates.length} of target ${request.targetPostCount} most recent posts`,
        warning: postSelection.warnings[0] ?? null,
        error: null,
        retryEligible: false,
      };

      // Stage 03: Commenter Extraction + Cross-Post Identity Resolution + Relationships
      const stage3Start = new Date(Date.now()).toISOString();
      const selectedPostIds = postSelection.selectedCandidates.map((c) => c.post.id);

      const commentExtraction = await extractCommentsForPosts({
        provider,
        sessionId,
        selectedPostIds,
        pageSize: options.pageSize,
        maxPages: options.maxPages,
      });

      const identityOutput = resolveCommenterIdentities({
        comments: commentExtraction.allUniqueComments,
        profilesById: commentExtraction.profilesById,
        providerId: provider.id,
      });

      const relationshipOutput = buildPostCommenterRelationships({
        selectedCandidates: postSelection.selectedCandidates,
        extractedComments: identityOutput.extractedComments,
        resolvedProfiles: identityOutput.resolvedProfiles,
        duplicateCommentCountByPost: commentExtraction.duplicateCommentCountByPost,
        commentsPaginationComplete: commentExtraction.commentsPaginationComplete,
        profilesPaginationComplete: commentExtraction.profilesPaginationComplete,
      });
      const stage3End = new Date(Date.now()).toISOString();

      const paginationComplete =
        postSelection.paginationComplete &&
        commentExtraction.commentsPaginationComplete &&
        commentExtraction.profilesPaginationComplete;

      const discoveredPosts = relationshipOutput.discoveredPosts;
      const postsCompleteCoverage = discoveredPosts.filter(
        (p) => p.commentCompleteness === 'complete'
      ).length;
      const postsPartialCoverage = discoveredPosts.filter(
        (p) => p.commentCompleteness === 'partial'
      ).length;
      const postsUnknownCoverage = discoveredPosts.filter(
        (p) => p.commentCompleteness === 'unknown'
      ).length;
      const postsUnavailableComments = discoveredPosts.filter(
        (p) => p.commentCompleteness === 'unavailable'
      ).length;

      const hasCoverageGaps =
        !paginationComplete ||
        postsPartialCoverage > 0 ||
        postsUnknownCoverage > 0 ||
        postsUnavailableComments > 0 ||
        identityOutput.unresolvedCommenters.length > 0;

      const stage3Status =
        discoveredPosts.length === 0
          ? 'completed'
          : hasCoverageGaps
          ? 'partial'
          : 'completed';

      const stage3: StageExecutionState = {
        stageId: 'commenter_extraction',
        status: stage3Status,
        startedAt: stage3Start,
        finishedAt: stage3End,
        recordCount: identityOutput.resolvedProfiles.length,
        sourceMetadata: `${identityOutput.extractedComments.length} comment events · ${identityOutput.resolvedProfiles.length} unique profiles`,
        completenessNote:
          discoveredPosts.length === 0
            ? 'No selected posts to extract comments from'
            : `${postsCompleteCoverage}/${discoveredPosts.length} posts complete · ${identityOutput.identityMergeCount} merged · ${identityOutput.unresolvedCommenters.length} unresolved`,
        warning:
          relationshipOutput.warnings[0] ??
          commentExtraction.warnings[0] ??
          identityOutput.warnings[0] ??
          null,
        error: null,
        retryEligible: false,
      };

      // Stages 04–06: Awaiting semantic analysis & ranking (never fabricate AI scores)
      const stage4: StageExecutionState = {
        stageId: 'ai_analysis',
        status: 'unavailable',
        startedAt: null,
        finishedAt: null,
        recordCount: null,
        sourceMetadata: null,
        completenessNote: 'Awaiting semantic analysis execution',
        warning: null,
        error: null,
        retryEligible: true,
      };

      const stage5: StageExecutionState = {
        stageId: 'ranking',
        status: 'unavailable',
        startedAt: null,
        finishedAt: null,
        recordCount: null,
        sourceMetadata: null,
        completenessNote: 'Awaiting relevance scoring and ranking',
        warning: null,
        error: null,
        retryEligible: true,
      };

      const stage6: StageExecutionState = {
        stageId: 'results',
        status: 'partial',
        startedAt: stage3End,
        finishedAt: stage3End,
        recordCount: identityOutput.resolvedProfiles.length,
        sourceMetadata: `${discoveredPosts.length} posts · ${identityOutput.resolvedProfiles.length} extracted profiles`,
        completenessNote:
          'Extraction results available for inspection; run AI analysis to generate ranked results',
        warning: null,
        error: null,
        retryEligible: false,
      };

      const knownCommentPosts = discoveredPosts.filter((p) => p.knownCommentTotal !== null);
      const availableSourceCommentsForSelectedPosts =
        discoveredPosts.length === 0
          ? 0
          : knownCommentPosts.length === discoveredPosts.length
          ? knownCommentPosts.reduce((sum, p) => sum + (p.knownCommentTotal ?? 0), 0)
          : null;

      const uniqueProfilesWithUrl = identityOutput.resolvedProfiles.filter(
        (p) => p.canonicalProfileUrl !== null
      ).length;

      const counts: DiscoveryCounts = {
        sourceDatasetPosts: postSelection.deduplicatedSourcePosts,
        eligibleMatchingPosts: postSelection.eligibleMatchingPosts,
        selectedDiscoveredPosts: discoveredPosts.length,
        availableSourceCommentsForSelectedPosts,
        retrievedCommentEvents: identityOutput.extractedComments.length,
        duplicateCommentEvents: commentExtraction.totalDuplicateCommentEvents,
        resolvedUniqueProfiles: identityOutput.resolvedProfiles.length,
        uniqueProfilesWithUrl,
        unresolvedCommenterRecords: identityOutput.unresolvedCommenters.length,
        identityMergeCount: identityOutput.identityMergeCount,
        identityConflictCount: identityOutput.identityConflicts.length,
        relationshipCount: relationshipOutput.relationships.length,
        postsCompleteCoverage,
        postsPartialCoverage,
        postsUnknownCoverage,
        postsUnavailableComments,
      };

      const coverage = buildCoverageSummary({
        posts: discoveredPosts,
        completenessBasis: metadata.completenessBasis,
        isSyntheticFixture: metadata.isSynthetic,
        postsEvaluatedPages: postSelection.pagesFetched,
        commentsEvaluatedPages: commentExtraction.commentsPagesFetched,
        profilesEvaluatedPages: commentExtraction.profilesPagesFetched,
        paginationComplete,
      });

      const warnings = Array.from(
        new Set([
          ...postSelection.warnings,
          ...commentExtraction.warnings,
          ...identityOutput.warnings,
          ...relationshipOutput.warnings,
        ])
      );

      const runStatus: DiscoveryRunStatus =
        !paginationComplete || (discoveredPosts.length > 0 && hasCoverageGaps)
          ? 'partial'
          : 'extraction_complete';

      const completedAt = new Date(Date.now()).toISOString();
      const durationMs = Number(Math.max(0, performance.now() - perfStart).toFixed(2));

      const result: DiscoveryRunResult = DiscoveryRunResultSchema.parse({
        runId,
        datasetId: metadata.datasetId,
        datasetName: metadata.datasetName,
        providerId: provider.id,
        providerLabel: metadata.providerLabel,
        sourceType: metadata.sourceType,
        isSynthetic: metadata.isSynthetic,
        searchPhrase: request.searchPhrase,
        matchingMode: request.matchingMode,
        recencyWindow: request.recencyWindow,
        customDateRange: request.recencyWindow === 'custom' ? request.customDateRange : null,
        targetPostCount: request.targetPostCount,
        referenceTimestamp: postSelection.referenceTimestamp,
        referenceClockLabel: postSelection.referenceClockLabel,
        startedAt,
        completedAt,
        durationMs,
        status: runStatus,
        extractionAlgorithmVersion: EXTRACTION_ALGORITHM_VERSION,
        counts,
        coverage,
        warnings,
        error: null,
        posts: discoveredPosts,
        comments: identityOutput.extractedComments,
        profiles: identityOutput.resolvedProfiles,
        unresolvedCommenters: identityOutput.unresolvedCommenters,
        relationships: relationshipOutput.relationships,
        identityConflicts: identityOutput.identityConflicts,
        stages: [stage1, stage2, stage3, stage4, stage5, stage6],
      });

      // Race condition guard: verify the active dataset was not replaced or deleted mid-run
      const postRunActive = this.datasetStore.getActiveDataset(sessionId, Date.now());
      if (!postRunActive || postRunActive.metadata.datasetId !== lockedDatasetId) {
        throw new DiscoveryEngineError(
          'DATASET_CHANGED_DURING_RUN',
          'The session dataset was replaced or removed while discovery was executing. Run results were discarded to prevent stale references.',
          409
        );
      }

      // Atomically persist validated run (any previous valid run remains intact if an error occurred above)
      return this.runStore.saveRun(sessionId, result, Date.now());
    } finally {
      this.runStore.releaseRunLock(sessionId);
    }
  }
}
