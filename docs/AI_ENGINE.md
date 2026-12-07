# EDXSO — Semantic AI Engine (`Phase 06`)

## 1. Architecture Overview

The Phase 06 Semantic AI Engine completes Stages `04` (AI Analysis), `05` (Ranking), and `06` (Results) strictly on the unified Node.js/Express server (`server/ai/`). No ML runtime or model weights are ever bundled into the browser client (`dist/`).

### Core Server Modules (`server/ai/`)

| Module | Responsibility |
| --- | --- |
| `types.ts` | `EmbeddingProvider` contract, `AiEngineError`, L2 normalization, cosine similarity, mean pooling, chunking, and finite/dimension guards. |
| `transformerEmbeddingProvider.ts` | Local `@huggingface/transformers` ONNX CPU provider running `Xenova/all-MiniLM-L6-v2` (pinned revision `751bff37182d3f1213fa05d7196b954e230abad9`, `dtype: 'q8'`, 384-dim mean pooling + L2 normalization). |
| `modelRegistry.ts` | Shared singleton registry holding model weights, runtime diagnostics, and cached technical smoke tests. |
| `contextBuilder.ts` | PII-free professional context builder separating occupational signals (`currentRole`, `organisation`, `headlineOrSummary`, `professionalEvidence`) from commenter-only `engagementText`. |
| `prototypes.ts` | Versioned (`taxonomy-v1.0.0`) natural-language category prototypes (10 positive + 5 negative occupational classes + 2 uncertain/conflict states) and dedicated contrastive anchors for Dimensions 1–3. Only non-personal prototype vectors are cached globally. |
| `semanticClassifier.ts` | Contrastive multi-prototype classifier (`60%` top-2 + `40%` centroid cosine similarity) producing primary category, multi-label secondary categories, competing non-target diagnostics, and ambiguity flags. |
| `relevanceScoring.ts` | Deterministic 5-dimension aggregation (`35% / 25% / 20% / 15% / 5%`) over contrastive similarity margins with conservative missing-evidence handling and `supportedScoreRange` bounds. |
| `evidenceConfidence.ts` | Separate `0–100` heuristic evidence-confidence index (`high` / `moderate` / `limited`) and manual-review routing rules. |
| `explanationBuilder.ts` | Verbatim source-grounded `EvidenceReference` extraction and concise ranking explanations separating explicit source facts from semantic inferences. |
| `analysisStore.ts` | Session-isolated, memory-bounded store sharing the 16 MiB per-session and 64 MiB global ceilings with `BoundedDatasetStore` and `BoundedRunStore`. |
| `rankingService.ts` | Orchestrates Stages 04–06, isolates per-profile errors, preserves unranked records, updates Stages 04–06 without mutating Phase 05 extraction data, and enforces deterministic tie-breaking. |
| `resultsIntelligence.ts` | Phase 07 server-side full-population filtering, rank-preserving sorting, unfiltered population faceting, live `EvidenceReference` traceability verification, and per-post AI count summaries without re-running model inference. |

> See `docs/PHASE06_AI_VERIFICATION.md` for audited runtime metrics on `K12 B2B Sales` and `docs/RESULTS_INTELLIGENCE.md` for Phase 07 query, comparison, and traceability APIs.

## 2. Privacy & PII Isolation

- **Local-only inference:** Profile text is never transmitted to external third-party LLM APIs.
- **PII exclusion from embeddings:** `buildProfessionalContext` strictly strips personal names, LinkedIn profile URLs, internal/source IDs, and standalone location strings before computing occupational embeddings.
- **No cross-session personal caching:** Only static non-personal taxonomy prototype vectors are cached across sessions; all profile analyses live in session-owned `BoundedAnalysisStore` entries with 30-minute TTL and automatic cleanup on session expiry, reset, or dataset replacement.
- **Client bundle boundary:** `@huggingface/transformers` and `onnxruntime-node` are server-only dependencies and are verified absent from `dist/assets/`.

## 3. Phase 09 Independent Benchmark Verification

- Production configuration was frozen (`configFingerprintSha256: b1310092a6448320...`) prior to held-out evaluation and was not tuned on held-out outcomes.
- On the `130`-record, `8`-scenario synthetic held-out corpus (`humanValidated: false`, leakage check `PASS`), the frozen production engine (`M3`) achieved `P@5 = 1.0000`, `P@10 = 0.7625`, `R@10 = 0.9750`, `NDCG@10 = 0.9583`, `MAP = 0.9845`, `MRR = 1.0000`, `0.0%` Top-5 hard-negative leakage, `100.0%` Top-10 paraphrase capture, `8/8` abstention accuracy, `611/611` resolved verbatim source references, and `0` score reconciliation errors.
- Fine-grained 17-class single-label primary accuracy is `64.89%` (`68.46%` any-supported, macro-F1 `0.6012`), with `conflicting_professional_evidence` flagged via `conflictWarnings` / `manualReviewRecommended` (`4/4`) rather than replacing `primaryCategory` (`0/4` primary recall). See `docs/EVALUATION_METHODOLOGY.md`, `docs/EVALUATION_RESULTS.md`, and `docs/KNOWN_LIMITATIONS.md` for complete scientific disclosures.
