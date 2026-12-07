import { performance } from 'node:perf_hooks';
import type { EvaluationRecord, EvaluationScenario } from '../../shared/evaluationSchemas.ts';
import { cosineSimilarity, type EmbeddingProvider } from '../ai/types.ts';
import type { ModelCandidatePrediction } from './types.ts';

const GENERIC_UNINFORMATIVE_VALUES = new Set([
  'n/a',
  'na',
  'none',
  'unknown',
  'unavailable',
  '-',
  '--',
  'member',
  'professional',
  'user',
  'linkedin member',
  'self',
  'self-employed',
  'independent',
]);

function cleanField(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (normalized.length < 2) return null;
  if (GENERIC_UNINFORMATIVE_VALUES.has(normalized.toLowerCase())) return null;
  return normalized;
}

function buildOccupationalAndCommentText(record: EvaluationRecord): {
  hasContext: boolean;
  occupationalText: string;
  commentText: string;
} {
  const role = cleanField(record.currentRole);
  const org = cleanField(record.organisation);
  const headline = cleanField(record.headlineOrSummary);
  const evidence = cleanField(record.professionalEvidence);
  const comment = cleanField(record.commentText);

  const fragments = [role, org, headline, evidence].filter((v): v is string => v !== null);
  const charCount = fragments.reduce((sum, f) => sum + f.length, 0);
  const hasCoreDescriptor = Boolean(role || headline || evidence);
  const hasContext = hasCoreDescriptor && charCount >= 12;

  const parts: string[] = [];
  if (role && org) parts.push(`Role: ${role} at ${org}.`);
  else if (role) parts.push(`Role: ${role}.`);
  else if (org) parts.push(`Organisation: ${org}.`);
  if (headline) parts.push(`Professional summary: ${headline}`);
  if (evidence) parts.push(`Background evidence: ${evidence}`);

  return {
    hasContext,
    occupationalText: parts.join(' ').trim(),
    commentText: comment ?? '',
  };
}

/**
 * M2 — Pure Transformer Semantic Embedding Baseline
 *
 * Uses the exact same frozen Transformer embedding model (Xenova/all-MiniLM-L6-v2, q8)
 * as M3, computing direct cosine similarity between the candidate's occupational/comment
 * embedding and the scenario's search phrase + neutral target description — WITHOUT
 * EDXSO's contrastive negative-prototype margins, 5-dimension weighting, category gating,
 * or evidence-confidence tie-breaking.
 *
 * Enforces the identical missing-context abstention gate for fair comparison.
 * Caches embeddings ONLY for public synthetic benchmark texts passed via `benchmarkEmbeddingCache`.
 */
export async function evaluatePureEmbeddingBaselineForScenario(params: {
  scenario: EvaluationScenario;
  records: readonly EvaluationRecord[];
  provider: EmbeddingProvider;
  benchmarkEmbeddingCache: Map<string, Float32Array>;
}): Promise<{ predictions: ModelCandidatePrediction[]; runtimeMs: number }> {
  const { scenario, records, provider, benchmarkEmbeddingCache } = params;
  const start = performance.now();

  async function embedCached(text: string): Promise<Float32Array> {
    const key = `${provider.modelId}::${text}`;
    const cached = benchmarkEmbeddingCache.get(key);
    if (cached) return cached;
    const vec = await provider.embedText(text);
    benchmarkEmbeddingCache.set(key, vec);
    return vec;
  }

  const targetQueryText = `${scenario.searchPhrase}. ${scenario.targetDescription}`;
  const queryVector = await embedCached(targetQueryText);

  const rawItems: Array<{
    record: EvaluationRecord;
    abstained: boolean;
    score: number | null;
    runtimeMs: number;
  }> = [];

  for (const record of records) {
    const recStart = performance.now();
    const ctx = buildOccupationalAndCommentText(record);
    if (!ctx.hasContext) {
      rawItems.push({
        record,
        abstained: true,
        score: null,
        runtimeMs: Math.max(0, performance.now() - recStart),
      });
      continue;
    }

    const occVec = await embedCached(ctx.occupationalText);
    const occSim = cosineSimilarity(occVec, queryVector);

    let combinedSim = occSim;
    if (ctx.commentText.length > 0) {
      const comVec = await embedCached(ctx.commentText);
      const comSim = cosineSimilarity(comVec, queryVector);
      combinedSim = occSim * 0.85 + comSim * 0.15;
    }

    // Monotonic linear map from cosine similarity [0.05, 0.70] -> [0, 100]
    const clamped = Math.max(0, Math.min(1, (combinedSim - 0.05) / 0.65));
    const score = Number((clamped * 100).toFixed(4));

    rawItems.push({
      record,
      abstained: false,
      score,
      runtimeMs: Math.max(0, performance.now() - recStart),
    });
  }

  const sorted = [...rawItems].sort((a, b) => {
    if (!a.abstained && b.abstained) return -1;
    if (a.abstained && !b.abstained) return 1;
    if (!a.abstained && !b.abstained) {
      const diff = (b.score as number) - (a.score as number);
      if (Math.abs(diff) > 1e-9) return diff;
    }
    return a.record.recordId.localeCompare(b.record.recordId);
  });

  const predictions: ModelCandidatePrediction[] = [];
  let nextRank = 1;
  sorted.forEach((entry, idx) => {
    const rank = !entry.abstained && entry.score !== null ? nextRank++ : null;
    const band =
      entry.abstained || entry.score === null
        ? 'insufficient_evidence'
        : entry.score >= 70
        ? 'high'
        : entry.score >= 45
        ? 'moderate'
        : 'low';

    predictions.push({
      modelKey: 'M2',
      scenarioId: scenario.scenarioId,
      recordId: entry.record.recordId,
      score: entry.score,
      abstained: entry.abstained,
      failed: false,
      rank,
      fullPopulationPosition: idx + 1,
      predictedCategory: null,
      predictedSecondaryCategories: [],
      predictedBand: band,
      evidenceConfidenceIndex: null,
      evidenceConfidenceBand: null,
      manualReviewRecommended: entry.abstained,
      runtimeMs: Number(entry.runtimeMs.toFixed(3)),
    });
  });

  return {
    predictions,
    runtimeMs: Number(Math.max(0, performance.now() - start).toFixed(2)),
  };
}
