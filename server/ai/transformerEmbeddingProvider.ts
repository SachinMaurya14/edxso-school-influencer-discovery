import { performance } from 'node:perf_hooks';
import {
  AI_EMBEDDING_ALGORITHM,
  AI_EMBEDDING_DIMENSION,
  AI_PRIMARY_MODEL_DTYPE,
  AI_PRIMARY_MODEL_ID,
  AI_PRIMARY_MODEL_REVISION,
  PROTOTYPE_LIBRARY_VERSION,
  RANKING_CONFIG_VERSION,
  type ModelReadinessState,
  type ModelRuntimeInfo,
  type ModelSmokeTestReport,
} from '../../shared/aiSchemas.ts';
import {
  AI_ENGINE_LIMITS,
  AiEngineError,
  assertValidNormalizedVector,
  chunkTextForEmbedding,
  cosineSimilarity,
  l2Norm,
  meanPoolVectors,
  normalizeVector,
  type EmbedBatchOptions,
  type EmbeddingProvider,
} from './types.ts';

type FeatureExtractionPipeline = (
  input: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean }
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

const SMOKE_TEST_EXAMPLES = [
  {
    id: 'A',
    label: 'Multi-school academic advisor',
    text: 'An academic advisor supporting curriculum improvement across several independent schools.',
  },
  {
    id: 'B',
    label: 'Former headteacher advising school leadership',
    text: 'A former headteacher who now advises school leadership teams.',
  },
  {
    id: 'C',
    label: 'Unrelated maritime logistics manager',
    text: 'A maritime logistics operations manager.',
  },
  {
    id: 'D',
    label: 'Unrelated consumer entertainment developer',
    text: 'A software developer building consumer entertainment applications.',
  },
  {
    id: 'E',
    label: 'Missing / empty professional context',
    text: '',
  },
] as const;

export interface TransformerProviderOptions {
  modelId?: string;
  modelRevision?: string;
  dtype?: string;
  initTimeoutMs?: number;
}

/**
 * Genuine server-side Transformer sentence-embedding provider using
 * @huggingface/transformers (ONNX Runtime CPU quantized inference).
 *
 * Key properties:
 * - Lazy single-promise initialization (never loads per-user or per-profile copies).
 * - Embeds each normalized text/chunk individually inside bounded batches so INT8
 *   dynamic quantization produces bit-for-bit deterministic, batch-order-invariant vectors.
 * - Long inputs are split into overlapping word-boundary chunks and mean-pooled + L2-normalized.
 * - Local inference only after weights are cached; professional data is never uploaded.
 */
export class TransformerEmbeddingProvider implements EmbeddingProvider {
  readonly modelId: string;
  readonly modelRevision: string;
  readonly algorithm = AI_EMBEDDING_ALGORITHM;
  readonly runtime = '@huggingface/transformers (ONNX Runtime CPU)';
  readonly dtype: string;
  readonly embeddingDimension = AI_EMBEDDING_DIMENSION;
  readonly license = 'Apache-2.0 (sentence-transformers/all-MiniLM-L6-v2)';
  readonly isFallback = false;

  private readonly initTimeoutMs: number;
  private readiness: ModelReadinessState = 'uninitialized';
  private extractor: FeatureExtractionPipeline | null = null;
  private initPromise: Promise<void> | null = null;
  private initializedAt: string | null = null;
  private initializationDurationMs: number | null = null;
  private memoryRssMb: number | null = null;
  private lastError: string | null = null;
  private cachedSmokeTest: ModelSmokeTestReport | null = null;

  constructor(options: TransformerProviderOptions = {}) {
    this.modelId = options.modelId ?? AI_PRIMARY_MODEL_ID;
    this.modelRevision = options.modelRevision ?? AI_PRIMARY_MODEL_REVISION;
    this.dtype = options.dtype ?? AI_PRIMARY_MODEL_DTYPE;
    this.initTimeoutMs = options.initTimeoutMs ?? AI_ENGINE_LIMITS.initTimeoutMs;
  }

  getReadiness(): ModelReadinessState {
    return this.readiness;
  }

  getRuntimeInfo(): ModelRuntimeInfo {
    return {
      modelId: this.modelId,
      modelRevision: this.modelRevision,
      algorithm: this.algorithm,
      runtime: this.runtime,
      dtype: this.dtype,
      embeddingDimension: this.embeddingDimension,
      license: this.license,
      isFallback: this.isFallback,
      readiness: this.readiness,
      initializedAt: this.initializedAt,
      initializationDurationMs: this.initializationDurationMs,
      memoryRssMb:
        this.memoryRssMb ??
        Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      lastError: this.lastError,
      prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
      rankingConfigVersion: RANKING_CONFIG_VERSION,
      localOnlyInferenceDisclosure:
        'Weights download once into the local server cache; all profile inference executes strictly locally on CPU without sending professional records to external AI APIs.',
    };
  }

