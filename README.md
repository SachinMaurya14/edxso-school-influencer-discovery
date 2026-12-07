# EDXSO — School Influencer Discovery & Intelligence Platform

EDXSO is a full-stack School Influencer Discovery & Intelligence Platform for K-12 education networks. It ingests authorised JSON/CSV exports or a deterministic built-in synthetic test dataset, discovers relevant posts, extracts and resolves commenter identities, runs local CPU-based pretrained Transformer inference (`Xenova/all-MiniLM-L6-v2`) to classify professionals and score multidimensional relevance, surfaces interactive network and analytics views, and produces traceable CSV/JSON exports alongside a held-out synthetic AI evaluation benchmark.

> **Important Scientific & Data Disclosure:** All built-in discovery fixtures and the 180-record AI evaluation benchmark (`data/evaluation/`) are **synthetic (`humanValidated: false`)**. Evaluation scores represent provisional synthetic benchmark performance and do **not** claim validated real-world LinkedIn generalisation. EDXSO never scrapes LinkedIn or bypasses platform access controls.

---

## Key Capabilities

1. **Modular Authorised Data Ingestion** — Built-in deterministic K-12 test dataset (`21` posts, `101` comments, `54` profiles) plus validated JSON/CSV authorised import workflow (enabled in local Mode B; disabled by default in public Mode A).
2. **6-Stage Discovery & Intelligence Pipeline**:
   - **Stage 1 — Phrase-Based Post Discovery** (`K12 B2B Sales` or custom query phrases).
   - **Stage 2 — Commenter Extraction & Identity Resolution** with explicit partial-coverage reporting.
   - **Stage 3 — Local Pretrained Transformer Inference** (`Xenova/all-MiniLM-L6-v2`, pinned revision `751bff37182d3f1213fa05d7196b954e230abad9`, `q8`, `384`-dim L2-normalised mean pooling, CPU ONNX, single-sequence inference to prevent INT8 padding drift).
   - **Stage 4 — Semantic Professional Classification** across `17` categories (`10` positive K-12 personas + `7` negative/uncertain categories, `taxonomy-v1.0.0`) with multi-label support and insufficient-context abstention.
   - **Stage 5 — 5-Dimension Contrastive Relevance Scoring & Separate Evidence Confidence** (`ranking-v1.0.0`) with verbatim source-grounded explanations.
   - **Stage 6 — Interactive Intelligence Workspace & Traceable Exports** — People Explorer, Evidence Dossiers, Side-by-Side Comparison, Manual Review & Shortlisting, Interactive Relationship Graph (React Flow), Discovery Analytics (Recharts), CSV/JSON Export Centre, and AI Evaluation Dashboard.

---

## Operating Modes

EDXSO ships with two explicit, server-enforced operating modes:

| Mode | Identifier | `EDXSO_ALLOW_USER_IMPORTS` | Default Environment | Behaviour |
| :--- | :--- | :--- | :--- | :--- |
| **Mode A — Public Synthetic Demonstration** | `public_synthetic_demo` | `false` | `NODE_ENV=production` | Uses the built-in deterministic synthetic K-12 dataset. All dataset import validation/commit routes and `authorised_import` runs are rejected server-side with `403`, and the UI clearly displays the Mode A notice. |
| **Mode B — Local Authorised Dataset Research** | `local_authorised_research` | `true` | Local development | Allows validating and committing local authorised JSON/CSV datasets (up to `5 MiB` raw / `500` profiles) alongside the built-in test dataset. |

---

## Quickstart (Local Development & Production)

### Prerequisites
- **Node.js `>= 22.x`** (verified on Node `v22.23.5`)
- **npm** (`>= 10.x`)

### 1. Install dependencies
```bash
npm install
```

### 2. Pre-download and verify the pinned Transformer model (recommended)
```bash
npm run prepare:model
```
Downloads `Xenova/all-MiniLM-L6-v2` (revision `751bff37182d3f1213fa05d7196b954e230abad9`, `q8`) into `./.cache/huggingface`, verifies `384`-dimensional embeddings, and checks deterministic single-sequence repeatability.

### 3. Run in Local Development (Mode B)
```bash
npm run dev
```
Opens on `http://localhost:3000`.

