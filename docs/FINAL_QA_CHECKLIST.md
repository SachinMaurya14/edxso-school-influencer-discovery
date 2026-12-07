# EDXSO — Final QA Checklist & Production Readiness Report (Phase 10)

**Reporting Policy:** Each verification area is assigned an explicit status — **`Passed`**, **`Passed with limitations`**, **`Failed`**, **`Not executed`**, or **`Pending manual verification`** — without fabricated readiness percentages.

---

## 1. Automated & Release Verification Matrix

| Verification Area | Status | Evidence & Notes |
| --- | --- | --- |
| **TypeScript Strict Compilation (`npm run lint` / `tsc --noEmit`)** | **Passed** | Zero TypeScript errors across `src/`, `server/`, `shared/`, `scripts/`, and `tests/`. |
| **Production Bundle Build & Isolation (`NODE_ENV=production npm run build`)** | **Passed** | Clean Vite production build (`1.57s`); `dist/assets/aistudio` stripped automatically; zero ONNX runtime, fixture/eval records, or `jsxDEV` in `dist/assets/`. |
| **Pinned Model Preparation & Offline Loading (`npm run prepare:model`)** | **Passed** | Verified download & offline cache (`cacheDir` + `localModelPath`) of `Xenova/all-MiniLM-L6-v2` (rev `751bff37182d3f1213fa05d7196b954e230abad9`, `q8`, `384`-dim) and deterministic repeatability (`maxAbsDiff = 0`). |
| **Automated Test Suite (`npm test` — Phases 03–10)** | **Passed** | **`64 / 64` tests passing** (`0` failed, `0` skipped) across Phases 03–10, including `8/8` Phase 10 tests (`tests/phase10.test.ts`). |
| **Validated CSV & JSON Submission Samples (`npm run generate:samples`)** | **Passed** | Generated from real `K12 B2B Sales` 6-stage ONNX run into `reports/submission-samples/`: `4` RFC-4180 CSV tables (`34`/`5`/`41`/`39` rows) + `2` referentially closed `1.0.0` JSON bundles (complete + Top-5 shortlist) + SHA-256 manifest. |
| **Actual React Component Render Verification (SSR Execution)** | **Passed** | Rendered `<LandingPage />` (`81,308` chars), `<WorkspaceLayout />` (`13,290` chars), `<DataSourcesPage />` (`4,330` chars), and `<NotFoundPage />` (`2,746` chars) cleanly via `react-dom/server` with zero runtime errors. |
| **Standalone Local Production Server, Security & 17-Check Smoke Suite (`npm run smoke:deploy`)** | **Passed** | Executed against `NODE_ENV=production EDXSO_ALLOW_USER_IMPORTS=false EDXSO_MODEL_LOCAL_ONLY=true node server.ts`: **`17/17` checks passed**, Vite confirmed unexposed in production, global `validateCanonicalHostMiddleware` rejects malformed `Host` (`400`) before routes/Vite, dev allowlist blocks untrusted hosts (`403`), and `SIGTERM` exits cleanly (`0`). |
| **Scientific AI Benchmarking (`npm run evaluate`)** | **Passed with limitations** | Frozen `M3` (`P@5 = 1.00`, `NDCG@10 = 0.9583`, `MAP = 0.9845`, `MRR = 1.00`) outperforms `M1` and `M2` across 8 held-out scenarios with `PASS` leakage check, `611/611` resolved evidence references, `0` score reconciliation errors, `F1 = 1.00` extraction/identity suite, and exact `K12 B2B Sales` regression match. **Limitation:** Corpus is synthetic (`humanValidated: false`), 8 scenarios produce wide bootstrap CIs, and fine-grained classification accuracy is `64.89%` (`conflicting_professional_evidence` primary recall `0/4`). |
| **Performance & Scaling Benchmarks (`npm run benchmark:perf`)** | **Passed** | Warm `K12 B2B Sales` full pipeline completes in `1,258.80 ms`; linear scaling at `~20.9–21.5 ms/profile` (`50` & `250` profiles); `1,000`-profile workload cleanly rejected with `413 ANALYSIS_PROFILE_LIMIT_EXCEEDED`. |
| **Dependency Vulnerability Audit (`bun audit`)** | **Passed** | `0` known vulnerabilities across `367` installed packages. |
| **Docker Image Build & Container Runtime (`Dockerfile`)** | **Pending manual verification** | `Dockerfile` and `.dockerignore` are included and reviewed, but `docker` is not installed in the build sandbox. Verify locally or in Cloud Build per `docs/DEPLOYMENT_GUIDE.md`. |
| **Live Public Cloud Deployment & Post-Deploy Smoke Test** | **Pending manual verification** | Local standalone production server passed `17/17` checks; live public Cloud Run / AI Studio Publish deployment requires user action followed by `SMOKE_BASE_URL=https://<LIVE_URL> npm run smoke:deploy`. |
| **Interactive Browser, Visual Responsive (`360px`–`1440px`) & Accessibility QA** | **Pending manual verification** | React SSR component rendering passed, but real browser binaries (`chromium`, `google-chrome`, `firefox`, `playwright`) are unavailable in this CLI sandbox. Manual browser checklist is provided in Section 2 below. |
| **Authorised Live LinkedIn API Retrieval (`authorised_api`)** | **Not executed** | Intentionally unconfigured (`501 PROVIDER_NOT_CONFIGURED`) per project rules forbidding unauthorised scraping or fabricated fallback. |

