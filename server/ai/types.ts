import type {
  ModelReadinessState,
  ModelRuntimeInfo,
  ModelSmokeTestReport,
} from '../../shared/aiSchemas.ts';

export class AiEngineError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: string[];

  constructor(code: string, message: string, statusCode: number = 500, details?: string[]) {
    super(message);
    this.name = 'AiEngineError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface EmbedBatchOptions {
  batchSize?: number;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly modelRevision: string;
  readonly algorithm: string;
  readonly runtime: string;
  readonly dtype: string;
  readonly embeddingDimension: number;
  readonly license: string;
  readonly isFallback: boolean;

  getReadiness(): ModelReadinessState;
  getRuntimeInfo(): ModelRuntimeInfo;
  initialize(): Promise<void>;
  embedText(text: string): Promise<Float32Array>;
  embedTexts(texts: string[], options?: EmbedBatchOptions): Promise<Float32Array[]>;
  runSmokeTest(): Promise<ModelSmokeTestReport>;
}

export const AI_ENGINE_LIMITS = {
  maxInputChars: 4000,
  chunkTargetChars: 750,
  chunkOverlapChars: 120,
  maxChunksPerText: 6,
  defaultBatchSize: 16,
  maxProfilesPerAnalysis: 500,
  initTimeoutMs: 60_000,
  maxBytesPerAnalysis: 3 * 1024 * 1024, // 3 MiB
  maxSessionCombinedBytes: 16 * 1024 * 1024, // 16 MiB shared with datasets + runs
  maxGlobalCombinedBytes: 64 * 1024 * 1024, // 64 MiB shared with datasets + runs
  analysisTtlMs: 30 * 60 * 1000, // 30 minutes sliding TTL
} as const;

// ============================================================================
// Pure Vector & Text Chunking Utilities
// ============================================================================

export function l2Norm(vec: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    sum += v * v;
  }
  return Math.sqrt(sum);
}

export function normalizeVector(vec: ArrayLike<number>): Float32Array {
  const out = new Float32Array(vec.length);
  const norm = l2Norm(vec);
  if (!Number.isFinite(norm) || norm <= 1e-12) {
    return out;
  }
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function dotProduct(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) {
    throw new AiEngineError(
      'EMBEDDING_DIMENSION_MISMATCH',
      `Vector dimension mismatch (${a.length} vs ${b.length}).`,
      500
    );
  }
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const na = l2Norm(a);
  const nb = l2Norm(b);
  if (na <= 1e-12 || nb <= 1e-12) {
    return 0;
  }
  const raw = dotProduct(a, b) / (na * nb);
  return Math.max(-1, Math.min(1, raw));
}

export function meanPoolVectors(vectors: readonly Float32Array[]): Float32Array {
  if (vectors.length === 0) {
    throw new AiEngineError(
      'EMPTY_VECTOR_POOL',
      'Cannot mean-pool an empty list of vectors.',
      500
    );
  }
  const dim = vectors[0].length;
  const accum = new Float32Array(dim);
  for (const vec of vectors) {
    if (vec.length !== dim) {
      throw new AiEngineError(
        'EMBEDDING_DIMENSION_MISMATCH',
        `Cannot pool vectors with mismatched dimensions (${vec.length} vs ${dim}).`,
        500
      );
    }
    for (let i = 0; i < dim; i++) {
      accum[i] += vec[i];
    }
  }
  for (let i = 0; i < dim; i++) {
    accum[i] /= vectors.length;
  }
  return normalizeVector(accum);
}

export function assertValidNormalizedVector(
  vec: Float32Array,
  expectedDim: number
): void {
  if (vec.length !== expectedDim) {
    throw new AiEngineError(
      'INVALID_EMBEDDING_DIMENSION',
      `Expected embedding dimension ${expectedDim}, received ${vec.length}.`,
      500
    );
  }
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) {
      throw new AiEngineError(
        'NON_FINITE_EMBEDDING',
        `Embedding contains non-finite value at index ${i}.`,
        500
      );
    }
  }
  const norm = l2Norm(vec);
  if (norm > 1e-6 && Math.abs(norm - 1) > 0.02) {
    throw new AiEngineError(
      'UNNORMALIZED_EMBEDDING',
      `Expected unit-length normalized embedding, received L2 norm ${norm.toFixed(4)}.`,
      500
    );
  }
}

/**
 * Splits long professional text into overlapping word-boundary chunks so
 * sentence-transformer token windows (~256 tokens for all-MiniLM-L6-v2)
 * do not silently discard later institutional or biographical evidence.
 */
export function chunkTextForEmbedding(
  rawText: string,
  targetChars: number = AI_ENGINE_LIMITS.chunkTargetChars,
  overlapChars: number = AI_ENGINE_LIMITS.chunkOverlapChars,
  maxChunks: number = AI_ENGINE_LIMITS.maxChunksPerText
): string[] {
  const cleaned = rawText.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const bounded =
    cleaned.length > AI_ENGINE_LIMITS.maxInputChars
      ? cleaned.slice(0, AI_ENGINE_LIMITS.maxInputChars)
      : cleaned;

  if (bounded.length <= targetChars) {
    return [bounded];
  }

  const chunks: string[] = [];
  let start = 0;
  while (start < bounded.length && chunks.length < maxChunks) {
    let end = Math.min(start + targetChars, bounded.length);
    if (end < bounded.length) {
      const lastSpace = bounded.lastIndexOf(' ', end);
      if (lastSpace > start + Math.floor(targetChars * 0.6)) {
        end = lastSpace;
      }
    }
    const piece = bounded.slice(start, end).trim();
    if (piece) {
      chunks.push(piece);
    }
    if (end >= bounded.length) break;
    start = Math.max(end - overlapChars, start + 1);
  }
  return chunks;
}
