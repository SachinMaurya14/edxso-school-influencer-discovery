import type { RunAnalysisSummary } from '../../../shared/aiSchemas.ts';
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
import type { PaginationMeta } from '../../../shared/providerSchemas.ts';
import type {
  CustomDateRange,
  ProviderPreference,
  RecencyWindow,
  StageExecutionState,
  WorkspaceSessionState,
} from '../../../shared/schemas.ts';

export class DiscoveryApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: string[];

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message);
    this.name = 'DiscoveryApiError';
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
    throw new DiscoveryApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'DISCOVERY_API_ERROR',
      typeof body.error === 'string'
        ? body.error
        : `Discovery request failed (${res.status}).`,
      Array.isArray(body.details)
        ? body.details.filter((d): d is string => typeof d === 'string')
        : undefined
    );
  }
  return body as T;
}

export interface RunDiscoveryPayload {
  searchPhrase: string;
  providerPreference: ProviderPreference;
  datasetId: string | null;
  recencyWindow: RecencyWindow;
  customDateRange: CustomDateRange | null;
  targetPostCount?: number;
  matchingMode?: MatchingMode;
  runAiAnalysis?: boolean;
  requestId?: string;
}

export interface RunDiscoveryResponse {
  session: WorkspaceSessionState;
  run: DiscoveryRunSummary;
  stages: StageExecutionState[];
  analysis: RunAnalysisSummary | null;
  analysisError: string | null;
  identityConflicts: IdentityConflictRecord[];
  unresolvedCommenterCount: number;
}

export interface CurrentDiscoveryResponse {
  active: boolean;
  run: DiscoveryRunSummary | null;
  analysis: RunAnalysisSummary | null;
  stages: StageExecutionState[];
  identityConflicts: IdentityConflictRecord[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
}

export interface PaginatedRunResponse<T> {
  runId: string;
  datasetId: string;
  isSynthetic: boolean;
  items: T[];
  pagination: PaginationMeta;
}

export async function executeDiscoveryRunApi(
  payload: RunDiscoveryPayload
): Promise<RunDiscoveryResponse> {
  const res = await fetch('/api/discovery/run', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<RunDiscoveryResponse>(res);
}

export async function fetchCurrentDiscoveryApi(): Promise<CurrentDiscoveryResponse> {
  const res = await fetch('/api/discovery/current', {
    method: 'GET',
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<CurrentDiscoveryResponse>(res);
}

export interface PaginatedPostsResponse extends PaginatedRunResponse<DiscoveredPostRecord> {
  analysisAvailable?: boolean;
  postAiSummaries?: Record<string, import('../../../shared/aiSchemas.ts').PostAiSummary>;
}

export async function fetchRunPostsApi(
  runId: string,
  page: number = 1,
  pageSize: number = 20
): Promise<PaginatedPostsResponse> {
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/posts?page=${page}&pageSize=${pageSize}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    }
  );
  return parseJsonOrThrow<PaginatedPostsResponse>(res);
}

export async function fetchRunPeopleApi(
  runId: string,
  params: {
    page?: number;
    pageSize?: number;
    q?: string;
    completeness?: 'all' | 'complete' | 'incomplete';
    postId?: string;
    sort?: 'name_asc' | 'name_desc' | 'extraction_asc' | 'posts_desc' | 'comments_desc';
  } = {}
): Promise<PaginatedRunResponse<ResolvedProfessionalProfile> & { totalUnfiltered: number }> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 100));
  if (params.q) qs.set('q', params.q);
  if (params.completeness) qs.set('completeness', params.completeness);
  if (params.postId) qs.set('postId', params.postId);
  if (params.sort) qs.set('sort', params.sort);

  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/people?${qs.toString()}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    }
  );
  return parseJsonOrThrow<
    PaginatedRunResponse<ResolvedProfessionalProfile> & { totalUnfiltered: number }
  >(res);
}

export async function fetchRunCommentsApi(
  runId: string,
  params: {
    page?: number;
    pageSize?: number;
    postId?: string;
    resolvedProfileId?: string;
    identityStatus?: 'all' | 'resolved' | 'unresolved';
  } = {}
): Promise<PaginatedRunResponse<ExtractedCommentEvent> & { unresolvedCount: number }> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 100));
  if (params.postId) qs.set('postId', params.postId);
  if (params.resolvedProfileId) qs.set('resolvedProfileId', params.resolvedProfileId);
  if (params.identityStatus) qs.set('identityStatus', params.identityStatus);

  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/comments?${qs.toString()}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    }
  );
  return parseJsonOrThrow<
    PaginatedRunResponse<ExtractedCommentEvent> & { unresolvedCount: number }
  >(res);
}

export async function fetchRunRelationshipsApi(
  runId: string,
  params: {
    page?: number;
    pageSize?: number;
    postId?: string;
    resolvedProfileId?: string;
  } = {}
): Promise<PaginatedRunResponse<DiscoveryRelationshipRecord>> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page ?? 1));
  qs.set('pageSize', String(params.pageSize ?? 100));
  if (params.postId) qs.set('postId', params.postId);
  if (params.resolvedProfileId) qs.set('resolvedProfileId', params.resolvedProfileId);

  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/relationships?${qs.toString()}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    }
  );
  return parseJsonOrThrow<PaginatedRunResponse<DiscoveryRelationshipRecord>>(res);
}

export async function updateShortlistApi(
  profileId: string,
  action: 'toggle' | 'add' | 'remove'
): Promise<{ session: WorkspaceSessionState }> {
  const res = await fetch('/api/session/shortlist', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ profileId, action }),
  });
  return parseJsonOrThrow<{ session: WorkspaceSessionState }>(res);
}

export async function clearShortlistApi(): Promise<{
  session: WorkspaceSessionState;
  cleared: boolean;
}> {
  const res = await fetch('/api/session/shortlist', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'EDXSO-Workspace',
    },
  });
  return parseJsonOrThrow<{ session: WorkspaceSessionState; cleared: boolean }>(res);
}

export async function updateReviewDecisionApi(
  profileId: string,
  status: import('../../../shared/schemas.ts').ReviewDecisionStatus,
  note: string = ''
): Promise<{
  session: WorkspaceSessionState;
  decision: import('../../../shared/schemas.ts').ProfileReviewDecision | null;
}> {
  const res = await fetch(`/api/session/reviews/${encodeURIComponent(profileId)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ status, note }),
  });
  return parseJsonOrThrow<{
    session: WorkspaceSessionState;
    decision: import('../../../shared/schemas.ts').ProfileReviewDecision | null;
  }>(res);
}

export async function deleteReviewDecisionApi(
  profileId: string
): Promise<{ session: WorkspaceSessionState; removed: boolean }> {
  const res = await fetch(`/api/session/reviews/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'EDXSO-Workspace',
    },
  });
  return parseJsonOrThrow<{ session: WorkspaceSessionState; removed: boolean }>(res);
}
