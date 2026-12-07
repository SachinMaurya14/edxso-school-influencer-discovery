import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ModelRuntimeInfo,
  PostAiSummary,
  ProfileAiAnalysis,
  RunAnalysisSummary,
} from '../../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  DiscoveryRelationshipRecord,
  DiscoveryRunSummary,
  ExtractedCommentEvent,
  IdentityConflictRecord,
  MatchingMode,
  ResolvedProfessionalProfile,
  UnresolvedCommenterRecord,
} from '../../../shared/discoverySchemas.ts';
import {
  normalizeSearchPhrase,
  type CustomDateRange,
  type ProfileReviewDecision,
  type ProviderPreference,
  type RecencyWindow,
  type ReviewDecisionStatus,
  type WorkspaceSessionState,
} from '../../../shared/schemas.ts';
import {
  AiApiError,
  analyseDiscoveryRunApi,
  fetchAiStatusApi,
  fetchRunRankingsApi,
} from '../ai/aiApi.ts';
import {
  DiscoveryApiError,
  clearShortlistApi,
  executeDiscoveryRunApi,
  fetchCurrentDiscoveryApi,
  fetchRunCommentsApi,
  fetchRunPeopleApi,
  fetchRunPostsApi,
  fetchRunRelationshipsApi,
  updateReviewDecisionApi,
  updateShortlistApi,
} from '../discovery/discoveryApi.ts';
import { bulkRemoveShortlistApi } from '../intelligence/intelligenceApi.ts';
import {
  createDefaultPeopleFilters,
  type PeopleExplorerFilters,
} from '../people/resultsTypes.ts';
import {
  createInitialWorkspaceState,
  deriveDataReadiness,
  deriveOverviewMetrics,
  evaluateDiscoveryReadiness,
  toggleShortlistInState,
  workspaceReducer,
  type DerivedOverviewMetrics,
  type DiscoveryReadinessGate,
  type ReadinessItem,
} from './sessionLogic.ts';

const SIDEBAR_STORAGE_KEY = 'edxso_sidebar_collapsed';

export type ServerSyncStatus = 'connecting' | 'synced' | 'offline';

