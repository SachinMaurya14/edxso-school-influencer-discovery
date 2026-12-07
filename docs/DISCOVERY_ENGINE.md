# EDXSO — Phase 05 Discovery & Commenter Extraction Engine

## 1. Architectural Role & Pipeline Boundary

Phase 05 implements **Stages 01–03** of EDXSO's six-stage intelligence pipeline strictly on top of the Phase 04 modular `DataProvider` abstraction:

1. **Stage 01 — Phrase Input (`DiscoveryRunRequestSchema`):** Validates the user-provided search phrase, matching mode, recency window, target post count (`1–5`, default `5`), provider preference, and optional `datasetId` version pin.
2. **Stage 02 — Post Discovery (`server/discovery/phraseMatching.ts`, `postSelection.ts`):** Traverses all available pages from the active session-owned `DataProvider`, applies deterministic lexical matching against post text, filters by the resolved recency window, eliminates duplicate source posts, and selects up to **five** most recent eligible posts without ever fabricating posts to meet the target.
3. **Stage 03 — Commenter Extraction & Identity Resolution (`server/discovery/commentExtraction.ts`, `identityResolution.ts`, `relationshipBuilder.ts`):** Retrieves all available comment and profile pages for the selected posts, preserves nested reply lineage, deduplicates source comment events, resolves cross-post professional identities conservatively, builds unique `(resolvedProfileId, postId)` relationships, and reports per-post and run-level completeness honestly.

**Lexical Retrieval vs. Future Semantic AI (Phase 06 Boundary):**  
Phase 05 post selection uses **deterministic lexical matching** strictly to locate candidate posts relevant to the user's phrase. It does **not** perform semantic embeddings, LLM classification, professional relevance scoring, or AI-generated explanations. Every `ResolvedProfessionalProfile` explicitly carries `semanticRelevanceScore: null`, `evidenceConfidence: null`, `rankingExplanation: null`, and `aiAnalysisStatus: "pending_phase_06"`.

---

## 2. Phrase Matching Policy (`server/discovery/phraseMatching.ts`)

- **Target Surface Isolation:** Matching searches **only** `post.contentSnippet`. It **never** reads `post.topicTags`, comments, or commenter profiles so synthetic topic metadata cannot artificially inflate or short-circuit retrieval.
- **Normalisation:** Both query phrase and `contentSnippet` undergo Unicode `NFC` normalisation, case folding (`toLowerCase()`), and tokenisation over Unicode letters/numbers (`\p{L}\p{N}`), handling punctuation and collapsed whitespace consistently across international text.
- **ReDoS Safety:** Zero dynamic `RegExp` objects are constructed from user input; matching operates over normalised token arrays and linear substring/window scans.
- **Two Explicit Modes:**
  - **`strict_phrase` (default):** Requires the exact normalised token sequence of the user's phrase to appear contiguously inside `post.contentSnippet`.
  - **`related_terms` (optional, lexical-only):** Matches either an exact contiguous phrase or co-occurrence of all non-stopword query tokens (minimum 2 content tokens) within `post.contentSnippet`. Clearly labelled in UI and run metadata as lexical token co-occurrence, **not** semantic AI.
- **Evidence Extraction:** Every matched post stores `PostMatchEvidence` containing the mode, matched phrase/tokens, occurrence count, and a concise supporting excerpt extracted directly from `post.contentSnippet`.

---

## 3. Recency Window, Reference Clock & Post Selection (`server/discovery/postSelection.ts`)

- **Reference Clock Resolution:**
  - **Synthetic Test Dataset (`labelled_test_dataset`):** Anchors relative windows (`7d`, `30d`, `90d`) to the fixture's explicit `referenceTimestamp` (`2026-12-01T12:00:00.000Z`) with `referenceTimestampBasis: "dataset_reference_clock"` so evaluation results remain reproducible over time without mutating fixture dates.
  - **Imported / Live Datasets (`authorised_import`, future `authorised_api`):** Uses the current server UTC clock (`referenceTimestampBasis: "live_server_clock"`), or user-supplied UTC date boundaries for `custom` ranges (`from` `00:00:00.000Z` through `to` `23:59:59.999Z`).
