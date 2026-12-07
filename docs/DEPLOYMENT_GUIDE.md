# EDXSO — Cloud Deployment & Operations Guide

This guide documents how to deploy **EDXSO — School Influencer Discovery & Intelligence Platform** safely as a public synthetic demonstration (**Mode A**) or run it locally for authorised dataset research (**Mode B**).

---

## 1. Operating Modes & Environment Variables

See `.env.example` for the complete list of supported variables.

| Variable | Mode A (Public Demo — Default in Production) | Mode B (Local Research — Default in Dev) |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | `development` |
| `PORT` | `3000` (or platform-injected port) | `3000` |
| `EDXSO_ALLOW_USER_IMPORTS` | `false` | `true` |
| `EDXSO_MODEL_CACHE_DIR` | `/app/.cache/huggingface` (in container) or `./.cache/huggingface` | `./.cache/huggingface` |
| `EDXSO_MODEL_LOCAL_ONLY` | `true` (when weights are pre-baked via `prepare:model`) | `false` |
| `EDXSO_TRUST_PROXY` | `true` (behind Cloud Run / reverse proxy) | `false` |
| `EDXSO_ALLOWED_ORIGINS` | Optional comma-separated exact `https://` origins (never `*`) | Localhost auto-allowed |
| `EDXSO_DEV_ALLOWED_HOSTS` | Unused in production (Vite is never loaded in production) | Optional extra trusted dev hostnames / `.domain` suffixes |
| `APP_URL` | Optional canonical `https://` deployment origin | `http://localhost:3000` |

### Mode A Server-Side Enforcement
When `NODE_ENV=production` and `EDXSO_ALLOW_USER_IMPORTS` is unset or `false`:
- `GET /api/health` reports `operatingMode: "public_synthetic_demo"` and `userImportsAllowed: false`.
- `POST /api/datasets/import/validate` and `POST /api/datasets/import/commit` return `403 USER_IMPORTS_DISABLED_IN_DEMO_MODE` **before** parsing large request payloads.
- `POST /api/discovery/run` rejects `providerPreference: "authorised_import"` with `403`.
- The Data Sources workspace UI displays a clear Mode A notice, defaults to the built-in synthetic test dataset, and explains how to enable Mode B locally.

---

## 2. Recommended Cloud Resource Sizing (Single-Instance Demo)

Measured local Phase 09 benchmarks show peak RSS of `~394 MB` after loading `Xenova/all-MiniLM-L6-v2` (`q8` ONNX) and `~422 MB` at `250` profiles (`~5.2s` warm CPU time).

Recommended initial Cloud Run / container configuration:
- **CPU:** `1 vCPU`
- **Memory:** `1 GiB RAM` (safe headroom above ~422 MB steady-state RSS + Node heap + ONNX buffers)
- **Min Instances:** `0` (scale to zero when idle; zero idle cost)
- **Max Instances:** `1` (required for consistent in-memory session state without sticky routing)
- **Concurrency:** `4` (prevents CPU contention during synchronous ONNX CPU inference)
- **Request Timeout:** `60s`
- **Graceful Shutdown:** `server.ts` handles `SIGTERM` and `SIGINT`, stopping new connections and allowing active requests up to 10 seconds to finish cleanly.

---

## 3. Option A — Google AI Studio Native Publish / Deploy

1. Verify local build and tests pass:
   ```bash
   npm run build
   npm test
   ```
2. Use the AI Studio **Publish / Deploy to Cloud Run** action from the workspace UI.
3. Ensure production environment settings use:
   - `NODE_ENV=production`
   - `EDXSO_ALLOW_USER_IMPORTS=false`
   - `EDXSO_TRUST_PROXY=true`
4. Once deployed, copy the live HTTPS URL and execute the post-deployment smoke test (Section 6).

---

## 4. Option B — Portable Container Deployment (`Dockerfile`)