### 4. Build and Run Standalone Production Server (Mode A)
```bash
npm run build
NODE_ENV=production \
EDXSO_ALLOW_USER_IMPORTS=false \
EDXSO_MODEL_CACHE_DIR=./.cache/huggingface \
EDXSO_MODEL_LOCAL_ONLY=true \
node server.ts
```
Verify the running production server end-to-end with the standalone smoke suite:
```bash
SMOKE_BASE_URL=http://127.0.0.1:3000 SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy
```

---

## Verified Benchmark Summary (Held-Out Synthetic Evaluation)

> **Provisional Synthetic Evaluation (`humanValidated: false`)** — `180` synthetic records (`50` dev / `130` held-out; `118` evaluable + `12` uncertain: `8` insufficient context, `4` conflicting evidence) across `8` K-12 scenarios. Dataset SHA-256: `ead1f9528f5bab01...` | Config SHA-256: `b1310092a6448320...` | Dev/Held-out leakage check: `PASS`.

### Ranking Model Comparison (Held-Out Macro)

| Metric | M1 BM25 | M2 Embedding | M3 Hybrid (Production) |
| :--- | :---: | :---: | :---: |
| **Precision@5** | `0.8500` | `0.8250` | **`1.0000`** |
| **Precision@10** | `0.6625` | `0.6750` | **`0.7625`** `[0.7125, 0.8250]` |
| **Recall@5** | `0.5554` | `0.5482` | **`0.6496`** |
| **Recall@10** | `0.8643` | `0.8844` | **`0.9750`** |
| **F1@5** | `0.6686` | `0.6561` | **`0.7836`** |
| **F1@10** | `0.7464` | `0.7619` | **`0.8508`** |
| **NDCG@5** | `0.7681` | `0.7601` | **`0.8955`** |
| **NDCG@10** | `0.8254` `[0.7138, 0.9157]` | `0.8667` `[0.7915, 0.9315]` | **`0.9583`** `[0.9278, 0.9816]` |
| **MAP** | `0.8282` `[0.7407, 0.9054]` | `0.8784` `[0.7905, 0.9607]` | **`0.9845`** `[0.9735, 0.9940]` |
| **MRR** | `0.9375` | `1.0000` | **`1.0000`** |

### Classification, Grounding, Robustness & Honest Limitations (`M3`, `n = 130`)
- **Evidence Grounding:** `611/611` evidence references resolved verbatim; `0` unsupported claims; `0` score reconciliation discrepancies (`maxErr = 0`).
- **Extraction & Identity Resolution:** `Precision = 1.0`, `Recall = 1.0`, `F1 = 1.0` on fixture verification.
- **Standard `K12 B2B Sales` Discovery Regression:** `21` posts / `101` comments / `54` source profiles -> `5` selected posts / `41` retrieved comments / `34` resolved unique professionals / `39` relationships -> `33` ranked + `1` insufficient-context unranked (`34/47`, `72.3%` supported comment coverage; overall status `partial`).
- **Insufficient-Context Abstention:** `8/8` correctly abstained (`0` missed, `0` accidental).
- **Known Classification Limitations (Explicitly Disclosed):**
  - Unambiguous primary-category accuracy is **`64.89%`** (`n = 94`), any-supported category accuracy is **`68.46%`**, Macro-F1 is **`0.6012`**, Micro-F1 is **`0.6154`**, and multi-label exact match is **`39.23%`** (mean F1 `0.6267`, Jaccard `0.5686`).
  - On the `4` synthetic **conflicting-evidence** profiles, `4/4` are properly flagged for manual review with conflict warnings, but primary-category recall is **`0/4`** (`lowSupportWarning`).
  - Zero-shot semantic prototypes remain weaker at fine-grained single-label taxonomy separation than at relevance ranking; production rankings therefore surface separate evidence-confidence scores and human review controls rather than hiding uncertainty.

### Local Performance Profile (Phase 09 Benchmarks)
- Cold ONNX model load: `1,608.46 ms` (RSS `181.27 MB -> 393.52 MB`)
- Warm model load: `0.01 ms`
- Warm full `K12 B2B Sales` pipeline: `1,258.80 ms`
- Synthetic scaling: `50` profiles in `1,074.93 ms` (`407.05 MB` RSS); `250` profiles in `5,223.49 ms` (`421.98 MB` RSS); `1,000` profiles rejected cleanly with `413 ANALYSIS_PROFILE_LIMIT_EXCEEDED` (enforced cap: `500` profiles).

---