- **Eligibility Filtering:**
  - Posts with unparseable dates or publication timestamps after the window end (future-dated relative to the reference clock) are excluded and counted in diagnostics.
  - Duplicate source posts (same canonical post URL or `sourcePostId`) are eliminated deterministically before ranking.
- **Priority & Tie-Breaking:**
  1. **Recency first:** `publishedAt` descending (newest eligible post first) — recency strictly dominates phrase occurrence frequency so an older post with repeated mentions never displaces a newer eligible post.
  2. **Deterministic tie-breakers:** Phrase occurrence count descending, then canonical post URL ascending, then `post.id` ascending.
- **Target Cap & Honest Shortfall:** Selects `min(eligibleMatchingPosts, targetPostCount)` (up to `5`). When fewer than `targetPostCount` eligible posts exist, EDXSO never fabricates posts and emits an explicit shortfall warning.

---

## 4. Bounded Pagination Traversal & Comment Extraction (`server/discovery/types.ts`, `commentExtraction.ts`)

- **Shared Bounded Pagination Helper (`traverseProviderPages`):**
  - Traverses provider pages using `DISCOVERY_ENGINE_LIMITS`: `MAX_POST_PAGES = 25`, `MAX_COMMENT_PAGES = 100`, `MAX_PROFILE_PAGES = 50`, `PAGE_SIZE = 100`.
  - Detects repeated page cursors/page numbers (loop guard) and mid-traversal provider exceptions.
  - Returns explicit `paginationComplete: boolean`, `pagesEvaluated`, and diagnostic warnings whenever traversal stops early.
- **Comment Extraction:**
  - Retrieves all available comments across the selected posts and resolves all referenced provider profiles via paginated `listComments` and `listProfiles` calls.
  - Preserves nested reply hierarchy via `parentCommentId`.
  - Detects and deduplicates duplicate source comments (`(postId, sourceCommentId)` or `(postId, canonicalCommentId)`), tracking `duplicateCommentEvents` separately from `retrievedCommentEvents`.
  - Records missing profile references as explicit `UnresolvedCommenterRecord` entries without dropping the comment event or inventing a synthetic profile.

---

## 5. Completeness Semantics & Coverage Disclosure (`server/discovery/relationshipBuilder.ts`)

- Per-post `commentCompleteness` honours the four canonical states (`complete`, `partial`, `unknown`, `unavailable`) and **automatically downgrades** a `complete` post to `partial` if pagination stopped early or `retrievedCommentCount < knownCommentTotal`.
- Run-level `DiscoveryCoverageSummary` distinguishes:
  - `completenessBasis`: `"synthetic_fixture_declared"` vs `"user_asserted"` vs `"provider_reported"`.
  - `supportedCoveragePercent`: Computed **strictly** across selected posts that have a non-null `knownCommentTotal` denominator (`retrievedWithinKnownDenominator / knownTotalDenominator`). Posts with `unknown` totals are explicitly excluded from the percentage numerator and denominator and disclosed in `coverageDisclosure`.
- Run `status` reflects actual extraction truth:
  - `"completed"` — All selected posts have `complete` coverage and pagination finished cleanly (or zero eligible posts were cleanly evaluated).
  - `"partial"` — One or more selected posts have `partial`, `unknown`, or `unavailable` coverage, or pagination was truncated.

---

## 6. Run Storage, Session Isolation & Concurrency Safeguards (`server/discovery/runStore.ts`, `discoveryService.ts`)

