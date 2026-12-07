import {
  CustomDateRangeSchema,
  DEFAULT_HIGH_RELEVANCE_THRESHOLD,
  SearchPhraseSchema,
  TARGET_POST_LIMIT,
  normalizeSearchPhrase,
  type ActiveDatasetSummary,
  type CustomDateRange,
  type DiscoveryConfig,
  type PipelineStageId,
  type ProfileReviewDecision,
  type ProviderPreference,
  type RecencyWindow,
  type StageExecutionState,
  type WorkspaceSessionState,
} from '../../../shared/schemas.ts';

export const PIPELINE_STAGE_ORDER: PipelineStageId[] = [
  'phrase_input',
  'post_discovery',
  'commenter_extraction',
  'ai_analysis',
  'ranking',
  'results',
];

export const STAGE_LABELS: Record<
  PipelineStageId,
  { step: string; title: string; summary: string }
> = {
  phrase_input: {
    step: '01',
    title: 'Phrase Input',
    summary: 'Validated topic phrase and immutable discovery run configuration.',
  },
  post_discovery: {
    step: '02',
    title: 'Post Discovery',
    summary: 'Match and select up to 5 eligible recent posts from the active provider.',
  },
  commenter_extraction: {
    step: '03',
    title: 'Commenter Extraction',
    summary: 'Extract available comments, resolve cross-post identities, and map relationships.',
  },
  ai_analysis: {
    step: '04',
    title: 'AI Analysis',
    summary: 'Embed professional context locally with Xenova/all-MiniLM-L6-v2 and classify roles.',
  },
  ranking: {
    step: '05',
    title: 'Ranking',
    summary: 'Score 5 school-ecosystem dimensions separately from evidence confidence.',
  },
  results: {
    step: '06',
    title: 'Results',
    summary:
      'Inspect ranked profiles, interactive network graphs, analytics, and traceable CSV/JSON exports.',
  },
};

export function createInitialClientStages(hasValidPhrase: boolean): StageExecutionState[] {
  return PIPELINE_STAGE_ORDER.map((stageId) => ({
    stageId,
    status: stageId === 'phrase_input' ? (hasValidPhrase ? 'ready' : 'idle') : 'unavailable',
    startedAt: null,
    finishedAt: null,
    recordCount: null,
    sourceMetadata: null,
    completenessNote: null,
    warning: null,
    error: null,
    retryEligible: false,
  }));
}

export function createInitialWorkspaceState(
  sessionId: string = 'local-initializing',
  nowIso: string = new Date().toISOString()
): WorkspaceSessionState {
  return {
    sessionId,
    config: {
      searchPhrase: '',
      targetPostCount: TARGET_POST_LIMIT,
      recencyWindow: '30d',
      customDateRange: null,
      providerPreference: 'labelled_test_dataset',
      highRelevanceThreshold: DEFAULT_HIGH_RELEVANCE_THRESHOLD,
    },
    activeDataset: null,
    activeRunId: null,
    activeRun: null,
    activeAnalysis: null,
    pipelineStatus: 'idle',
    stages: createInitialClientStages(false),
    posts: [],
    profiles: [],
    relationships: [],
    sourceMetadata: null,
    shortlistedIds: [],
    reviewDecisions: {},
    warnings: [],
    errors: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface PhraseValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export function validateSearchPhraseInput(raw: string): PhraseValidationResult {
  const parsed = SearchPhraseSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      normalized: normalizeSearchPhrase(raw),
      error: parsed.error.issues[0]?.message ?? 'Invalid search phrase.',
    };
  }
  return {
    valid: true,
    normalized: parsed.data,
    error: null,
  };
}

export interface DiscoveryReadinessGate {
  configValid: boolean;
  datasetAvailable: boolean;
  providerReady: boolean;
  discoveryExecutionAvailable: boolean;
  canExecuteDiscovery: boolean;
  phraseError: string | null;
  recencyError: string | null;
  gateReason: string;
}

