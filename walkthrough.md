# Security Summary

Phase 09 hardened the **EDXSO — School Influencer Discovery & Intelligence Platform** across HTTP transport hygiene, request validation, cross-session isolation, resource-abuse protection, artifact download confinement, and public demo safety while preserving the application's deliberately anonymous, login-free session architecture.

### Key Security Improvements Completed
1. **Security Headers & Content Security Policy (`server/security/securityMiddleware.ts`):** Every server response now sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, environment-aware `Content-Security-Policy`, production HTTPS `Strict-Transport-Security`, and `Cache-Control: no-store` on all `/api/*` endpoints. Express's `x-powered-by` header remains disabled.
2. **Host Validation & Same-Origin Mutation Enforcement (`server/security/securityMiddleware.ts`, `server.ts`):** Incoming `Host` / `X-Forwarded-Host` headers are parsed and validated strictly (malformed headers return HTTP `400 INVALID_HOST_HEADER`). State-changing API routes (`POST`, `PUT`, `DELETE`) reject cross-origin browser requests with HTTP `403 CROSS_ORIGIN_REJECTED` unless explicitly allowlisted via `EDXSO_ALLOWED_ORIGINS` or `APP_URL`.
3. **Deep Prototype-Pollution Guard (`rejectPrototypePollutionBody`):** All parsed JSON API request bodies are recursively inspected and rejected with HTTP `400 FORBIDDEN_OBJECT_KEY` if they contain `__proto__`, `constructor`, or `prototype` keys.
4. **Session Eviction & Isolation Hardening (`server.ts`, `server/sessionStore.ts`):** Fixed a session-refresh edge case so stale `reviewDecisions` are cleared consistently alongside datasets, runs, analyses, and shortlists. Verified that independent anonymous sessions cannot read or export another session's runs, rankings, graphs, or analytics (returns HTTP `404`).
5. **Sliding-Window Rate Limiting (`server/security/rateLimiter.ts`):** Added per-session / per-IP sliding-window rate limits on expensive import, discovery, AI analysis, export, and evaluation endpoints returning HTTP `429 RATE_LIMIT_EXCEEDED` with a `Retry-After` header.
6. **Artifact Download Path Confinement (`server.ts`):** `GET /api/evaluation/reports/:artifactName` strictly allowlists only the 8 known benchmark artifacts and enforces resolved-path directory confinement, blocking path-traversal attempts with HTTP `404` and serving valid downloads with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.
7. **Public Synthetic-Only Demo Switch (`EDXSO_ALLOW_USER_IMPORTS=false`):** Added server-enforced configuration (`isUserImportsAllowed()`) that disables `/api/datasets/import/validate` and `/api/datasets/import/commit` with HTTP `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE` for public demo deployments.
8. **Dependency & Bundle Hygiene:** `bun audit` reported `0` vulnerabilities across `367` packages, and post-build bundle scanning confirmed zero ONNX/Transformer runtime code or server dataset records inside `dist/assets/*.js`.

---

## PoC Verification

All security controls were verified through both automated tests (`tests/phase09.test.ts` — `9/9` passing) and live HTTP verification against the running Express server on `http://localhost:3000`:

1. **Cross-Origin Mutation Blocking:**
   - Request: `POST /api/providers/activate-test-dataset` with header `Origin: https://untrusted.example` and `Content-Type: application/json`.
   - Observed: HTTP `403` with `{ "error": { "code": "CROSS_ORIGIN_REJECTED" } }`.
2. **Malformed Host Header Rejection:**
   - Request: `GET /api/health` (or mutation) with spoofed/malformed `Host: bad host:99999` header.
   - Observed: HTTP `400` with `{ "error": { "code": "INVALID_HOST_HEADER" } }`.
3. **Prototype-Pollution Payload Rejection:**
   - Request: `POST /api/discovery/run` with raw JSON body `{"searchPhrase":"K12 B2B Sales","__proto__":{"polluted":true}}`.
   - Observed: HTTP `400` with `{ "code": "FORBIDDEN_OBJECT_KEY" }` and `Object.prototype.polluted === undefined`.
