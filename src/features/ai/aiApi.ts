import type {
  EvidenceTraceabilityReport,
  ModelRuntimeInfo,
  ModelSmokeTestReport,
  ProfileAiAnalysis,
  RankingsFacetCounts,
  RunAnalysisSummary,
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
} from '../../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../../shared/discoverySchemas.ts';
import type { PaginationMeta } from '../../../shared/providerSchemas.ts';
import type {
  ProfileReviewDecision,
  ReviewDecisionStatus,
  StageExecutionState,
  WorkspaceSessionState,
} from '../../../shared/schemas.ts';
import type { ExplorerSortKey } from '../people/resultsTypes.ts';

export class AiApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: string[];

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message);
    this.name = 'AiApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  if (text) {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }
  if (!res.ok) {
    throw new AiApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'AI_API_ERROR',
      typeof body.error === 'string'
        ? body.error
        : `Semantic AI request failed (${res.status}).`,
      Array.isArray(body.details)
        ? body.details.filter((d): d is string => typeof d === 'string')
        : undefined
    );
  }
  return body as T;
}

export interface AiModelsResponse {
  primary: ModelRuntimeInfo;
  scoringConfig: {
    version: string;
    prototypeLibraryVersion: string;
    weights: typeof RANKING_DIMENSION_WEIGHTS;
    thresholds: typeof RELEVANCE_BAND_THRESHOLDS;
  };
}

export interface AiStatusResponse {
  model: ModelRuntimeInfo;
  smokeTest: ModelSmokeTestReport | null;
  storage: {
    totalAnalyses: number;
    totalAnalysisBytes: number;
    combinedGlobalBytes: number;
    maxGlobalCombinedBytes: number;
  };
}

export interface SmokeTestResponse {
  model: ModelRuntimeInfo;
  smokeTest: ModelSmokeTestReport;
}

export interface AnalyseRunResponse {
  session: WorkspaceSessionState;
  analysis: RunAnalysisSummary;
  stages: StageExecutionState[];
}

export interface RunAnalysisResponse {
  available: boolean;
  runId: string;
  datasetId: string;
  analysis: RunAnalysisSummary | null;
  stages: StageExecutionState[];
}

export interface RankedProfileItem {
  profile: ResolvedProfessionalProfile;
  analysis: ProfileAiAnalysis | null;
}

export interface PaginatedRankingsResponse {
  runId: string;
  datasetId: string;
  isSynthetic: boolean;
  analysisAvailable: boolean;
  analysisSummary: RunAnalysisSummary | null;
  totalUnfiltered: number;
  facets?: RankingsFacetCounts;
  items: RankedProfileItem[];
  pagination: PaginationMeta;
}

export interface ProfileAnalysisDetailResponse {
  runId: string;
  datasetId: string;
  isSynthetic: boolean;
  profile: ResolvedProfessionalProfile;
  analysis: ProfileAiAnalysis | null;
  associatedComments: ExtractedCommentEvent[];
  associatedPosts: DiscoveredPostRecord[];
  traceabilityReport?: EvidenceTraceabilityReport;
  reviewDecision?: ProfileReviewDecision | null;
  isShortlisted?: boolean;
}

export interface CompareProfilesResponse {
  runId: string;
  datasetId: string;
  isSynthetic: boolean;
  searchPhrase: string;
  analysisAvailable: boolean;
  items: Array<{
    profile: ResolvedProfessionalProfile;
    analysis: ProfileAiAnalysis | null;
    associatedComments: ExtractedCommentEvent[];
    associatedPosts: DiscoveredPostRecord[];
    traceabilityReport: EvidenceTraceabilityReport;
    reviewDecision: ProfileReviewDecision | null;
    isShortlisted: boolean;
  }>;
}

export interface FetchRankingsParams {
  page?: number;
  pageSize?: number;
  q?: string;
  category?: string;
  includeSecondary?: boolean;
  band?: string;
  minScore?: number | null;
  maxScore?: number | null;
  confidence?: string;
  minConfidence?: number | null;
  maxConfidence?: number | null;
  postId?: string;
  completeness?: 'all' | 'complete' | 'incomplete';
  hasProfileUrl?: 'all' | 'yes' | 'no';
  missingContext?: 'all' | 'missing' | 'complete';
  hasConflicts?: boolean;
  manualReviewOnly?: boolean;
  insufficientOnly?: boolean;
  shortlistedOnly?: boolean;
  rankedState?: 'all' | 'ranked' | 'unranked';
  reviewStatus?: 'all' | ReviewDecisionStatus;
  sort?: ExplorerSortKey;
  signal?: AbortSignal;
}

