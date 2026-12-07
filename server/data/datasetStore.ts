import crypto from 'node:crypto';
import {
  STORAGE_LIMITS,
  type ImportValidationReport,
} from '../../shared/providerSchemas.ts';
import type { ValidatedDatasetBundle } from './validation.ts';

export class DatasetStoreError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number = 400) {
    super(message);
    this.name = 'DatasetStoreError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface StoredDatasetEntry {
  sessionId: string;
  bundle: ValidatedDatasetBundle;
  estimatedBytes: number;
  storedAtMs: number;
  expiresAtMs: number;
}

interface PendingCandidateEntry {
  token: string;
  sessionId: string;
  bundle: ValidatedDatasetBundle;
  report: ImportValidationReport;
  estimatedBytes: number;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface DatasetStoreConfig {
  maxGlobalBytes?: number;
  maxSessionBytes?: number;
  datasetTtlMs?: number;
  validationTokenTtlMs?: number;
  maxPendingPerSession?: number;
}

export class BoundedDatasetStore {
  private readonly activeBySession = new Map<string, StoredDatasetEntry>();
  private readonly pendingByToken = new Map<string, PendingCandidateEntry>();
  private readonly maxGlobalBytes: number;
  private readonly maxSessionBytes: number;
  private readonly datasetTtlMs: number;
  private readonly validationTokenTtlMs: number;
  private readonly maxPendingPerSession: number;

  constructor(config: DatasetStoreConfig = {}) {
    this.maxGlobalBytes = config.maxGlobalBytes ?? STORAGE_LIMITS.maxGlobalBytes;
    this.maxSessionBytes = config.maxSessionBytes ?? STORAGE_LIMITS.maxSessionDatasetBytes;
    this.datasetTtlMs = config.datasetTtlMs ?? 30 * 60 * 1000;
    this.validationTokenTtlMs =
      config.validationTokenTtlMs ?? STORAGE_LIMITS.validationTokenTtlMs;
    this.maxPendingPerSession = config.maxPendingPerSession ?? 3;
  }

  pruneExpired(nowMs: number = Date.now()): void {
    for (const [sid, entry] of this.activeBySession.entries()) {
      if (nowMs >= entry.expiresAtMs) {
        this.activeBySession.delete(sid);
      }
    }
    for (const [token, candidate] of this.pendingByToken.entries()) {
      if (nowMs >= candidate.expiresAtMs) {
        this.pendingByToken.delete(token);
      }
    }
  }

  private computeTotalBytes(): number {
    let total = 0;
    for (const entry of this.activeBySession.values()) {
      total += entry.estimatedBytes;
    }
    for (const cand of this.pendingByToken.values()) {
      total += cand.estimatedBytes;
    }
    return total;
  }

  private computeSessionBytes(sessionId: string): number {
    let total = 0;
    const active = this.activeBySession.get(sessionId);
    if (active) total += active.estimatedBytes;
    for (const cand of this.pendingByToken.values()) {
      if (cand.sessionId === sessionId) total += cand.estimatedBytes;
    }
    return total;
  }

  getActiveDataset(
    sessionId: string,
    nowMs: number = Date.now()
  ): ValidatedDatasetBundle | null {
    this.pruneExpired(nowMs);
    const entry = this.activeBySession.get(sessionId);
    if (!entry) return null;
    if (nowMs >= entry.expiresAtMs) {
      this.activeBySession.delete(sessionId);
      return null;
    }
    // Slide expiration window alongside active session activity
    entry.expiresAtMs = nowMs + this.datasetTtlMs;
    return entry.bundle;
  }

  hasActiveDataset(sessionId: string, nowMs: number = Date.now()): boolean {
    return this.getActiveDataset(sessionId, nowMs) !== null;
  }

  /**
   * Atomically activates a validated dataset for a session.
   * If storage ceilings would be exceeded, throws DatasetStoreError and preserves any existing dataset.
   */
  setActiveDataset(
    sessionId: string,
    bundle: ValidatedDatasetBundle,
    nowMs: number = Date.now()
  ): ValidatedDatasetBundle {
    this.pruneExpired(nowMs);
    const incomingBytes = bundle.metadata.estimatedMemoryBytes;
    const existingActive = this.activeBySession.get(sessionId);
    const existingActiveBytes = existingActive ? existingActive.estimatedBytes : 0;

    // Check per-session budget (replacing existing active dataset frees existingActiveBytes)
    const nextSessionBytes =
      this.computeSessionBytes(sessionId) - existingActiveBytes + incomingBytes;
    if (nextSessionBytes > this.maxSessionBytes) {
      throw new DatasetStoreError(
        'SESSION_STORAGE_LIMIT_EXCEEDED',
        `Dataset requires ~${(incomingBytes / (1024 * 1024)).toFixed(2)} MiB in memory, exceeding the per-session limit of ${(this.maxSessionBytes / (1024 * 1024)).toFixed(2)} MiB.`,
        413
      );
    }

    // Check global budget across all active sessions
    const nextGlobalBytes =
      this.computeTotalBytes() - existingActiveBytes + incomingBytes;
    if (nextGlobalBytes > this.maxGlobalBytes) {
      throw new DatasetStoreError(
        'GLOBAL_STORAGE_LIMIT_EXCEEDED',
        'Temporary server dataset storage capacity is currently full across active evaluation sessions. Please try again later or import a smaller dataset.',
        507
      );
    }

    this.activeBySession.set(sessionId, {
      sessionId,
      bundle,
      estimatedBytes: incomingBytes,
      storedAtMs: nowMs,
      expiresAtMs: nowMs + this.datasetTtlMs,
    });

    return bundle;
  }

