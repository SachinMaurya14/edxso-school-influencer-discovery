import type { DiscoveryRunResult } from '../../shared/discoverySchemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import { DISCOVERY_ENGINE_LIMITS, DiscoveryEngineError } from './types.ts';

interface StoredRunEntry {
  runId: string;
  sessionId: string;
  datasetId: string;
  result: DiscoveryRunResult;
  estimatedBytes: number;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface RunStoreConfig {
  maxRunsPerSession?: number;
  maxBytesPerRun?: number;
  maxSessionCombinedBytes?: number;
  maxGlobalCombinedBytes?: number;
  runTtlMs?: number;
}

/**
 * Session-owned, memory-bounded store for Phase 05 discovery extraction runs.
 *
 * Key guarantees:
 * - Enforces strict session ownership (never exposes runs across sessions or enumerates globally).
 * - Accounts for BOTH active datasets (via BoundedDatasetStore) and stored runs against memory ceilings.
 * - Provides per-session execution locks to prevent concurrent duplicate runs.
 * - Automatically invalidates runs on session expiration, session clear, or dataset replacement/removal.
 */
export class BoundedRunStore {
  private readonly runsById = new Map<string, StoredRunEntry>();
  private readonly runOrderBySession = new Map<string, string[]>();
  private readonly activeLocks = new Set<string>();
  private readonly datasetStore: BoundedDatasetStore | null;
  private readonly maxRunsPerSession: number;
  private readonly maxBytesPerRun: number;
  private readonly maxSessionCombinedBytes: number;
  private readonly maxGlobalCombinedBytes: number;
  private readonly runTtlMs: number;

  constructor(
    datasetStore: BoundedDatasetStore | null = null,
    config: RunStoreConfig = {}
  ) {
    this.datasetStore = datasetStore;
    this.maxRunsPerSession = config.maxRunsPerSession ?? DISCOVERY_ENGINE_LIMITS.maxRunsPerSession;
    this.maxBytesPerRun = config.maxBytesPerRun ?? DISCOVERY_ENGINE_LIMITS.maxBytesPerRun;
    this.maxSessionCombinedBytes =
      config.maxSessionCombinedBytes ?? DISCOVERY_ENGINE_LIMITS.maxSessionCombinedBytes;
    this.maxGlobalCombinedBytes =
      config.maxGlobalCombinedBytes ?? DISCOVERY_ENGINE_LIMITS.maxGlobalCombinedBytes;
    this.runTtlMs = config.runTtlMs ?? DISCOVERY_ENGINE_LIMITS.runTtlMs;
  }

  pruneExpired(nowMs: number = Date.now()): void {
    for (const [runId, entry] of this.runsById.entries()) {
      if (nowMs >= entry.expiresAtMs) {
        this.removeRunInternal(runId, entry.sessionId);
      }
    }
  }

  private removeRunInternal(runId: string, sessionId: string): void {
    this.runsById.delete(runId);
    const list = this.runOrderBySession.get(sessionId);
    if (list) {
      const next = list.filter((id) => id !== runId);
      if (next.length === 0) {
        this.runOrderBySession.delete(sessionId);
      } else {
        this.runOrderBySession.set(sessionId, next);
      }
    }
  }

  private computeRunBytesTotal(): number {
    let total = 0;
    for (const entry of this.runsById.values()) {
      total += entry.estimatedBytes;
    }
    return total;
  }

  private computeSessionRunBytes(sessionId: string): number {
    const ids = this.runOrderBySession.get(sessionId) ?? [];
    let total = 0;
    for (const id of ids) {
      const entry = this.runsById.get(id);
      if (entry) total += entry.estimatedBytes;
    }
    return total;
  }

  private computeSessionDatasetBytes(sessionId: string, nowMs: number): number {
    if (!this.datasetStore) return 0;
    const active = this.datasetStore.getActiveDataset(sessionId, nowMs);
    return active ? active.metadata.estimatedMemoryBytes : 0;
  }

  private computeGlobalDatasetBytes(nowMs: number): number {
    if (!this.datasetStore) return 0;
    return this.datasetStore.getStorageStats(nowMs).totalBytes;
  }

  /**
   * Acquires an exclusive execution lock for the given session.
   * Throws 409 DISCOVERY_RUN_IN_PROGRESS if a run is already active for that session.
   */
  acquireRunLock(sessionId: string): void {
    if (this.activeLocks.has(sessionId)) {
      throw new DiscoveryEngineError(
        'DISCOVERY_RUN_IN_PROGRESS',
        'A discovery run is already executing for this session. Wait for it to finish before starting another.',
        409
      );
    }
    this.activeLocks.add(sessionId);
  }

  releaseRunLock(sessionId: string): void {
    this.activeLocks.delete(sessionId);
  }

  isSessionRunning(sessionId: string): boolean {
    return this.activeLocks.has(sessionId);
  }

