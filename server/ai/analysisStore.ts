import {
  RANKING_CONFIG_VERSION,
  type ProfileAiAnalysis,
  type RunAnalysisResult,
} from '../../shared/aiSchemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import type { BoundedRunStore } from '../discovery/runStore.ts';
import { AI_ENGINE_LIMITS, AiEngineError } from './types.ts';

interface StoredAnalysisEntry {
  analysisRunId: string;
  runId: string;
  sessionId: string;
  datasetId: string;
  rankingConfigVersion: string;
  result: RunAnalysisResult;
  byProfileId: Map<string, ProfileAiAnalysis>;
  estimatedBytes: number;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface AnalysisStoreConfig {
  maxBytesPerAnalysis?: number;
  maxSessionCombinedBytes?: number;
  maxGlobalCombinedBytes?: number;
  analysisTtlMs?: number;
}

/**
 * Session-owned, memory-bounded store for Phase 06 AI semantic analysis results.
 *
 * Strictly shares combined per-session (16 MiB) and global (64 MiB) memory ceilings
 * with BoundedDatasetStore and BoundedRunStore, enforces run/dataset/config consistency,
 * provides per-session analysis concurrency locks, and purges entries on session clear,
 * TTL expiry, run invalidation, or dataset replacement/removal.
 */
export class BoundedAnalysisStore {
  private readonly byRunId = new Map<string, StoredAnalysisEntry>();
  private readonly runIdsBySession = new Map<string, Set<string>>();
  private readonly activeLocks = new Set<string>();
  private readonly datasetStore: BoundedDatasetStore | null;
  private readonly runStore: BoundedRunStore | null;
  private readonly maxBytesPerAnalysis: number;
  private readonly maxSessionCombinedBytes: number;
  private readonly maxGlobalCombinedBytes: number;
  private readonly analysisTtlMs: number;

  constructor(
    datasetStore: BoundedDatasetStore | null = null,
    runStore: BoundedRunStore | null = null,
    config: AnalysisStoreConfig = {}
  ) {
    this.datasetStore = datasetStore;
    this.runStore = runStore;
    this.maxBytesPerAnalysis =
      config.maxBytesPerAnalysis ?? AI_ENGINE_LIMITS.maxBytesPerAnalysis;
    this.maxSessionCombinedBytes =
      config.maxSessionCombinedBytes ?? AI_ENGINE_LIMITS.maxSessionCombinedBytes;
    this.maxGlobalCombinedBytes =
      config.maxGlobalCombinedBytes ?? AI_ENGINE_LIMITS.maxGlobalCombinedBytes;
    this.analysisTtlMs = config.analysisTtlMs ?? AI_ENGINE_LIMITS.analysisTtlMs;
  }

  pruneExpired(nowMs: number = Date.now()): void {
    for (const [runId, entry] of this.byRunId.entries()) {
      if (nowMs >= entry.expiresAtMs) {
        this.removeEntryInternal(runId, entry.sessionId);
      }
    }
  }

  private removeEntryInternal(runId: string, sessionId: string): void {
    this.byRunId.delete(runId);
    const set = this.runIdsBySession.get(sessionId);
    if (set) {
      set.delete(runId);
      if (set.size === 0) {
        this.runIdsBySession.delete(sessionId);
      }
    }
  }

  private computeTotalAnalysisBytes(): number {
    let total = 0;
    for (const entry of this.byRunId.values()) {
      total += entry.estimatedBytes;
    }
    return total;
  }

  private computeSessionAnalysisBytes(sessionId: string): number {
    const ids = this.runIdsBySession.get(sessionId);
    if (!ids) return 0;
    let total = 0;
    for (const id of ids) {
      const entry = this.byRunId.get(id);
      if (entry) total += entry.estimatedBytes;
    }
    return total;
  }

  private computeSessionOtherBytes(sessionId: string, nowMs: number): number {
    let total = 0;
    if (this.datasetStore) {
      const ds = this.datasetStore.getActiveDataset(sessionId, nowMs);
      if (ds) total += ds.metadata.estimatedMemoryBytes;
    }
    // Account for stored runs proportionally if runStore exists
    if (this.runStore) {
      const cur = this.runStore.getCurrentRun(sessionId, nowMs);
      if (cur) {
        total += Buffer.byteLength(JSON.stringify(cur), 'utf8');
      }
    }
    return total;
  }

  private computeGlobalOtherBytes(nowMs: number): number {
    let total = 0;
    if (this.runStore) {
      total += this.runStore.getStorageStats(nowMs).combinedGlobalBytes;
    } else if (this.datasetStore) {
      total += this.datasetStore.getStorageStats(nowMs).totalBytes;
    }
    return total;
  }

  acquireAnalysisLock(sessionId: string): void {
    if (this.activeLocks.has(sessionId)) {
      throw new AiEngineError(
        'ANALYSIS_IN_PROGRESS',
        'Semantic AI analysis is already running for this session. Please wait for it to finish.',
        409
      );
    }
    this.activeLocks.add(sessionId);
  }

  releaseAnalysisLock(sessionId: string): void {
    this.activeLocks.delete(sessionId);
  }

  isSessionAnalysing(sessionId: string): boolean {
    return this.activeLocks.has(sessionId);
  }