4. **Evaluation Artifact Path Traversal Blocking:**
   - Request: `GET /api/evaluation/reports/..%2F..%2Fpackage.json` and `GET /api/evaluation/reports/unknown.json`.
   - Observed: HTTP `404` JSON error; valid request `GET /api/evaluation/reports/model-comparison.csv` returns HTTP `200` with `Content-Disposition: attachment; filename="model-comparison.csv"`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.
5. **Cross-Session Data Isolation:**
   - Session A executes `K12 B2B Sales` discovery + AI analysis (`runId`). Session B (distinct `edxso_sid` cookie) attempts `GET /api/discovery/runs/:runId`, `/network`, `/analytics`, and `POST /exports/download`.
   - Observed: HTTP `404` on every cross-session request with zero data leakage.
6. **Public Demo Mode Import Block & Rate Limiting:**
   - With `EDXSO_ALLOW_USER_IMPORTS=false`, `POST /api/datasets/import/validate` returns HTTP `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE`.
   - Exceeding the sliding-window threshold returns HTTP `429 RATE_LIMIT_EXCEEDED` with a numeric `Retry-After` header.
7. **Spreadsheet Formula Neutralization & URL Safety:**
   - Verified in unit & integration tests (`tests/phase08.test.ts` & `tests/phase09.test.ts`) that cells beginning with `=`, `+`, `-`, `@` are prefixed with `'` in exported CSV files and non-`http(s)` URLs (`javascript:...`) are rejected.

---

## Phase 10 Production & Release Hardening Additions

1. **Safe Production Default (`Mode A` vs. `Mode B`):** `isUserImportsAllowed()` now defaults safely to `false` (`public_synthetic_demo`) whenever `NODE_ENV=production`, unless explicitly overridden by `EDXSO_ALLOW_USER_IMPORTS=true`. Local development continues to default to `true` (`local_authorised_research`).
2. **Pre-Parser Mode A Rejection (`server.ts`):** `requireUserImportsAllowed` is mounted **before** `importJsonParser` (`5.5 MiB`) on `POST /api/datasets/import/validate` and before JSON parsing on `POST /api/datasets/import/commit`, returning HTTP `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE` without buffering large upload bodies in public demo deployments. In addition, `POST /api/discovery/run` rejects `providerPreference: "authorised_import"` with HTTP `403` when Mode A is active.
3. **Additional Production & Dev-Middleware Hardening:** Mounted `validateCanonicalHostMiddleware` globally in `server.ts` **before** all API routes and before `vite.middlewares` (blocking malformed/comma-spoofed `Host` headers with `400 INVALID_HOST_HEADER`). Replaced blanket Vite dev `allowedHosts` with an explicit trusted-host allowlist (`getDevAllowedHosts()`: `localhost`, `127.0.0.1`, `.run.app`, `APP_URL`, `EDXSO_ALLOWED_ORIGINS`, optional `EDXSO_DEV_ALLOWED_HOSTS` — confirmed blocking untrusted `evil.example.com` with `403`, and production never loads Vite). Added `X-Permitted-Cross-Domain-Policies: none`, stripped transient `dist/assets/aistudio/` paste files from production builds, configured offline pinned model loading (`cacheDir` + `localModelPath`), non-root container execution (`USER node`), and graceful `SIGTERM`/`SIGINT` shutdown.
4. **Standalone Production Smoke & Regression Verification:** Verified end-to-end against `NODE_ENV=production EDXSO_ALLOW_USER_IMPORTS=false EDXSO_MODEL_LOCAL_ONLY=true node server.ts` via `npm run smoke:deploy` (`17/17` checks + no-Vite verification + `SIGTERM` `exit 0`), `bun audit` (`0` vulnerabilities across `367` packages), and full Phases 03–10 tests (`64/64` passing).
