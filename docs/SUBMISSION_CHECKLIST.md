# EDXSO — GitHub Publication & Assignment Submission Checklist

Use this checklist to complete the final manual release gates (GitHub publication, live Cloud deployment, and interactive browser QA) cleanly and reproducibly.

---

## 1. Automated Pre-Submission Checks (Local Verification)

Run locally before publishing or submitting:
```bash
npm install
npm run prepare:model
npm run lint
npm run build
npm test
```

Verify standalone Mode A production server locally:
```bash
NODE_ENV=production \
PORT=3000 \
EDXSO_ALLOW_USER_IMPORTS=false \
EDXSO_MODEL_CACHE_DIR=./.cache/huggingface \
EDXSO_MODEL_LOCAL_ONLY=true \
node server.ts
```
In a second terminal:
```bash
SMOKE_BASE_URL=http://127.0.0.1:3000 SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy
```

---

## 2. GitHub Repository Publication (Manual Commands)

> Note: No remote repository has been created or pushed automatically. Confirm `.env`, `.cache/`, `.aistudio/`, `public/assets/aistudio/`, `private-imports/`, and `tmp-exports/` remain untracked via `git status`.

```bash
git init -b main
git status
git add .
git commit -m "Release EDXSO v1.0.0 — School Influencer Discovery & Intelligence Platform"
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO_NAME>.git
git push -u origin main
```

---

## 3. Cloud Deployment (AI Studio Publish or Cloud Run)

### Option A — Google AI Studio Publish (Fastest)
- [ ] Click **Publish / Deploy** in Google AI Studio.
- [ ] Confirm `NODE_ENV=production`, `EDXSO_ALLOW_USER_IMPORTS=false`, and `EDXSO_TRUST_PROXY=true`.
- [ ] Record the live public URL and run the post-deployment smoke test:
  ```bash
  SMOKE_BASE_URL=https://<YOUR_LIVE_URL> SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy
  ```

### Option B — Portable Container on Cloud Run (`Dockerfile`)
- [ ] Verify container build locally (Docker required):
  ```bash
  docker build -t edxso-platform:v1.0.0 .
  docker run --rm -p 8080:8080 edxso-platform:v1.0.0
  ```
- [ ] Deploy with recommended single-instance sizing (`1 vCPU / 1 GiB RAM / min 0 / max 1 / concurrency 4`) per `docs/DEPLOYMENT_GUIDE.md`.
- [ ] Execute `SMOKE_BASE_URL=https://<YOUR_CLOUD_RUN_URL> SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy`.

---

## 4. Manual Interactive Browser & Responsive QA (Pending Manual Verification)

Because headless Chromium/Playwright is unavailable in the build sandbox, confirm the following in a real browser across **desktop (`1440px`)**, **tablet (`768px`)**, and **mobile (`360px`)** viewports:
- [ ] Landing page (`/`) renders cleanly with zero layout overflow, legible typography, and smooth navigation to `/app/data-sources`.
- [ ] Mode A banner renders clearly on `/app/data-sources` and authorised import controls explain that uploads are disabled in public demo mode.
- [ ] Running **`K12 B2B Sales`** on `/app/discovery` displays all 6 stages and produces `5` posts, `41` comments, `34` professionals (`33` ranked + `1` unranked), and `72.3%` partial coverage notice.
- [ ] People Explorer (`/app/people`), Evidence Dossier drawer, and Side-by-Side Comparison work cleanly with keyboard focus and no console errors.
- [ ] Interactive Relationship Graph (`/app/network`), Discovery Analytics (`/app/analytics`), Shortlist (`/app/shortlist`), and Export Centre (`/app/exports` CSV + JSON downloads) function smoothly.
- [ ] AI Evaluation Dashboard (`/app/evaluation`) renders `M1`/`M2`/`M3` metrics, synthetic provenance notice (`humanValidated: false`), and classification limitations accurately.

---

## 5. Submission Package Artifacts Checklist

- [ ] Public GitHub repository URL (with `README.md`, `LICENSE`, `Dockerfile`, `.env.example`, and complete source/tests/reports).
- [ ] Live public demo URL verified with `npm run smoke:deploy` (Mode A active).
- [ ] Technical Report (`docs/TECHNICAL_REPORT.md`), Assignment Compliance Matrix (`docs/ASSIGNMENT_COMPLIANCE_MATRIX.md`), Submission Guide (`docs/SUBMISSION_GUIDE.md`), & Demonstration Video Script (`docs/DEMO_SCRIPT.md`).
- [ ] Validated CSV & JSON submission samples (`reports/submission-samples/`).
- [ ] Frozen held-out evaluation reports (`reports/evaluation/evaluation-results.json`, `model-comparison.csv`, `performance-benchmarks.json`).