export interface ActiveRunRecords {
  run: DiscoveryRunSummary | null;
  analysis: RunAnalysisSummary | null;
  profileAnalysesById: Record<string, ProfileAiAnalysis>;
  postAiSummaries: Record<string, PostAiSummary>;
  posts: DiscoveredPostRecord[];
  profiles: ResolvedProfessionalProfile[];
  comments: ExtractedCommentEvent[];
  relationships: DiscoveryRelationshipRecord[];
  identityConflicts: IdentityConflictRecord[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
}

const EMPTY_RUN_RECORDS: ActiveRunRecords = {
  run: null,
  analysis: null,
  profileAnalysesById: {},
  postAiSummaries: {},
  posts: [],
  profiles: [],
  comments: [],
  relationships: [],
  identityConflicts: [],
  unresolvedCommenters: [],
};

export interface ExecuteDiscoveryInput {
  searchPhrase: string;
  providerPreference: ProviderPreference;
  recencyWindow: RecencyWindow;
  customDateRange: CustomDateRange | null;
  matchingMode: MatchingMode;
}

export interface SessionContextValue {
  state: WorkspaceSessionState;
  syncStatus: ServerSyncStatus;
  syncNotice: string | null;
  overviewMetrics: DerivedOverviewMetrics;
  readinessItems: ReadinessItem[];
  discoveryGate: DiscoveryReadinessGate;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  // Phase 05 + 06 active extraction & semantic AI ranking state
  runData: ActiveRunRecords;
  modelInfo: ModelRuntimeInfo | null;
  isRunningDiscovery: boolean;
  isAnalysingRun: boolean;
  isLoadingRunData: boolean;
  runError: string | null;
  analysisError: string | null;
  clearRunError: () => void;
  // Phase 07 run-scoped explorer filters, comparison & review controls
  peopleFilters: PeopleExplorerFilters;
  setPeopleFilters: (
    updater:
      | PeopleExplorerFilters
      | ((prev: PeopleExplorerFilters) => PeopleExplorerFilters)
  ) => void;
  resetPeopleFilters: () => void;
  comparisonIds: string[];
  toggleComparison: (profileId: string) => { accepted: boolean; reason: string | null };
  removeComparison: (profileId: string) => void;
  clearComparison: () => void;
  updateReviewDecision: (
    profileId: string,
    status: ReviewDecisionStatus,
    note?: string
  ) => Promise<{ ok: true; decision: ProfileReviewDecision | null } | { ok: false; error: string }>;
  clearShortlist: () => Promise<void>;
  bulkRemoveShortlist: (profileIds: string[]) => Promise<void>;
  executeDiscoveryRun: (
    input: ExecuteDiscoveryInput
  ) => Promise<
    | {
        ok: true;
        run: DiscoveryRunSummary;
        analysis: RunAnalysisSummary | null;
        analysisError: string | null;
      }
    | { ok: false; error: string }
  >;
  analyseCurrentRun: (
    forceReanalyse?: boolean
  ) => Promise<{ ok: true; analysis: RunAnalysisSummary } | { ok: false; error: string }>;
  refreshCurrentRun: () => Promise<void>;
  refreshModelInfo: () => Promise<void>;
  hydrateSession: (session: WorkspaceSessionState) => void;
  refreshSession: () => Promise<void>;
  updateConfig: (patch: {
    searchPhrase?: string;
    recencyWindow?: RecencyWindow;
    customDateRange?: CustomDateRange | null;
    providerPreference?: ProviderPreference;
  }) => Promise<void>;
  toggleShortlist: (profileId: string) => { accepted: boolean; reason: string | null };
  removeShortlist: (profileId: string) => void;
  clearSession: () => Promise<void>;
  dismissSyncNotice: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function readSidebarPref(): boolean {
  try {
    return window.sessionStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

async function fetchAllPaginated<T>(
  fetcher: (
    page: number,
    pageSize: number
  ) => Promise<{ items: T[]; pagination: { hasNextPage: boolean } }>,
  pageSize: number = 100,
  maxPages: number = 20
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetcher(page, pageSize);
    all.push(...res.items);
    if (!res.pagination.hasNextPage || res.items.length === 0) {
      break;
    }
  }
  return all;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(workspaceReducer, undefined, () =>
    createInitialWorkspaceState()
  );
  const [syncStatus, setSyncStatus] = useState<ServerSyncStatus>('connecting');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(readSidebarPref);

  const [runData, setRunData] = useState<ActiveRunRecords>(EMPTY_RUN_RECORDS);
  const [modelInfo, setModelInfo] = useState<ModelRuntimeInfo | null>(null);
  const [isRunningDiscovery, setIsRunningDiscovery] = useState(false);
  const [isAnalysingRun, setIsAnalysingRun] = useState(false);
  const [isLoadingRunData, setIsLoadingRunData] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [peopleFilters, setPeopleFilters] = useState<PeopleExplorerFilters>(() =>
    createDefaultPeopleFilters(true)
  );
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const lastTrackedRunIdRef = useRef<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const runDataRef = useRef(runData);
  runDataRef.current = runData;

  const loadSeqRef = useRef(0);

  // Reset run-scoped comparison selection & filters cleanly whenever the active run changes or is invalidated
  useEffect(() => {
    const currentRunId = state.activeRunId ?? null;
    if (lastTrackedRunIdRef.current !== currentRunId) {
      lastTrackedRunIdRef.current = currentRunId;
      setComparisonIds([]);
      setPeopleFilters(createDefaultPeopleFilters(Boolean(state.activeAnalysis)));
    }
  }, [state.activeRunId, state.activeAnalysis]);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    try {
      window.sessionStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }, []);

  const refreshModelInfo = useCallback(async () => {
    try {
      const status = await fetchAiStatusApi(false);
      setModelInfo(status.model);
    } catch {
      // Ignore transient offline errors
    }
  }, []);

  const loadRunRecordsForId = useCallback(async (expectedRunId: string | null) => {
    const seq = ++loadSeqRef.current;
    if (!expectedRunId) {
      setRunData(EMPTY_RUN_RECORDS);
      setIsLoadingRunData(false);
      return;
    }

    setIsLoadingRunData(true);
    try {
      const current = await fetchCurrentDiscoveryApi();
      if (seq !== loadSeqRef.current) return;

      if (!current.active || !current.run) {
        setRunData(EMPTY_RUN_RECORDS);
        return;
      }

      const runId = current.run.runId;
      let postAiSummaries: Record<string, PostAiSummary> = {};
      const [posts, rankedItems, comments, relationships] = await Promise.all([
        fetchAllPaginated(
          async (page, pageSize) => {
            const res = await fetchRunPostsApi(runId, page, pageSize);
            if (res.postAiSummaries) {
              postAiSummaries = { ...postAiSummaries, ...res.postAiSummaries };
            }
            return res;
          },
          20,
          5
        ),
        fetchAllPaginated(
          (page, pageSize) =>
            fetchRunRankingsApi(runId, {
              page,
              pageSize,
              sort: current.analysis ? 'rank_asc' : 'name_asc',
            }),
          100,
          20
        ).catch(async () => {
          // Graceful fallback to Phase 05 /people endpoint if /rankings fails
          const people = await fetchAllPaginated(
            (page, pageSize) =>
              fetchRunPeopleApi(runId, { page, pageSize, sort: 'name_asc' }),
            100,
            20
          );
          return people.map((profile) => ({ profile, analysis: null }));
        }),
        fetchAllPaginated(
          (page, pageSize) => fetchRunCommentsApi(runId, { page, pageSize }),
          100,
          30
        ),
        fetchAllPaginated(
          (page, pageSize) => fetchRunRelationshipsApi(runId, { page, pageSize }),
          100,
          30
        ),
      ]);

      if (seq !== loadSeqRef.current) return;

      const profiles: ResolvedProfessionalProfile[] = [];
      const profileAnalysesById: Record<string, ProfileAiAnalysis> = {};
      for (const item of rankedItems) {
        profiles.push(item.profile);
        if (item.analysis) {
          profileAnalysesById[item.profile.id] = item.analysis;
        }
      }

      setRunData({
        run: current.run,
        analysis: current.analysis ?? null,
        profileAnalysesById,
        postAiSummaries,
        posts,
        profiles,
        comments,
        relationships,
        identityConflicts: current.identityConflicts,
        unresolvedCommenters: current.unresolvedCommenters,
      });
    } catch {
      if (seq !== loadSeqRef.current) return;
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoadingRunData(false);
      }
    }
  }, []);

