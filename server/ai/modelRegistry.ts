import type {
  ModelRuntimeInfo,
  ModelSmokeTestReport,
} from '../../shared/aiSchemas.ts';
import {
  RANKING_CONFIG_VERSION,
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
  PROTOTYPE_LIBRARY_VERSION,
} from '../../shared/aiSchemas.ts';
import { TransformerEmbeddingProvider } from './transformerEmbeddingProvider.ts';
import type { EmbeddingProvider } from './types.ts';

/**
 * Central server-side AI model registry holding a single shared embedding provider
 * instance across sessions (weights & non-personal prototypes are shared; personal
 * profile vectors are never cached globally).
 */
export class AiModelRegistry {
  private primaryProvider: EmbeddingProvider;
  private cachedSmokeTest: ModelSmokeTestReport | null = null;

  constructor(provider?: EmbeddingProvider) {
    this.primaryProvider = provider ?? new TransformerEmbeddingProvider();
  }

  getPrimaryProvider(): EmbeddingProvider {
    return this.primaryProvider;
  }

  getModelInfo(): ModelRuntimeInfo {
    return this.primaryProvider.getRuntimeInfo();
  }

  getAvailableModels(): {
    primary: ModelRuntimeInfo;
    scoringConfig: {
      version: string;
      prototypeLibraryVersion: string;
      weights: typeof RANKING_DIMENSION_WEIGHTS;
      thresholds: typeof RELEVANCE_BAND_THRESHOLDS;
    };
  } {
    return {
      primary: this.primaryProvider.getRuntimeInfo(),
      scoringConfig: {
        version: RANKING_CONFIG_VERSION,
        prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
        weights: RANKING_DIMENSION_WEIGHTS,
        thresholds: RELEVANCE_BAND_THRESHOLDS,
      },
    };
  }

  getCachedSmokeTest(): ModelSmokeTestReport | null {
    if (this.primaryProvider instanceof TransformerEmbeddingProvider) {
      return this.primaryProvider.getCachedSmokeTest() ?? this.cachedSmokeTest;
    }
    return this.cachedSmokeTest;
  }

  async runSmokeTest(forceRefresh: boolean = false): Promise<ModelSmokeTestReport> {
    if (!forceRefresh) {
      const cached = this.getCachedSmokeTest();
      if (cached) return cached;
    }
    const report = await this.primaryProvider.runSmokeTest();
    this.cachedSmokeTest = report;
    return report;
  }
}