export function evaluateDiscoveryReadiness(
  config: DiscoveryConfig,
  activeDataset: ActiveDatasetSummary | null = null,
  options: { isRunning?: boolean } = {}
): DiscoveryReadinessGate {
  const phraseCheck = validateSearchPhraseInput(config.searchPhrase);
  let recencyError: string | null = null;

  if (config.recencyWindow === 'custom') {
    if (!config.customDateRange) {
      recencyError = 'Select both start and end dates for a custom date range.';
    } else {
      const rangeCheck = CustomDateRangeSchema.safeParse(config.customDateRange);
      if (!rangeCheck.success) {
        recencyError = rangeCheck.error.issues[0]?.message ?? 'Invalid custom date range.';
      }
    }
  }

  const configValid = phraseCheck.valid && recencyError === null;
  const datasetAvailable = activeDataset !== null;
  const isLicensedUnconfigured = config.providerPreference === 'authorised_api';
  const providerMatchesActive =
    activeDataset !== null && activeDataset.providerId === config.providerPreference;
  const providerReady = !isLicensedUnconfigured && providerMatchesActive;
  const isRunning = Boolean(options.isRunning);

  const discoveryExecutionAvailable = true;
  const canExecuteDiscovery =
    configValid && datasetAvailable && providerReady && !isRunning;

  let gateReason: string;
  if (isRunning) {
    gateReason =
      'Discovery execution is currently running against the active data source.';
  } else if (!configValid) {
    gateReason =
      'Enter a valid topic search phrase and date range before running discovery.';
  } else if (isLicensedUnconfigured) {
    gateReason =
      'Licensed or official API integration is not configured and live retrieval is unavailable (EDXSO never falls back to synthetic test data). Switch to the Labelled Test Dataset or Authorised Import in Data Sources.';
  } else if (!datasetAvailable) {
    gateReason =
      'Configuration is valid. Activate the Labelled Test Dataset or import an authorised JSON/CSV dataset in Data Sources to enable discovery.';
  } else if (!providerMatchesActive) {
    gateReason = `An active dataset is loaded from "${activeDataset.providerLabel}", which differs from your selected preference. Align your data source selection before running discovery.`;
  } else {
    gateReason = `Ready to run discovery, commenter extraction, and local semantic AI ranking against "${activeDataset.datasetName}" (${activeDataset.isSynthetic ? 'synthetic test dataset' : 'authorised user import'}).`;
  }

  return {
    configValid,
    datasetAvailable,
    providerReady,
    discoveryExecutionAvailable,
    canExecuteDiscovery,
    phraseError: phraseCheck.error,
    recencyError,
    gateReason,
  };
}

export interface DerivedOverviewMetrics {
  hasCompletedRun: boolean;
  postsDiscovered: string;
  postsHelper: string;
  uniqueProfiles: string;
  uniqueProfilesHelper: string;
  highRelevanceProfiles: string;
  highRelevanceHelper: string;
  coverageValue: string;
  coverageHelper: string;
}

/**
 * Strictly derives discovery-run metrics from completed discovery runs only.
 * Never treats source-dataset pool counts as discovered posts or extracted commenters.
 */
