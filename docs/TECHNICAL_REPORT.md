# EDXSO — Technical & AI Engineering Report

**Project:** EDXSO — School Influencer Discovery & Intelligence Platform  
**Release:** Phase 10 Final Release (`v1.0.0-release-prepared`)  
**Scope:** End-to-end architecture, responsible data ingestion, local Transformer intelligence pipeline, held-out synthetic evaluation, security posture, performance profile, and limitations.

---

## 1. Problem Framing & Responsible Data Boundaries

Education technology teams and K-12 solution providers routinely need to identify active school decision-makers, curriculum leaders, and education influencers participating in domain discussions (such as `"K12 B2B Sales"`). Naive approaches often rely on unauthorised scraping or opaque black-box scoring.

EDXSO takes a principled, auditable engineering approach:
- **No Unauthorised Scraping:** EDXSO never automates LinkedIn login, scrapes private profiles, or bypasses platform controls.
- **Authorised & Synthetic Provenance:** Every record originates either from the built-in deterministic synthetic K-12 test dataset (`21` posts, `101` comments, `54` profiles) or—in local Mode B—an explicit user-supplied authorised JSON/CSV dataset validated against strict Zod schemas.
- **Transparent Uncertainty:** Partial comment coverage, insufficient-context abstentions, conflicting evidence signals, and source-grounded explanations are first-class outputs rather than hidden post-hoc guesses.

---

## 2. Unified Full-Stack Architecture

- **Frontend:** React 19, strict TypeScript, Tailwind CSS v4, Vite 8, React Router, Motion, Lucide, React Flow (interactive relationship graph), and Recharts (discovery & evaluation analytics).
- **Backend (`server.ts`):** Unified Node.js (`v22.x`) + Express server serving Vite middlewares in development and static `dist/` assets in production on port `3000`, with clean `SIGTERM`/`SIGINT` shutdown.
- **Shared Contracts (`shared/`):** Strict Zod schemas (`shared/schemas.ts`, `shared/evaluationSchemas.ts`) shared across API routes, evaluation artifacts, and frontend clients.
- **Modular Pipeline (`server/`):**
  - `server/providers/` — Pluggable data-provider interface (`test_dataset`, `authorised_import`).
  - `server/discovery/` — Phrase post matching, commenter extraction, deterministic identity resolution, and relationship graph assembly.
  - `server/ai/` — Local CPU ONNX Transformer embedding provider (`@huggingface/transformers`), prototype classifier, 5-dimension contrastive scorer, evidence-confidence assessor, and grounded explanation builder.
  - `server/intelligence/` — Evidence dossiers, professional comparison, review/shortlist state, and discovery analytics.
  - `server/exports/` — Formula-safe CSV and structured JSON exports with full run provenance.
  - `server/evaluation/` — Deterministic synthetic corpus generator, `M1`/`M2`/`M3` evaluators, ranking/classification/robustness/evidence metrics, and bootstrap CIs.
  - `server/security/` — Security headers, origin checks, rate limiting, Mode A/B gating, session cookie management, and CSV formula neutralisation.

---

## 3. Local Pretrained Transformer & Hybrid Ranking Methodology

### 3.1 Runtime Specification
- **Model:** `Xenova/all-MiniLM-L6-v2`
- **Pinned Revision:** `751bff37182d3f1213fa05d7196b954e230abad9`
- **Quantisation & Runtime:** `q8` ONNX CPU inference
- **Embedding Geometry:** `384`-dimensional L2-normalised mean-pooled vectors
- **Determinism Fix:** Single-sequence inference is enforced across all embeddings to prevent observed INT8 batch-padding drift (`repeatabilityMaxAbsDiff = 0`).
- **Frozen Configuration:** `ranking-v1.0.0`, `taxonomy-v1.0.0` (SHA-256 `b1310092a6448320...`). Production weights, thresholds, and prototypes were **not** tuned on held-out evaluation results.

