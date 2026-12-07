# EDXSO — Phase 10 Final Release Notes

**Release Tag:** `v1.0.0-release-prepared`  
**Phase:** Phase 10 — Final Release, Cloud Deployment, GitHub Repository, Technical Documentation & Assignment Submission

---

## Summary of Phase 10 Changes

Phase 10 prepares the verified Phases 01–09 EDXSO application for reproducible standalone production deployment, GitHub publication, and final assignment submission **without** modifying the approved UI design, adding unnecessary features, or tuning the frozen `ranking-v1.0.0` / `taxonomy-v1.0.0` AI model on held-out results.

### 1. Explicit Operating Modes (Mode A vs. Mode B)
- **Mode A (`public_synthetic_demo`):** Safe production default (`NODE_ENV=production`, `EDXSO_ALLOW_USER_IMPORTS=false`). Blocks `/api/datasets/import/validate` and `/api/datasets/import/commit` with `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE` **prior** to parsing 5.5 MiB JSON bodies, blocks `providerPreference: "authorised_import"` in `/api/discovery/run`, exposes `operatingMode` and `userImportsAllowed` in `/api/health` and `/api/providers`, and surfaces a clear Mode A disclosure banner in Data Sources.
- **Mode B (`local_authorised_research`):** Local development default (`EDXSO_ALLOW_USER_IMPORTS=true`), preserving full authorised JSON/CSV dataset ingestion.

### 2. Reproducible Production Server & Model Packaging
- Added `scripts/prepareModel.ts` (`npm run prepare:model`) to pre-download and verify pinned `Xenova/all-MiniLM-L6-v2` (revision `751bff37182d3f1213fa05d7196b954e230abad9`, `q8`, `384`-dim) into `EDXSO_MODEL_CACHE_DIR` (`./.cache/huggingface`) with optional offline enforcement (`EDXSO_MODEL_LOCAL_ONLY=true`).
- Added graceful `SIGTERM` / `SIGINT` shutdown and immutable `/assets` + `no-cache` `index.html` static headers in `server.ts`.
- Added `X-Permitted-Cross-Domain-Policies: none` and `APP_URL` origin support in `server/security/securityMiddleware.ts`.
- Added minimal non-root production `Dockerfile` (`node:22-bookworm-slim`, pre-baked ONNX weights, `NODE_ENV=production`, `EDXSO_ALLOW_USER_IMPORTS=false`, `EDXSO_MODEL_LOCAL_ONLY=true`) and `.dockerignore`.
- Added 17-check standalone deployment smoke suite (`scripts/smokeTestDeployment.ts`, `npm run smoke:deploy`).

### 3. Repository Hygiene & Documentation Suite
- Added root `README.md`, `LICENSE` (MIT + Apache-2.0 third-party model notice), hardened `.gitignore`, and updated `.env.example`.
- Added `docs/DEPLOYMENT_GUIDE.md`, `docs/TECHNICAL_REPORT.md`, `docs/DEMO_SCRIPT.md`, `docs/RELEASE_NOTES.md`, and `docs/SUBMISSION_CHECKLIST.md`.
- Updated `docs/DEVELOPMENT_STATUS.md`, `docs/PROJECT_SPEC.md`, `docs/ARCHITECTURE.md`, `docs/FINAL_QA_CHECKLIST.md`, and `walkthrough.md`.

### 4. Unchanged Verified AI & Regression Baseline
- Model revision, quantisation, single-sequence inference, `ranking-v1.0.0`, `taxonomy-v1.0.0`, and held-out synthetic evaluation results (`M3` `P@5 = 1.0000`, `NDCG@10 = 0.9583`, `MAP = 0.9845`, `611/611` grounded references, `64.89%` unambiguous primary accuracy, `0/4` conflicting-evidence primary recall, `humanValidated: false`) remain untouched and reproducible.

---

## Release Verification Boundary
- **Verified in Sandbox:** TypeScript type-check (`npm run lint`), production Vite build (`npm run build`), pinned model preparation (`npm run prepare:model`), automated Phases 03–10 unit/integration test suite (`npm test`, `62/62` passing), and local standalone production server (`NODE_ENV=production node server.ts`) end-to-end 17-check smoke test (`17/17` passed) + `SIGTERM` graceful shutdown (`exit 0`).
- **Pending Manual Verification (Outside Sandbox):** Interactive browser/responsive (`360px`–`1440px`) & accessibility QA, Docker image build/run test (`docker` unavailable in sandbox), live public Cloud Run / AI Studio Publish deployment + post-deploy `SMOKE_BASE_URL=... npm run smoke:deploy`, and GitHub repository push.