  /**
   * Stores an expiring validation candidate bound strictly to the owning sessionId.
   */
  storeValidationCandidate(
    sessionId: string,
    bundle: ValidatedDatasetBundle,
    report: ImportValidationReport,
    nowMs: number = Date.now()
  ): { validationToken: string; expiresAt: string } {
    this.pruneExpired(nowMs);

    // Keep pending candidates per session bounded (evict oldest pending for this session if at cap)
    const sessionCandidates = Array.from(this.pendingByToken.values())
      .filter((c) => c.sessionId === sessionId)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    while (sessionCandidates.length >= this.maxPendingPerSession) {
      const oldest = sessionCandidates.shift();
      if (oldest) this.pendingByToken.delete(oldest.token);
    }

    const incomingBytes = bundle.metadata.estimatedMemoryBytes;
    const nextSessionBytes = this.computeSessionBytes(sessionId) + incomingBytes;
    if (nextSessionBytes > this.maxSessionBytes) {
      throw new DatasetStoreError(
        'SESSION_STORAGE_LIMIT_EXCEEDED',
        `Validated dataset exceeds the per-session temporary memory budget (${(this.maxSessionBytes / (1024 * 1024)).toFixed(2)} MiB).`,
        413
      );
    }

    const nextGlobalBytes = this.computeTotalBytes() + incomingBytes;
    if (nextGlobalBytes > this.maxGlobalBytes) {
      throw new DatasetStoreError(
        'GLOBAL_STORAGE_LIMIT_EXCEEDED',
        'Temporary server dataset storage budget is full. Unable to stage another validation candidate right now.',
        507
      );
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAtMs = nowMs + this.validationTokenTtlMs;

    this.pendingByToken.set(token, {
      token,
      sessionId,
      bundle,
      report,
      estimatedBytes: incomingBytes,
      createdAtMs: nowMs,
      expiresAtMs,
    });

    return {
      validationToken: token,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  /**
   * Commits a previously validated dataset candidate for the owning session only.
   */
  commitValidationCandidate(
    sessionId: string,
    token: string,
    confirmReplacement: boolean,
    nowMs: number = Date.now()
  ): ValidatedDatasetBundle {
    const candidate = this.pendingByToken.get(token);
    if (!candidate) {
      throw new DatasetStoreError(
        'VALIDATION_TOKEN_INVALID',
        'Validation token was not found or has already been consumed. Please validate your file again.',
        404
      );
    }

    if (nowMs >= candidate.expiresAtMs) {
      this.pendingByToken.delete(token);
      throw new DatasetStoreError(
        'VALIDATION_TOKEN_EXPIRED',
        'Validation candidate has expired. Please re-validate your file before committing.',
        410
      );
    }

    if (candidate.sessionId !== sessionId) {
      // Do not leak whether a token belongs to another session
      throw new DatasetStoreError(
        'VALIDATION_TOKEN_INVALID',
        'Validation token is not valid for the current session.',
        403
      );
    }

    const existing = this.getActiveDataset(sessionId, nowMs);
    if (existing && !confirmReplacement) {
      throw new DatasetStoreError(
        'REPLACEMENT_CONFIRMATION_REQUIRED',
        `Session already has an active dataset ("${existing.metadata.datasetName}"). Confirm replacement to activate the new dataset.`,
        409
      );
    }

    // Remove candidate first so its bytes are not double-counted when promoting to active
    this.pendingByToken.delete(token);
    try {
      return this.setActiveDataset(sessionId, candidate.bundle, nowMs);
    } catch (err) {
      // Restore pending candidate if activation fails so user doesn't lose state unnecessarily
      this.pendingByToken.set(token, candidate);
      throw err;
    }
  }

  deleteActiveDataset(sessionId: string): boolean {
    return this.activeBySession.delete(sessionId);
  }

  /**
   * Removes both active dataset and all pending validation candidates for a session.
   * Called when a user resets/clears their session or when a session expires.
   */
  deleteBySession(sessionId: string): void {
    this.activeBySession.delete(sessionId);
    for (const [token, candidate] of this.pendingByToken.entries()) {
      if (candidate.sessionId === sessionId) {
        this.pendingByToken.delete(token);
      }
    }
  }

  getStorageStats(nowMs: number = Date.now()): {
    activeDatasetCount: number;
    pendingCandidateCount: number;
    totalBytes: number;
    maxGlobalBytes: number;
  } {
    this.pruneExpired(nowMs);
    return {
      activeDatasetCount: this.activeBySession.size,
      pendingCandidateCount: this.pendingByToken.size,
      totalBytes: this.computeTotalBytes(),
      maxGlobalBytes: this.maxGlobalBytes,
    };
  }
}