export async function fetchAiModelsApi(): Promise<AiModelsResponse> {
  const res = await fetch('/api/ai/models', {
    method: 'GET',
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<AiModelsResponse>(res);
}

export async function fetchAiStatusApi(runSmokeTest: boolean = false): Promise<AiStatusResponse> {
  const qs = runSmokeTest ? '?runSmokeTest=true' : '';
  const res = await fetch(`/api/ai/status${qs}`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<AiStatusResponse>(res);
}

export async function runAiSmokeTestApi(
  forceRefresh: boolean = false
): Promise<SmokeTestResponse> {
  const res = await fetch('/api/ai/smoke-test', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ forceRefresh }),
  });
  return parseJsonOrThrow<SmokeTestResponse>(res);
}

export async function analyseDiscoveryRunApi(
  runId: string,
  forceReanalyse: boolean = false
): Promise<AnalyseRunResponse> {
  const res = await fetch(`/api/discovery/runs/${encodeURIComponent(runId)}/analyse`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ forceReanalyse }),
  });
  return parseJsonOrThrow<AnalyseRunResponse>(res);
}

export async function fetchRunAnalysisApi(runId: string): Promise<RunAnalysisResponse> {
  const res = await fetch(`/api/discovery/runs/${encodeURIComponent(runId)}/analysis`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<RunAnalysisResponse>(res);
}

export async function fetchRunRankingsApi(
  runId: string,
  params: FetchRankingsParams = {}
): Promise<PaginatedRankingsResponse> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 25));
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.includeSecondary) qs.set('includeSecondary', 'true');
  if (params.band && params.band !== 'all') qs.set('band', params.band);
  if (params.minScore !== undefined && params.minScore !== null) {
    qs.set('minScore', String(params.minScore));
  }
  if (params.maxScore !== undefined && params.maxScore !== null) {
    qs.set('maxScore', String(params.maxScore));
  }
  if (params.confidence && params.confidence !== 'all') qs.set('confidence', params.confidence);
  if (params.minConfidence !== undefined && params.minConfidence !== null) {
    qs.set('minConfidence', String(params.minConfidence));
  }
  if (params.maxConfidence !== undefined && params.maxConfidence !== null) {
    qs.set('maxConfidence', String(params.maxConfidence));
  }
  if (params.postId && params.postId !== 'all') qs.set('postId', params.postId);
  if (params.completeness && params.completeness !== 'all') {
    qs.set('completeness', params.completeness);
  }
  if (params.hasProfileUrl && params.hasProfileUrl !== 'all') {
    qs.set('hasProfileUrl', params.hasProfileUrl);
  }
  if (params.missingContext && params.missingContext !== 'all') {
    qs.set('missingContext', params.missingContext);
  }
  if (params.hasConflicts) qs.set('hasConflicts', 'true');
  if (params.manualReviewOnly) qs.set('manualReviewOnly', 'true');
  if (params.insufficientOnly) qs.set('insufficientOnly', 'true');
  if (params.shortlistedOnly) qs.set('shortlistedOnly', 'true');
  if (params.rankedState && params.rankedState !== 'all') {
    qs.set('rankedState', params.rankedState);
  }
  if (params.reviewStatus && params.reviewStatus !== 'all') {
    qs.set('reviewStatus', params.reviewStatus);
  }
  if (params.sort) qs.set('sort', params.sort);

  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/rankings?${qs.toString()}`,
    {
      method: 'GET',
      credentials: 'same-origin',
      signal: params.signal,
    }
  );
  return parseJsonOrThrow<PaginatedRankingsResponse>(res);
}

export async function fetchProfileAnalysisApi(
  runId: string,
  profileId: string,
  signal?: AbortSignal
): Promise<ProfileAnalysisDetailResponse> {
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/analysis/${encodeURIComponent(profileId)}`,
    {
      method: 'GET',
      credentials: 'same-origin',
      signal,
    }
  );
  return parseJsonOrThrow<ProfileAnalysisDetailResponse>(res);
}

export async function compareRunProfilesApi(
  runId: string,
  profileIds: string[],
  signal?: AbortSignal
): Promise<CompareProfilesResponse> {
  const res = await fetch(`/api/discovery/runs/${encodeURIComponent(runId)}/compare`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ profileIds }),
    signal,
  });
  return parseJsonOrThrow<CompareProfilesResponse>(res);
}