export function deriveOverviewMetrics(
  state: WorkspaceSessionState
): DerivedOverviewMetrics {
  // Prefer lightweight Phase 05 activeRun + Phase 06 activeAnalysis summaries from server stores
  const activeRun = state.activeRun ?? null;
  const activeAnalysis = state.activeAnalysis ?? null;
  if (activeRun) {
    const postCount = activeRun.selectedDiscoveredPosts;
    const coverageValue =
      postCount === 0
        ? '0 matching posts'
        : `${activeRun.postsCompleteCoverage}/${postCount} complete`;
    const coverageHelper =
      postCount === 0
        ? 'Completed empty search · No eligible posts in window'
        : `${activeRun.postsPartialCoverage} partial · ${activeRun.postsUnknownCoverage} unknown · ${activeRun.postsUnavailableComments} unavailable`;

    const hasMatchingAnalysis =
      activeAnalysis !== null && activeAnalysis.runId === activeRun.runId;

    const highRelevanceProfiles = hasMatchingAnalysis
      ? String(activeAnalysis.highRelevanceCount)
      : '—';

    const highRelevanceHelper = hasMatchingAnalysis
      ? activeAnalysis.totalExtractedProfiles === 0
        ? `0 profiles analysed (${activeAnalysis.modelId})`
        : `${activeAnalysis.rankedProfileCount} ranked · ${activeAnalysis.moderateRelevanceCount} moderate · ${activeAnalysis.manualReviewCount} manual review (≥ ${activeAnalysis.highRelevanceThreshold})`
      : `Threshold ≥ ${state.config.highRelevanceThreshold} (AI analysis not yet completed for this run)`;

    return {
      hasCompletedRun: true,
      postsDiscovered: `${postCount} / ${activeRun.targetPostCount}`,
      postsHelper: `${activeRun.eligibleMatchingPosts} eligible match${activeRun.eligibleMatchingPosts === 1 ? '' : 'es'} · ${activeRun.providerLabel}`,
      uniqueProfiles: String(activeRun.resolvedUniqueProfiles),
      uniqueProfilesHelper: `${activeRun.retrievedCommentEvents} comment events · ${activeRun.identityMergeCount} merged · ${activeRun.unresolvedCommenterRecords} unresolved`,
      highRelevanceProfiles,
      highRelevanceHelper,
      coverageValue,
      coverageHelper,
    };
  }

  const hasRun = Boolean(state.activeRunId);

  if (!hasRun) {
    return {
      hasCompletedRun: false,
      postsDiscovered: '—',
      postsHelper: state.activeDataset
        ? 'No discovery run executed yet (source pool is separate)'
        : 'No discovery run has been executed yet',
      uniqueProfiles: '—',
      uniqueProfilesHelper: 'Unavailable until a discovery extraction run completes',
      highRelevanceProfiles: '—',
      highRelevanceHelper: `Threshold ≥ ${state.config.highRelevanceThreshold} (runs after commenter extraction)`,
      coverageValue: '—',
      coverageHelper: 'Discovery coverage unavailable until a run completes',
    };
  }

  // Fallback for legacy Phase 03 unit-test session snapshots with inline posts/profiles
  const postCount = state.posts.length;
  const profileCount = state.profiles.length;
  const scoredProfiles = state.profiles.filter((p) => p.semanticRelevanceScore !== null);
  const highRelCount = scoredProfiles.filter(
    (p) => (p.semanticRelevanceScore as number) >= state.config.highRelevanceThreshold
  ).length;

  const completePosts = state.posts.filter((p) => p.commentCompleteness === 'complete').length;
  const partialPosts = state.posts.filter((p) => p.commentCompleteness === 'partial').length;
  const unavailablePosts = state.posts.filter(
    (p) => p.commentCompleteness === 'unavailable'
  ).length;

  let coverageValue = 'Unavailable';
  let coverageHelper = 'No posts with completeness metadata';
  if (postCount > 0) {
    coverageValue = `${completePosts}/${postCount} complete`;
    coverageHelper = `${partialPosts} partial · ${unavailablePosts} unavailable`;
  }

  return {
    hasCompletedRun: true,
    postsDiscovered: `${postCount} / ${state.config.targetPostCount}`,
    postsHelper: `Retrieved from ${state.sourceMetadata?.providerLabel ?? 'configured source'}`,
    uniqueProfiles: String(profileCount),
    uniqueProfilesHelper: 'Deduplicated across retrieved posts',
    highRelevanceProfiles: scoredProfiles.length > 0 ? String(highRelCount) : '—',
    highRelevanceHelper:
      scoredProfiles.length > 0
        ? `Profiles scoring ≥ ${state.config.highRelevanceThreshold}`
        : 'Relevance scores pending AI analysis',
    coverageValue,
    coverageHelper,
  };
}

export interface ReadinessItem {
  id: string;
  label: string;
  state: 'ready' | 'configured' | 'pending' | 'unavailable';
  statusLabel: string;
  detail: string;
}