- **Session Ownership:** Every `DiscoveryRunResult` is stored in `BoundedRunStore` bound to the owning `HttpOnly` `edxso_sid` session. Cross-session reads return `404 RUN_NOT_FOUND` (no run-existence oracle).
- **Combined Memory Budget:**
  - Per-run cap: `4 MiB` (`1.6x` V8 object overhead accounting).
  - Per-session combined cap (active dataset + staged validation candidates + stored runs): `16 MiB`; max `5` retained runs per session (oldest evicted first).
  - Global combined cap shared with `BoundedDatasetStore`: `64 MiB`.
  - Sliding `30-minute` TTL aligned with session activity.
- **Concurrency & Dataset-Version Protection:**
  - Per-session execution lock (`acquireRunLock` / `releaseRunLock`) prevents overlapping runs in the same session (`409 RUN_ALREADY_IN_PROGRESS`).
  - Optional `datasetId` pin is verified before execution, and an end-of-run dataset-version check aborts storage if the session's active dataset changed mid-execution (`409 DATASET_CHANGED_DURING_RUN`).
  - Failed runs never overwrite or erase a previously valid run for the session.
- **Invalidation & Cleanup:**
  - Activating the test dataset, committing an imported dataset, or deleting the active dataset automatically clears stale session runs (`runStore.deleteBySession(sessionId)`), `activeRun`, and `shortlistedIds`.
  - Clearing a session (`DELETE /api/session`), TTL expiration, or capacity eviction automatically purges both datasets and runs.

---

## 7. Implemented Phase 05 HTTP Endpoints (`server.ts`)

| Method & Path | Purpose | Protection / Status Codes |
| :--- | :--- | :--- |
| `POST /api/discovery/run` | Execute Stages 01–03 against active session provider; returns lightweight run summary & updated session | `HttpOnly` session cookie + same-origin + `application/json`; `200`, `400`, `404`, `409`, `501` |
| `GET /api/discovery/current` | Retrieve current session's active run summary + full metadata (`active: false` when idle) | `HttpOnly` session ownership |
| `GET /api/discovery/runs/:runId` | Retrieve full session-owned run result by `runId` | `HttpOnly` session ownership (`404` for other sessions) |
| `GET /api/discovery/runs/:runId/posts` | Paginated selected `DiscoveredPostRecord[]` (`page`, `pageSize`) | `HttpOnly` session ownership |
| `GET /api/discovery/runs/:runId/people` | Paginated & filterable `ResolvedProfessionalProfile[]` (`q`, `completeness`, `postId`, `sort`, `page`, `pageSize`) | `HttpOnly` session ownership |
| `GET /api/discovery/runs/:runId/comments` | Paginated `ExtractedCommentEvent[]` (`postId`, `resolvedProfileId`, `page`, `pageSize`) | `HttpOnly` session ownership |
| `GET /api/discovery/runs/:runId/relationships` | Paginated `DiscoveryRelationshipRecord[]` (`postId`, `resolvedProfileId`, `page`, `pageSize`) | `HttpOnly` session ownership |
| `PUT /api/session/shortlist` | Add, remove, or toggle a validated `ResolvedProfessionalProfile.id` in session shortlist | `HttpOnly` session cookie + same-origin; rejects IDs not in current run (`400`) |

Unmatched `/api/*` routes continue returning JSON `404`. Unconfigured `authorised_api` returns `501 PROVIDER_NOT_CONFIGURED` without synthetic fallback.

---

## 8. Verified End-to-End Test Results (`K12 B2B Sales`)

Verified via both automated independent ground-truth test (`tests/phase05.test.ts` Test 27) and live HTTP execution against `http://127.0.0.1:3000`:

- **Configuration:** `searchPhrase: "K12 B2B Sales"`, `providerPreference: "labelled_test_dataset"`, `datasetId: "edxso-fixture-k12-v1"` (`21` posts / `101` comments / `54` profiles), `recencyWindow: "30d"` (relative to `2026-12-01T12:00:00.000Z`), `targetPostCount: 5`, `matchingMode: "strict_phrase"`.
- **Eligible Matching Posts:** `6` (within 30d window); **Selected:** `5` most recent.
- **Selected Posts:**
  1. `post-syn-01` (`2026-11-29T14:20:00.000Z`, `https://www.linkedin.invalid/feed/update/urn:li:activity:syn-700101/`) — `11` comments retrieved, `10` unique commenters, `0` unresolved, `11` known total (`complete`)
  2. `post-syn-02` (`2026-11-26T09:15:00.000Z`, `https://linkedin.invalid/posts/syn-author-02_k12-b2b-sales-district-pilots?utm_source=share`) — `9` comments retrieved, `8` unique commenters, `0` unresolved, `16` known total (`partial`)
  3. `post-syn-03` (`2026-11-22T16:40:00.000Z`, `https://www.linkedin.invalid/feed/update/urn:li:activity:syn-700103`) — `8` comments retrieved, `8` unique commenters, `0` unresolved, `8` known total (`complete`)
  4. `post-syn-04` (`2026-11-18T11:05:00.000Z`, `https://www.linkedin.invalid/feed/update/urn:li:activity:syn-700104?trk=public_post`) — `7` comments retrieved, `7` unique commenters, `0` unresolved, `null` known total (`unknown`)
  5. `post-syn-05` (`2026-11-12T13:30:00.000Z`, `https://www.linkedin.invalid/feed/update/urn:li:activity:syn-700105`) — `6` comments retrieved, `6` unique commenters, `0` unresolved, `12` known total (`partial`)
- **Totals:** `41` retrieved comment events (`0` duplicates), `34` unique resolved profiles (`34/34` with profile URL), `2` canonical-URL identity merges (`Elena Vance (Synthetic #01)` and `Claire Beaumont (Synthetic #07)`), `0` identity conflicts, `0` unresolved records, `39` unique `(profile, post)` relationships.
- **Namesake Separation:** Both `"Jordan Patel (Synthetic)"` profiles (`res-prof-15e0655e1704` on `post-syn-01` and `res-prof-c9a47bbd0227` on `post-syn-04`) remained distinct.
- **Coverage:** `2` complete, `2` partial, `1` unknown, `0` unavailable; `supportedCoveragePercent: 72.3%` (`34/47` across 4 posts with known totals; 1 unknown-total post excluded); run `status: "partial"`.
- **Measured Duration (Local Node.js v22.23.5 sandbox, in-memory provider):** `1.66 ms – 4.29 ms` warm (`19.3 ms` cold first run). Reflects offline in-memory fixture traversal only, not live network API latency.

---

## 9. Phase 06 Integration & Current Limitations

- **Phase 06 Integration (Implemented):** `server/ai/rankingService.ts` consumes session-owned `DiscoveryRunResult` directly from `BoundedRunStore` (`posts`, `comments`, `profiles`, `relationships`) without altering Stage 01–03 extraction invariants. Semantic classification, 5-dimension relevance scoring, heuristic evidence confidence, source-grounded explanations, and deterministic ranking are persisted per session in `BoundedAnalysisStore` (`server/ai/analysisStore.ts`) and served through `/api/discovery/runs/:runId/analysis`, `/rankings`, `/analysis/:profileId`, and `POST /api/discovery/runs/:runId/analyse`. See `docs/AI_ENGINE.md` and `docs/RANKING_METHODOLOGY.md`.
- **Current Limitations (Stage 01–03 Extraction Layer):**
  - Stage 02 post retrieval uses deterministic lexical matching (`strict_phrase` / lexical `related_terms`); semantic Transformer embeddings operate on Stage 04–05 commenter classification and ranking.
  - Runs and AI analyses are stored in bounded in-memory session storage and clear on session reset, dataset replacement, 30-minute expiry, or server restart.
  - `authorised_api` remains unconfigured (`501 PROVIDER_NOT_CONFIGURED`) until a licensed commercial API agreement and server-side credentials are configured.