  const hydrateSession = useCallback(
    (session: WorkspaceSessionState) => {
      dispatch({ type: 'HYDRATE_SESSION', session });
      setSyncStatus('synced');
      if (!session.activeRunId) {
        loadSeqRef.current += 1;
        setRunData(EMPTY_RUN_RECORDS);
        setAnalysisError(null);
      } else if (
        runDataRef.current.run?.runId !== session.activeRunId ||
        (session.activeAnalysis?.analysisRunId ?? null) !==
          (runDataRef.current.analysis?.analysisRunId ?? null)
      ) {
        void loadRunRecordsForId(session.activeRunId);
      }
    },
    [loadRunRecordsForId]
  );

  const refreshCurrentRun = useCallback(async () => {
    await loadRunRecordsForId(stateRef.current.activeRunId);
  }, [loadRunRecordsForId]);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/session', {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        throw new Error(`Session sync failed (${res.status})`);
      }
      const data = (await res.json()) as {
        session: WorkspaceSessionState;
        expiredPrevious?: boolean;
      };
      dispatch({ type: 'HYDRATE_SESSION', session: data.session });
      setSyncStatus('synced');
      if (data.expiredPrevious) {
        setSyncNotice(
          'Your previous temporary session expired and a fresh session was initialized.'
        );
      }
      await loadRunRecordsForId(data.session.activeRunId);
    } catch {
      setSyncStatus('offline');
    }
  }, [loadRunRecordsForId]);

  useEffect(() => {
    let active = true;
    async function initSession() {
      try {
        const res = await fetch('/api/session', {
          method: 'GET',
          credentials: 'same-origin',
        });
        if (!res.ok) {
          throw new Error(`Session initialization failed (${res.status})`);
        }
        const data = (await res.json()) as {
          session: WorkspaceSessionState;
          expiredPrevious?: boolean;
        };
        if (!active) return;
        dispatch({ type: 'HYDRATE_SESSION', session: data.session });
        setSyncStatus('synced');
        if (data.expiredPrevious) {
          setSyncNotice(
            'Your previous temporary session expired and a fresh session was initialized.'
          );
        }
        void refreshModelInfo();
        if (data.session.activeRunId) {
          await loadRunRecordsForId(data.session.activeRunId);
        }
      } catch {
        if (!active) return;
        setSyncStatus('offline');
        setSyncNotice(
          'Running in local browser session mode; temporary server session could not be reached.'
        );
      }
    }
    void initSession();
    return () => {
      active = false;
    };
  }, [loadRunRecordsForId, refreshModelInfo]);

  const updateConfig = useCallback(
    async (patch: {
      searchPhrase?: string;
      recencyWindow?: RecencyWindow;
      customDateRange?: CustomDateRange | null;
      providerPreference?: ProviderPreference;
    }) => {
      const normalizedPatch = {
        ...patch,
        searchPhrase:
          patch.searchPhrase !== undefined
            ? normalizeSearchPhrase(patch.searchPhrase)
            : undefined,
      };
      dispatch({ type: 'UPDATE_CONFIG', patch: normalizedPatch });

      try {
        const res = await fetch('/api/session/config', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'EDXSO-Workspace',
          },
          body: JSON.stringify(normalizedPatch),
        });

        if (res.status === 401 || res.status === 410) {
          const reinit = await fetch('/api/session', { credentials: 'same-origin' });
          if (reinit.ok) {
            const retry = await fetch('/api/session/config', {
              method: 'PUT',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'EDXSO-Workspace',
              },
              body: JSON.stringify(normalizedPatch),
            });
            if (retry.ok) {
              const retryData = (await retry.json()) as { session: WorkspaceSessionState };
              dispatch({ type: 'HYDRATE_SESSION', session: retryData.session });
              setSyncStatus('synced');
              setSyncNotice('Previous session expired; configuration saved to a new session.');
              return;
            }
          }
        }

        if (res.ok) {
          const data = (await res.json()) as { session: WorkspaceSessionState };
          dispatch({ type: 'HYDRATE_SESSION', session: data.session });
          setSyncStatus('synced');
        }
      } catch {
        setSyncStatus('offline');
      }
    },
    []
  );

  const executeDiscoveryRun = useCallback(
    async (
      input: ExecuteDiscoveryInput
    ): Promise<
      | {
          ok: true;
          run: DiscoveryRunSummary;
          analysis: RunAnalysisSummary | null;
          analysisError: string | null;
        }
      | { ok: false; error: string }
    > => {
      if (isRunningDiscovery) {
        return {
          ok: false,
          error: 'A discovery run is already in progress for this session.',
        };
      }

      setIsRunningDiscovery(true);
      setRunError(null);
      setAnalysisError(null);
      const seq = ++loadSeqRef.current;

      try {
        const response = await executeDiscoveryRunApi({
          searchPhrase: normalizeSearchPhrase(input.searchPhrase),
          providerPreference: input.providerPreference,
          datasetId: stateRef.current.activeDataset?.datasetId ?? null,
          recencyWindow: input.recencyWindow,
          customDateRange:
            input.recencyWindow === 'custom' ? input.customDateRange : null,
          targetPostCount: stateRef.current.config.targetPostCount,
          matchingMode: input.matchingMode,
          runAiAnalysis: true,
          requestId: `req-${Date.now()}-${seq}`,
        });

        if (seq !== loadSeqRef.current) {
          return { ok: false, error: 'Superseded by a newer workspace action.' };
        }

        dispatch({ type: 'HYDRATE_SESSION', session: response.session });
        setSyncStatus('synced');
        setAnalysisError(response.analysisError ?? null);

        await Promise.all([loadRunRecordsForId(response.run.runId), refreshModelInfo()]);
        return {
          ok: true,
          run: response.run,
          analysis: response.analysis ?? null,
          analysisError: response.analysisError ?? null,
        };
      } catch (err) {
        const message =
          err instanceof DiscoveryApiError
            ? err.message
            : err instanceof Error
            ? err.message
            : 'Discovery run failed unexpectedly.';
        if (seq === loadSeqRef.current) {
          setRunError(message);
        }
        return { ok: false, error: message };
      } finally {
        setIsRunningDiscovery(false);
      }
    },
    [isRunningDiscovery, loadRunRecordsForId, refreshModelInfo]
  );

  const analyseCurrentRun = useCallback(
    async (
      forceReanalyse: boolean = false
    ): Promise<{ ok: true; analysis: RunAnalysisSummary } | { ok: false; error: string }> => {
      const runId = stateRef.current.activeRunId;
      if (!runId) {
        return { ok: false, error: 'No active discovery run is available to analyse.' };
      }
      if (isAnalysingRun || isRunningDiscovery) {
        return { ok: false, error: 'Semantic AI analysis is already running for this session.' };
      }

      setIsAnalysingRun(true);
      setAnalysisError(null);
      try {
        const response = await analyseDiscoveryRunApi(runId, forceReanalyse);
        dispatch({ type: 'HYDRATE_SESSION', session: response.session });
        setSyncStatus('synced');
        await Promise.all([loadRunRecordsForId(runId), refreshModelInfo()]);
        return { ok: true, analysis: response.analysis };
      } catch (err) {
        const message =
          err instanceof AiApiError
            ? err.message
            : err instanceof Error
            ? err.message
            : 'Semantic AI analysis failed.';
        setAnalysisError(message);
        return { ok: false, error: message };
      } finally {
        setIsAnalysingRun(false);
      }
    },
    [isAnalysingRun, isRunningDiscovery, loadRunRecordsForId, refreshModelInfo]
  );

  const toggleShortlist = useCallback((profileId: string) => {
    const validIds = new Set<string>([
      ...runDataRef.current.profiles.map((p) => p.id),
      ...stateRef.current.profiles.map((p) => p.id),
    ]);
    const result = toggleShortlistInState(
      stateRef.current,
      profileId,
      new Date().toISOString(),
      validIds
    );
    if (result.accepted) {
      dispatch({ type: 'TOGGLE_SHORTLIST', profileId, validProfileIds: validIds });
      void updateShortlistApi(profileId, 'toggle')
        .then((res) => {
          dispatch({ type: 'HYDRATE_SESSION', session: res.session });
        })
        .catch(() => {
          // Keep optimistic update if offline
        });
    }
    return { accepted: result.accepted, reason: result.reason };
  }, []);

  const removeShortlist = useCallback((profileId: string) => {
    dispatch({ type: 'REMOVE_SHORTLIST', profileId });
    void updateShortlistApi(profileId, 'remove')
      .then((res) => {
        dispatch({ type: 'HYDRATE_SESSION', session: res.session });
      })
      .catch(() => {
        // Ignore offline failure
      });
  }, []);

  const clearShortlist = useCallback(async () => {
    dispatch({ type: 'CLEAR_SHORTLIST' });
    try {
      const res = await clearShortlistApi();
      dispatch({ type: 'HYDRATE_SESSION', session: res.session });
      setSyncStatus('synced');
    } catch {
      // Keep optimistic clear if offline
    }
  }, []);

  const updateReviewDecision = useCallback(
    async (
      profileId: string,
      status: ReviewDecisionStatus,
      note: string = ''
    ): Promise<
      { ok: true; decision: ProfileReviewDecision | null } | { ok: false; error: string }
    > => {
      const cleanNote = note.replace(/\r\n/g, '\n').trim();
      const optimisticDecision: ProfileReviewDecision | null =
        status === 'not_reviewed' && cleanNote.length === 0
          ? null
          : {
              profileId,
              status,
              note: cleanNote,
              updatedAt: new Date().toISOString(),
            };
      dispatch({ type: 'SET_REVIEW_DECISION', profileId, decision: optimisticDecision });

      try {
        const res = await updateReviewDecisionApi(profileId, status, cleanNote);
        dispatch({ type: 'HYDRATE_SESSION', session: res.session });
        setSyncStatus('synced');
        return { ok: true, decision: res.decision };
      } catch (err) {
        const message =
          err instanceof DiscoveryApiError
            ? err.message
            : err instanceof Error
            ? err.message
            : 'Unable to save review decision.';
        // Re-sync session to revert optimistic change if rejected by server
        void refreshSession();
        return { ok: false, error: message };
      }
    },
    [refreshSession]
  );

  const resetPeopleFilters = useCallback(() => {
    setPeopleFilters(createDefaultPeopleFilters(Boolean(stateRef.current.activeAnalysis)));
  }, []);

  const toggleComparison = useCallback(
    (profileId: string): { accepted: boolean; reason: string | null } => {
      const validIds = new Set(runDataRef.current.profiles.map((p) => p.id));
      let result: { accepted: boolean; reason: string | null } = {
        accepted: true,
        reason: null,
      };
      setComparisonIds((prev) => {
        if (prev.includes(profileId)) {
          return prev.filter((id) => id !== profileId);
        }
        if (validIds.size > 0 && !validIds.has(profileId)) {
          result = {
            accepted: false,
            reason: 'Only profiles from the active discovery run can be compared.',
          };
          return prev;
        }
        if (prev.length >= 3) {
          result = {
            accepted: false,
            reason: 'You can compare up to 3 professionals side by side.',
          };
          return prev;
        }
        return [...prev, profileId];
      });
      return result;
    },
    []
  );

  const removeComparison = useCallback((profileId: string) => {
    setComparisonIds((prev) => prev.filter((id) => id !== profileId));
  }, []);

  const clearComparison = useCallback(() => {
    setComparisonIds([]);
  }, []);

  const bulkRemoveShortlist = useCallback(async (profileIds: string[]) => {
    if (profileIds.length === 0) return;
    dispatch({ type: 'BULK_REMOVE_SHORTLIST', profileIds });
    try {
      const result = await bulkRemoveShortlistApi(profileIds);
      dispatch({ type: 'HYDRATE_SESSION', session: result.session });
      setSyncStatus('synced');
    } catch {
      setSyncStatus('offline');
    }
  }, []);

  const clearSession = useCallback(async () => {
    loadSeqRef.current += 1;
    setRunData(EMPTY_RUN_RECORDS);
    setComparisonIds([]);
    setPeopleFilters(createDefaultPeopleFilters(true));
    setRunError(null);
    setAnalysisError(null);
    try {
      const res = await fetch('/api/session', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'EDXSO-Workspace',
        },
      });
      if (res.ok) {
        const data = (await res.json()) as { session: WorkspaceSessionState };
        dispatch({ type: 'RESET_SESSION', freshSession: data.session });
        setSyncStatus('synced');
        setSyncNotice(
          'Session cleared along with temporary datasets, extraction runs, AI analyses, shortlist, and review notes. A fresh session is active.'
        );
        return;
      }
    } catch {
      // Fallback to local reset
    }
    dispatch({
      type: 'RESET_SESSION',
      freshSession: createInitialWorkspaceState(`local-${Date.now()}`),
    });
    setSyncNotice('Local workspace session cleared.');
  }, []);

  const dismissSyncNotice = useCallback(() => setSyncNotice(null), []);
  const clearRunError = useCallback(() => {
    setRunError(null);
    setAnalysisError(null);
  }, []);

  const overviewMetrics = useMemo(() => deriveOverviewMetrics(state), [state]);
  const readinessItems = useMemo(() => deriveDataReadiness(state), [state]);
  const discoveryGate = useMemo(
    () =>
      evaluateDiscoveryReadiness(state.config, state.activeDataset, {
        isRunning: isRunningDiscovery,
      }),
    [state.config, state.activeDataset, isRunningDiscovery]
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      state,
      syncStatus,
      syncNotice,
      overviewMetrics,
      readinessItems,
      discoveryGate,
      sidebarCollapsed,
      setSidebarCollapsed,
      runData,
      modelInfo,
      isRunningDiscovery,
      isAnalysingRun,
      isLoadingRunData,
      runError,
      analysisError,
      clearRunError,
      peopleFilters,
      setPeopleFilters,
      resetPeopleFilters,
      comparisonIds,
      toggleComparison,
      removeComparison,
      clearComparison,
      updateReviewDecision,
      clearShortlist,
      bulkRemoveShortlist,
      executeDiscoveryRun,
      analyseCurrentRun,
      refreshCurrentRun,
      refreshModelInfo,
      hydrateSession,
      refreshSession,
      updateConfig,
      toggleShortlist,
      removeShortlist,
      clearSession,
      dismissSyncNotice,
    }),
    [
      state,
      syncStatus,
      syncNotice,
      overviewMetrics,
      readinessItems,
      discoveryGate,
      sidebarCollapsed,
      setSidebarCollapsed,
      runData,
      modelInfo,
      isRunningDiscovery,
      isAnalysingRun,
      isLoadingRunData,
      runError,
      analysisError,
      clearRunError,
      peopleFilters,
      resetPeopleFilters,
      comparisonIds,
      toggleComparison,
      removeComparison,
      clearComparison,
      updateReviewDecision,
      clearShortlist,
      bulkRemoveShortlist,
      executeDiscoveryRun,
      analyseCurrentRun,
      refreshCurrentRun,
      refreshModelInfo,
      hydrateSession,
      refreshSession,
      updateConfig,
      toggleShortlist,
      removeShortlist,
      clearSession,
      dismissSyncNotice,
    ]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useWorkspaceSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useWorkspaceSession must be used inside a SessionProvider.');
  }
  return ctx;
}