export function deriveDataReadiness(state: WorkspaceSessionState): ReadinessItem[] {
  const phraseCheck = validateSearchPhraseInput(state.config.searchPhrase);
  const ds = state.activeDataset;
  const run = state.activeRun ?? null;
  const isLicensed = state.config.providerPreference === 'authorised_api';

  let providerItem: ReadinessItem;
  if (isLicensed) {
    providerItem = {
      id: 'data_source_config',
      label: 'Data provider status',
      state: 'unavailable',
      statusLabel: 'Not configured',
      detail:
        'Licensed or official API integration is not configured and does not fall back to synthetic data.',
    };
  } else if (ds && ds.providerId === state.config.providerPreference) {
    providerItem = {
      id: 'data_source_config',
      label: 'Active source dataset',
      state: 'ready',
      statusLabel: ds.isSynthetic ? 'Ready (Synthetic)' : 'Ready (User-supplied)',
      detail: `${ds.datasetName} — ${ds.postCount} source posts, ${ds.commentCount} comments, ${ds.profileCount} profiles available in session.`,
    };
  } else if (ds) {
    providerItem = {
      id: 'data_source_config',
      label: 'Active source dataset',
      state: 'configured',
      statusLabel: 'Different provider active',
      detail: `${ds.datasetName} is active in session; align your provider preference in Discovery or Data Sources.`,
    };
  } else {
    providerItem = {
      id: 'data_source_config',
      label: 'Active source dataset',
      state: 'pending',
      statusLabel: 'Not loaded',
      detail:
        'Activate the Labelled Test Dataset or validate and import an authorised JSON/CSV dataset in Data Sources.',
    };
  }

  const postDiscoveryItem: ReadinessItem = run
    ? {
        id: 'post_discovery',
        label: 'Post discovery execution',
        state: 'ready',
        statusLabel:
          run.selectedDiscoveredPosts === 0
            ? 'Completed (0 matches)'
            : `${run.selectedDiscoveredPosts} selected`,
        detail: `Selected ${run.selectedDiscoveredPosts} of ${run.eligibleMatchingPosts} eligible matches for “${run.searchPhrase}” (${run.matchingMode === 'strict_phrase' ? 'strict phrase' : 'related terms'}).`,
      }
    : {
        id: 'post_discovery',
        label: 'Post discovery execution',
        state: ds && !isLicensed ? 'configured' : 'pending',
        statusLabel: ds && !isLicensed ? 'Ready to run' : 'Awaiting source',
        detail:
          'Deterministic phrase matching and up-to-5 recent post selection execute against the active provider in Discovery.',
      };

  const commentExtractionItem: ReadinessItem = run
    ? {
        id: 'comment_extraction',
        label: 'Comment extraction & identity resolution',
        state: run.status === 'partial' ? 'configured' : 'ready',
        statusLabel: `${run.resolvedUniqueProfiles} profiles`,
        detail: `Extracted ${run.retrievedCommentEvents} comment events into ${run.resolvedUniqueProfiles} unique resolved profiles (${run.identityMergeCount} merged, ${run.unresolvedCommenterRecords} unresolved, ${run.relationshipCount} post-profile links).`,
      }
    : {
        id: 'comment_extraction',
        label: 'Comment extraction & identity resolution',
        state: ds && !isLicensed ? 'configured' : 'pending',
        statusLabel: ds && !isLicensed ? 'Ready to run' : 'Awaiting source',
        detail:
          'Retrieves all available comment pages, reconciles cross-post identities by strong signals, and preserves source provenance.',
      };

  const activeAnalysis = state.activeAnalysis ?? null;
  const aiRankingItem: ReadinessItem =
    run && activeAnalysis && activeAnalysis.runId === run.runId
      ? {
          id: 'ai_ranking',
          label: 'AI semantic ranking',
          state:
            activeAnalysis.status === 'completed'
              ? 'ready'
              : activeAnalysis.status === 'partial'
              ? 'configured'
              : 'unavailable',
          statusLabel:
            activeAnalysis.status === 'failed'
              ? 'Analysis failed'
              : activeAnalysis.rankedProfileCount === 0
              ? 'Completed (0 ranked)'
              : `${activeAnalysis.rankedProfileCount} ranked (${activeAnalysis.highRelevanceCount} high)`,
          detail: `${activeAnalysis.modelId} (${activeAnalysis.rankingConfigVersion}): ${activeAnalysis.analysedSuccessCount} scored, ${activeAnalysis.insufficientEvidenceCount} insufficient context, ${activeAnalysis.manualReviewCount} manual review (${Math.round(activeAnalysis.inferenceDurationMs)} ms inference).`,
        }
      : {
          id: 'ai_ranking',
          label: 'AI semantic ranking',
          state: run ? 'configured' : ds && !isLicensed ? 'configured' : 'pending',
          statusLabel: run ? 'Ready to analyse' : ds && !isLicensed ? 'Local model ready' : 'Awaiting extraction',
          detail:
            'Server-side Xenova/all-MiniLM-L6-v2 embeddings, 5-dimension relevance scoring, separate evidence confidence, and source-grounded explanations.',
        };

  return [
    {
      id: 'search_phrase',
      label: 'Search phrase',
      state: phraseCheck.valid ? 'ready' : 'pending',
      statusLabel: phraseCheck.valid ? 'Configured' : 'Not set',
      detail: phraseCheck.valid
        ? `Phrase saved: “${phraseCheck.normalized}”`
        : 'Enter a topic phrase in Discovery (e.g., K12 B2B Sales).',
    },
    providerItem,
    postDiscoveryItem,
    commentExtractionItem,
    aiRankingItem,
    {
      id: 'export_readiness',
      label: 'Traceable CSV & JSON exports',
      state: run ? 'ready' : 'pending',
      statusLabel: run
        ? state.shortlistedIds.length > 0
          ? `Ready (${state.shortlistedIds.length} shortlisted)`
          : 'Ready (Complete run)'
        : 'Awaiting run',
      detail: run
        ? `7 traceable export artifacts ready (Complete CSV/JSON, Shortlist CSV/JSON, Posts, Comments, and Relationships CSV) for run ${run.runId}.`
        : 'Run phrase discovery to generate verifiable CSV and versioned JSON exports in Exports.',
    },
  ];
}

