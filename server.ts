import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ImportCommitRequestSchema,
  ImportValidateRequestSchema,
  STORAGE_LIMITS,
  toActiveDatasetSummary,
} from './shared/providerSchemas.ts';
import {
  AnalyseRunRequestSchema,
  CompareProfilesRequestSchema,
  toRunAnalysisSummary,
  type ProfileAiAnalysis,
} from './shared/aiSchemas.ts';
import {
  toDiscoveryRunSummary,
  type ResolvedProfessionalProfile,
} from './shared/discoverySchemas.ts';
import {
  HealthStatusSchema,
  MAX_SEARCH_PHRASE_LENGTH,
  ReviewDecisionStatusSchema,
  UpdateProfileReviewRequestSchema,
  UpdateSessionConfigPayloadSchema,
  normalizeSearchPhrase,
  type ProfileReviewDecision,
  type StageExecutionState,
  type WorkspaceSessionState,
} from './shared/schemas.ts';
import { BoundedAnalysisStore } from './server/ai/analysisStore.ts';
import { AiModelRegistry } from './server/ai/modelRegistry.ts';
import {
  SemanticRankingService,
  toActiveAnalysisSummary,
} from './server/ai/rankingService.ts';
import {
  computePostAiSummaries,
  computeRankingsFacets,
  filterAndSortRankedItems,
  verifyEvidenceTraceability,
  type RankingsSortKey,
} from './server/ai/resultsIntelligence.ts';
import { AiEngineError } from './server/ai/types.ts';
import { BoundedDatasetStore, DatasetStoreError } from './server/data/datasetStore.ts';
import {
  getCsvImportTemplate,
  getJsonImportTemplate,
  validateCsvImport,
  validateJsonImport,
} from './server/data/importService.ts';
import { DiscoveryService, toActiveRunSummary } from './server/discovery/discoveryService.ts';
import { BoundedRunStore } from './server/discovery/runStore.ts';
import { DiscoveryEngineError } from './server/discovery/types.ts';
import { ProviderRegistry } from './server/providers/providerRegistry.ts';
import { paginateArray, ProviderUnsupportedError } from './server/providers/types.ts';
import {
  ExportRequestSchema,
} from './shared/exportSchemas.ts';
import {
  AnalyticsScopeSchema,
} from './shared/intelligenceSchemas.ts';
import {
  generateExportArtifact,
  previewExport,
} from './server/exports/exportService.ts';
import {
  ExportConcurrencyGuard,
  ExportServiceError,
} from './server/exports/exportValidation.ts';
import { buildAnalyticsResponse } from './server/intelligence/analyticsService.ts';
import { buildNetworkGraphResponse } from './server/intelligence/networkService.ts';
import {
  createInitialStages,
  isValidSessionId,
  sessionStore,
} from './server/sessionStore.ts';
import { EvaluationService } from './server/evaluation/evaluationStore.ts';
import { SlidingWindowRateLimiter } from './server/security/rateLimiter.ts';
import {
  createSecurityHeadersMiddleware,
  getAllowedOrigins,
  getDevAllowedHosts,
  getOperatingMode,
  isUserImportsAllowed,
  parseCanonicalHostHeader,
  rejectPrototypePollutionBody,
  requireUserImportsAllowed,
  validateCanonicalHostMiddleware,
} from './server/security/securityMiddleware.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const SESSION_COOKIE_NAME = 'edxso_sid';
const SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 60;
const BASE_RATE_LIMIT_MAX = Math.min(
  600,
  Math.max(5, Number.parseInt(process.env.EDXSO_RATE_LIMIT_MAX ?? '60', 10) || 60)
);

export const datasetStore = new BoundedDatasetStore();
export const providerRegistry = new ProviderRegistry(datasetStore);
export const runStore = new BoundedRunStore(datasetStore);
export const discoveryService = new DiscoveryService(
  providerRegistry,
  datasetStore,
  runStore
);
export const aiModelRegistry = new AiModelRegistry();
export const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);
export const rankingService = new SemanticRankingService(
  aiModelRegistry,
  datasetStore,
  runStore,
  analysisStore
);
export const exportConcurrencyGuard = new ExportConcurrencyGuard();
export const evaluationService = new EvaluationService(aiModelRegistry);

export const rateLimiters = {
  importValidate: new SlidingWindowRateLimiter({
    name: 'dataset import validation',
    windowMs: 60_000,
    maxRequests: BASE_RATE_LIMIT_MAX,
  }),
  discovery: new SlidingWindowRateLimiter({
    name: 'discovery execution',
    windowMs: 60_000,
    maxRequests: BASE_RATE_LIMIT_MAX,
  }),
  aiAnalysis: new SlidingWindowRateLimiter({
    name: 'AI semantic analysis',
    windowMs: 60_000,
    maxRequests: BASE_RATE_LIMIT_MAX,
  }),
  exports: new SlidingWindowRateLimiter({
    name: 'export downloads',
    windowMs: 60_000,
    maxRequests: BASE_RATE_LIMIT_MAX,
  }),
  evaluation: new SlidingWindowRateLimiter({
    name: 'evaluation benchmark runs',
    windowMs: 60_000,
    maxRequests: Math.min(10, BASE_RATE_LIMIT_MAX),
  }),
};

// Ensure session expiry, capacity eviction, or reset automatically frees owned datasets, runs, and AI analyses
sessionStore.setOnSessionRemoved((removedSessionId) => {
  analysisStore.deleteBySession(removedSessionId);
  runStore.deleteBySession(removedSessionId);
  datasetStore.deleteBySession(removedSessionId);
});

function buildDegradedAiStages(
  baseStages: readonly StageExecutionState[],
  errorMessage: string,
  extractionPartial: boolean
): StageExecutionState[] {
  const nowIso = new Date().toISOString();
  return [
    baseStages[0],
    baseStages[1],
    baseStages[2],
    {
      stageId: 'ai_analysis',
      status: 'unavailable',
      startedAt: nowIso,
      finishedAt: nowIso,
      recordCount: 0,
      sourceMetadata: 'Semantic model unavailable',
      completenessNote: 'Extraction completed; AI semantic analysis could not run.',
      warning: null,
      error: errorMessage,
      retryEligible: true,
    },
    {
      stageId: 'ranking',
      status: 'unavailable',
      startedAt: null,
      finishedAt: null,
      recordCount: 0,
      sourceMetadata: 'Ranking unavailable without AI analysis',
      completenessNote: 'Retry AI analysis once the local model is ready.',
      warning: null,
      error: null,
      retryEligible: true,
    },
    {
      stageId: 'results',
      status: 'partial',
      startedAt: nowIso,
      finishedAt: nowIso,
      recordCount: baseStages[2]?.recordCount ?? 0,
      sourceMetadata: 'Extraction directory available (unranked)',
      completenessNote: extractionPartial
        ? 'Unranked extracted commenters available (source coverage partial; AI unavailable)'
        : 'Unranked extracted commenters available; AI semantic ranking unavailable',
      warning: 'Semantic AI analysis is currently unavailable; displaying unranked extracted profiles.',
      error: null,
      retryEligible: false,
    },
  ];
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-proto'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, sessionId: string): void {
  const secure = isHttpsRequest(req);
  const directives = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    directives.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    directives.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', directives.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const directives = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) {
    directives.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    directives.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', directives.join('; '));
}

function verifySameOriginMutation(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const rawForwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : undefined;
  const canonicalHost =
    parseCanonicalHostHeader(rawForwardedHost) ?? parseCanonicalHostHeader(req.headers.host);

  if (!canonicalHost) {
    res.status(400).json({
      code: 'INVALID_HOST_HEADER',
      error: 'Malformed or missing Host header.',
    });
    return;
  }

  if (typeof origin === 'string') {
    try {
      const parsedOrigin = new URL(origin);
      const originHost = parsedOrigin.host.toLowerCase();
      const allowedOrigins = getAllowedOrigins();
      const matchesHost = originHost === canonicalHost;
      const matchesAllowlist = allowedOrigins.has(parsedOrigin.origin.toLowerCase());

      if (!matchesHost && !matchesAllowlist) {
        res.status(403).json({
          code: 'CROSS_ORIGIN_REJECTED',
          error: 'Cross-origin mutation rejected.',
        });
        return;
      }
      next();
      return;
    } catch {
      res.status(403).json({
        code: 'INVALID_ORIGIN',
        error: 'Invalid request origin.',
      });
      return;
    }
  }

  // Fallback for same-origin fetch / verification clients without Origin header
  if (req.headers['x-requested-with'] === 'EDXSO-Workspace') {
    next();
    return;
  }

  res.status(403).json({
    code: 'MISSING_ORIGIN_HEADER',
    error: 'Missing required same-origin header.',
  });
}