### 3.2 Semantic Classification & 5-Dimension Scoring (`M3 Hybrid`)
1. **Zero-Shot Semantic Classification:** Computes contrastive multi-prototype cosine similarity (`0.60 * top2Mean + 0.40 * centroid`) between PII-minimised occupational/engagement context and curated prototypes across `17` categories (`10` positive K-12 personas + `7` negative/uncertain categories, `taxonomy-v1.0.0`), supporting multi-label assignments and explicit insufficient-context abstention when occupational context is empty.
2. **Multidimensional Relevance Score (0–100):** Combines five transparent weighted dimensions (`ranking-v1.0.0`):
   - `35%` School Ecosystem Relevance (`school_ecosystem_relevance`)
   - `25%` Decision-Maker Access (`decision_maker_access`)
   - `20%` Multi-School Involvement (`multi_school_involvement`)
   - `15%` Target Role Alignment (`target_role_alignment`)
   - `5%` Topic Engagement Relevance (`topic_engagement_relevance`)
3. **Separate Evidence Confidence:** Scored independently from relevance so high-signal sparse profiles do not masquerade as thoroughly corroborated leads, and conflicting evidence triggers explicit manual-review flags.
4. **Source-Grounded Explanations:** Every claim links directly to verbatim profile fields or retrieved comment excerpts with exact source IDs.

---

## 4. Held-Out Synthetic Evaluation & Regression Results

> **Scientific Integrity Disclosure:** The evaluation benchmark (`data/evaluation/`) contains `180` deterministically generated synthetic records (`50` dev / `130` held-out; `118` evaluable + `12` uncertain: `8` insufficient context, `4` conflicting evidence) across `8` scenarios (`humanValidated: false`, dataset SHA-256 `ead1f9528f5bab01...`, dev/held-out leakage check: `PASS`). Results validate internal ranking behaviour and grounding fidelity on synthetic fixtures and do **not** claim validated real-world LinkedIn performance.

### 4.1 Three-Model Ranking Comparison (Held-Out Macro, `8` Scenarios)

| Metric | M1 BM25 (Lexical) | M2 Embedding (Dense) | M3 Hybrid (Production) |
| :--- | :---: | :---: | :---: |
| **Precision@5** | `0.8500` | `0.8250` | **`1.0000`** |
| **Precision@10** | `0.6625` | `0.6750` | **`0.7625`** (`[0.7125, 0.8250]`) |
| **Recall@5** | `0.5554` | `0.5482` | **`0.6496`** |
| **Recall@10** | `0.8643` | `0.8844` | **`0.9750`** |
| **F1@5** | `0.6686` | `0.6561` | **`0.7836`** |
| **F1@10** | `0.7464` | `0.7619` | **`0.8508`** |
| **NDCG@5** | `0.7681` | `0.7601` | **`0.8955`** |
| **NDCG@10** | `0.8254` (`[0.7138, 0.9157]`) | `0.8667` (`[0.7915, 0.9315]`) | **`0.9583`** (`[0.9278, 0.9816]`) |
| **MAP** | `0.8282` (`[0.7407, 0.9054]`) | `0.8784` (`[0.7905, 0.9607]`) | **`0.9845`** (`[0.9735, 0.9940]`) |
| **MRR** | `0.9375` | `1.0000` | **`1.0000`** |

### 4.2 Classification, Robustness & Evidence Grounding (`M3`, `n = 130`)