export interface ShortlistMutationResult {
  nextState: WorkspaceSessionState;
  accepted: boolean;
  reason: string | null;
}

/**
 * Adds or removes a profile ID from the session shortlist.
 * Strictly rejects IDs that do not exist in `state.profiles` (or provided `validProfileIds`).
 */
export function toggleShortlistInState(
  state: WorkspaceSessionState,
  profileId: string,
  nowIso: string = new Date().toISOString(),
  validProfileIds?: ReadonlySet<string>
): ShortlistMutationResult {
  const existsInProfiles = validProfileIds
    ? validProfileIds.has(profileId)
    : state.profiles.some((p) => p.id === profileId);
  const alreadyShortlisted = state.shortlistedIds.includes(profileId);

  if (!alreadyShortlisted && !existsInProfiles) {
    return {
      nextState: state,
      accepted: false,
      reason: `Cannot shortlist nonexistent profile identifier "${profileId}".`,
    };
  }

  const nextIds = alreadyShortlisted
    ? state.shortlistedIds.filter((id) => id !== profileId)
    : [...state.shortlistedIds, profileId];

  return {
    nextState: {
      ...state,
      shortlistedIds: nextIds,
      updatedAt: nowIso,
    },
    accepted: true,
    reason: null,
  };
}

export type WorkspaceAction =
  | { type: 'HYDRATE_SESSION'; session: WorkspaceSessionState }
  | {
      type: 'UPDATE_CONFIG';
      patch: {
        searchPhrase?: string;
        recencyWindow?: RecencyWindow;
        customDateRange?: CustomDateRange | null;
        providerPreference?: ProviderPreference;
      };
      nowIso?: string;
    }
  | { type: 'SET_ACTIVE_DATASET'; dataset: ActiveDatasetSummary | null; nowIso?: string }
  | {
      type: 'TOGGLE_SHORTLIST';
      profileId: string;
      validProfileIds?: ReadonlySet<string>;
      nowIso?: string;
    }
  | { type: 'REMOVE_SHORTLIST'; profileId: string; nowIso?: string }
  | { type: 'BULK_REMOVE_SHORTLIST'; profileIds: string[]; nowIso?: string }
  | { type: 'CLEAR_SHORTLIST'; nowIso?: string }
  | {
      type: 'SET_REVIEW_DECISION';
      profileId: string;
      decision: ProfileReviewDecision | null;
      nowIso?: string;
    }
  | { type: 'RESET_SESSION'; freshSession: WorkspaceSessionState };

