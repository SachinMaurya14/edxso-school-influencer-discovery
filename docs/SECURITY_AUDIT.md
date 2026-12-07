# EDXSO — Security Audit & Hardening Summary (Phase 09)

**Scope:** Unified Express + Vite application (`server.ts`, `server/security/*`, `server/sessionStore.ts`, `server/data/*`, `server/discovery/*`, `server/ai/*`, `server/intelligence/*`, `server/exports/*`, `server/evaluation/*`, and React frontend `src/`).  
**Architectural Context:** Deliberately anonymous, login-free session workspace (`authEnabled: false`) using bounded in-memory session storage and strictly server-side AI inference.

---

## 1. Security Controls Implemented & Verified

### A. Session Isolation & Cookie Hygiene (`server/sessionStore.ts`, `server.ts`)
- **256-bit Random Session Identifiers:** Generated via `crypto.randomBytes(32).toString('hex')` and validated strictly against `^[a-f0-9]{64}$`.
- **Cookie Security Attributes:** Session cookie (`edxso_sid`) is issued with `HttpOnly`, `Path=/`, and under HTTPS (`req.secure` / `X-Forwarded-Proto: https`) adds `Secure; SameSite=None; Partitioned` for embedded preview compatibility; on local HTTP uses `SameSite=Lax`.
- **Cross-Session Access Isolation:** Every dataset, discovery run, AI analysis, network graph, analytics summary, shortlist, review decision, and export lookup requires ownership matching the authenticated session cookie. Cross-session reads and mutations return HTTP `404` without leaking existence.
- **Session Lifecycle Eviction Fix (Phase 09):** Fixed an omission in `resolveAuthenticatedSession` where `reviewDecisions` were not cleared if a session cookie was refreshed after eviction; all 4 bounded stores (`BoundedSessionStore`, `BoundedDatasetStore`, `BoundedRunStore`, `BoundedAnalysisStore`) evict atomically on reset (`DELETE /api/session`), 30-minute inactivity expiry, or LRU capacity eviction (`MAX_SESSIONS = 100`).

### B. Cross-Origin Mutation Protection & Host Header Validation (`server/security/securityMiddleware.ts`, `server.ts`)
- **Strict Canonical Host Parsing (`parseCanonicalHostHeader`):** Validates incoming `Host` / `X-Forwarded-Host` values against strict RFC-compliant host/port grammar and rejects malformed, spoofed, or CRLF-containing headers with HTTP `400 INVALID_HOST_HEADER`.
- **Origin / Referer Enforcement (`verifySameOriginMutation`):** All state-changing API routes (`POST`, `PUT`, `DELETE`) verify that `Origin` (or `Referer` fallback) matches the canonical request host or an explicitly allowlisted origin (`EDXSO_ALLOWED_ORIGINS` / `APP_URL`). Cross-origin mutation requests are rejected with HTTP `403 CROSS_ORIGIN_REJECTED`.
- **Content-Type Guard:** JSON mutation endpoints enforce `application/json` content types to prevent simple-form cross-site submissions.

### C. Input Validation, Prototype-Pollution & Injection Defences
- **Deep Prototype-Pollution Guard (`rejectPrototypePollutionBody`):** Mounted globally on JSON API bodies; recursively inspects parsed objects and rejects any payload containing `__proto__`, `constructor`, or `prototype` keys with HTTP `400 FORBIDDEN_OBJECT_KEY`.
- **Strict Schema Validation:** All API inputs, dataset imports, discovery filters, review notes, export requests, and evaluation payloads are validated via strict Zod schemas.
- **CSV & Spreadsheet Formula Neutralization (`server/exports/csvSerializer.ts`):** Untrusted text fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are safely prefixed with `'` during RFC-4180 CSV serialization to neutralize spreadsheet formula execution.
- **URL Safety (`src/lib/urlSafety.ts`, `server/data/validation.ts`):** All external profile/post URLs are validated strictly to `http:` or `https:` schemes, rejecting `javascript:`, `data:`, and malformed URLs on both server and client.
- **Safe Text Rendering:** Frontend components use standard React text interpolation with zero raw HTML injection (`dangerouslySetInnerHTML` is unused across `src/`).
- **Zero Dynamic RegExp from User Input:** Phrase matching (`server/discovery/phraseMatching.ts`) uses Unicode `NFC` normalized substring/token matching with zero user-constructed regular expressions.

