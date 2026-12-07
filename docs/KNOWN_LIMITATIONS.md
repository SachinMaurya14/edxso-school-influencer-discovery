# EDXSO — Known Limitations & Scientific Caveats

This document records all known scientific, architectural, operational, and verification limitations transparently so evaluators and stakeholders never over-interpret current capabilities.

---

## 1. AI & Evaluation Limitations

1. **Synthetic Evaluation Corpus (`humanValidated: false`):**
   - All `180` evaluation records (`50` development, `130` held-out) were authored synthetically against the EDXSO annotation rubric (`ai_authored_rubric_synthetic`) and tagged `SYNTHETIC_EVALUATION_RECORD`.
   - They have **not** been validated by independent human education-domain reviewers and do **not** measure real-world LinkedIn generalisation.
   - Use `/data/evaluation/annotation-review-template.csv` to conduct blinded multi-reviewer adjudication before drawing external validity claims.
2. **Small Scenario Count Uncertainty (`S = 8`):**
   - Deterministic percentile bootstrap 95% confidence intervals (`2,000` resamples) across `8` scenarios are inherently wide (`M3` `NDCG@10`: `[0.9278, 0.9816]`; `P@10`: `[0.7125, 0.8250]`). All comparative conclusions between `M1`, `M2`, and `M3` remain provisional.
   - `@20` ranking metrics are reported as `null` because each held-out scenario has `13–18` evaluable candidates (`< 20`).
3. **Fine-Grained Category Classification Overlap:**
   - While `M3` separates relevant school-ecosystem profiles from non-targets cleanly for ranking (`P@5 = 1.00`, `MAP = 0.9845`), fine-grained single-label primary classification accuracy is `64.89%` (`68.46%` any-supported, macro-F1 `0.6012`), with substantial overlap among adjacent advisory roles (`school_education_consultant`, `multi_school_advisor`, `school_network_partnerships`, `school_procurement_decision_support`).
4. **`conflicting_professional_evidence` Primary Class Recall (`0/4`):**
   - Production `M3` reliably flags all `4/4` conflicting-evidence records via `conflictWarnings` and `manualReviewRecommended = true` (mean confidence `78.75`), but retains the closest occupational class as `primaryCategory` rather than assigning `conflicting_professional_evidence` as the primary category.
5. **Heuristic Evidence Confidence Index:**
   - The `0–100` `evidenceConfidence.index` is a transparent deterministic evidence-completeness and conflict-penalty heuristic, **not** a calibrated statistical probability.
6. **CPU Inference Latency & Cap:**
   - Local CPU ONNX inference runs at `~20.9–21.5 ms/profile` after a `~1.6 s` cold model load. Runs exceeding `500` resolved profiles are rejected with HTTP `413 ANALYSIS_PROFILE_LIMIT_EXCEEDED` to protect server responsiveness.

---

## 2. Data Access & Architectural Limitations

1. **No Live LinkedIn Provider Configured:**
   - `LicensedApiProviderContract` (`authorised_api`) intentionally returns HTTP `501 PROVIDER_NOT_CONFIGURED`. Unauthorised LinkedIn scraping is strictly prohibited and unimplemented.
2. **Ephemeral In-Memory Session Storage:**
   - By design (`authEnabled: false`, no mandatory database), uploaded datasets, discovery runs, AI analyses, shortlist selections, and manual review notes live in bounded in-memory server stores (`16 MiB` per session, `64 MiB` global, `100` max sessions, `30`-minute sliding inactivity TTL) and clear on session reset, dataset replacement, TTL expiry, or server restart.
3. **Single-Instance Rate Limiting:**
   - `SlidingWindowRateLimiter` stores request counters in Node.js process memory. Multi-instance production scaling would require an external shared store.
4. **Network Graph Display Cap:**
   - The interactive React Flow canvas caps rendered profile nodes (`10–60` in workspace controls; `250` hard API cap) to keep browser pan/zoom responsive, while exposing exact whole-run counts and a full tabular alternative view.
5. **Preview Iframe CSP Allowance:**
   - The default `Content-Security-Policy` permits iframe embedding for the AI Studio preview environment. Standalone deployments not embedded in an iframe should tighten `frame-ancestors 'self'` or `'none'`.

---

## 3. Verification Limitations

1. **Manual Browser & Responsive QA Pending:**
   - Headless browser binaries (`chromium`, `google-chrome`, `playwright`) are absent from this CLI sandbox, so visual layout (`360px`–`1440px`), interactive React Flow/Recharts gestures, browser download dialogs, and keyboard/screen-reader accessibility checks remain marked **`Pending manual verification`** in `docs/FINAL_QA_CHECKLIST.md`.
