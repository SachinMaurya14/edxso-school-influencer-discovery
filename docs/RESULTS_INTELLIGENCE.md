# EDXSO — Phase 07 Results Intelligence & Evidence Explorer

Phase 07 transforms EDXSO's workspace into an end-to-end results intelligence platform built over the verified Phase 05 discovery runs and Phase 06 semantic AI analyses.

## 1. Advanced People Explorer (`/app/people`)

- **Full-Population Server-Side Querying (`GET /api/discovery/runs/:runId/rankings`):**
  - Filtering and sorting execute on the server over the **entire** extracted profile population (`server/ai/resultsIntelligence.ts`) **before** pagination slicing (`pageSize`: `10`, `25`, `50`).
  - **Supported Filters:** free-text search (`q`, across name, role, organisation, location, headline, categories, explanation, and session review notes), primary/secondary category (`category`, `includeSecondary`), relevance band (`band`), numeric score range (`minScore`, `maxScore`), evidence confidence band & range (`confidence`, `minConfidence`, `maxConfidence`), source post (`postId`), profile URL presence (`hasProfileUrl`), missing context (`missingContext`), conflicting merged fields (`hasConflicts`), manual review recommended (`manualReviewOnly`), insufficient context only (`insufficientOnly`), shortlisted only (`shortlistedOnly`), ranked vs. unranked (`rankedState`), and session manual review status (`reviewStatus`).
  - **Supported Sorts:** `rank_asc`, `score_desc`, `score_asc`, `confidence_desc`, `confidence_asc`, `name_asc`, `name_desc`, `org_asc`, `org_desc`, `posts_desc`, `posts_asc`, `comments_desc`, `comments_asc`. Both `score_desc` and `score_asc` keep `relevanceScore === null` profiles after ranked profiles, and sorting **never mutates** stored AI ranks.
  - **Unfiltered Population Facets:** Every `/rankings` response returns `facets` computed over the complete unfiltered population so users always see accurate total distributions while refining active filters.
- **UX & Accessibility:**
  - Active filter chips with individual removal and one-click `Reset filters`.
  - `AbortController` stale-response cancellation prevents out-of-order network results from overwriting newer filter selections.
  - Full keyboard row navigation (`ArrowUp` / `ArrowDown` / `Home` / `End` / `Enter`).
  - Responsive split-pane desktop layout (`lg+`) paired with an accessible slide-over Evidence Dossier drawer on smaller viewports (Escape to close, focus restored).
  - URL deep-link support for `?profileId=`, `?postId=`, `?band=`, and `?category=` (used by Discovery Analytics category bars).

## 2. Professional Evidence Dossier (`src/features/people/EvidencePanel.tsx`)

Structured into six transparent inspection sections plus expandable technical disclosures:

1. **Identity & Actions Header:** Name, role, organisation, location (or explicit `Not provided`), safe external URL handling (`.invalid` synthetic URLs rendered as non-clickable text with synthetic disclosure), shortlist toggle, compare toggle, and session manual review controls.
2. **Semantic Relevance vs. Evidence Confidence Split:** Displays the integer `relevanceScore` (`0–100` or `Unranked`) alongside `unroundedRelevanceScore`, `supportedScoreRange` when any dimension is `unknown`, and the separate heuristic `evidenceConfidence.index` (`0–100`) with explicit non-probability disclosure.
3. **5-Dimension Score Reconciliation Table:** Shows exact weighted contributions (`35% / 25% / 20% / 15% / 5%`), exact sum reconciliation against `unroundedRelevanceScore`, explicit disclosure of any `0.5×` non-target `d4` adjustment, and an expandable technical view for raw positive/negative cosine similarities and contrastive margins.
4. **Source-Grounded Explanation & Confidence Warnings:** Plain-text source-grounded explanation, missing-evidence notices, merged field conflicts, and manual-review reasons.
5. **Verifiable Source Traceability:** Uses `verifyEvidenceTraceability()` on `GET /api/discovery/runs/:runId/analysis/:profileId`. Every evidence citation links directly to the associated source post (`/app/posts?postId=...`) or highlights the exact profile/comment record. If any reference fails verification, an explicit unresolved-reference error banner is rendered rather than hiding the gap.
6. **Session-Scoped Manual Review Decision & Note:** Allows assigning `not_reviewed`, `relevant_for_review`, `needs_evidence`, or `not_shortlisted` plus an optional plain-text note (capped at `500` characters) via `PUT/DELETE /api/session/reviews/:profileId`. Manual review decisions **never mutate** stored AI scores, categories, or ranks.
7. **Expandable Identity Resolution & Model Provenance:** Displays merge basis, `sourceRecordIds`, `modelId`, pinned `modelRevision`, `taxonomy` & `rankingConfig` versions, and timestamp.

## 3. Side-by-Side Profile Comparison (`ComparisonModal.tsx`)

- Users can select `2` or `3` profiles from `/app/people` or `/app/shortlist` and open an accessible side-by-side comparison modal backed by `POST /api/discovery/runs/:runId/compare`.
- The server validates `2–3` distinct profile IDs belonging to the caller's session-owned discovery run (`400` / `404` otherwise) and returns stored Phase 06 analyses without re-running Transformer inference.
- Comparison selections are run-scoped in memory and reset automatically whenever the active run or dataset changes.

## 4. Session Shortlist & Review Lifecycle

- **Endpoints:** `PUT /api/session/shortlist`, `POST /api/session/shortlist/remove-bulk`, `DELETE /api/session/shortlist`, `PUT /api/session/reviews/:profileId`, `DELETE /api/session/reviews/:profileId`.
- **Automatic Invalidation:** Shortlist selections and manual review decisions are strictly session-scoped in `BoundedSessionStore` and are cleared automatically on dataset activation/replacement, dataset deletion, new discovery run execution, session clear (`DELETE /api/session`), or 30-minute sliding TTL expiry.
- **No PII in `localStorage`:** Only non-PII UI chrome preferences remain in browser storage; all review notes and shortlist IDs stay server-side inside the anonymous `HttpOnly` cookie session.

## 5. Cross-Page Workspace Integration

- **Posts (`/app/posts`):** `GET /api/discovery/runs/:runId/posts` includes `postAiSummaries` (per-post counts of high/moderate/low/unranked/manual-review profiles without fabricating post-level AI scores). Rows support `?postId=` auto-expansion, `Filter People →` links, and clickable commenter links straight into the Evidence Dossier.
- **Discovery (`/app/discovery`):** Prominent post-run actions (`View Ranked Professionals`, `High Relevance` shortcut, explicit `Re-run Semantic AI (keeps extraction)`).
- **Overview (`/app`):** Displays the Top-Ranked Professionals preview table plus Phase 08 Relationship Network, Discovery Analytics, and Traceable Export readiness cards.
- **Network (`/app/network`) & Analytics (`/app/analytics`):** Deep-link directly into People Explorer (`?postId=`, `?category=`, `?band=`, `?profileId=`) and Posts (`/app/posts?postId=`).
- **Shortlist (`/app/shortlist`) & Exports (`/app/exports`):** Shortlist supports search/category/band/review filtering, sorting, bulk removal, comparison, and one-click Shortlist CSV/JSON downloads; Export Centre delivers all 7 traceable CSV/JSON formats plus active People Explorer filtered exports.