### D. HTTP Security Headers & Content Security Policy (`server/security/securityMiddleware.ts`)
Applied globally on every Express response:
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `X-Permitted-Cross-Domain-Policies: none`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (production HTTPS only)
- `Cache-Control: no-store` on all `/api/*` responses (preventing browser/proxy caching of session intelligence or imported datasets)
- **Environment-Aware Content Security Policy (`Content-Security-Policy`):** Restricts `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and allows Google Fonts stylesheets/fonts while preserving Vite dev module evaluation in development and embedded preview framing (`frame-ancestors`).
- `x-powered-by` header disabled on Express.

### E. Abuse Prevention, Resource Limits & Public Demo Safety (`server/security/rateLimiter.ts`, `server.ts`)
- **Sliding-Window Rate Limiting:** Per-session / per-IP rate limiters protect resource-intensive routes (dataset import validation/commit, discovery execution, AI analysis, exports, and evaluation runs), returning HTTP `429 RATE_LIMIT_EXCEEDED` with a standard `Retry-After` header.
- **Concurrency & Memory Ceilings:**
  - Combined `16 MiB` per-session and `64 MiB` global in-memory ceilings across dataset, run, and analysis stores.
  - Upload cap `5 MiB` (`5.5 MiB` raw JSON body cap exclusively on `/api/datasets/import/validate`; `64 KiB` default everywhere else).
  - Dataset entity limits (`500` posts, `10,000` comments, `5,000` profiles) and AI analysis limit (`500` resolved profiles -> HTTP `413 ANALYSIS_PROFILE_LIMIT_EXCEEDED`).
  - Export size cap (`10 MiB` -> HTTP `413`) and per-session export/discovery/AI/evaluation single-flight concurrency locks (`429` / `409`).
- **Public Synthetic-Only Demo Mode (`EDXSO_ALLOW_USER_IMPORTS=false`):** Server-enforced switch (`isUserImportsAllowed()`) exposed via `GET /api/providers` (`userImportsAllowed`) that blocks `POST /api/datasets/import/validate` and `POST /api/datasets/import/commit` with HTTP `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE` for public demo deployments that must only serve the labelled synthetic dataset.
- **Artifact Download Confinement (`GET /api/evaluation/reports/:artifactName`):** Enforces a strict explicit filename allowlist plus `path.resolve` directory confinement check, rejecting traversal attempts (`../package.json`, encoded dots, slashes) with HTTP `404`, and serves files with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.

### F. Secret Hygiene, Dependency Audit & Client Bundle Isolation
- **No Secrets in Client or Repository:** `.env.example` documents non-secret configuration variables (`PORT`, `NODE_ENV`, `APP_URL`, `EDXSO_ALLOW_USER_IMPORTS`, `EDXSO_ALLOWED_ORIGINS`, `EDXSO_RATE_LIMIT_MAX`). No API keys or private credentials exist in source code or `dist/`.
- **Dependency Audit (`bun audit`):** `0` known vulnerabilities across `367` audited packages (`2026-12-06`).
- **Client Bundle Isolation Verified:** Automated scan of `dist/assets/*.js` confirms zero ONNX/Transformers inference runtime code, zero Phase 04 synthetic fixture records, and zero evaluation corpus records in client bundles. Heavy visualisation libraries (`recharts`, `@xyflow/react`) are strictly absent from the core entry chunk (`index-*.js`) and landing page (`LandingPage-*.js`).

---

## 2. Known Architectural Limitations & Residual Risks

1. **In-Memory Rate Limiter Scope:** `SlidingWindowRateLimiter` operates in-process on a single Express instance. Horizontal multi-instance deployment would require an external shared rate-limit store.
2. **Anonymous Session Model:** Because the specification explicitly prohibits authentication/accounts, possession of the `edxso_sid` cookie grants access to that temporary session's in-memory records until reset or 30-minute TTL expiry. Users importing authorised personal data should avoid shared browsers and clear sessions after exporting.
3. **Preview Framing (`frame-ancestors`):** CSP permits iframe embedding to support the AI Studio preview environment. Standalone production deployments that do not require iframe embedding should tighten `frame-ancestors 'self'` (or `'none'`) at the reverse proxy or via configuration.
4. **No Live LinkedIn Provider Configured:** `LicensedApiProviderContract` intentionally returns `501 PROVIDER_NOT_CONFIGURED`; no scraping or unauthorised data access exists anywhere in the codebase.
