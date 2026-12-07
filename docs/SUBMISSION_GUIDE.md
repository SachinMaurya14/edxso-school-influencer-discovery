# EDXSO — Final Submission & Evaluator Guide

This guide provides evaluators and maintainers with a single, reproducible entry point to inspect, run, verify, deploy, and submit **EDXSO — School Influencer Discovery & Intelligence Platform**.

---

## 1. Submission Package Contents

| Deliverable | Location | Description |
| :--- | :--- | :--- |
| **Project Overview & Quickstart** | `README.md` | Architecture summary, Mode A vs. Mode B config, benchmark table, caveats, and commands. |
| **Technical & AI Engineering Report** | `docs/TECHNICAL_REPORT.md` | System design, local ONNX Transformer pipeline, 5-dimension scoring, held-out results, security, performance, and limitations. |
| **Assignment Compliance Matrix** | `docs/ASSIGNMENT_COMPLIANCE_MATRIX.md` | Requirement-by-requirement mapping to code modules, test evidence, and honest status. |
| **Demonstration Video Script** | `docs/DEMO_SCRIPT.md` | Timed (`00:00`–`07:30`) presenter narration and on-screen walkthrough with expected metrics and disclosures. |
| **Deployment & Operations Guide** | `docs/DEPLOYMENT_GUIDE.md` | AI Studio Publish, Cloud Run container deployment (`Dockerfile`), sizing (`1 vCPU / 1 GiB RAM / max 1`), and session scaling path. |
| **Final QA & Submission Checklist** | `docs/FINAL_QA_CHECKLIST.md`, `docs/SUBMISSION_CHECKLIST.md` | Automated verification results alongside explicit manual browser, Docker, cloud, and GitHub checklists. |
| **Validated CSV & JSON Samples** | `reports/submission-samples/` | 4 RFC-4180 CSV tables (`professionals`, `posts`, `comments`, `relationships`), 2 version `1.0.0` JSON bundles (`complete` & `shortlist-top5`), and `submission-samples-manifest.json` with SHA-256 checksums. |
| **Frozen Held-Out Evaluation Reports** | `reports/evaluation/` | All 8 machine-readable benchmark reports (`evaluation-results.json`, `model-comparison.csv`, `per-scenario-metrics.csv`, `classification-results.csv`, `predictions.csv`, `evidence-validation.json`, `extraction-validation.json`, `benchmark-manifest.json`) plus `performance-benchmarks.json`. |
| **Security Summary & Verification** | `walkthrough.md`, `docs/SECURITY_AUDIT.md` | Plain-language overview of HTTP, session, origin, host, upload, and export protections. |
| **Licence & Attribution** | `LICENSE` | MIT Licence for application code + Apache License 2.0 notice for `Xenova/all-MiniLM-L6-v2` weights. |

---

## 2. Reproducing Clean Setup & Verification Locally

### Prerequisites
- Node.js `>= 22.x` (verified on `v22.23.5`)
- Package lockfile: `bun.lock` is included in the repository; `npm install` or `bun install` installs all dependencies cleanly.

### Step-by-Step Verification Commands
```bash
# 1. Install dependencies
npm install

# 2. Pre-download and verify pinned Xenova/all-MiniLM-L6-v2 (q8, rev 751bff37182d3f1213fa05d7196b954e230abad9)
npm run prepare:model

# 3. Run strict TypeScript check & production build
npm run lint
npm run build

# 4. Run all automated unit & integration suites (Phases 03–10)
npm test

# 5. Regenerate & validate submission CSV/JSON export samples offline
EDXSO_MODEL_CACHE_DIR=./.cache/huggingface \
EDXSO_MODEL_LOCAL_ONLY=true \
npm run generate:samples

# 6. Start standalone Mode A production server (no Vite dev server)
NODE_ENV=production \
PORT=3000 \
EDXSO_ALLOW_USER_IMPORTS=false \
EDXSO_MODEL_CACHE_DIR=./.cache/huggingface \
EDXSO_MODEL_LOCAL_ONLY=true \
node server.ts
```

In a second terminal, run the 17-check production & security smoke suite:
```bash
SMOKE_BASE_URL=http://127.0.0.1:3000 \
SMOKE_EXPECT_MODE=public_synthetic_demo \
npm run smoke:deploy
```

### Running Locally in Mode B (Authorised Dataset Research)
```bash
npm run dev
```
Development mode runs on `http://localhost:3000` with `EDXSO_ALLOW_USER_IMPORTS=true` so you can validate and commit authorised JSON or RFC-4180 CSV datasets via `/app/data-sources`.

---

## 3. Inspecting Validated Submission Samples (`reports/submission-samples/`)

All files in `reports/submission-samples/` were generated directly from the real `K12 B2B Sales` discovery run + local ONNX inference (`Xenova/all-MiniLM-L6-v2`, `ranking-v1.0.0`, `taxonomy-v1.0.0`) on the built-in synthetic K-12 fixture:
- **`edxso-k12-b2b-sales-professionals.csv`** — `34` rows (`33` ranked + `1` insufficient-context unranked abstention), UTF-8 BOM, spreadsheet formula neutralisation applied.
- **`edxso-k12-b2b-sales-posts.csv`** — `5` discovered posts (`72.3%` partial retrieval metadata preserved).
- **`edxso-k12-b2b-sales-comments.csv`** — `41` retrieved comment events linked to source posts and resolved profile IDs.
- **`edxso-k12-b2b-sales-relationships.csv`** — `39` unique `(postId, resolvedProfileId)` relationships.
- **`edxso-k12-b2b-sales-complete-bundle.json`** — Complete `1.0.0` JSON bundle with referential closure across posts, profiles, comments, relationships, and AI explanations/citations.
- **`edxso-k12-b2b-sales-shortlist-top5.json`** — Top-5 curated shortlist `1.0.0` JSON bundle demonstrating subset referential closure and default exclusion of free-text review notes.
- **`submission-samples-manifest.json`** — Exact SHA-256 digests, byte sizes, row counts, and synthetic provenance disclosure.

---

## 4. Final Manual Steps Required Before Submitting

1. **Manual Browser & Responsive QA (`360px`–`1440px`):** Open the running app in a desktop & mobile browser and complete the checklist in `docs/FINAL_QA_CHECKLIST.md` Section 2.
2. **GitHub Publication:** Initialize Git, verify `.env`, `.cache/`, `.aistudio/`, and `public/assets/aistudio/` are ignored via `git status`, commit, and push using the exact commands in `docs/SUBMISSION_CHECKLIST.md` Section 2.
3. **Cloud Deployment (AI Studio Publish or Cloud Run):** Publish with `NODE_ENV=production` and `EDXSO_ALLOW_USER_IMPORTS=false` (`1 vCPU / 1 GiB RAM / min 0 / max 1 / concurrency 4`), then run `SMOKE_BASE_URL=https://<LIVE_URL> SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy` to record live cloud verification.
4. **Demo Video Recording:** Follow `docs/DEMO_SCRIPT.md` to record a concise 6–7.5 minute walkthrough highlighting both strengths and honest scientific caveats.
