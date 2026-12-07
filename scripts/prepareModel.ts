import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  AI_EMBEDDING_DIMENSION,
  AI_PRIMARY_MODEL_DTYPE,
  AI_PRIMARY_MODEL_ID,
  AI_PRIMARY_MODEL_REVISION,
} from '../shared/aiSchemas.ts';
import { TransformerEmbeddingProvider } from '../server/ai/transformerEmbeddingProvider.ts';

/**
 * Reproducible pinned model preparation & verification script (Phase 10).
 *
 * Downloads the pinned Xenova/all-MiniLM-L6-v2 (q8) artifacts into the configured
 * local cache directory (EDXSO_MODEL_CACHE_DIR or ./.cache/huggingface), runs the
 * 384-dimensional ONNX CPU smoke test, and validates repeatability before release.
 *
 * Never sends professional or user data to any remote repository.
 */
async function main() {
  const defaultCacheDir = path.resolve(process.cwd(), '.cache', 'huggingface');
  const cacheDir =
    process.env.EDXSO_MODEL_CACHE_DIR?.trim() ||
    process.env.HF_HOME?.trim() ||
    defaultCacheDir;

  fs.mkdirSync(cacheDir, { recursive: true });
  process.env.EDXSO_MODEL_CACHE_DIR = cacheDir;

  console.log('[EDXSO prepare:model] Preparing pinned semantic embedding model...');
  console.log(`  Model ID:      ${AI_PRIMARY_MODEL_ID}`);
  console.log(`  Revision:      ${AI_PRIMARY_MODEL_REVISION}`);
  console.log(`  Quantisation:  ${AI_PRIMARY_MODEL_DTYPE}`);
  console.log(`  Expected Dim:  ${AI_EMBEDDING_DIMENSION}`);
  console.log(`  Licence:       Apache-2.0 (sentence-transformers/all-MiniLM-L6-v2)`);
  console.log(`  Cache Dir:     ${cacheDir}`);

  const rssBeforeMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
  const t0 = performance.now();

  const provider = new TransformerEmbeddingProvider();
  await provider.initialize();
  const smoke = await provider.runSmokeTest();

  const totalMs = Number((performance.now() - t0).toFixed(1));
  const rssAfterMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));

  console.log('[EDXSO prepare:model] Verification complete:');
  console.log(`  Smoke Test:    ${smoke.passed ? 'PASS' : 'FAIL'}`);
  console.log(`  Init Latency:  ${smoke.initializationDurationMs} ms`);
  console.log(`  Infer Latency: ${smoke.inferenceDurationMs} ms`);
  console.log(`  Total Time:    ${totalMs} ms`);
  console.log(`  Repeatability: maxAbsDiff=${smoke.repeatabilityMaxAbsDiff}`);
  console.log(`  Process RSS:   ${rssBeforeMb} MB -> ${rssAfterMb} MB`);

  if (!smoke.passed) {
    console.error('[EDXSO prepare:model] FAILED: Model smoke test did not pass.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[EDXSO prepare:model] Fatal error:', err);
  process.exit(1);
});