function requireJsonContentType(req: Request, res: Response, next: NextFunction): void {
  const ct = req.headers['content-type'];
  if (!ct || !ct.toLowerCase().includes('application/json')) {
    res.status(415).json({
      code: 'UNSUPPORTED_CONTENT_TYPE',
      error: 'Request Content-Type must be application/json.',
    });
    return;
  }
  next();
}

function resolveAuthenticatedSession(
  req: Request,
  res: Response
): { sessionId: string; session: WorkspaceSessionState } | null {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE_NAME];

  if (!sessionId || !isValidSessionId(sessionId)) {
    res.status(401).json({
      code: 'SESSION_REQUIRED',
      error: 'Active session cookie required.',
    });
    return null;
  }

  const existing = sessionStore.get(sessionId);
  if (!existing) {
    clearSessionCookie(req, res);
    res.status(410).json({
      code: 'SESSION_EXPIRED',
      error: 'Session expired or unavailable. Reload to start a fresh session.',
    });
    return null;
  }

  // Keep lightweight session metadata synced with bounded dataset, run, and AI analysis stores
  const activeBundle = datasetStore.getActiveDataset(sessionId);
  const currentRun = existing.activeRunId
    ? runStore.getRun(sessionId, existing.activeRunId)
    : null;
  const currentAnalysis = currentRun
    ? analysisStore.getAnalysisForRun(sessionId, currentRun.runId)
    : null;

  if (
    (!activeBundle && existing.activeDataset !== null) ||
    (existing.activeRunId !== null && !currentRun) ||
    (existing.activeAnalysis !== null && !currentAnalysis)
  ) {
    if (!activeBundle) {
      analysisStore.deleteBySession(sessionId);
      runStore.deleteBySession(sessionId);
    } else if (!currentRun) {
      analysisStore.deleteBySession(sessionId);
    }
    const synced: WorkspaceSessionState = {
      ...existing,
      activeDataset: activeBundle ? existing.activeDataset : null,
      activeRunId: currentRun ? existing.activeRunId : null,
      activeRun: currentRun ? existing.activeRun : null,
      activeAnalysis: currentAnalysis ? toActiveAnalysisSummary(currentAnalysis) : null,
      pipelineStatus: currentRun ? existing.pipelineStatus : 'idle',
      stages: currentAnalysis
        ? currentAnalysis.stages
        : currentRun
        ? currentRun.stages
        : createInitialStages(existing.config.searchPhrase.length > 0),
      shortlistedIds: currentRun ? existing.shortlistedIds : [],
      reviewDecisions: currentRun ? existing.reviewDecisions ?? {} : {},
      warnings: currentRun ? existing.warnings : [],
      errors: currentRun ? existing.errors : [],
      updatedAt: new Date().toISOString(),
    };
    sessionStore.set(sessionId, synced);
    return { sessionId, session: synced };
  }

  return { sessionId, session: existing };
}