## Architecture & Security Overview

- **Unified Full-Stack Server (`server.ts`):** Express + TypeScript serving Vite middlewares in development and static compiled assets (`dist/`) in production on port `3000`, with clean `SIGTERM`/`SIGINT` graceful shutdown.
- **Session Isolation:** Server-generated 256-bit random `HttpOnly` session cookies (`edxso_sid`, `Secure; SameSite=None; Partitioned` on HTTPS) isolate runs, shortlists, review overrides, and imported datasets per browser session with bounded in-memory eviction (`max 100` sessions, `30-minute` sliding TTL, max `5` retained runs & analyses per session).
- **Security Safeguards:** Strict response security headers (production Content-Security-Policy, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Cache-Control: no-store` on `/api/*`), strict Host header and origin checks on state-changing requests, sliding-window per-session/per-IP rate limits, early server-side `403` enforcement for Mode A imports before parsing large payloads, strict Zod payload validation, formula-safe CSV export neutralisation, and allowlisted evaluation artifact downloads.
- **Recommended Single-Instance Cloud Sizing:** `1 vCPU` / `1 GiB RAM` / `min instances = 0` / `max instances = 1` / `concurrency = 4`. See `docs/DEPLOYMENT_GUIDE.md` for horizontal scaling trade-offs and future external session-store migration guidance.

---

## Useful Commands

| Script | Purpose |
| :--- | :--- |
| `npm run dev` | Start unified development server (Mode B default) on port `3000` |
| `npm run build` | Compile production frontend bundle to `dist/` |
| `npm start` | Start standalone server (`node server.ts`; set `NODE_ENV=production` for Mode A) |
| `npm run prepare:model` | Pre-download and verify pinned ONNX model into local cache |
| `npm run generate:samples` | Generate & validate real `K12 B2B Sales` CSV/JSON submission samples |
| `npm run lint` | Run strict TypeScript type-check (`tsc --noEmit`) |
| `npm test` | Execute all automated test suites (Phases 03–10) |
| `npm run evaluate` | Run full 3-model (`M1`/`M2`/`M3`) held-out evaluation benchmark |
| `npm run benchmark:perf` | Run local cold/warm & profile-scaling performance benchmarks |
| `npm run smoke:deploy` | Run 17-check end-to-end production & security smoke test against `SMOKE_BASE_URL` |
| `npx tsx scripts/buildEvaluationCorpus.ts` | Deterministically rebuild synthetic evaluation corpus |

---

## Documentation & Submission Artifacts Index

- **[Submission Guide](docs/SUBMISSION_GUIDE.md)** — Complete evaluator & submitter handbook covering clean setup, samples, and manual gates.
- **[Assignment Compliance Matrix](docs/ASSIGNMENT_COMPLIANCE_MATRIX.md)** — Requirement-by-requirement traceability to implementation, evidence, and status.
- **[Technical Report](docs/TECHNICAL_REPORT.md)** — Complete architecture, AI methodology, benchmark analysis, security safeguards, and limitations.
- **[Deployment Guide](docs/DEPLOYMENT_GUIDE.md)** — AI Studio native publishing, Cloud Run container deployment (`Dockerfile`), sizing, Mode A/B config, and smoke testing.
- **[Demonstration Video Script](docs/DEMO_SCRIPT.md)** — Timed (`00:00`–`07:30`) evaluator walkthrough with narration, exact numbers, and disclosure talking points.
- **[Release Notes](docs/RELEASE_NOTES.md)** & **[Submission Checklist](docs/SUBMISSION_CHECKLIST.md)** — Phase 10 final release summary, GitHub commands, and manual QA gates.
- **[Validated Submission Samples](reports/submission-samples/submission-samples-manifest.json)** — Real generated & validated CSV (`professionals`, `posts`, `comments`, `relationships`) and JSON `1.0.0` (`complete`, `shortlist-top5`) exports.
- **[Architecture](docs/ARCHITECTURE.md)** & **[Final QA Checklist](docs/FINAL_QA_CHECKLIST.md)** — System internals and release verification status.

---

## Licence & Third-Party Attribution

- **Application Source Code:** MIT Licence (see [`LICENSE`](LICENSE)).
- **Pretrained Transformer Weights (`Xenova/all-MiniLM-L6-v2` / `sentence-transformers/all-MiniLM-L6-v2`):** Apache License 2.0.
