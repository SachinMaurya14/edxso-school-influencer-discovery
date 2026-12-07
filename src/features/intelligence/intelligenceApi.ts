import type {
  ExportPreviewResponse,
  ExportRequest,
} from '../../../shared/exportSchemas.ts';
import type {
  AnalyticsResponse,
  AnalyticsScope,
  NetworkResponse,
} from '../../../shared/intelligenceSchemas.ts';
import type { ReviewDecisionStatus, WorkspaceSessionState } from '../../../shared/schemas.ts';

export interface IntelligenceApiError extends Error {
  code?: string;
  status?: number;
  details?: unknown;
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${res.status}.`
    ) as IntelligenceApiError;
    err.code = typeof payload?.code === 'string' ? payload.code : undefined;
    err.status = res.status;
    err.details = payload?.details;
    throw err;
  }
  return payload as T;
}

export interface NetworkApiFilters {
  q?: string;
  postId?: string;
  category?: string;
  band?: string;
  minConfidence?: number | null;
  maxConfidence?: number | null;
  shortlistedOnly?: boolean;
  reviewStatus?: 'all' | ReviewDecisionStatus;
  multiPostOnly?: boolean;
  rankedState?: 'all' | 'ranked' | 'unranked';
  maxProfileNodes?: number;
}

export async function fetchRunNetworkApi(
  runId: string,
  filters: NetworkApiFilters = {}
): Promise<NetworkResponse> {
  const qs = new URLSearchParams();
  if (filters.q && filters.q.trim().length > 0) qs.set('q', filters.q.trim());
  if (filters.postId && filters.postId !== 'all') qs.set('postId', filters.postId);
  if (filters.category && filters.category !== 'all') qs.set('category', filters.category);
  if (filters.band && filters.band !== 'all') qs.set('band', filters.band);
  if (typeof filters.minConfidence === 'number') {
    qs.set('minConfidence', String(filters.minConfidence));
  }
  if (typeof filters.maxConfidence === 'number') {
    qs.set('maxConfidence', String(filters.maxConfidence));
  }
  if (filters.shortlistedOnly) qs.set('shortlistedOnly', 'true');
  if (filters.reviewStatus && filters.reviewStatus !== 'all') {
    qs.set('reviewStatus', filters.reviewStatus);
  }
  if (filters.multiPostOnly) qs.set('multiPostOnly', 'true');
  if (filters.rankedState && filters.rankedState !== 'all') {
    qs.set('rankedState', filters.rankedState);
  }
  if (typeof filters.maxProfileNodes === 'number') {
    qs.set('maxProfileNodes', String(filters.maxProfileNodes));
  }

  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/network${suffix}`,
    {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    }
  );
  return parseApiJson<NetworkResponse>(res);
}

export interface AnalyticsApiFilters {
  scope?: AnalyticsScope;
  category?: string;
  band?: string;
  postId?: string;
}

export async function fetchRunAnalyticsApi(
  runId: string,
  filters: AnalyticsApiFilters = {}
): Promise<AnalyticsResponse> {
  const qs = new URLSearchParams();
  if (filters.scope) qs.set('scope', filters.scope);
  if (filters.category && filters.category !== 'all') qs.set('category', filters.category);
  if (filters.band && filters.band !== 'all') qs.set('band', filters.band);
  if (filters.postId && filters.postId !== 'all') qs.set('postId', filters.postId);

  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/analytics${suffix}`,
    {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    }
  );
  return parseApiJson<AnalyticsResponse>(res);
}

export async function previewRunExportApi(
  runId: string,
  request: Partial<ExportRequest> & {
    format: ExportRequest['format'];
    scope: ExportRequest['scope'];
    recordType: ExportRequest['recordType'];
  }
): Promise<ExportPreviewResponse> {
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/exports/preview`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    }
  );
  return parseApiJson<ExportPreviewResponse>(res);
}

export interface ExportDownloadMetadata {
  filename: string;
  byteLength: number;
  exportId: string | null;
  rowCount: number | null;
  durationMs: number | null;
}

function parseFilenameFromContentDisposition(header: string | null): string {
  if (!header) return 'edxso-export';
  const match = /filename="([^"]+)"/i.exec(header);
  if (match && match[1]) {
    return match[1];
  }
  const fallbackMatch = /filename=([^;]+)/i.exec(header);
  return fallbackMatch && fallbackMatch[1] ? fallbackMatch[1].trim() : 'edxso-export';
}

export async function downloadRunExportApi(
  runId: string,
  request: Partial<ExportRequest> & {
    format: ExportRequest['format'];
    scope: ExportRequest['scope'];
    recordType: ExportRequest['recordType'];
  }
): Promise<ExportDownloadMetadata> {
  const res = await fetch(
    `/api/discovery/runs/${encodeURIComponent(runId)}/exports/download`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    }
  );

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const err = new Error(
      typeof payload?.error === 'string'
        ? payload.error
        : `Export download failed with status ${res.status}.`
    ) as IntelligenceApiError;
    err.code = typeof payload?.code === 'string' ? payload.code : undefined;
    err.status = res.status;
    err.details = payload?.details;
    throw err;
  }

  const blob = await res.blob();
  const filename = parseFilenameFromContentDisposition(
    res.headers.get('Content-Disposition')
  );
  const exportId = res.headers.get('X-Export-Id');
  const rowCountHeader = res.headers.get('X-Export-Rows');
  const durationHeader = res.headers.get('X-Export-Duration-Ms');

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  return {
    filename,
    byteLength: blob.size,
    exportId,
    rowCount: rowCountHeader !== null ? Number(rowCountHeader) : null,
    durationMs: durationHeader !== null ? Number(durationHeader) : null,
  };
}

export async function bulkRemoveShortlistApi(
  profileIds: string[]
): Promise<{ session: WorkspaceSessionState; removedCount: number }> {
  const res = await fetch('/api/session/shortlist/remove-bulk', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ profileIds }),
  });
  return parseApiJson<{ session: WorkspaceSessionState; removedCount: number }>(res);
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
