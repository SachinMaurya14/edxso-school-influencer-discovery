# EDXSO — Modular Data Provider Architecture

## 1. Purpose & Design Principles

Phase 04 introduces a modular, server-side data acquisition layer that decouples EDXSO's future discovery, deduplication, and semantic AI stages (Phases 05–06) from the underlying data source. Every provider implements the shared asynchronous `DataProvider` interface (`server/providers/types.ts`), declaring explicit capabilities, limitations, provenance, and completeness semantics.

Core principles:
1. **No Unauthorised Scraping:** EDXSO strictly prohibits unauthorised LinkedIn scraping, authentication bypass, CAPTCHA bypass, browser-cookie harvesting, and proxy circumvention.
2. **Zero Silent Fallbacks:** Unsupported or unconfigured providers throw typed `ProviderUnsupportedError` errors and never silently substitute synthetic test data.
3. **Explicit Provenance:** Synthetic fixtures (`authorisationStatus: "synthetic_test"`) and user-supplied datasets (`authorisationStatus: "user_asserted"`) are permanently tagged and never presented as independently verified live LinkedIn records.
4. **Session-Isolated Bounded Storage:** Validated datasets live in a dedicated server-side `BoundedDatasetStore` keyed strictly to the visitor's `HttpOnly` anonymous session cookie (`edxso_sid`).

---

## 2. Implemented Providers (`server/providers/`)

| Provider ID | Source Type | Readiness | Capabilities | Limitations |
| :--- | :--- | :--- | :--- | :--- |
| `labelled_test_dataset` (`TestDatasetProvider`) | `synthetic_test` | Available offline | `listPosts`, `listComments`, `listProfiles`, `pagination`, `completenessReporting`, `fixtureInspection` | Synthetic archetypes and reserved `.invalid` URLs only. Never represents real LinkedIn members. |
| `authorised_import` (`ImportDatasetProvider`) | `authorised_import` | Ready for JSON/CSV upload | `listPosts`, `listComments`, `listProfiles`, `pagination`, `completenessReporting`, `datasetImport` | Authorisation and completeness are user-asserted (not independently verified). Imported URLs are stored as references only and never fetched. |
| `authorised_api` (`LicensedApiProviderContract`) | `licensed_provider` | Not configured | All live retrieval capabilities `false` | Throws `ProviderUnsupportedError` (`501 PROVIDER_NOT_CONFIGURED`). Issues zero external requests. |

---

## 3. Synthetic Test Dataset (`data/fixtures/k12-discovery-test-dataset.json`)

The deterministic synthetic fixture (`schemaVersion: "1.0.0"`, `datasetId: "edxso-fixture-k12-v1"`) is separate from the small Phase 01/02 landing-page illustration sample.

- **Exact Validated Counts:** `21` synthetic posts, `101` synthetic comment events, `54` synthetic professional profiles.
- **Topic Coverage:**
  - `6` recent posts (within 30 days of `referenceTimestamp: "2026-12-01T12:00:00Z"`) specifically covering **`K12 B2B Sales`** (exceeding the 5-post target for Phase 05 evaluation).
  - `2` recent posts each on **School leadership**, **School procurement**, **Education consulting**, **EdTech partnerships**, and **School network development**.
  - `2` recent unrelated control posts (Maritime logistics; Specialty coffee) to test irrelevant-topic rejection.
  - `3` older historical posts (`2026-06-15`, `2026-02-10`, `2025-10-04`) to test date-window filtering.
- **Completeness Distribution:** `12` complete (including 1 genuine 0-comment post), `4` partial, `3` unknown, `2` unavailable (0 comments).
- **Professional Archetypes & Edge Cases:** Covers all 16 evaluation archetypes (school consultants, former principals, school directors, owners, trustees, education entrepreneurs, network professionals, multi-school academic advisors, institutional partnership leads, procurement advisors, general sales, software engineers, students, individual tutors, unrelated business professionals, and sparse/insufficient-context profiles), plus semantically relevant non-keyword roles, misleading keyword traps (`Principal Cloud Architect`, `Director of School of Mixology`, `Trust & Estate Consultant`, `Enterprise B2B Sales Director`), distinct individuals sharing the same name (`Jordan Patel (Synthetic)`), missing optional fields, multi-comment same-post threads, cross-post commenters, and equivalent URL variants (`prof-syn-53`, `prof-syn-54`) preserved for Phase 05 deduplication testing.
- **Zero Embedded AI Scores:** Fixture profiles contain no precomputed AI relevance scores so future Phase 06 semantic scoring remains genuinely unbiased.
- **Deterministic Reference Clock:** All timestamps are anchored to `referenceTimestamp: "2026-12-01T12:00:00Z"` rather than silently rewritten at runtime.

---

## 4. Retrieval Completeness Semantics

EDXSO tracks four explicit retrieval completeness statuses (`RetrievalCompletenessSchema`):