The repository includes a minimal production `Dockerfile` (`node:22-bookworm-slim`) and `.dockerignore` that:
1. Installs locked dependencies via `npm ci --omit=optional || npm install`.
2. Builds the frontend (`npm run build`).
3. Pre-downloads and verifies the pinned ONNX model (`Xenova/all-MiniLM-L6-v2` rev `751bff37182d3f1213fa05d7196b954e230abad9`, `q8`) into `/app/.cache/huggingface` during image build so container cold starts require **zero outbound Hugging Face downloads**.
4. Sets `NODE_ENV=production`, `EDXSO_ALLOW_USER_IMPORTS=false`, and `EDXSO_MODEL_LOCAL_ONLY=true`.
5. Drops privileges to the non-root `node` user and runs `node server.ts` directly (Node 22 native TypeScript execution).

### Build & Run Container Locally (Requires Docker)
```bash
docker build -t edxso-platform:v1.0.0 .
docker run --rm -p 8080:8080 \
  -e EDXSO_TRUST_PROXY=false \
  edxso-platform:v1.0.0
```

### Deploy Container to Google Cloud Run (Manual CLI Reference)
```bash
gcloud run deploy edxso-platform \
  --source . \
  --region asia-southeast1 \
  --cpu 1 \
  --memory 1Gi \
  --min-instances 0 \
  --max-instances 1 \
  --concurrency 4 \
  --port 8080 \
  --set-env-vars "NODE_ENV=production,EDXSO_ALLOW_USER_IMPORTS=false,EDXSO_MODEL_LOCAL_ONLY=true,EDXSO_TRUST_PROXY=true" \
  --allow-unauthenticated
```

> **Verification Status Note:** Docker is not installed in the automated build sandbox; therefore container image build and live Cloud Run execution are explicitly listed as **Pending manual verification** until executed in a Docker-enabled or Cloud Run environment.

---

## 5. Single-Instance Session Architecture & Future Scaling Path

### Current Architecture (Intentionally Lightweight)
EDXSO stores per-session runs, shortlists, review states, and Mode B imported datasets in a bounded four-tier server-side in-memory store (`server/sessionStore.ts`: max `100` sessions, `30-minute` sliding TTL, `128 KiB` session state cap, max `5` retained runs & analyses per session, `16 MiB` per-session / `64 MiB` global ceiling). Sessions are keyed by cryptographically random 256-bit `HttpOnly` cookies (`edxso_sid`).

- **Why this fits Mode A:** Keeps the public synthetic demonstration zero-database, zero-secret, fast, and free of third-party external dependencies while enforcing `max-instances = 1`.
- **Known Trade-offs:**
  - Sessions are ephemeral across container restarts or scale-to-zero cold starts.
  - Running `max-instances > 1` without a shared store causes session misses across instances.

### Documented Future Horizontal Migration Path (Not Implemented in v1.0.0)
When scaling beyond a single demonstration instance or supporting multi-user production teams:
1. Replace `server/sessionStore.ts` backing maps with a shared store (e.g., Redis / Memorystore or PostgreSQL) keyed by session/tenant ID with identical Zod validation and TTL eviction.
2. Introduce explicit user authentication and workspace-level access controls if hosting non-public authorised imports in the cloud.
3. Offload CPU-bound ONNX inference to a dedicated worker pool or queue when concurrency exceeds `4` simultaneous discovery runs.

---

## 6. Post-Deployment Verification (`smoke:deploy`)

After starting any standalone production server or deploying to Cloud Run, run the 17-check verification suite:

```bash
SMOKE_BASE_URL=https://YOUR-DEPLOYED-URL \
SMOKE_EXPECT_MODE=public_synthetic_demo \
npm run smoke:deploy
```

The suite verifies:
1. Landing page HTML & SPA fallback routes (`/`, `/app/discovery`)
2. JSON `404` for unknown `/api/*` routes
3. `/api/health` readiness, `phase-10`, and Mode A reporting
4. Production security headers (`CSP`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, `Cache-Control: no-store`)
5. Mode A `403` enforcement on `/api/datasets/import/validate` and `/api/datasets/import/commit`
6. Full `K12 B2B Sales` 6-stage discovery run with real local ONNX inference (`34` resolved, `33` ranked, `1` unranked)
7. Evidence dossier inspection, Network graph, Analytics, Shortlist mutation, and traceable CSV/JSON export downloads
8. Evaluation summary/artifacts endpoints and path-traversal `404` protection
9. Cross-session isolation (`404` when another session attempts to read a run)
10. Cross-origin state-changing request rejection (`403`)
11. Clean session reset (`DELETE /api/session`)