  getCachedSmokeTest(): ModelSmokeTestReport | null {
    return this.cachedSmokeTest;
  }

  async initialize(): Promise<void> {
    if (this.extractor && this.readiness === 'ready') {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.readiness = 'initializing';
    this.lastError = null;
    const t0 = performance.now();

    const loadTask = (async () => {
      const transformers = await import('@huggingface/transformers');
      const rawCacheDir =
        process.env.EDXSO_MODEL_CACHE_DIR?.trim() || process.env.HF_HOME?.trim() || '';
      if (rawCacheDir && transformers.env) {
        const pathMod = await import('node:path');
        const resolvedCacheDir = pathMod.resolve(rawCacheDir);
        transformers.env.cacheDir = resolvedCacheDir;
        transformers.env.localModelPath = resolvedCacheDir;
      }
      const localOnly =
        process.env.EDXSO_MODEL_LOCAL_ONLY?.trim().toLowerCase() === 'true' ||
        process.env.EDXSO_MODEL_LOCAL_ONLY?.trim() === '1';

      const pipelineFn = transformers.pipeline as unknown as (
        task: string,
        model: string,
        opts: Record<string, unknown>
      ) => Promise<FeatureExtractionPipeline>;

      const loaded = await pipelineFn('feature-extraction', this.modelId, {
        dtype: this.dtype,
        revision: this.modelRevision,
        ...(localOnly ? { local_files_only: true } : {}),
      });

      this.extractor = loaded;
      this.initializationDurationMs = Number((performance.now() - t0).toFixed(1));
      this.initializedAt = new Date().toISOString();
      this.memoryRssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
      this.readiness = 'ready';
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => {
        reject(
          new AiEngineError(
            'MODEL_INIT_TIMEOUT',
            `Semantic embedding model "${this.modelId}" exceeded initialization timeout (${this.initTimeoutMs} ms).`,
            503
          )
        );
      }, this.initTimeoutMs);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    });

    this.initPromise = Promise.race([loadTask, timeoutPromise]).catch((err) => {
      this.extractor = null;
      this.readiness = 'unavailable';
      this.lastError =
        err instanceof Error ? err.message : 'Unable to initialize embedding model.';
      this.initPromise = null;
      if (err instanceof AiEngineError) {
        throw err;
      }
      throw new AiEngineError(
        'MODEL_UNAVAILABLE',
        `Semantic embedding model "${this.modelId}" could not be initialized: ${this.lastError}`,
        503
      );
    });

    return this.initPromise;
  }

  private async embedSingleChunk(chunk: string): Promise<Float32Array> {
    if (!this.extractor) {
      await this.initialize();
    }
    if (!this.extractor) {
      throw new AiEngineError(
        'MODEL_UNAVAILABLE',
        'Semantic embedding model is not initialized.',
        503
      );
    }

    const output = await this.extractor(chunk, {
      pooling: 'mean',
      normalize: true,
    });

    const raw =
      output.data instanceof Float32Array
        ? output.data
        : Float32Array.from(output.data);

    const normalized = normalizeVector(raw);
    assertValidNormalizedVector(normalized, this.embeddingDimension);
    return normalized;
  }

  async embedText(text: string): Promise<Float32Array> {
    const chunks = chunkTextForEmbedding(text);
    if (chunks.length === 0) {
      return new Float32Array(this.embeddingDimension);
    }
    await this.initialize();

    if (chunks.length === 1) {
      return this.embedSingleChunk(chunks[0]);
    }

    const chunkVectors: Float32Array[] = [];
    for (const chunk of chunks) {
      chunkVectors.push(await this.embedSingleChunk(chunk));
    }
    const pooled = meanPoolVectors(chunkVectors);
    assertValidNormalizedVector(pooled, this.embeddingDimension);
    return pooled;
  }

  async embedTexts(
    texts: string[],
    options: EmbedBatchOptions = {}
  ): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    await this.initialize();

    const batchSize = Math.max(
      1,
      Math.min(options.batchSize ?? AI_ENGINE_LIMITS.defaultBatchSize, 64)
    );
    const results: Float32Array[] = new Array(texts.length);