  /**
   * Atomically saves a validated discovery run for the owning session.
   * Evicts oldest run within the same session if maxRunsPerSession is reached,
   * and rejects if per-run, per-session combined, or global combined memory limits would be exceeded.
   */
  saveRun(
    sessionId: string,
    result: DiscoveryRunResult,
    nowMs: number = Date.now()
  ): DiscoveryRunResult {
    this.pruneExpired(nowMs);
    const estimatedBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');

    if (estimatedBytes > this.maxBytesPerRun) {
      throw new DiscoveryEngineError(
        'RUN_SIZE_LIMIT_EXCEEDED',
        `Discovery run payload (~${(estimatedBytes / (1024 * 1024)).toFixed(2)} MiB) exceeds the per-run storage limit.`,
        413
      );
    }

    // Evict oldest run in this session if at per-session history cap
    const existingIds = [...(this.runOrderBySession.get(sessionId) ?? [])];
    while (existingIds.length >= this.maxRunsPerSession) {
      const oldestId = existingIds.shift();
      if (oldestId) {
        this.removeRunInternal(oldestId, sessionId);
      }
    }

    // Check combined per-session budget (datasets + stored runs)
    const sessionCombined =
      this.computeSessionDatasetBytes(sessionId, nowMs) +
      this.computeSessionRunBytes(sessionId) +
      estimatedBytes;
    if (sessionCombined > this.maxSessionCombinedBytes) {
      throw new DiscoveryEngineError(
        'SESSION_RUN_STORAGE_LIMIT_EXCEEDED',
        'Combined session dataset and discovery-run memory budget exceeded. Clear session or use a smaller dataset.',
        413
      );
    }

    // Check combined global budget (all datasets + all runs)
    const globalCombined =
      this.computeGlobalDatasetBytes(nowMs) +
      this.computeRunBytesTotal() +
      estimatedBytes;
    if (globalCombined > this.maxGlobalCombinedBytes) {
      throw new DiscoveryEngineError(
        'GLOBAL_RUN_STORAGE_LIMIT_EXCEEDED',
        'Temporary server memory budget for datasets and discovery runs is currently full across active sessions.',
        507
      );
    }

    const entry: StoredRunEntry = {
      runId: result.runId,
      sessionId,
      datasetId: result.datasetId,
      result,
      estimatedBytes,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.runTtlMs,
    };

    this.runsById.set(result.runId, entry);
    const order = this.runOrderBySession.get(sessionId) ?? [];
    order.push(result.runId);
    this.runOrderBySession.set(sessionId, order);

    return result;
  }

  /**
   * Retrieves a specific run ONLY if it belongs to the requesting sessionId
   * and matches the currently active dataset version.
   */
  getRun(
    sessionId: string,
    runId: string,
    nowMs: number = Date.now()
  ): DiscoveryRunResult | null {
    this.pruneExpired(nowMs);
    const entry = this.runsById.get(runId);
    if (!entry) {
      return null;
    }
    if (entry.sessionId !== sessionId) {
      return null;
    }
    if (nowMs >= entry.expiresAtMs) {
      this.removeRunInternal(runId, sessionId);
      return null;
    }
    if (this.datasetStore) {
      const active = this.datasetStore.getActiveDataset(sessionId, nowMs);
      if (!active || active.metadata.datasetId !== entry.datasetId) {
        return null;
      }
    }
    entry.expiresAtMs = nowMs + this.runTtlMs;
    return entry.result;
  }

  /**
   * Returns the most recent valid run owned by the session (matching active dataset version).
   */
  getCurrentRun(
    sessionId: string,
    nowMs: number = Date.now()
  ): DiscoveryRunResult | null {
    this.pruneExpired(nowMs);
    const order = this.runOrderBySession.get(sessionId);
    if (!order || order.length === 0) {
      return null;
    }
    for (let i = order.length - 1; i >= 0; i--) {
      const run = this.getRun(sessionId, order[i], nowMs);
      if (run) return run;
    }
    return null;
  }

  /**
   * Checks whether a given runId exists in ANY session (for internal tests/diagnostics only;
   * HTTP handlers must never expose cross-session existence).
   */
  hasRunOwnedByOtherSession(sessionId: string, runId: string, nowMs: number = Date.now()): boolean {
    this.pruneExpired(nowMs);
    const entry = this.runsById.get(runId);
    return Boolean(entry && entry.sessionId !== sessionId);
  }

  /**
   * Invalidates all stored discovery runs belonging to a session.
   * Called on session clear, session expiration, and dataset replacement/removal
   * so stale runs never reference an outdated or missing dataset.
   */
  deleteBySession(sessionId: string): number {
    const ids = this.runOrderBySession.get(sessionId) ?? [];
    for (const id of ids) {
      this.runsById.delete(id);
    }
    this.runOrderBySession.delete(sessionId);
    this.activeLocks.delete(sessionId);
    return ids.length;
  }

  getStorageStats(nowMs: number = Date.now()): {
    totalRuns: number;
    totalRunBytes: number;
    combinedGlobalBytes: number;
    maxGlobalCombinedBytes: number;
  } {
    this.pruneExpired(nowMs);
    const totalRunBytes = this.computeRunBytesTotal();
    return {
      totalRuns: this.runsById.size,
      totalRunBytes,
      combinedGlobalBytes: totalRunBytes + this.computeGlobalDatasetBytes(nowMs),
      maxGlobalCombinedBytes: this.maxGlobalCombinedBytes,
    };
  }
}