- **`complete`:** Source reports complete enumeration with no unresolved pages or missing comments. Validated against `knownCommentTotal` when present (`retrievedCommentCount` must equal `knownCommentTotal`).
- **`partial`:** Some comment events are present, with evidence of omitted pages or truncated retrieval (`retrievedCommentCount < knownCommentTotal`).
- **`unknown`:** Source does not supply sufficient metadata to verify completeness. Omitted `commentCompleteness` on imported records defaults to `unknown` (never automatically `complete`).
- **`unavailable`:** Comment records could not be accessed (`retrievedCommentCount` must be `0`).

Contradictory declarations (e.g., `retrievedCommentCount > knownCommentTotal`, `complete` with `retrieved < knownTotal`, or `unavailable` with `retrieved > 0`) trigger fatal `COMPLETENESS_CONTRADICTION` errors under the atomic strict import policy.

---

## 5. Session Storage Limits, Ownership & Cleanup (`server/data/datasetStore.ts`)

Lightweight metadata (`ActiveDatasetSummary`) lives in `WorkspaceSessionState` (`128 KiB` cap), while validated canonical records and staged validation candidates live in `BoundedDatasetStore`:

- **Max Upload Size:** `5 MiB` (`5,242,880` bytes; `5.5 MiB` Express JSON envelope ceiling on `/api/datasets/import/validate` only; `64 KiB` everywhere else).
- **Per-Dataset Record Ceilings:** `500` posts, `10,000` comments, `5,000` profiles.
- **Memory Accounting:** Estimated memory footprint scales raw serialized JSON by `1.6x` to account for V8 parsed object overhead.
- **Per-Session Budget:** `12 MiB` (active dataset + up to 3 staged pending validation candidates).
- **Global Budget:** `64 MiB` across all active sessions.
- **Expiration & Cleanup:** Sliding `30-minute` dataset TTL synced with session activity; `10-minute` TTL on session-bound validation tokens. Clearing a session (`DELETE /api/session`), session TTL expiry, or capacity eviction automatically calls `datasetStore.deleteBySession(sessionId)`.

---

## 6. Implemented Phase 04 HTTP Endpoints

| Method & Path | Purpose | Protection |
| :--- | :--- | :--- |
| `GET /api/providers` | List all 3 providers, capabilities, active status, and storage limits | Session-aware read |
| `GET /api/providers/test/metadata` | Inspect validated offline synthetic fixture metadata & sample records | Offline read |
| `GET /api/datasets/templates/:format` | Download example `json` or `csv` import template | Read |
| `POST /api/datasets/test/activate` | Activate synthetic fixture for calling session | `HttpOnly` cookie + same-origin |
| `POST /api/datasets/import/validate` | Parse, normalise, validate JSON/CSV & stage expiring validation token | `HttpOnly` cookie + same-origin + `application/json` + 5.5 MiB cap |
| `POST /api/datasets/import/commit` | Atomically activate a session-owned validated dataset candidate | `HttpOnly` cookie + same-origin + replacement confirmation |
| `GET /api/datasets/current` | Retrieve active dataset metadata & validation report for calling session | `HttpOnly` session ownership |
| `GET /api/datasets/current/posts` | Paginated source posts (`page`, `pageSize`) | `HttpOnly` session ownership |
| `GET /api/datasets/current/comments` | Paginated source comments (`page`, `pageSize`) | `HttpOnly` session ownership |
| `GET /api/datasets/current/profiles` | Paginated source profiles (`page`, `pageSize`) | `HttpOnly` session ownership |
| `DELETE /api/datasets/current` | Remove active dataset for calling session | `HttpOnly` cookie + same-origin |

---

## 7. Compliant Production Integration Path (Licensed / Official API)

EDXSO does not scrape LinkedIn because scraping violates platform terms, introduces legal and privacy liabilities, breaks unpredictably, and risks harvesting unpermitted personal data. To enable `LicensedApiProviderContract` in a production deployment:

1. Execute an official API agreement or commercial data-licensing contract with an authorised B2B intelligence provider permitting post-engagement and professional-profile queries.
2. Document exact permitted fields, retention rules, rate limits, and data-processing agreements (DPAs) before sending personal data to any downstream AI service.
3. Configure provider credentials exclusively via server-side environment variables (never exposed to browser bundles or client UI).
4. Implement a concrete adapter conforming to `DataProvider` (`server/providers/types.ts`) with genuine pagination, explicit rate-limit backoff, and source-verified completeness reporting, registering it in `ProviderRegistry` without modifying the downstream Phase 05–08 pipeline.

---

## 8. Phase 05 Discovery Engine Consumption

Starting in Phase 05, `DiscoveryService` (`server/discovery/discoveryService.ts`) executes Stages 01–03 strictly through `DataProvider` (`getDatasetMetadata`, `listPosts`, `listComments`, `listProfiles`) using bounded pagination (`traverseProviderPages`). Both `TestDatasetProvider` and `ImportDatasetProvider` execute through the identical engine with zero provider-specific branching inside matching, selection, extraction, or identity resolution. `BoundedRunStore` shares the `64 MiB` global memory budget with `BoundedDatasetStore` and automatically invalidates session runs whenever the session's active dataset is replaced, removed, or expired. See `docs/DISCOVERY_ENGINE.md` and `docs/IDENTITY_RESOLUTION.md` for details.