| Dimension | Measured Value | Interpretation |
| :--- | :--- | :--- |
| **Unambiguous Primary Accuracy (`n = 94`)** | `64.89%` | Moderate zero-shot single-label separation; overlapping K-12 personas remain challenging. |
| **Any-Supported Category Accuracy** | `68.46%` | Improves slightly when secondary supported roles are credited. |
| **Macro-F1 / Micro-F1** | `0.6012` / `0.6154` | Honest baseline without supervised fine-tuning. |
| **Multi-Label Mean P / R / F1 / Jaccard** | `0.6090` / `0.7000` / `0.6267` / `0.5686` | Better recall than precision across overlapping roles. |
| **Multi-Label Exact Match** | `39.23%` | Strict exact-set matching remains difficult under zero-shot prototypes. |
| **Insufficient-Context Abstention** | `8/8` (`0` missed, `0` accidental) | Abstention guardrails behave reliably on sparse inputs. |
| **Conflicting-Evidence Manual Review Flags** | `4/4` flagged (`0/4` primary recall) | Conflicts are reliably escalated to human reviewers, though primary label recall fails (`lowSupportWarning`). |
| **Evidence Reference Resolution** | `611/611` (`0` unsupported claims) | Complete verbatim traceability to source records. |
| **Score Reconciliation Discrepancies** | `0` (`maxErr = 0`) | Exact arithmetic agreement between component scores and overall score. |
| **Extraction & Identity Resolution** | `P = 1.0`, `R = 1.0`, `F1 = 1.0` | Deterministic deduplication on fixture records. |

### 4.3 Standard `K12 B2B Sales` Regression Baseline
- Source fixture: `21` posts, `101` comments, `54` source professional records.
- Pipeline outputs: `5` selected posts, `41` retrieved comment events, `34` resolved unique professionals, `39` unique relationships, `33` ranked professionals, `1` insufficient-context unranked professional.
- Coverage transparency: `34/47` (`72.3%`) supported comment coverage; overall source retrieval status explicitly reported as `partial`.

---

## 5. Security Safeguards & Performance Scaling

### Security Posture
- **Mode A Safe Production Default:** Dataset import routes return `403` before body parsing in production (`EDXSO_ALLOW_USER_IMPORTS=false`), eliminating untrusted upload processing on public demos.
- **Session Isolation:** Cryptographically random 256-bit `HttpOnly` cookies (`edxso_sid`, `Secure; SameSite=None; Partitioned` on HTTPS) isolate per-user runs, shortlists, and review states; cross-session access returns `404`.
- **Request & Header Hardening:** Strict production CSP, `X-Content-Type-Options: nosniff`, `X-Permitted-Cross-Domain-Policies: none`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`, canonical Host validation and origin checks on mutating routes, sliding-window per-session/per-IP rate limiting, strict payload size and profile limits (`5 MiB` / `500` profiles), allowlisted evaluation artifact serving, and formula-safe CSV exports.

### Measured Local Performance Profile (Phase 09)
- Cold ONNX model load: `1,608.46 ms` (RSS `181.27 MB -> 393.52 MB`)
- Warm model load: `0.01 ms`
- Warm full `K12 B2B Sales` pipeline: `1,258.80 ms`
- Scaling: `50` profiles in `1,074.93 ms` (`407.05 MB` RSS); `250` profiles in `5,223.49 ms` (`421.98 MB` RSS); `1,000` profiles rejected cleanly with `413 ANALYSIS_PROFILE_LIMIT_EXCEEDED`.

---

## 6. Known Limitations & Recommended Future Work

1. **Synthetic Evaluation Ceiling:** Benchmarks are synthetic and not human-annotated (`humanValidated: false`); real-world K-12 domain validation requires human-labelled authorised corpora.
2. **Zero-Shot Classification Accuracy:** Unambiguous primary-category accuracy (`64.89%`) and conflicting-evidence primary recall (`0/4`) indicate that fine-grained taxonomy classification would benefit from supervised calibration on human-reviewed labels.
3. **Single-Instance Session Store:** In-memory session storage is ideal for a single-instance public demo (`max-instances = 1`) but requires external shared storage (Redis/PostgreSQL) before horizontal autoscaling.
4. **CPU Inference Latency:** Single-sequence CPU ONNX inference scales linearly (~20 ms/profile) and caps runs at `500` profiles to protect responsiveness.
