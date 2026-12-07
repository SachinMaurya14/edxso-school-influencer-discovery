import crypto from 'node:crypto';
import {
  DEFAULT_HIGH_RELEVANCE_THRESHOLD,
  TARGET_POST_LIMIT,
  type PipelineStageId,
  type StageExecutionState,
  type WorkspaceSessionState,
} from '../shared/schemas.ts';

interface StoredSessionEntry {
  state: WorkspaceSessionState;
  createdAtMs: number;
  expiresAtMs: number;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 100;
const MAX_SERIALIZED_BYTES = 128 * 1024;

const STAGE_ORDER: PipelineStageId[] = [
  'phrase_input',
  'post_discovery',
  'commenter_extraction',
  'ai_analysis',
  'ranking',
  'results',
];

export function generateSessionId(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function createInitialStages(hasPhrase: boolean): StageExecutionState[] {
  return STAGE_ORDER.map((stageId) => ({
    stageId,
    status: stageId === 'phrase_input' ? (hasPhrase ? 'ready' : 'idle') : 'unavailable',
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

export function createDefaultWorkspaceSession(
  sessionId: string,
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
    stages: createInitialStages(false),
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

/**
 * Bounded, session-isolated in-memory store with TTL eviction and payload size guards.
 * Never exposes session enumeration.
 */
export class BoundedSessionStore {
  private readonly store = new Map<string, StoredSessionEntry>();
  private readonly ttlMs: number;
  private readonly maxSessions: number;
  private readonly maxBytes: number;
  private onSessionRemoved: ((sessionId: string) => void) | null = null;

  constructor(
    ttlMs: number = DEFAULT_TTL_MS,
    maxSessions: number = MAX_SESSIONS,
    maxBytes: number = MAX_SERIALIZED_BYTES
  ) {
    this.ttlMs = ttlMs;
    this.maxSessions = maxSessions;
    this.maxBytes = maxBytes;
  }

  setOnSessionRemoved(callback: ((sessionId: string) => void) | null): void {
    this.onSessionRemoved = callback;
  }

  private removeEntry(sessionId: string): boolean {
    const existed = this.store.delete(sessionId);
    if (existed && this.onSessionRemoved) {
      this.onSessionRemoved(sessionId);
    }
    return existed;
  }

  pruneExpired(now: number = Date.now()): void {
    for (const [id, entry] of this.store.entries()) {
      if (entry.expiresAtMs <= now) {
        this.removeEntry(id);
      }
    }
  }

  create(now: number = Date.now()): WorkspaceSessionState {
    const id = generateSessionId();
    const state = createDefaultWorkspaceSession(id, new Date(now).toISOString());
    this.set(id, state, now);
    return state;
  }

  set(sessionId: string, state: WorkspaceSessionState, now: number = Date.now()): void {
    if (!isValidSessionId(sessionId)) {
      throw new Error('Invalid session identifier.');
    }

    const byteLength = Buffer.byteLength(JSON.stringify(state), 'utf8');
    if (byteLength > this.maxBytes) {
      throw new Error('Session payload exceeds maximum permitted size.');
    }

    this.pruneExpired(now);

    if (!this.store.has(sessionId) && this.store.size >= this.maxSessions) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.removeEntry(oldestKey);
      }
    }

    this.store.set(sessionId, {
      state,
      createdAtMs: now,
      expiresAtMs: now + this.ttlMs,
    });
  }

  get(sessionId: string, now: number = Date.now()): WorkspaceSessionState | null {
    if (!isValidSessionId(sessionId)) {
      return null;
    }
    const entry = this.store.get(sessionId);
    if (!entry) {
      return null;
    }
    if (entry.expiresAtMs <= now) {
      this.removeEntry(sessionId);
      return null;
    }
    entry.expiresAtMs = now + this.ttlMs;
    return entry.state;
  }

  delete(sessionId: string): boolean {
    if (!isValidSessionId(sessionId)) {
      return false;
    }
    return this.removeEntry(sessionId);
  }

  size(now: number = Date.now()): number {
    this.pruneExpired(now);
    return this.store.size;
  }
}

export const sessionStore = new BoundedSessionStore();
