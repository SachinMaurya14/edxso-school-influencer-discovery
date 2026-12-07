import type {
  ActiveDatasetSummary,
  CanonicalCommentRecord,
  CanonicalDatasetMetadata,
  CanonicalPostRecord,
  CanonicalProfileRecord,
  ImportValidateRequest,
  ImportValidationReport,
  PaginationMeta,
  ProviderDescriptor,
} from '../../../shared/providerSchemas.ts';
import type { WorkspaceSessionState } from '../../../shared/schemas.ts';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
  }
}

export interface ProvidersResponse {
  providers: ProviderDescriptor[];
  activeDataset: ActiveDatasetSummary | null;
  operatingMode?: 'public_synthetic_demo' | 'local_authorised_research';
  userImportsAllowed?: boolean;
  limits: {
    maxUploadBytes: number;
    maxPostsPerDataset: number;
    maxCommentsPerDataset: number;
    maxProfilesPerDataset: number;
    validationTokenTtlMinutes: number;
  };
}

export interface TestFixtureInspectionResponse {
  inspection: {
    metadata: CanonicalDatasetMetadata;
    samplePosts: CanonicalPostRecord[];
    sampleProfiles: CanonicalProfileRecord[];
    validationStatus: 'valid' | 'valid_with_warnings';
  };
}

export interface CurrentDatasetResponse {
  active: boolean;
  dataset: CanonicalDatasetMetadata | null;
  validationReport: ImportValidationReport | null;
}

export interface ImportValidateResponse {
  valid: boolean;
  code?: string;
  error?: string;
  report: ImportValidationReport;
  validationToken: string | null;
  expiresAt: string | null;
  requiresReplacementConfirmation?: boolean;
  existingDatasetName?: string | null;
  preview?: {
    posts: CanonicalPostRecord[];
    profiles: CanonicalProfileRecord[];
  };
}

export interface PaginatedDatasetResponse<T> {
  datasetId: string;
  isSynthetic: boolean;
  items: T[];
  pagination: PaginationMeta;
}

async function parseError(res: Response, fallback: string): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as { code?: string; error?: string };
    return new ApiClientError(
      body.code ?? `HTTP_${res.status}`,
      body.error ?? fallback,
      res.status
    );
  } catch {
    return new ApiClientError(`HTTP_${res.status}`, fallback, res.status);
  }
}

const MUTATION_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'EDXSO-Workspace',
};

export async function fetchProviders(): Promise<ProvidersResponse> {
  const res = await fetch('/api/providers', { credentials: 'same-origin' });
  if (!res.ok) throw await parseError(res, 'Unable to load provider availability.');
  return (await res.json()) as ProvidersResponse;
}

export async function fetchTestFixtureMetadata(): Promise<TestFixtureInspectionResponse> {
  const res = await fetch('/api/providers/test/metadata', { credentials: 'same-origin' });
  if (!res.ok) throw await parseError(res, 'Unable to load synthetic test fixture metadata.');
  return (await res.json()) as TestFixtureInspectionResponse;
}

export async function activateTestDatasetApi(): Promise<{
  session: WorkspaceSessionState;
  dataset: CanonicalDatasetMetadata;
}> {
  const res = await fetch('/api/datasets/test/activate', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'EDXSO-Workspace' },
  });
  if (!res.ok) throw await parseError(res, 'Unable to activate synthetic test dataset.');
  return (await res.json()) as {
    session: WorkspaceSessionState;
    dataset: CanonicalDatasetMetadata;
  };
}

export async function validateImportApi(
  payload: ImportValidateRequest
): Promise<ImportValidateResponse> {
  const res = await fetch('/api/datasets/import/validate', {
    method: 'POST',
    credentials: 'same-origin',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(payload),
  });

  // 422 / 413 validation failures still return a structured report body
  if (res.status === 422 || res.status === 413) {
    try {
      const body = (await res.json()) as ImportValidateResponse;
      if (body && body.report) {
        return body;
      }
    } catch {
      // fall through
    }
  }

  if (!res.ok) {
    throw await parseError(res, 'Dataset validation request failed.');
  }
  return (await res.json()) as ImportValidateResponse;
}

export async function commitImportApi(params: {
  validationToken: string;
  confirmReplacement: boolean;
}): Promise<{
  session: WorkspaceSessionState;
  dataset: CanonicalDatasetMetadata;
}> {
  const res = await fetch('/api/datasets/import/commit', {
    method: 'POST',
    credentials: 'same-origin',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(params),
  });
  if (!res.ok) throw await parseError(res, 'Unable to commit validated dataset.');
  return (await res.json()) as {
    session: WorkspaceSessionState;
    dataset: CanonicalDatasetMetadata;
  };
}

export async function fetchCurrentDataset(): Promise<CurrentDatasetResponse> {
  const res = await fetch('/api/datasets/current', { credentials: 'same-origin' });
  if (!res.ok) throw await parseError(res, 'Unable to load current dataset status.');
  return (await res.json()) as CurrentDatasetResponse;
}

export async function fetchCurrentDatasetPosts(
  page: number,
  pageSize: number
): Promise<PaginatedDatasetResponse<CanonicalPostRecord>> {
  const res = await fetch(
    `/api/datasets/current/posts?page=${page}&pageSize=${pageSize}`,
    { credentials: 'same-origin' }
  );
  if (!res.ok) throw await parseError(res, 'Unable to load dataset posts.');
  return (await res.json()) as PaginatedDatasetResponse<CanonicalPostRecord>;
}

export async function fetchCurrentDatasetComments(
  page: number,
  pageSize: number
): Promise<PaginatedDatasetResponse<CanonicalCommentRecord>> {
  const res = await fetch(
    `/api/datasets/current/comments?page=${page}&pageSize=${pageSize}`,
    { credentials: 'same-origin' }
  );
  if (!res.ok) throw await parseError(res, 'Unable to load dataset comments.');
  return (await res.json()) as PaginatedDatasetResponse<CanonicalCommentRecord>;
}

export async function fetchCurrentDatasetProfiles(
  page: number,
  pageSize: number
): Promise<PaginatedDatasetResponse<CanonicalProfileRecord>> {
  const res = await fetch(
    `/api/datasets/current/profiles?page=${page}&pageSize=${pageSize}`,
    { credentials: 'same-origin' }
  );
  if (!res.ok) throw await parseError(res, 'Unable to load dataset profiles.');
  return (await res.json()) as PaginatedDatasetResponse<CanonicalProfileRecord>;
}

export async function removeCurrentDatasetApi(): Promise<{
  session: WorkspaceSessionState;
  removed: boolean;
}> {
  const res = await fetch('/api/datasets/current', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'EDXSO-Workspace' },
  });
  if (!res.ok) throw await parseError(res, 'Unable to remove active dataset.');
  return (await res.json()) as {
    session: WorkspaceSessionState;
    removed: boolean;
  };
}
