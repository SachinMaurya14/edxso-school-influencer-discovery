# EDXSO — Performance Benchmarks & Bundle Verification (Phase 09)

**Measurement Artifact:** `/reports/evaluation/performance-benchmarks.json` (`npm run benchmark:perf`)  
**Runtime Environment:** Node.js `v22.23.5`, `linux/x64`, CPU ONNX Runtime (`@huggingface/transformers`), `Xenova/all-MiniLM-L6-v2` (`dtype: "q8"`, `384`-dim)

---

## 1. Local Transformer Model Initialization & Embedding Throughput

| Operation | Measured Latency | Memory Impact | Notes |
| --- | ---: | --- | --- |
| **Cold Model Initialization** | `1,608.46 ms` | RSS `181.27 MB` -> `393.52 MB` (`+212.25 MB`) | One-time process singleton load + prototype bank embedding |
| **Warm Model Access** | `0.01 ms` | Negligible | Shared singleton in `AiModelRegistry` |
| **Single-Text Embedding** | `22.52 ms` | Stable | Single-sequence inference preventing INT8 padding drift |
| **10-Text Embedding Batch** | `128.40 ms` (`12.84 ms/text`) | Stable | Bounded loop (`batchSize = 16`) |

---

## 2. End-to-End `K12 B2B Sales` Production Pipeline Timing

Evaluated on the full Phase 04 labelled synthetic fixture (`21` posts, `101` comments, `54` profiles -> `5` selected posts, `41` comments, `34` resolved profiles, `39` relationships, `33` ranked + `1` unranked):

| Pipeline Stage | Measured Latency | Output Size / Count |
| --- | ---: | --- |
| **Stages 01–03: Discovery, Comment Extraction & Identity Resolution** | `59.12 ms` | `5` posts, `41` comments, `34` profiles, `39` relationships |
| **Stages 04–05: Semantic AI Analysis & Ranking (Warm Model)** | `1,176.29 ms` | `33` ranked + `1` abstained (`34.60 ms/profile`) |
| **Network Graph & Analytics Computation** | `9.74 ms` | Full bipartite graph + score/category/coverage/overlap metrics |
| **Traceable CSV + JSON Export Generation** | `13.65 ms` | Complete CSV `41,149 B`, Complete JSON `387,929 B` |
| **Total End-to-End Pipeline (Warm)** | **`1,258.80 ms`** | Full 6-stage run under `1.3 s` |

---

## 3. Scaled Synthetic Workload & Resource-Limit Benchmarks

Tested across `50`, `250`, and `1,000` resolved profiles to verify linear scaling and hard server guardrails:

| Workload Tier | Resolved Profiles | Discovery Time | AI Analysis Time | Per-Profile AI Time | Network + Analytics | Process RSS | Heap Used | Guardrail Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **Small** | `50` | `10.44 ms` | `1,074.93 ms` | `21.50 ms` | `2.96 ms` | `407.05 MB` | `62.53 MB` | Completed cleanly |
| **Medium** | `250` | `34.59 ms` | `5,223.49 ms` | `20.89 ms` | `14.29 ms` | `421.98 MB` | `70.01 MB` | Completed cleanly (`~5.2 s`) |
| **Larger (Over Limit)** | `1,000` | `114.20 ms` | Rejected safely | N/A | N/A | `430.60 MB` | `73.18 MB` | Clean HTTP **`413 ANALYSIS_PROFILE_LIMIT_EXCEEDED`** (`max = 500`) |

### Scaling Observations
- Per-profile CPU semantic inference scales linearly at **`~20.9–21.5 ms/profile`** between `50` and `250` profiles without heap runaway (`+7.48 MB` heap growth from `50` to `250` profiles).
- At `1,000` resolved profiles, discovery completes in `114.20 ms`, and the AI analysis endpoint rejects oversized runs deterministically with HTTP `413` (`max = 500` profiles per analysis) before allocating unbounded CPU time or memory.

---

## 4. Production Client Bundle Sizes & Isolation Verification

Measured from `npm run build` (`vite build`, `2.01s`, zero errors):

| Bundle Asset (`dist/assets/`) | Raw Size | Gzip Size | Loading Strategy |
| --- | ---: | ---: | --- |
| `index-*.js` (Core React/Router/Motion entry) | `475.58 kB` | `146.70 kB` | Initial entry |
| `index-*.css` (Tailwind CSS v4 + design tokens) | `55.98 kB` | `10.18 kB` | Initial entry |
| `LandingPage-*.js` (`/`) | `231.08 kB` | `61.74 kB` | Route-level lazy chunk |
| `WorkspaceLayout-*.js` + `SessionContext-*.js` | `21.63 kB` + `129.50 kB` | `5.13 kB` + `36.36 kB` | Lazy on `/app/*` |
| `PeoplePage-*.js` (`/app/people`) | `122.60 kB` | `22.00 kB` | Route-level lazy chunk |
| `NetworkPage-*.js` + `NetworkPage-*.css` (`/app/network`) | `302.99 kB` + `15.99 kB` | `90.63 kB` + `2.70 kB` | Lazy (isolates `@xyflow/react`) |
| `AnalyticsPage-*.js` (`/app/analytics`) | `68.78 kB` | `14.03 kB` | Route-level lazy chunk |
| `EvaluationPage-*.js` (`/app/evaluation`) | `65.94 kB` | `10.45 kB` | Route-level lazy chunk |
| `BarChart-*.js` (Shared Recharts chunk) | `440.60 kB` | `124.74 kB` | Lazy only for `/app/analytics` & `/app/evaluation` |

### Verified Bundle Isolation Guarantees
Automated post-build inspection of `dist/assets/*.js` confirms:
1. **Zero ML/ONNX runtime in browser bundles:** Neither `@huggingface/transformers` inference code nor `onnxruntime` / `ort-wasm` appears in `dist/assets/`.
2. **Zero server fixture or evaluation dataset records in browser bundles:** None of the Phase 04 synthetic fixture records (`k12-discovery-test-dataset.json`) or Phase 09 evaluation corpus records (`data/evaluation/*.json`) are bundled into client JavaScript.
3. **Zero heavy chart/graph libraries on Landing or Entry:** Neither `recharts` nor `@xyflow/react` is present in `index-*.js` or `LandingPage-*.js`.