  saveAnalysis(
    sessionId: string,
    result: RunAnalysisResult,
    nowMs: number = Date.now()
  ): RunAnalysisResult {
    this.pruneExpired(nowMs);
    const serializedBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
    // Scale by 1.6x to account for V8 heap object overhead
    const estimatedBytes = Math.ceil(serializedBytes * 1.6);

    if (estimatedBytes > this.maxBytesPerAnalysis) {
      throw new AiEngineError(
        'ANALYSIS_SIZE_LIMIT_EXCEEDED',
        `AI analysis payload (~${(estimatedBytes / (1024 * 1024)).toFixed(2)} MiB) exceeds the per-analysis storage limit.`,
        413
      );
    }

    const existing = this.byRunId.get(result.runId);
    const replacedBytes = existing && existing.sessionId === sessionId ? existing.estimatedBytes : 0;

    const sessionCombined =
      this.computeSessionOtherBytes(sessionId, nowMs) +
      this.computeSessionAnalysisBytes(sessionId) -
      replacedBytes +
      estimatedBytes;

    if (sessionCombined > this.maxSessionCombinedBytes) {
      // Evict oldest analysis in same session (other than current runId) to make room if possible
      const set = this.runIdsBySession.get(sessionId);
      if (set) {
        for (const oldRunId of Array.from(set)) {
          if (oldRunId !== result.runId) {
            this.removeEntryInternal(oldRunId, sessionId);
          }
        }
      }
      const rechecked =
        this.computeSessionOtherBytes(sessionId, nowMs) +
        this.computeSessionAnalysisBytes(sessionId) -
        replacedBytes +
        estimatedBytes;
      if (rechecked > this.maxSessionCombinedBytes) {
        throw new AiEngineError(
          'SESSION_STORAGE_LIMIT_EXCEEDED',
          'Combined session dataset, discovery run, and AI analysis memory budget exceeded.',
          413
        );
      }
    }

    const globalCombined =
      this.computeGlobalOtherBytes(nowMs) +
      this.computeTotalAnalysisBytes() -
      replacedBytes +
      estimatedBytes;

    if (globalCombined > this.maxGlobalCombinedBytes) {
      throw new AiEngineError(
        'GLOBAL_STORAGE_LIMIT_EXCEEDED',
        'Temporary server memory budget for datasets, runs, and AI analyses is full across active sessions.',
        507
      );
    }

    const byProfileId = new Map<string, ProfileAiAnalysis>();
    for (const item of result.profileAnalyses) {
      byProfileId.set(item.resolvedProfileId, item);
    }

    const entry: StoredAnalysisEntry = {
      analysisRunId: result.analysisRunId,
      runId: result.runId,
      sessionId,
      datasetId: result.datasetId,
      rankingConfigVersion: result.rankingConfigVersion,
      result,
      byProfileId,
      estimatedBytes,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.analysisTtlMs,
    };

    this.byRunId.set(result.runId, entry);
    let sessionSet = this.runIdsBySession.get(sessionId);
    if (!sessionSet) {
      sessionSet = new Set<string>();
      this.runIdsBySession.set(sessionId, sessionSet);
    }
    sessionSet.add(result.runId);

    return result;
  }

  /**
   * Returns stored analysis ONLY if it belongs to sessionId, matches the active dataset,
   * matches an existing valid run, and matches the active ranking configuration version.
   */
  getAnalysisForRun(
    sessionId: string,
    runId: string,
    nowMs: number = Date.now()
  ): RunAnalysisResult | null {
    this.pruneExpired(nowMs);
    const entry = this.byRunId.get(runId);
    if (!entry || entry.sessionId !== sessionId) {
      return null;
    }
    if (nowMs >= entry.expiresAtMs) {
      this.removeEntryInternal(runId, sessionId);
      return null;
    }
    if (entry.rankingConfigVersion !== RANKING_CONFIG_VERSION) {
      return null;
    }
    if (this.datasetStore) {
      const activeDs = this.datasetStore.getActiveDataset(sessionId, nowMs);
      if (!activeDs || activeDs.metadata.datasetId !== entry.datasetId) {
        return null;
      }
    }
    if (this.runStore) {
      const run = this.runStore.getRun(sessionId, runId, nowMs);
      if (!run || run.datasetId !== entry.datasetId) {
        return null;
      }
    }
    entry.expiresAtMs = nowMs + this.analysisTtlMs;
    return entry.result;
  }

  getProfileAnalysis(
    sessionId: string,
    runId: string,
    profileId: string,
    nowMs: number = Date.now()
  ): ProfileAiAnalysis | null {
    const runAnalysis = this.getAnalysisForRun(sessionId, runId, nowMs);
    if (!runAnalysis) return null;
    const entry = this.byRunId.get(runId);
    return entry?.byProfileId.get(profileId) ?? null;
  }

  deleteByRunId(runId: string): boolean {
    const entry = this.byRunId.get(runId);
    if (!entry) return false;
    this.removeEntryInternal(runId, entry.sessionId);
    return true;
  }

  deleteBySession(sessionId: string): number {
    const set = this.runIdsBySession.get(sessionId);
    let count = 0;
    if (set) {
      for (const runId of set) {
        this.byRunId.delete(runId);
        count += 1;
      }
      this.runIdsBySession.delete(sessionId);
    }
    this.activeLocks.delete(sessionId);
    return count;
  }

  getStorageStats(nowMs: number = Date.now()): {
    totalAnalyses: number;
    totalAnalysisBytes: number;
    combinedGlobalBytes: number;
    maxGlobalCombinedBytes: number;
  } {
    this.pruneExpired(nowMs);
    const totalAnalysisBytes = this.computeTotalAnalysisBytes();
    return {
      totalAnalyses: this.byRunId.size,
      totalAnalysisBytes,
      combinedGlobalBytes: totalAnalysisBytes + this.computeGlobalOtherBytes(nowMs),
      maxGlobalCombinedBytes: this.maxGlobalCombinedBytes,
    };
  }
}