    for (let start = 0; start < texts.length; start += batchSize) {
      const end = Math.min(start + batchSize, texts.length);
      for (let i = start; i < end; i++) {
        results[i] = await this.embedText(texts[i]);
      }
      // Yield back to the Node event loop between bounded batches so HTTP requests stay responsive
      if (end < texts.length) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    this.memoryRssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
    return results;
  }

  async runSmokeTest(): Promise<ModelSmokeTestReport> {
    const initStart = performance.now();
    await this.initialize();
    const initDurationMs =
      this.initializationDurationMs ?? Number((performance.now() - initStart).toFixed(1));

    const inferStart = performance.now();
    const vectors = new Map<string, Float32Array>();
    const exampleResults: ModelSmokeTestReport['examples'] = [];

    for (const ex of SMOKE_TEST_EXAMPLES) {
      if (!ex.text.trim()) {
        exampleResults.push({
          id: ex.id,
          label: ex.label,
          text: ex.text,
          embedded: false,
          dimension: 0,
          allFinite: true,
          l2Norm: null,
          note: 'Empty professional context abstained from semantic embedding to prevent misleading zero-vector similarity.',
        });
        continue;
      }

      const vec = await this.embedText(ex.text);
      const norm = Number(l2Norm(vec).toFixed(6));
      const allFinite = Array.from(vec).every(Number.isFinite);
      vectors.set(ex.id, vec);
      exampleResults.push({
        id: ex.id,
        label: ex.label,
        text: ex.text,
        embedded: true,
        dimension: vec.length,
        allFinite,
        l2Norm: norm,
        note: `Valid ${vec.length}-dim unit-normalized embedding (L2 norm ${norm}).`,
      });
    }

    // Repeatability check on Example A
    const vecA1 = vectors.get('A')!;
    const vecA2 = await this.embedText(SMOKE_TEST_EXAMPLES[0].text);
    let maxAbsDiff = 0;
    for (let i = 0; i < vecA1.length; i++) {
      const diff = Math.abs(vecA1[i] - vecA2[i]);
      if (diff > maxAbsDiff) maxAbsDiff = diff;
    }

    const inferenceDurationMs = Number((performance.now() - inferStart).toFixed(1));

    const pairs: Array<{ pair: string; a: string; b: string; description: string }> = [
      {
        pair: 'A vs B',
        a: 'A',
        b: 'B',
        description: 'School academic advisor vs. former headteacher advising school leadership',
      },
      {
        pair: 'A vs C',
        a: 'A',
        b: 'C',
        description: 'School academic advisor vs. maritime logistics operations manager',
      },
      {
        pair: 'A vs D',
        a: 'A',
        b: 'D',
        description: 'School academic advisor vs. consumer entertainment software developer',
      },
      {
        pair: 'B vs C',
        a: 'B',
        b: 'C',
        description: 'Former headteacher advising school leadership vs. maritime logistics manager',
      },
      {
        pair: 'B vs D',
        a: 'B',
        b: 'D',
        description: 'Former headteacher advising school leadership vs. entertainment software developer',
      },
      {
        pair: 'C vs D',
        a: 'C',
        b: 'D',
        description: 'Maritime logistics manager vs. entertainment software developer',
      },
    ];

    const pairwiseSimilarities = pairs.map((p) => ({
      pair: p.pair,
      description: p.description,
      cosineSimilarity: Number(
        cosineSimilarity(vectors.get(p.a)!, vectors.get(p.b)!).toFixed(4)
      ),
    }));

    const simAB = pairwiseSimilarities[0].cosineSimilarity;
    const simAC = pairwiseSimilarities[1].cosineSimilarity;
    const simAD = pairwiseSimilarities[2].cosineSimilarity;

    const passed =
      exampleResults.filter((e) => e.embedded).every((e) => e.dimension === this.embeddingDimension && e.allFinite) &&
      maxAbsDiff < 1e-4 &&
      simAB > simAC &&
      simAB > simAD;

    const report: ModelSmokeTestReport = {
      executedAt: new Date().toISOString(),
      passed,
      modelId: this.modelId,
      modelRevision: this.modelRevision,
      embeddingDimension: this.embeddingDimension,
      initializationDurationMs: initDurationMs,
      inferenceDurationMs,
      repeatabilityMaxAbsDiff: Number(maxAbsDiff.toFixed(6)),
      examples: exampleResults,
      pairwiseSimilarities,
      disclaimer:
        'Functional model verification smoke test only. Confirms real local Transformer inference, dimension integrity, repeatability, and basic semantic separation; for held-out synthetic ranking and classification metrics see /app/evaluation (provisional synthetic benchmark, humanValidated: false).',
      error: null,
    };

    this.cachedSmokeTest = report;
    return report;
  }
}
