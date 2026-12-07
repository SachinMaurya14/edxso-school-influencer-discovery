# EDXSO — Authorised Dataset Import Format (v1.0.0)

EDXSO accepts authorised, user-supplied datasets in **JSON** or **RFC-4180 CSV** format via `/app/data-sources`. Downloadable working templates are served directly at:
- `GET /api/datasets/templates/json` (`edxso-import-template-v1.json`)
- `GET /api/datasets/templates/csv` (`edxso-import-template-v1.csv`)

---

## 1. Authorisation & Responsible Handling Rules

- Every import requires an explicit **user-asserted authorisation acknowledgement** confirming lawful possession and permitted evaluation use.
- EDXSO labels imported data as **`user_asserted`** (never independently verified) and stores it strictly inside the visitor's temporary, isolated server session.
- **No Automatic Fetching (SSRF Prevention):** Supplied LinkedIn or external URLs are parsed offline for syntax, scheme safety, and canonicalisation only. EDXSO never issues HTTP requests to imported URLs.
- **Atomic Strict Import Policy:** Any fatal validation error rejects the entire candidate import and **preserves the currently active valid dataset** untouched. Missing optional professional fields (`role`, `organisation`, `location`, `headlineOrSummary`) emit warnings and remain `null` without rejecting valid records.

---

## 2. JSON Import Format (`schemaVersion: "1.0.0"`)

Root object keys:
- `schemaVersion` *(required)*: Must be `"1.0.0"`.
- `datasetName` *(optional)*: Display label (max 160 chars).
- `sourceName`, `sourceDescription`, `sourceRetrievedAt` *(optional)*: Provenance metadata.
- `posts` *(required array, 1–500 items)*
- `profiles` *(required array, 0–5,000 items)*
- `comments` *(required array, 0–10,000 items)*

### Post Record Fields
| Field | Required | Rules |
| :--- | :--- | :--- |
| `id` | Yes | Unique non-empty string (max 240 chars) |
| `postUrl` (or `url`) | Yes | Explicit `http://` or `https://` URL (max 2,048 chars; no credentials, no `javascript:`/`data:`) |
| `authorName` (or `author`) | Yes | Non-empty string (max 240 chars) |
| `publishedAt` | Yes | Valid ISO 8601 date (`YYYY-MM-DD`) or timestamp (`YYYY-MM-DDTHH:mm:ssZ`) |
| `contentSnippet` (or `snippet`) | Yes | Non-empty permitted text snippet (max 1,500 chars) |
| `sourcePostId`, `authorProfileUrl` | No | Optional source ID and valid URL |
| `knownCommentTotal` | No | Non-negative integer or `null` |
| `commentCompleteness` | No | `complete`, `partial`, `unknown`, or `unavailable` (defaults to `unknown`) |
| `completenessNote` | No | Optional explanatory note (max 400 chars) |

### Profile Record Fields
| Field | Required | Rules |
| :--- | :--- | :--- |
| `id` | Yes | Unique non-empty string (max 240 chars) |
| `profileUrl` (or `url`) | Yes | Explicit `http://` or `https://` URL |
| `name` | Yes | Non-empty professional name (max 240 chars) |
| `currentRole` (or `role`) | No | Nullable string (max 240 chars); missing emits warning |
| `organisation` (or `organization`) | No | Nullable string (max 240 chars); missing emits warning |
| `location` | No | Nullable string (max 240 chars); never fabricated |
| `headlineOrSummary` (or `summary`) | No | Nullable string (max 2,000 chars) |
| `professionalEvidence` | No | Nullable string (max 2,000 chars) |

### Comment Record Fields
| Field | Required | Rules |
| :--- | :--- | :--- |
| `id` | Yes | Unique non-empty string (max 240 chars) |
| `postId` | Yes | Must reference an existing `posts[].id` |
| `commenterProfileId` (or `profileId`) | Yes | Must reference an existing `profiles[].id` |
| `content` (or `commentText`) | Yes | Non-empty permitted comment text (max 2,000 chars) |
| `publishedAt` | No | Valid ISO 8601 timestamp or `null` |
| `parentCommentId` | No | If supplied, must reference an existing comment on the same `postId` |

---

## 3. Denormalised CSV Import Format (RFC-4180)

EDXSO parses CSV files using `csv-parse/sync` with full support for:
- UTF-8 encoding and UTF-8 BOM (`\uFEFF`)
- Quoted fields, commas inside quoted values, escaped double quotes (`""`), and multiline quoted fields
- Both `CRLF` and `LF` line endings

Each row represents a comment event linked to a post and commenter profile. To import a post with **zero available comments** (e.g., `unavailable` or 0-comment post), include a **post-only row** with all comment and profile cells left blank.

### Required CSV Headers
`post_id`, `post_url`, `post_author` *(alias: `author`)*, `post_published_at` *(alias: `published_at`)*, `post_snippet` *(alias: `snippet`)*

### Optional CSV Headers & Supported Aliases
- Comments: `comment_id`, `comment_text`, `comment_published_at`, `parent_comment_id`
- Profiles: `profile_id` *(`commenter_id`)*, `profile_url` *(`commenter_url`)*, `profile_name` *(`commenter_name`)*, `role` *(`current_role`)*, `organisation` *(`organization`)*, `location`, `professional_summary` *(`headline`, `summary`)*, `professional_evidence`
- Provenance & Completeness: `source_name`, `comment_completeness`, `known_comment_total`

### Entity Reconciliation & Conflict Handling
- Repeated rows sharing the same `post_id` or `profile_id` with identical metadata are reconciled into a single canonical post/profile entity without duplication.
- If two rows share the same `post_id` or `profile_id` with **conflicting metadata** (e.g., different `post_author`, `post_url`, `profile_name`, or `organisation`), validation fails with an actionable `METADATA_CONFLICT` error identifying the conflicting row rather than silently picking an arbitrary value.
- **Phase 04 vs Phase 05 Distinction:** Phase 04 reconciles repeated identical source identifiers within an import file and canonicalises URLs while preserving original URLs. Full cross-post commenter identity resolution and deduplication across equivalent URL representations belongs to **Phase 05**.

---

## 4. Normalisation & Validation Guarantees

- **Text:** Trimmed, Unicode NFC normalised, NUL bytes stripped, empty strings converted to `null` for optional fields, strict max-length enforcement.
- **Dates:** Validated against real calendar dates (rejecting rollovers such as `2026-02-31`) and normalised to ISO 8601 UTC strings.
- **LinkedIn URL Canonicalisation:** Validates actual parsed hostname (`linkedin.com`, `*.linkedin.com`, `linkedin.invalid`, `*.linkedin.invalid`), strips known tracking query parameters (`utm_*`, `trk`, `trkinfo`, `lipi`, `licu`, `refid`, `trackingid`, `originalsubdomain`), preserves case-sensitive path segments and identity parameters, and retains `originalUrl` verbatim alongside `canonicalUrl`.
- **Prototype Pollution Guard:** Rejects any JSON object containing `__proto__`, `constructor`, or `prototype` keys.
