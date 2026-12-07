# EDXSO — Model Runtime & Capability Verification (`Phase 06`)

## 1. Verified Runtime & Pinned Model

- **Library:** `@huggingface/transformers` (`^4.3.2`, audited via `bun audit`: 0 vulnerabilities)
- **Model ID:** `Xenova/all-MiniLM-L6-v2`
- **Pinned Revision SHA:** `751bff37182d3f1213fa05d7196b954e230abad9`
- **License:** Apache-2.0
- **Inference Backend:** Local ONNX Runtime CPU (`dtype: 'q8'`), mean pooling + L2 normalization (`384` dimensions)
- **Host Environment Observed:** Node `v22.23.5`, `linux x64`, 2 vCPUs, 4096 MB RAM

## 2. Determinism Engineering Note

During the Section 6 smoke test, embedding texts together in a padded INT8 (`q8`) batch introduced up to `0.0172` cosine drift compared to single-text embedding due to quantized padding effects. `TransformerEmbeddingProvider` therefore embeds each normalized text/chunk individually inside bounded batches (`batchSize = 16`), achieving:
- **Exact bit-for-bit repeatability (`repeatabilityMaxAbsDiff = 0`)**
- **100% batch-order invariance** across single, cached, and forced re-analysis runs

## 3. Measured Performance & Smoke Test Metrics

Observed on this container (`tests/phase06.test.ts`):
- **Cold model initialization:** `~1077–1570 ms`
- **Process RSS overhead:** `~93 MB` (`112.4 MB` baseline → `205.2 MB` loaded)
- **4-text smoke inference:** `~31–46 ms`
- **Smoke pairwise cosine similarities:**
  - `A vs B` (School advisor vs Former headteacher): `0.4854`–`0.5107`
  - `A vs C` (School advisor vs Maritime engineer): `0.1925`–`0.1959`
  - `A vs D` (School advisor vs Entertainment developer): `0.0924`–`0.1095`
- **Full 34-profile E2E inference (`K12 B2B Sales`):** `~602–692 ms` (`~1.1–1.2 s` including prototype embedding warm-up)

> **Disclaimer:** The smoke test verifies runtime availability, vector finiteness, determinism, and basic semantic separation only. Independent IR accuracy benchmarks (`Precision@K`, `Recall@K`, `NDCG@K`, `MAP`) are scheduled for Phase 09.

## 4. Controlled Degradation & Offline Cache

- If model loading or inference fails (`MODEL_UNAVAILABLE`, HTTP `503`), `POST /api/discovery/run` preserves Phase 05 extraction results cleanly, marks Stage 04 (`ai_analysis`) unavailable with retry eligibility, and serves unranked extracted profiles in People Explorer.
- Per-profile inference errors are isolated so remaining profiles still receive rankings (`status: 'partial'`).
- Downloaded ONNX artifacts are cached locally by `@huggingface/transformers` for subsequent warm restarts.