export function workspaceReducer(
  state: WorkspaceSessionState,
  action: WorkspaceAction
): WorkspaceSessionState {
  switch (action.type) {
    case 'HYDRATE_SESSION':
      return {
        ...action.session,
        reviewDecisions: action.session.reviewDecisions ?? {},
      };

    case 'SET_ACTIVE_DATASET': {
      const phraseValid = validateSearchPhraseInput(state.config.searchPhrase).valid;
      return {
        ...state,
        activeDataset: action.dataset,
        activeRunId: null,
        activeRun: null,
        activeAnalysis: null,
        pipelineStatus: 'idle',
        stages: createInitialClientStages(phraseValid),
        posts: [],
        profiles: [],
        relationships: [],
        sourceMetadata: null,
        shortlistedIds: [],
        reviewDecisions: {},
        warnings: [],
        errors: [],
        config: action.dataset
          ? {
              ...state.config,
              providerPreference: action.dataset.providerId,
            }
          : state.config,
        updatedAt: action.nowIso ?? new Date().toISOString(),
      };
    }

    case 'UPDATE_CONFIG': {
      const nowIso = action.nowIso ?? new Date().toISOString();
      const nextPhrase =
        action.patch.searchPhrase !== undefined
          ? action.patch.searchPhrase
          : state.config.searchPhrase;
      const nextRecency = action.patch.recencyWindow ?? state.config.recencyWindow;
      const nextCustomRange =
        nextRecency === 'custom'
          ? action.patch.customDateRange !== undefined
            ? action.patch.customDateRange
            : state.config.customDateRange
          : null;
      const nextProvider = action.patch.providerPreference ?? state.config.providerPreference;

      const phraseValid = validateSearchPhraseInput(nextPhrase).valid;

      const nextStages = state.activeRunId
        ? state.stages
        : createInitialClientStages(phraseValid);

      return {
        ...state,
        config: {
          ...state.config,
          searchPhrase: nextPhrase,
          recencyWindow: nextRecency,
          customDateRange: nextCustomRange,
          providerPreference: nextProvider,
        },
        stages: nextStages,
        updatedAt: nowIso,
      };
    }

    case 'TOGGLE_SHORTLIST': {
      const result = toggleShortlistInState(
        state,
        action.profileId,
        action.nowIso,
        action.validProfileIds
      );
      return result.nextState;
    }

    case 'REMOVE_SHORTLIST': {
      if (!state.shortlistedIds.includes(action.profileId)) {
        return state;
      }
      return {
        ...state,
        shortlistedIds: state.shortlistedIds.filter((id) => id !== action.profileId),
        updatedAt: action.nowIso ?? new Date().toISOString(),
      };
    }

    case 'BULK_REMOVE_SHORTLIST': {
      if (action.profileIds.length === 0) return state;
      const toRemove = new Set(action.profileIds);
      const nextIds = state.shortlistedIds.filter((id) => !toRemove.has(id));
      if (nextIds.length === state.shortlistedIds.length) return state;
      return {
        ...state,
        shortlistedIds: nextIds,
        updatedAt: action.nowIso ?? new Date().toISOString(),
      };
    }

    case 'CLEAR_SHORTLIST': {
      if (state.shortlistedIds.length === 0) {
        return state;
      }
      return {
        ...state,
        shortlistedIds: [],
        updatedAt: action.nowIso ?? new Date().toISOString(),
      };
    }

    case 'SET_REVIEW_DECISION': {
      const nextDecisions = { ...(state.reviewDecisions ?? {}) };
      if (action.decision === null) {
        delete nextDecisions[action.profileId];
      } else {
        nextDecisions[action.profileId] = action.decision;
      }
      return {
        ...state,
        reviewDecisions: nextDecisions,
        updatedAt: action.nowIso ?? new Date().toISOString(),
      };
    }

    case 'RESET_SESSION':
      return {
        ...action.freshSession,
        reviewDecisions: action.freshSession.reviewDecisions ?? {},
      };

    default:
      return state;
  }
}
