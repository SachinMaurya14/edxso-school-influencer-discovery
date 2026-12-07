import crypto from 'node:crypto';
import type {
  ExportFormat,
  ExportRecordType,
  ExportScope,
} from '../../shared/exportSchemas.ts';
import { MAX_EXPORT_BYTES } from '../../shared/exportSchemas.ts';

export class ExportServiceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'ExportServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Per-session concurrency guard preventing overlapping heavy export generation
 * from exhausting memory budgets.
 */
export class ExportConcurrencyGuard {
  private readonly activeSessions = new Set<string>();

  acquire(sessionId: string): void {
    if (this.activeSessions.has(sessionId)) {
      throw new ExportServiceError(
        'EXPORT_IN_PROGRESS',
        'An export is already being generated for this session. Wait for it to finish before starting another download.',
        429
      );
    }
    this.activeSessions.add(sessionId);
  }

  release(sessionId: string): void {
    this.activeSessions.delete(sessionId);
  }

  isLocked(sessionId: string): boolean {
    return this.activeSessions.has(sessionId);
  }
}

export function sanitizeFilenameToken(raw: string, fallback: string, maxLen = 28): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .toLowerCase()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildSafeExportFilename(params: {
  format: ExportFormat;
  scope: ExportScope;
  recordType: ExportRecordType;
  runId: string;
  timestampIso: string;
}): string {
  const scopePart = sanitizeFilenameToken(params.scope, 'complete', 16);
  const typePart = sanitizeFilenameToken(params.recordType, 'bundle', 16);
  const runShort = sanitizeFilenameToken(params.runId.replace(/^run-/, ''), 'run', 12);
  const tsPart = params.timestampIso
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
    .replace(/[^0-9TZ]/g, '')
    .slice(0, 16);
  const ext = params.format === 'json' ? 'json' : 'csv';
  return `edxso_${scopePart}_${typePart}_${runShort}_${tsPart || 'snapshot'}.${ext}`;
}

export function generateExportId(): string {
  return `exp-${crypto.randomBytes(8).toString('hex')}`;
}

export function assertExportWithinSizeLimit(byteLength: number, maxBytes = MAX_EXPORT_BYTES): void {
  if (byteLength > maxBytes) {
    const mb = (byteLength / (1024 * 1024)).toFixed(2);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    throw new ExportServiceError(
      'EXPORT_TOO_LARGE',
      `Generated export (${mb} MiB) exceeds the ${limitMb} MiB per-file limit. Export a filtered subset, shortlist, or individual relational CSV tables instead.`,
      413,
      { byteLength, maxBytes }
    );
  }
}