function parsePaginationQuery(req: Request): { page: number; pageSize: number } {
  const rawPage = Number(req.query.page ?? 1);
  const rawPageSize = Number(req.query.pageSize ?? STORAGE_LIMITS.defaultPageSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1
      ? Math.min(STORAGE_LIMITS.maxPageSize, Math.floor(rawPageSize))
      : STORAGE_LIMITS.defaultPageSize;
  return { page, pageSize };
}

async function startServer(): Promise<void> {
  // Warm and validate the offline synthetic fixture once at startup
  providerRegistry.testProvider.loadValidatedFixture();

  const isProductionEnv = process.env.NODE_ENV === 'production';

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(createSecurityHeadersMiddleware({ isProduction: isProductionEnv }));
  app.use(validateCanonicalHostMiddleware);

  const smallJsonParser = [express.json({ limit: '64kb' }), rejectPrototypePollutionBody];
  const importJsonParser = [express.json({ limit: '5.5mb' }), rejectPrototypePollutionBody];

  app.get('/api/health', (_req: Request, res: Response) => {
    const payload = HealthStatusSchema.parse({
      status: 'ok',
      application: 'EDXSO',
      phase: 'phase-10',
      operatingMode: getOperatingMode(),
      userImportsAllowed: isUserImportsAllowed(),
      authEnabled: false,
      activeSessions: sessionStore.size(),
      timestamp: new Date().toISOString(),
    });
    res.json(payload);
  });

  // Session-isolated workspace state endpoints (anonymous, HttpOnly cookie-bound)
  app.get('/api/session', (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const existingId = cookies[SESSION_COOKIE_NAME];

    if (existingId && isValidSessionId(existingId)) {
      const existing = sessionStore.get(existingId);
      if (existing) {
        const activeBundle = datasetStore.getActiveDataset(existingId);
        const currentRun = existing.activeRunId
          ? runStore.getRun(existingId, existing.activeRunId)
          : null;
        const currentAnalysis = currentRun
          ? analysisStore.getAnalysisForRun(existingId, currentRun.runId)
          : null;
        let state = existing;
        if (
          (!activeBundle && existing.activeDataset !== null) ||
          (existing.activeRunId !== null && !currentRun) ||
          (existing.activeAnalysis !== null && !currentAnalysis)
        ) {
          if (!activeBundle) {
            analysisStore.deleteBySession(existingId);
            runStore.deleteBySession(existingId);
          } else if (!currentRun) {
            analysisStore.deleteBySession(existingId);
          }
          state = {
            ...existing,
            activeDataset: activeBundle ? existing.activeDataset : null,
            activeRunId: currentRun ? existing.activeRunId : null,
            activeRun: currentRun ? existing.activeRun : null,
            activeAnalysis: currentAnalysis ? toActiveAnalysisSummary(currentAnalysis) : null,
            pipelineStatus: currentRun ? existing.pipelineStatus : 'idle',
            stages: currentAnalysis
              ? currentAnalysis.stages
              : currentRun
              ? currentRun.stages
              : createInitialStages(existing.config.searchPhrase.length > 0),
            shortlistedIds: currentRun ? existing.shortlistedIds : [],
            reviewDecisions: currentRun ? existing.reviewDecisions ?? {} : {},
            warnings: currentRun ? existing.warnings : [],
            errors: currentRun ? existing.errors : [],
            updatedAt: new Date().toISOString(),
          };
          sessionStore.set(existingId, state);
        }
        setSessionCookie(req, res, state.sessionId);
        res.json({ session: state, expiredPrevious: false });
        return;
      }
    }

    const created = sessionStore.create();
    setSessionCookie(req, res, created.sessionId);
    res.json({
      session: created,
      expiredPrevious: Boolean(existingId),
    });
  });

  app.put(
    '/api/session/config',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session: existing } = resolved;

      const parsed = UpdateSessionConfigPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_CONFIG_PAYLOAD',
          error: 'Invalid discovery configuration payload.',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      const nextPhrase =
        parsed.data.searchPhrase !== undefined
          ? normalizeSearchPhrase(parsed.data.searchPhrase)
          : existing.config.searchPhrase;

      if (Array.from(nextPhrase).length > MAX_SEARCH_PHRASE_LENGTH) {
        res.status(400).json({
          code: 'PHRASE_TOO_LONG',
          error: `Search phrase must be ${MAX_SEARCH_PHRASE_LENGTH} characters or fewer.`,
        });
        return;
      }

      const nextRecency = parsed.data.recencyWindow ?? existing.config.recencyWindow;
      const nextCustomRange =
        nextRecency === 'custom'
          ? parsed.data.customDateRange !== undefined
            ? parsed.data.customDateRange
            : existing.config.customDateRange
          : null;

      const updated: WorkspaceSessionState = {
        ...existing,
        config: {
          ...existing.config,
          searchPhrase: nextPhrase,
          recencyWindow: nextRecency,
          customDateRange: nextCustomRange,
          providerPreference:
            parsed.data.providerPreference ?? existing.config.providerPreference,
        },
        stages: existing.activeRunId
          ? existing.stages
          : createInitialStages(nextPhrase.length > 0),
        updatedAt: new Date().toISOString(),
      };

      try {
        sessionStore.set(sessionId, updated);
      } catch (err) {
        res.status(413).json({
          code: 'SESSION_PAYLOAD_LIMIT',
          error: err instanceof Error ? err.message : 'Session storage limit exceeded.',
        });
        return;
      }

      setSessionCookie(req, res, sessionId);
      res.json({ session: updated });
    }
  );

  app.put(
    '/api/session/shortlist',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const body = req.body as { profileId?: unknown; action?: unknown };
      if (
        typeof body?.profileId !== 'string' ||
        body.profileId.trim().length === 0 ||
        (body.action !== 'toggle' && body.action !== 'remove' && body.action !== 'add')
      ) {
        res.status(400).json({
          code: 'INVALID_SHORTLIST_REQUEST',
          error: 'Provide a valid profileId and action ("toggle", "add", or "remove").',
        });
        return;
      }

      const profileId = body.profileId.trim();
      const currentRun = runStore.getCurrentRun(sessionId);
      const existsInCurrentRun = Boolean(
        currentRun && currentRun.profiles.some((p) => p.id === profileId)
      );
      const alreadyShortlisted = session.shortlistedIds.includes(profileId);

      if ((body.action === 'add' || (body.action === 'toggle' && !alreadyShortlisted)) && !existsInCurrentRun) {
        res.status(400).json({
          code: 'INVALID_SHORTLIST_PROFILE',
          error: `Cannot shortlist nonexistent or stale profile identifier "${profileId}".`,
        });
        return;
      }

      let nextIds: string[];
      if (body.action === 'remove') {
        nextIds = session.shortlistedIds.filter((id) => id !== profileId);
      } else if (body.action === 'add') {
        nextIds = alreadyShortlisted
          ? session.shortlistedIds
          : [...session.shortlistedIds, profileId];
      } else {
        nextIds = alreadyShortlisted
          ? session.shortlistedIds.filter((id) => id !== profileId)
          : [...session.shortlistedIds, profileId];
      }

      const updated: WorkspaceSessionState = {
        ...session,
        shortlistedIds: nextIds,
        updatedAt: new Date().toISOString(),
      };
      sessionStore.set(sessionId, updated);
      setSessionCookie(req, res, sessionId);
      res.json({ session: updated });
    }
  );

  app.delete(
    '/api/session/shortlist',
    verifySameOriginMutation,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const updated: WorkspaceSessionState = {
        ...session,
        shortlistedIds: [],
        updatedAt: new Date().toISOString(),
      };
      sessionStore.set(sessionId, updated);
      setSessionCookie(req, res, sessionId);
      res.json({ session: updated, cleared: true });
    }
  );

  app.post(
    '/api/session/shortlist/remove-bulk',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const rawIds =
        req.body && typeof req.body === 'object' && Array.isArray(req.body.profileIds)
          ? req.body.profileIds
          : null;
      if (!rawIds || rawIds.length === 0 || rawIds.length > 500) {
        res.status(400).json({
          code: 'INVALID_BULK_SHORTLIST_IDS',
          error: 'Provide between 1 and 500 valid profileIds to remove from shortlist.',
        });
        return;
      }

      const toRemove = new Set(
        rawIds
          .filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item: string) => item.trim())
      );

      const nextIds = session.shortlistedIds.filter((id) => !toRemove.has(id));
      const removedCount = session.shortlistedIds.length - nextIds.length;
      const updated: WorkspaceSessionState = {
        ...session,
        shortlistedIds: nextIds,
        updatedAt: new Date().toISOString(),
      };
      sessionStore.set(sessionId, updated);
      setSessionCookie(req, res, sessionId);
      res.json({ session: updated, removedCount });
    }
  );

  app.put(
    '/api/session/reviews/:profileId',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const profileId = req.params.profileId?.trim();
      if (!profileId) {
        res.status(400).json({
          code: 'INVALID_REVIEW_PROFILE',
          error: 'A valid profileId is required.',
        });
        return;
      }

      const currentRun = runStore.getCurrentRun(sessionId);
      const existsInCurrentRun = Boolean(
        currentRun && currentRun.profiles.some((p) => p.id === profileId)
      );
      if (!existsInCurrentRun) {
        res.status(404).json({
          code: 'REVIEW_PROFILE_NOT_FOUND',
          error: `Cannot record a review decision for nonexistent or stale profile "${profileId}".`,
        });
        return;
      }

      const parsed = UpdateProfileReviewRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REVIEW_PAYLOAD',
          error: 'Invalid review decision payload.',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      const cleanNote = parsed.data.note.replace(/\r\n/g, '\n').trim();
      const nowIso = new Date().toISOString();
      const nextDecisions: Record<string, ProfileReviewDecision> = {
        ...(session.reviewDecisions ?? {}),
      };

      if (parsed.data.status === 'not_reviewed' && cleanNote.length === 0) {
        delete nextDecisions[profileId];
      } else {
        nextDecisions[profileId] = {
          profileId,
          status: parsed.data.status,
          note: cleanNote,
          updatedAt: nowIso,
        };
      }

      const updated: WorkspaceSessionState = {
        ...session,
        reviewDecisions: nextDecisions,
        updatedAt: nowIso,
      };

      try {
        sessionStore.set(sessionId, updated);
      } catch (err) {
        res.status(413).json({
          code: 'SESSION_PAYLOAD_LIMIT',
          error: err instanceof Error ? err.message : 'Session storage limit exceeded.',
        });
        return;
      }

      setSessionCookie(req, res, sessionId);
      res.json({
        session: updated,
        decision: nextDecisions[profileId] ?? null,
      });
    }
  );

  app.delete(
    '/api/session/reviews/:profileId',
    verifySameOriginMutation,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const profileId = req.params.profileId?.trim();
      if (!profileId) {
        res.status(400).json({
          code: 'INVALID_REVIEW_PROFILE',
          error: 'A valid profileId is required.',
        });
        return;
      }

      const nextDecisions: Record<string, ProfileReviewDecision> = {
        ...(session.reviewDecisions ?? {}),
      };
      delete nextDecisions[profileId];

      const updated: WorkspaceSessionState = {
        ...session,
        reviewDecisions: nextDecisions,
        updatedAt: new Date().toISOString(),
      };
      sessionStore.set(sessionId, updated);
      setSessionCookie(req, res, sessionId);
      res.json({ session: updated, removed: true });
    }
  );

  app.delete('/api/session', verifySameOriginMutation, (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[SESSION_COOKIE_NAME];

    if (sessionId && isValidSessionId(sessionId)) {
      sessionStore.delete(sessionId);
      analysisStore.deleteBySession(sessionId);
      runStore.deleteBySession(sessionId);
      datasetStore.deleteBySession(sessionId);
    }

    const fresh = sessionStore.create();
    setSessionCookie(req, res, fresh.sessionId);
    res.json({ session: fresh, cleared: true });
  });

  // =========================================================================
  // Phase 04 — Modular Data Provider & Session-Scoped Dataset Endpoints
  // =========================================================================

  app.get('/api/providers', async (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[SESSION_COOKIE_NAME];
    const validSessionId =
      sessionId && isValidSessionId(sessionId) && sessionStore.get(sessionId)
        ? sessionId
        : '';

    const providers = await providerRegistry.listDescriptors(validSessionId);
    const activeBundle = validSessionId
      ? datasetStore.getActiveDataset(validSessionId)
      : null;

    res.json({
      providers,
      activeDataset: activeBundle ? toActiveDatasetSummary(activeBundle.metadata) : null,
      operatingMode: getOperatingMode(),
      userImportsAllowed: isUserImportsAllowed(),
      limits: {
        maxUploadBytes: STORAGE_LIMITS.maxUploadBytes,
        maxPostsPerDataset: STORAGE_LIMITS.maxPostsPerDataset,
        maxCommentsPerDataset: STORAGE_LIMITS.maxCommentsPerDataset,
        maxProfilesPerDataset: STORAGE_LIMITS.maxProfilesPerDataset,
        validationTokenTtlMinutes: Math.round(STORAGE_LIMITS.validationTokenTtlMs / 60000),
      },
    });
  });

  app.get('/api/providers/test/metadata', (_req: Request, res: Response) => {
    const inspection = providerRegistry.testProvider.getFixtureInspection();
    res.json({ inspection });
  });

  app.get('/api/datasets/templates/:format', (req: Request, res: Response) => {
    const format = req.params.format?.toLowerCase();
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="edxso-import-template-v1.json"'
      );
      res.send(getJsonImportTemplate());
      return;
    }
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="edxso-import-template-v1.csv"'
      );
      res.send(getCsvImportTemplate());
      return;
    }
    res.status(400).json({
      code: 'UNSUPPORTED_TEMPLATE_FORMAT',
      error: 'Supported template formats are "json" and "csv".',
    });
  });

  app.post(
    '/api/datasets/test/activate',
    verifySameOriginMutation,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      try {
        const bundle = providerRegistry.testProvider.activateForSession(sessionId);
        // Replacing/activating a dataset invalidates prior discovery runs, AI analyses, and stale shortlists
        analysisStore.deleteBySession(sessionId);
        runStore.deleteBySession(sessionId);
        const summary = toActiveDatasetSummary(bundle.metadata);
        const updatedSession: WorkspaceSessionState = {
          ...session,
          config: {
            ...session.config,
            providerPreference: 'labelled_test_dataset',
          },
          activeDataset: summary,
          activeRunId: null,
          activeRun: null,
          activeAnalysis: null,
          pipelineStatus: 'idle',
          stages: createInitialStages(session.config.searchPhrase.length > 0),
          posts: [],
          profiles: [],
          relationships: [],
          sourceMetadata: null,
          shortlistedIds: [],
          reviewDecisions: {},
          warnings: [],
          errors: [],
          updatedAt: new Date().toISOString(),
        };
        sessionStore.set(sessionId, updatedSession);
        setSessionCookie(req, res, sessionId);
        res.json({
          session: updatedSession,
          dataset: bundle.metadata,
        });
      } catch (err) {
        if (err instanceof DatasetStoreError) {
          res.status(err.statusCode).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({
          code: 'TEST_ACTIVATION_FAILED',
          error: 'Unable to activate synthetic test dataset.',
        });
      }
    }
  );

  app.post(
    '/api/datasets/import/validate',
    verifySameOriginMutation,
    requireUserImportsAllowed,
    rateLimiters.importValidate.middleware,
    requireJsonContentType,
    importJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId } = resolved;

      const parsedBody = ImportValidateRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({
          code: 'INVALID_IMPORT_REQUEST',
          error: 'Invalid dataset import validation payload.',
          details: parsedBody.error.issues.map((i) => i.message),
        });
        return;
      }

      const payload = parsedBody.data;
      const result =
        payload.format === 'json'
          ? validateJsonImport(payload)
          : validateCsvImport(payload);

      if (!result.report.valid || !result.dataset) {
        const oversized = result.report.diagnostics.some(
          (d) => d.code === 'PAYLOAD_TOO_LARGE'
        );
        res.status(oversized ? 413 : 422).json({
          valid: false,
          code: oversized ? 'PAYLOAD_TOO_LARGE' : 'DATASET_VALIDATION_FAILED',
          error:
            result.report.diagnostics.find((d) => d.severity === 'error')?.message ??
            'Dataset failed validation checks.',
          report: result.report,
          validationToken: null,
          expiresAt: null,
        });
        return;
      }

      try {
        const staged = datasetStore.storeValidationCandidate(
          sessionId,
          result.dataset,
          result.report
        );
        const existingActive = datasetStore.getActiveDataset(sessionId);

        res.json({
          valid: true,
          report: result.report,
          validationToken: staged.validationToken,
          expiresAt: staged.expiresAt,
          requiresReplacementConfirmation: existingActive !== null,
          existingDatasetName: existingActive?.metadata.datasetName ?? null,
          preview: {
            posts: result.dataset.posts.slice(0, 5),
            profiles: result.dataset.profiles.slice(0, 5),
          },
        });
      } catch (err) {
        if (err instanceof DatasetStoreError) {
          res.status(err.statusCode).json({
            valid: false,
            code: err.code,
            error: err.message,
            report: result.report,
            validationToken: null,
            expiresAt: null,
          });
          return;
        }
        res.status(500).json({
          valid: false,
          code: 'VALIDATION_STAGING_FAILED',
          error: 'Failed to stage validated dataset candidate.',
        });
      }
    }
  );

  app.post(
    '/api/datasets/import/commit',
    verifySameOriginMutation,
    requireUserImportsAllowed,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const parsedBody = ImportCommitRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({
          code: 'INVALID_COMMIT_REQUEST',
          error: 'A valid validationToken is required to commit an imported dataset.',
        });
        return;
      }

      try {
        const committed = datasetStore.commitValidationCandidate(
          sessionId,
          parsedBody.data.validationToken,
          parsedBody.data.confirmReplacement
        );
        // Committing a new dataset invalidates prior session runs and AI analyses to prevent mismatched references
        analysisStore.deleteBySession(sessionId);
        runStore.deleteBySession(sessionId);
        const summary = toActiveDatasetSummary(committed.metadata);
        const updatedSession: WorkspaceSessionState = {
          ...session,
          config: {
            ...session.config,
            providerPreference: 'authorised_import',
          },
          activeDataset: summary,
          activeRunId: null,
          activeRun: null,
          activeAnalysis: null,
          pipelineStatus: 'idle',
          stages: createInitialStages(session.config.searchPhrase.length > 0),
          posts: [],
          profiles: [],
          relationships: [],
          sourceMetadata: null,
          shortlistedIds: [],
          reviewDecisions: {},
          warnings: [],
          errors: [],
          updatedAt: new Date().toISOString(),
        };
        sessionStore.set(sessionId, updatedSession);
        setSessionCookie(req, res, sessionId);
        res.json({
          session: updatedSession,
          dataset: committed.metadata,
        });
      } catch (err) {
        if (err instanceof DatasetStoreError) {
          res.status(err.statusCode).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({
          code: 'COMMIT_FAILED',
          error: 'Unable to commit validated dataset.',
        });
      }
    }
  );

  app.get('/api/datasets/current', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const bundle = datasetStore.getActiveDataset(sessionId);
    if (!bundle) {
      res.json({
        active: false,
        dataset: null,
        validationReport: null,
      });
      return;
    }

    res.json({
      active: true,
      dataset: bundle.metadata,
      validationReport: bundle.validationReport,
    });
  });

  app.get('/api/datasets/current/posts', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const bundle = datasetStore.getActiveDataset(sessionId);
    if (!bundle) {
      res.status(404).json({
        code: 'NO_ACTIVE_DATASET',
        error: 'No active dataset is loaded in this session.',
      });
      return;
    }

    const slice = paginateArray(bundle.posts, parsePaginationQuery(req));
    res.json({
      datasetId: bundle.metadata.datasetId,
      isSynthetic: bundle.metadata.isSynthetic,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/datasets/current/comments', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const bundle = datasetStore.getActiveDataset(sessionId);
    if (!bundle) {
      res.status(404).json({
        code: 'NO_ACTIVE_DATASET',
        error: 'No active dataset is loaded in this session.',
      });
      return;
    }

    const slice = paginateArray(bundle.comments, parsePaginationQuery(req));
    res.json({
      datasetId: bundle.metadata.datasetId,
      isSynthetic: bundle.metadata.isSynthetic,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/datasets/current/profiles', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const bundle = datasetStore.getActiveDataset(sessionId);
    if (!bundle) {
      res.status(404).json({
        code: 'NO_ACTIVE_DATASET',
        error: 'No active dataset is loaded in this session.',
      });
      return;
    }

    const slice = paginateArray(bundle.profiles, parsePaginationQuery(req));
    res.json({
      datasetId: bundle.metadata.datasetId,
      isSynthetic: bundle.metadata.isSynthetic,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.delete(
    '/api/datasets/current',
    verifySameOriginMutation,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const removed = datasetStore.deleteActiveDataset(sessionId);
      const invalidatedAnalyses = analysisStore.deleteBySession(sessionId);
      const invalidatedRuns = runStore.deleteBySession(sessionId);
      const updatedSession: WorkspaceSessionState = {
        ...session,
        activeDataset: null,
        activeRunId: null,
        activeRun: null,
        activeAnalysis: null,
        pipelineStatus: 'idle',
        stages: createInitialStages(session.config.searchPhrase.length > 0),
        posts: [],
        profiles: [],
        relationships: [],
        sourceMetadata: null,
        shortlistedIds: [],
        reviewDecisions: {},
        warnings: [],
        errors: [],
        updatedAt: new Date().toISOString(),
      };
      sessionStore.set(sessionId, updatedSession);
      setSessionCookie(req, res, sessionId);

      res.json({
        session: updatedSession,
        removed,
        invalidatedRuns,
        invalidatedAnalyses,
      });
    }
  );

  // =========================================================================
  // Phase 05 — Phrase-Driven Post Discovery & Commenter Extraction Endpoints
  // =========================================================================

  app.post(
    '/api/discovery/run',
    verifySameOriginMutation,
    rateLimiters.discovery.middleware,
    requireJsonContentType,
    smallJsonParser,
    async (req: Request, res: Response, next: NextFunction) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      if (req.body?.providerPreference === 'authorised_import' && !isUserImportsAllowed()) {
        res.status(403).json({
          code: 'USER_IMPORTS_DISABLED_IN_DEMO_MODE',
          error:
            'Authorised dataset imports are disabled in Public Synthetic Demonstration mode. Use the Labelled Test Dataset provider instead.',
        });
        return;
      }

      try {
        const run = await discoveryService.executeDiscovery(sessionId, req.body);
        const runSummary = toDiscoveryRunSummary(run);
        const activeRunSummary = toActiveRunSummary(run);

        const shouldRunAi = req.body?.runAiAnalysis !== false;
        let analysisResult = null;
        let analysisError: string | null = null;
        let effectiveStages: StageExecutionState[] = run.stages;

        if (shouldRunAi) {
          try {
            analysisResult = await rankingService.analyseRun(sessionId, run.runId, {
              highRelevanceThreshold: session.config.highRelevanceThreshold,
            });
            effectiveStages = analysisResult.stages;
          } catch (aiErr) {
            analysisError =
              aiErr instanceof Error
                ? aiErr.message
                : 'Semantic AI analysis could not be completed.';
            effectiveStages = buildDegradedAiStages(
              run.stages,
              analysisError,
              run.status === 'partial'
            );
          }
        }

        const combinedWarnings = [
          ...run.warnings,
          ...(analysisResult ? analysisResult.warnings : []),
          ...(analysisError ? [`AI semantic analysis unavailable: ${analysisError}`] : []),
        ].slice(0, 12);

        const pipelineStatus: WorkspaceSessionState['pipelineStatus'] =
          run.status === 'partial' ||
          analysisError !== null ||
          analysisResult?.status === 'partial' ||
          analysisResult?.status === 'failed'
            ? 'partial'
            : 'completed';

        const updatedSession: WorkspaceSessionState = {
          ...session,
          config: {
            ...session.config,
            searchPhrase: run.searchPhrase,
            recencyWindow: run.recencyWindow,
            customDateRange: run.customDateRange,
            providerPreference: run.providerId,
          },
          activeRunId: run.runId,
          activeRun: activeRunSummary,
          activeAnalysis: analysisResult ? toActiveAnalysisSummary(analysisResult) : null,
          pipelineStatus,
          stages: effectiveStages,
          // Keep full extraction and analysis payloads out of the 128 KiB lightweight session state
          posts: [],
          profiles: [],
          relationships: [],
          sourceMetadata: {
            sourceType: run.sourceType,
            providerLabel: run.providerLabel,
            isIllustrativeSample: run.isSynthetic,
            retrievedAt: run.completedAt,
          },
          shortlistedIds: [],
          reviewDecisions: {},
          warnings: combinedWarnings,
          errors: analysisError ? [analysisError] : [],
          updatedAt: analysisResult?.completedAt ?? run.completedAt,
        };

        sessionStore.set(sessionId, updatedSession);
        setSessionCookie(req, res, sessionId);

        res.json({
          session: updatedSession,
          run: runSummary,
          stages: effectiveStages,
          analysis: analysisResult ? toRunAnalysisSummary(analysisResult) : null,
          analysisError,
          identityConflicts: run.identityConflicts,
          unresolvedCommenterCount: run.unresolvedCommenters.length,
        });
      } catch (err) {
        if (err instanceof DiscoveryEngineError) {
          res.status(err.statusCode).json({
            code: err.code,
            error: err.message,
            details: err.details,
          });
          return;
        }
        next(err);
      }
    }
  );

  app.get('/api/discovery/current', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const currentRun = runStore.getCurrentRun(sessionId);
    if (!currentRun) {
      res.json({
        active: false,
        run: null,
        analysis: null,
        stages: session.stages,
        identityConflicts: [],
        unresolvedCommenters: [],
      });
      return;
    }

    const currentAnalysis = analysisStore.getAnalysisForRun(sessionId, currentRun.runId);

    res.json({
      active: true,
      run: toDiscoveryRunSummary(currentRun),
      analysis: currentAnalysis ? toRunAnalysisSummary(currentAnalysis) : null,
      stages: currentAnalysis ? currentAnalysis.stages : currentRun.stages,
      identityConflicts: currentRun.identityConflicts,
      unresolvedCommenters: currentRun.unresolvedCommenters.slice(0, 50),
    });
  });

  app.get('/api/discovery/runs/:runId', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const analysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

    res.json({
      run: toDiscoveryRunSummary(run),
      analysis: analysis ? toRunAnalysisSummary(analysis) : null,
      stages: analysis ? analysis.stages : run.stages,
      identityConflicts: run.identityConflicts,
      unresolvedCommenters: run.unresolvedCommenters.slice(0, 50),
    });
  });

  app.get('/api/discovery/runs/:runId/posts', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);
    const postAiSummaries = computePostAiSummaries(run, runAnalysis);

    const slice = paginateArray(run.posts, parsePaginationQuery(req));
    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      analysisAvailable: runAnalysis !== null,
      postAiSummaries,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/discovery/runs/:runId/people', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const completeness =
      typeof req.query.completeness === 'string' ? req.query.completeness : 'all';
    const postId = typeof req.query.postId === 'string' ? req.query.postId.trim() : '';
    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : 'name_asc';

    let filtered: ResolvedProfessionalProfile[] = run.profiles.filter((profile) => {
      if (postId && !profile.associatedPostIds.includes(postId)) {
        return false;
      }
      if (completeness === 'complete' && profile.dataCompleteness.missingFields.length > 0) {
        return false;
      }
      if (completeness === 'incomplete' && profile.dataCompleteness.missingFields.length === 0) {
        return false;
      }
      if (q) {
        const haystack = [
          profile.name,
          profile.currentRole ?? '',
          profile.organisation ?? '',
          profile.location ?? '',
          profile.headlineOrSummary ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    filtered = [...filtered].sort((a, b) => {
      switch (sortParam) {
        case 'name_desc':
          return b.name.localeCompare(a.name) || a.extractionOrder - b.extractionOrder;
        case 'extraction_asc':
          return a.extractionOrder - b.extractionOrder;
        case 'posts_desc':
          return (
            b.distinctPostCount - a.distinctPostCount ||
            b.commentCount - a.commentCount ||
            a.name.localeCompare(b.name)
          );
        case 'comments_desc':
          return (
            b.commentCount - a.commentCount ||
            b.distinctPostCount - a.distinctPostCount ||
            a.name.localeCompare(b.name)
          );
        case 'name_asc':
        default:
          return a.name.localeCompare(b.name) || a.extractionOrder - b.extractionOrder;
      }
    });

    const slice = paginateArray(filtered, parsePaginationQuery(req));
    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      totalUnfiltered: run.profiles.length,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/discovery/runs/:runId/comments', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const postId = typeof req.query.postId === 'string' ? req.query.postId.trim() : '';
    const profileId =
      typeof req.query.resolvedProfileId === 'string'
        ? req.query.resolvedProfileId.trim()
        : '';
    const identityStatus =
      typeof req.query.identityStatus === 'string' ? req.query.identityStatus : 'all';

    const filtered = run.comments.filter((c) => {
      if (postId && c.postId !== postId) return false;
      if (profileId && c.resolvedProfileId !== profileId) return false;
      if (identityStatus === 'resolved' && c.identityStatus !== 'resolved') return false;
      if (identityStatus === 'unresolved' && c.identityStatus !== 'unresolved') return false;
      return true;
    });

    const slice = paginateArray(filtered, parsePaginationQuery(req));
    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      unresolvedCount: run.unresolvedCommenters.length,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/discovery/runs/:runId/relationships', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const postId = typeof req.query.postId === 'string' ? req.query.postId.trim() : '';
    const profileId =
      typeof req.query.resolvedProfileId === 'string'
        ? req.query.resolvedProfileId.trim()
        : '';

    const filtered = run.relationships.filter((rel) => {
      if (postId && rel.postId !== postId) return false;
      if (profileId && rel.resolvedProfileId !== profileId) return false;
      return true;
    });

    const slice = paginateArray(filtered, parsePaginationQuery(req));
    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  // =========================================================================
  // Phase 06 — Semantic AI Analysis, Explainable Scoring & Ranking Endpoints
  // =========================================================================

  app.get('/api/ai/models', (_req: Request, res: Response) => {
    res.json(aiModelRegistry.getAvailableModels());
  });

  app.get('/api/ai/status', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const shouldRunSmoke = req.query.runSmokeTest === 'true';
      const smokeTest = shouldRunSmoke
        ? await aiModelRegistry.runSmokeTest(false)
        : aiModelRegistry.getCachedSmokeTest();
      res.json({
        model: aiModelRegistry.getModelInfo(),
        smokeTest,
        storage: analysisStore.getStorageStats(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/ai/smoke-test',
    verifySameOriginMutation,
    rateLimiters.aiAnalysis.middleware,
    smallJsonParser,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const forceRefresh = Boolean(
          req.body && typeof req.body === 'object' && (req.body as { forceRefresh?: unknown }).forceRefresh
        );
        const report = await aiModelRegistry.runSmokeTest(forceRefresh);
        res.json({
          model: aiModelRegistry.getModelInfo(),
          smokeTest: report,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/discovery/runs/:runId/analyse',
    verifySameOriginMutation,
    rateLimiters.aiAnalysis.middleware,
    requireJsonContentType,
    smallJsonParser,
    async (req: Request, res: Response, next: NextFunction) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const runId = req.params.runId;
      if (!runId) {
        res.status(400).json({
          code: 'MISSING_RUN_ID',
          error: 'A valid discovery run ID is required.',
        });
        return;
      }

      const parsedBody = AnalyseRunRequestSchema.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        res.status(400).json({
          code: 'INVALID_ANALYSIS_REQUEST',
          error: 'Invalid AI analysis request payload.',
          details: parsedBody.error.issues.map((i) => i.message),
        });
        return;
      }

      try {
        const analysis = await rankingService.analyseRun(sessionId, runId, {
          forceReanalyse: parsedBody.data.forceReanalyse,
          highRelevanceThreshold: session.config.highRelevanceThreshold,
        });

        const run = runStore.getRun(sessionId, runId);
        const updatedSession: WorkspaceSessionState =
          session.activeRunId === runId
            ? {
                ...session,
                activeAnalysis: toActiveAnalysisSummary(analysis),
                stages: analysis.stages,
                pipelineStatus:
                  run?.status === 'partial' ||
                  analysis.status === 'partial' ||
                  analysis.status === 'failed'
                    ? 'partial'
                    : 'completed',
                warnings: [
                  ...(run?.warnings ?? []),
                  ...analysis.warnings,
                ].slice(0, 12),
                errors: analysis.error ? [analysis.error] : [],
                updatedAt: analysis.completedAt,
              }
            : session;

        if (session.activeRunId === runId) {
          sessionStore.set(sessionId, updatedSession);
          setSessionCookie(req, res, sessionId);
        }

        res.json({
          session: updatedSession,
          analysis: toRunAnalysisSummary(analysis),
          stages: analysis.stages,
        });
      } catch (err) {
        if (err instanceof AiEngineError) {
          res.status(err.statusCode).json({
            code: err.code,
            error: err.message,
            details: err.details,
          });
          return;
        }
        next(err);
      }
    }
  );

  app.get('/api/discovery/runs/:runId/analysis', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const analysis = analysisStore.getAnalysisForRun(sessionId, run.runId);
    if (!analysis) {
      res.json({
        available: false,
        runId: run.runId,
        datasetId: run.datasetId,
        analysis: null,
        stages: run.stages,
      });
      return;
    }

    res.json({
      available: true,
      runId: run.runId,
      datasetId: run.datasetId,
      analysis: toRunAnalysisSummary(analysis),
      stages: analysis.stages,
    });
  });

  app.get('/api/discovery/runs/:runId/rankings', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const runId = req.params.runId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);
    const analysisByProfileId = new Map<string, ProfileAiAnalysis>();
    if (runAnalysis) {
      for (const item of runAnalysis.profileAnalyses) {
        analysisByProfileId.set(item.resolvedProfileId, item);
      }
    }

    const parseOptionalBound = (value: unknown): number | null => {
      if (typeof value !== 'string' || value.trim() === '') return null;
      const num = Number(value);
      if (!Number.isFinite(num)) return null;
      return Math.max(0, Math.min(100, num));
    };

    const parseBool = (value: unknown): boolean => value === 'true' || value === '1';

    const completenessLegacy =
      typeof req.query.completeness === 'string' ? req.query.completeness.trim() : 'all';
    const rawMissingContext =
      typeof req.query.missingContext === 'string' ? req.query.missingContext.trim() : '';
    const missingContext: 'all' | 'missing' | 'complete' =
      rawMissingContext === 'missing' || rawMissingContext === 'complete'
        ? rawMissingContext
        : completenessLegacy === 'incomplete'
        ? 'missing'
        : completenessLegacy === 'complete'
        ? 'complete'
        : 'all';

    const rawHasUrl =
      typeof req.query.hasProfileUrl === 'string' ? req.query.hasProfileUrl.trim() : 'all';
    const hasProfileUrl: 'all' | 'yes' | 'no' =
      rawHasUrl === 'yes' || rawHasUrl === 'no' ? rawHasUrl : 'all';

    const rawRankedState =
      typeof req.query.rankedState === 'string' ? req.query.rankedState.trim() : 'all';
    const rankedState: 'all' | 'ranked' | 'unranked' =
      rawRankedState === 'ranked' || rawRankedState === 'unranked' ? rawRankedState : 'all';

    const rawReviewStatus =
      typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus.trim() : 'all';
    const parsedReviewStatus = ReviewDecisionStatusSchema.safeParse(rawReviewStatus);
    const reviewStatus = parsedReviewStatus.success ? parsedReviewStatus.data : 'all';

    const validSorts = new Set<RankingsSortKey>([
      'rank_asc',
      'score_desc',
      'score_asc',
      'confidence_desc',
      'confidence_asc',
      'name_asc',
      'name_desc',
      'org_asc',
      'org_desc',
      'posts_desc',
      'posts_asc',
      'comments_desc',
      'comments_asc',
    ]);
    const defaultSort: RankingsSortKey = runAnalysis ? 'rank_asc' : 'name_asc';
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort.trim() : defaultSort;
    const sort: RankingsSortKey = validSorts.has(rawSort as RankingsSortKey)
      ? (rawSort as RankingsSortKey)
      : defaultSort;

    const allEntries = run.profiles.map((profile) => ({
      profile,
      analysis: analysisByProfileId.get(profile.id) ?? null,
    }));

    const isCurrentRun = session.activeRunId === run.runId;
    const shortlistedSet = new Set<string>(isCurrentRun ? session.shortlistedIds : []);
    const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};

    const facets = computeRankingsFacets(allEntries, shortlistedSet, reviewDecisions);

    const filteredAndSorted = filterAndSortRankedItems(
      allEntries,
      {
        q: typeof req.query.q === 'string' ? req.query.q : '',
        category: typeof req.query.category === 'string' ? req.query.category.trim() : 'all',
        includeSecondary: parseBool(req.query.includeSecondary),
        band: typeof req.query.band === 'string' ? req.query.band.trim() : 'all',
        minScore: parseOptionalBound(req.query.minScore),
        maxScore: parseOptionalBound(req.query.maxScore),
        confidence:
          typeof req.query.confidence === 'string' ? req.query.confidence.trim() : 'all',
        minConfidence: parseOptionalBound(req.query.minConfidence),
        maxConfidence: parseOptionalBound(req.query.maxConfidence),
        postId: typeof req.query.postId === 'string' ? req.query.postId.trim() : '',
        hasProfileUrl,
        missingContext,
        hasConflicts: parseBool(req.query.hasConflicts),
        manualReviewOnly: parseBool(req.query.manualReviewOnly),
        insufficientOnly: parseBool(req.query.insufficientOnly),
        shortlistedOnly: parseBool(req.query.shortlistedOnly),
        rankedState,
        reviewStatus,
        sort,
      },
      shortlistedSet,
      reviewDecisions
    );

    const slice = paginateArray(filteredAndSorted, parsePaginationQuery(req));
    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      analysisAvailable: runAnalysis !== null,
      analysisSummary: runAnalysis ? toRunAnalysisSummary(runAnalysis) : null,
      totalUnfiltered: run.profiles.length,
      facets,
      items: slice.items,
      pagination: slice.pagination,
    });
  });

  app.get('/api/discovery/runs/:runId/analysis/:profileId', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const runId = req.params.runId;
    const profileId = req.params.profileId;
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'RUN_NOT_FOUND',
        error: 'Discovery run not found in the current session.',
      });
      return;
    }

    const profile = run.profiles.find((p) => p.id === profileId);
    if (!profile) {
      res.status(404).json({
        code: 'PROFILE_NOT_FOUND',
        error: 'Resolved profile not found in this discovery run.',
      });
      return;
    }

    const analysis = analysisStore.getProfileAnalysis(sessionId, run.runId, profile.id);
    const associatedComments = run.comments.filter((c) => c.resolvedProfileId === profile.id);
    const associatedPostIds = new Set(profile.associatedPostIds);
    const associatedPosts = run.posts.filter((p) => associatedPostIds.has(p.id));
    const traceabilityReport = verifyEvidenceTraceability(run, profile, analysis);
    const isCurrentRun = session.activeRunId === run.runId;

    res.json({
      runId: run.runId,
      datasetId: run.datasetId,
      isSynthetic: run.isSynthetic,
      profile,
      analysis,
      associatedComments,
      associatedPosts,
      traceabilityReport,
      reviewDecision: isCurrentRun ? (session.reviewDecisions ?? {})[profile.id] ?? null : null,
      isShortlisted: isCurrentRun ? session.shortlistedIds.includes(profile.id) : false,
    });
  });

  app.post(
    '/api/discovery/runs/:runId/compare',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const runId = req.params.runId;
      const run = runId ? runStore.getRun(sessionId, runId) : null;
      if (!run) {
        res.status(404).json({
          code: 'RUN_NOT_FOUND',
          error: 'Discovery run not found in the current session.',
        });
        return;
      }

      const parsed = CompareProfilesRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_COMPARISON_REQUEST',
          error: 'Provide between 2 and 3 valid profile IDs to compare.',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      const uniqueIds = Array.from(new Set(parsed.data.profileIds.map((id) => id.trim())));
      if (uniqueIds.length !== parsed.data.profileIds.length || uniqueIds.length < 2) {
        res.status(400).json({
          code: 'DUPLICATE_COMPARISON_IDS',
          error: 'Select 2 or 3 distinct profiles to compare side by side.',
        });
        return;
      }

      const profileById = new Map(run.profiles.map((p) => [p.id, p]));
      const missingIds = uniqueIds.filter((id) => !profileById.has(id));
      if (missingIds.length > 0) {
        res.status(404).json({
          code: 'COMPARISON_PROFILE_NOT_FOUND',
          error: `One or more requested profile IDs do not belong to discovery run "${run.runId}".`,
          missingIds,
        });
        return;
      }

      const isCurrentRun = session.activeRunId === run.runId;
      const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);
      const items = uniqueIds.map((id) => {
        const profile = profileById.get(id)!;
        const analysis = analysisStore.getProfileAnalysis(sessionId, run.runId, id);
        const associatedComments = run.comments.filter((c) => c.resolvedProfileId === id);
        const postIdSet = new Set(profile.associatedPostIds);
        const associatedPosts = run.posts.filter((p) => postIdSet.has(p.id));
        const traceabilityReport = verifyEvidenceTraceability(run, profile, analysis);
        return {
          profile,
          analysis,
          associatedComments,
          associatedPosts,
          traceabilityReport,
          reviewDecision: isCurrentRun ? (session.reviewDecisions ?? {})[id] ?? null : null,
          isShortlisted: isCurrentRun ? session.shortlistedIds.includes(id) : false,
        };
      });

      res.json({
        runId: run.runId,
        datasetId: run.datasetId,
        isSynthetic: run.isSynthetic,
        searchPhrase: run.searchPhrase,
        analysisAvailable: runAnalysis !== null,
        items,
      });
    }
  );

  // =========================================================================
  // Phase 08 — Interactive Network Intelligence, Analytics & Traceable Exports
  // =========================================================================

  app.get('/api/discovery/runs/:runId/network', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const runId = req.params.runId?.trim();
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'DISCOVERY_RUN_NOT_FOUND',
        error: `Discovery run "${runId ?? ''}" was not found for this session.`,
      });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const postId = typeof req.query.postId === 'string' ? req.query.postId : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const band = typeof req.query.band === 'string' ? req.query.band : undefined;
    const minConfidenceRaw =
      typeof req.query.minConfidence === 'string' ? Number(req.query.minConfidence) : NaN;
    const maxConfidenceRaw =
      typeof req.query.maxConfidence === 'string' ? Number(req.query.maxConfidence) : NaN;
    const shortlistedOnly = req.query.shortlistedOnly === 'true';
    const multiPostOnly = req.query.multiPostOnly === 'true';

    const rawReviewStatus =
      typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus.trim() : 'all';
    const parsedReviewStatus = ReviewDecisionStatusSchema.safeParse(rawReviewStatus);
    const reviewStatus =
      rawReviewStatus === 'all'
        ? 'all'
        : parsedReviewStatus.success
        ? parsedReviewStatus.data
        : 'all';

    const rawRankedState =
      typeof req.query.rankedState === 'string' ? req.query.rankedState.trim() : 'all';
    const rankedState =
      rawRankedState === 'ranked' || rawRankedState === 'unranked' ? rawRankedState : 'all';

    const rawMaxNodes =
      typeof req.query.maxProfileNodes === 'string' ? Number(req.query.maxProfileNodes) : NaN;
    const maxProfileNodes = Number.isFinite(rawMaxNodes) ? rawMaxNodes : undefined;

    const isCurrentRun = session.activeRunId === run.runId;
    const shortlistedSet = new Set(isCurrentRun ? session.shortlistedIds : []);
    const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};
    const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

    const networkResponse = buildNetworkGraphResponse({
      run,
      analysis: runAnalysis,
      shortlistedIds: shortlistedSet,
      reviewDecisions,
      filters: {
        q,
        postId,
        category,
        band,
        minConfidence: Number.isFinite(minConfidenceRaw) ? minConfidenceRaw : null,
        maxConfidence: Number.isFinite(maxConfidenceRaw) ? maxConfidenceRaw : null,
        shortlistedOnly,
        reviewStatus,
        multiPostOnly,
        rankedState,
        maxProfileNodes,
      },
    });

    res.json(networkResponse);
  });

  app.get('/api/discovery/runs/:runId/analytics', (req: Request, res: Response) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const runId = req.params.runId?.trim();
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'DISCOVERY_RUN_NOT_FOUND',
        error: `Discovery run "${runId ?? ''}" was not found for this session.`,
      });
      return;
    }

    const rawScope = typeof req.query.scope === 'string' ? req.query.scope.trim() : 'all';
    const parsedScope = AnalyticsScopeSchema.safeParse(rawScope);
    if (!parsedScope.success) {
      res.status(400).json({
        code: 'INVALID_ANALYTICS_SCOPE',
        error: 'Analytics scope must be one of: all, ranked, shortlisted.',
      });
      return;
    }

    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const band = typeof req.query.band === 'string' ? req.query.band : undefined;
    const postId = typeof req.query.postId === 'string' ? req.query.postId : undefined;

    const isCurrentRun = session.activeRunId === run.runId;
    const shortlistedSet = new Set(isCurrentRun ? session.shortlistedIds : []);
    const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};
    const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

    const analyticsResponse = buildAnalyticsResponse({
      run,
      analysis: runAnalysis,
      shortlistedIds: shortlistedSet,
      reviewDecisions,
      filters: {
        scope: parsedScope.data,
        category,
        band,
        postId,
      },
    });

    res.json(analyticsResponse);
  });

  app.get('/api/discovery/runs/:runId/exports/preview', (req: Request, res: Response, next: NextFunction) => {
    const resolved = resolveAuthenticatedSession(req, res);
    if (!resolved) return;
    const { sessionId, session } = resolved;

    const runId = req.params.runId?.trim();
    const run = runId ? runStore.getRun(sessionId, runId) : null;
    if (!run) {
      res.status(404).json({
        code: 'DISCOVERY_RUN_NOT_FOUND',
        error: `Discovery run "${runId ?? ''}" was not found for this session.`,
      });
      return;
    }

    const format = typeof req.query.format === 'string' ? req.query.format.trim() : 'csv';
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim() : 'complete';
    const recordType =
      typeof req.query.recordType === 'string'
        ? req.query.recordType.trim()
        : format === 'json'
        ? 'bundle'
        : 'professionals';
    const includeBom = req.query.includeBom !== 'false';
    const includeReviewNotes = req.query.includeReviewNotes === 'true';

    const parsed = ExportRequestSchema.safeParse({
      format,
      scope,
      recordType,
      includeBom,
      includeReviewNotes,
      expectedDatasetId:
        typeof req.query.expectedDatasetId === 'string'
          ? req.query.expectedDatasetId.trim()
          : undefined,
      expectedAnalysisRunId:
        typeof req.query.expectedAnalysisRunId === 'string'
          ? req.query.expectedAnalysisRunId.trim()
          : undefined,
    });

    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_EXPORT_REQUEST',
        error: parsed.error.issues[0]?.message ?? 'Invalid export preview configuration.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    try {
      const isCurrentRun = session.activeRunId === run.runId;
      const shortlistedSet = new Set(isCurrentRun ? session.shortlistedIds : []);
      const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};
      const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

      const preview = previewExport({
        run,
        analysis: runAnalysis,
        shortlistedIds: shortlistedSet,
        reviewDecisions,
        request: parsed.data,
      });
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/discovery/runs/:runId/exports/preview',
    verifySameOriginMutation,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response, next: NextFunction) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const runId = req.params.runId?.trim();
      const run = runId ? runStore.getRun(sessionId, runId) : null;
      if (!run) {
        res.status(404).json({
          code: 'DISCOVERY_RUN_NOT_FOUND',
          error: `Discovery run "${runId ?? ''}" was not found for this session.`,
        });
        return;
      }

      const parsed = ExportRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_EXPORT_REQUEST',
          error: parsed.error.issues[0]?.message ?? 'Invalid export preview configuration.',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      try {
        const isCurrentRun = session.activeRunId === run.runId;
        const shortlistedSet = new Set(isCurrentRun ? session.shortlistedIds : []);
        const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};
        const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

        const preview = previewExport({
          run,
          analysis: runAnalysis,
          shortlistedIds: shortlistedSet,
          reviewDecisions,
          request: parsed.data,
        });
        res.json(preview);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/discovery/runs/:runId/exports/download',
    verifySameOriginMutation,
    rateLimiters.exports.middleware,
    requireJsonContentType,
    smallJsonParser,
    (req: Request, res: Response, next: NextFunction) => {
      const resolved = resolveAuthenticatedSession(req, res);
      if (!resolved) return;
      const { sessionId, session } = resolved;

      const runId = req.params.runId?.trim();
      const run = runId ? runStore.getRun(sessionId, runId) : null;
      if (!run) {
        res.status(404).json({
          code: 'DISCOVERY_RUN_NOT_FOUND',
          error: `Discovery run "${runId ?? ''}" was not found for this session.`,
        });
        return;
      }

      const parsed = ExportRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_EXPORT_REQUEST',
          error: parsed.error.issues[0]?.message ?? 'Invalid export download configuration.',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      let acquired = false;
      try {
        exportConcurrencyGuard.acquire(sessionId);
        acquired = true;

        const isCurrentRun = session.activeRunId === run.runId;
        const shortlistedSet = new Set(isCurrentRun ? session.shortlistedIds : []);
        const reviewDecisions = isCurrentRun ? session.reviewDecisions ?? {} : {};
        const runAnalysis = analysisStore.getAnalysisForRun(sessionId, run.runId);

        const artifact = generateExportArtifact({
          run,
          analysis: runAnalysis,
          shortlistedIds: shortlistedSet,
          reviewDecisions,
          request: parsed.data,
        });

        res.setHeader('Content-Type', artifact.contentType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${artifact.filename}"`
        );
        res.setHeader('Content-Length', String(artifact.byteLength));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Export-Id', artifact.exportId);
        res.setHeader('X-Export-Rows', String(artifact.exportedRowCount));
        res.setHeader('X-Export-Duration-Ms', String(artifact.durationMs));
        res.status(200).send(artifact.buffer);
      } catch (err) {
        next(err);
      } finally {
        if (acquired) {
          exportConcurrencyGuard.release(sessionId);
        }
      }
    }
  );

  // =========================================================================
  // Phase 09 — Independent AI Benchmarking & Evaluation Endpoints
  // =========================================================================

  app.get('/api/evaluation/status', (_req: Request, res: Response) => {
    res.json({
      status: evaluationService.getStatus(),
      model: aiModelRegistry.getModelInfo(),
    });
  });

  app.get('/api/evaluation/results', (_req: Request, res: Response) => {
    const report = evaluationService.getLatestReport();
    if (!report) {
      res.status(404).json({
        code: 'EVALUATION_RESULTS_UNAVAILABLE',
        error: 'No benchmark evaluation results have been generated yet. Run the held-out benchmark first.',
      });
      return;
    }
    res.json({
      report,
      status: evaluationService.getStatus(),
    });
  });

  app.post(
    '/api/evaluation/run',
    verifySameOriginMutation,
    rateLimiters.evaluation.middleware,
    requireJsonContentType,
    smallJsonParser,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawPartition =
          req.body && typeof req.body === 'object'
            ? (req.body as { partition?: unknown }).partition
            : 'heldout';
        if (
          rawPartition !== undefined &&
          rawPartition !== 'heldout' &&
          rawPartition !== 'development'
        ) {
          res.status(400).json({
            code: 'INVALID_EVALUATION_PARTITION',
            error: 'Partition must be "heldout" or "development".',
          });
          return;
        }
        const partition = rawPartition === 'development' ? 'development' : 'heldout';
        const { report, reusedInFlight } = await evaluationService.runEvaluation(partition);
        res.json({
          report,
          reusedInFlight,
          status: evaluationService.getStatus(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/evaluation/reports/:artifactName', (req: Request, res: Response) => {
    const artifactName = req.params.artifactName?.trim() ?? '';
    const file = evaluationService.readArtifact(artifactName);
    if (!file) {
      res.status(404).json({
        code: 'EVALUATION_ARTIFACT_NOT_FOUND',
        error: 'Requested evaluation artifact is not allowlisted or has not been generated yet.',
      });
      return;
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('Content-Length', String(file.content.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(file.content);
  });

  // Typed API error handling for body parser limits, malformed JSON, and provider/AI/export errors
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    if (err instanceof ExportServiceError) {
      res.status(err.statusCode).json({
        code: err.code,
        error: err.message,
        details: err.details,
      });
      return;
    }
    if (err instanceof AiEngineError) {
      res.status(err.statusCode).json({
        code: err.code,
        error: err.message,
        details: err.details,
      });
      return;
    }
    if (err instanceof DiscoveryEngineError) {
      res.status(err.statusCode).json({
        code: err.code,
        error: err.message,
        details: err.details,
      });
      return;
    }
    if (err instanceof ProviderUnsupportedError) {
      res.status(err.statusCode).json({
        code: err.code,
        providerId: err.providerId,
        operation: err.operation,
        error: err.message,
      });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err) {
      const errType = (err as { type?: string }).type;
      if (errType === 'entity.too.large') {
        res.status(413).json({
          code: 'PAYLOAD_TOO_LARGE',
          error:
            'Request payload exceeds the maximum permitted upload size (5 MiB file limit).',
        });
        return;
      }
      if (errType === 'entity.parse.failed') {
        res.status(400).json({
          code: 'INVALID_JSON_BODY',
          error: 'Request body contains malformed JSON.',
        });
        return;
      }
    }
    res.status(500).json({
      code: 'INTERNAL_API_ERROR',
      error: 'An unexpected server error occurred while processing your request.',
    });
  });

  // Never allow SPA fallback to mask nonexistent /api/* endpoints
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ code: 'API_NOT_FOUND', error: 'API endpoint not found.' });
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: getDevAllowedHosts(),
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
      })
    );
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(
      `EDXSO unified server listening on http://${HOST}:${PORT} (env=${
        isProduction ? 'production' : 'development'
      }, mode=${getOperatingMode()})`
    );
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down EDXSO server gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('Forced exit after graceful shutdown timeout.');
      process.exit(1);
    }, 10_000);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }
    server.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start EDXSO server:', err);
  process.exit(1);
});