---

## 2. Manual Browser, Responsive & Accessibility QA Checklist (`Pending manual verification`)

Execute in a real desktop and mobile browser across **`1440px`**, **`1280px`**, **`1024px`**, **`768px`**, **`390px`**, and **`360px`** viewports with browser DevTools open (confirming zero console errors and zero failed non-HMR network requests):

- [ ] **Landing Page (`/`):** Hero typography, CTA (`Get Started`), 6-stage pipeline visualization, and zero horizontal overflow from `360px` to `1440px`.
- [ ] **Zero-Auth Entry Flow:** Clicking `Get Started` navigates directly into `/app` without any login, signup, or gate modal.
- [ ] **Data Sources (`/app/data-sources`):** Activate `Labelled Synthetic Test Dataset`, inspect provenance banner, test valid CSV/JSON import preview + commit, and verify clean error messaging on invalid upload.
- [ ] **Discovery Execution (`/app/discovery`):** Run `K12 B2B Sales` (`30d`, `strict_phrase`, AI analysis enabled); verify stage completion summary (`5` posts, `41` comments, `34` profiles, `33` ranked + `1` unranked, `72.3%` partial coverage).
- [ ] **Posts (`/app/posts`) & People Explorer (`/app/people`):** Verify full-population filters, rank-preserving sort modes, Evidence Dossier drawer (exact dimension sum reconciliation, verbatim source excerpts, explicit abstention state for the unranked profile), 2–3 profile Comparison Modal, shortlist toggle, and manual review notes.
- [ ] **Network Intelligence (`/app/network`):** Test React Flow pan/zoom/node click, contextual Post/Profile/Edge inspector, connected-neighbor highlighting, filter controls, display-limit notice, deep links to `/app/people` & `/app/posts`, and keyboard-accessible Tabular View toggle.
- [ ] **Discovery Analytics (`/app/analytics`):** Verify Recharts score histogram, clickable category bar (`/app/people?category=...`), clickable scatter dot (`/app/people?profileId=...`), 5-dimension mean/median toggle, post coverage table, cross-post overlap matrix, and Tabular View.
- [ ] **Shortlist (`/app/shortlist`) & Exports (`/app/exports`):** Test checkbox multi-select bulk removal, live CSV/JSON export previews, UTF-8 BOM toggle, review-note opt-in toggle, and browser file downloads for all 7 export formats.
- [ ] **Scientific Evaluation Dashboard (`/app/evaluation`):** Verify synthetic-dataset disclosure banner, frozen configuration metadata, M1/M2/M3 Recharts bar chart + comparison table, per-scenario explorer, classification metrics & confusion matrix, robustness slices, evidence integrity & extraction verification panels, and downloadable benchmark artifact links (`reports/evaluation/*`).
- [ ] **Keyboard Navigation & Accessibility:** Verify visible focus rings, logical `Tab` order across navigation and drawers, `Escape` closing modals/drawers, `aria-label` landmarks, and WCAG AA contrast on all text and interactive controls.
- [ ] **Session Reset:** Trigger session reset, confirm workspace clears cleanly, and verify stale views do not persist.
