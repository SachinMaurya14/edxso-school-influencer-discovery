# EDXSO — Export Security & Data Hygiene

## Threat Model & Safeguards

### 1. Spreadsheet Formula-Injection Neutralization (CSV)
- Untrusted text cells in CSV exports (profile names, roles, organisations, comment bodies, snippets, review notes) are sanitized by `neutralizeCsvFormula` (`server/exports/csvSerializer.ts`).
- Any text value beginning with optional control/whitespace characters followed by `=`, `+`, `-`, `@`, or starting with `\t` or `\r` is prefixed with a single apostrophe (`'`) so spreadsheet applications render it as literal text rather than an executable formula.
- Trusted numeric columns (`relevance_score`, `rank`, `distinct_post_count`, `comment_count`, etc.) remain unprefixed numeric literals, and `null` values serialize as empty strings.
- Structured JSON exports preserve exact verbatim source text without mutation.

### 2. Safe Filenames & HTTP Download Headers
- Download filenames are generated strictly server-side via `buildSafeExportFilename` (`server/exports/exportValidation.ts`), stripping path traversal, control characters, and non-alphanumeric symbols.
- Every download response sets:
  - `Content-Type: text/csv; charset=utf-8` or `application/json; charset=utf-8`
  - `Content-Disposition: attachment; filename="<sanitized>"`
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: no-store`

### 3. Session Isolation, Origin Checks & Concurrency Protection
- All export endpoints enforce `HttpOnly` cookie session ownership (`resolveAuthenticatedSession`) and verify the requested `runId` belongs to the authenticated session (`404` for cross-session access).
- `POST /api/discovery/runs/:runId/exports/preview` and `POST /api/discovery/runs/:runId/exports/download` enforce same-origin checks (`verifySameOriginMutation`) and `application/json` content-type validation (`requireJsonContentType`).
- `ExportConcurrencyGuard` restricts each session to one active export generation at a time (`429 EXPORT_ALREADY_IN_PROGRESS` on overlap) and always releases locks in a `finally` block.

### 4. Bounded Payloads & Staleness Protection
- Generated artifacts are bounded to `10 MiB` (`MAX_EXPORT_BYTES`); oversized payloads are rejected with `413 EXPORT_TOO_LARGE`.
- Requests may supply `expectedDatasetId` and `expectedAnalysisRunId`. If the session dataset or analysis has changed since the UI loaded, the server returns `409 STALE_EXPORT_CONTEXT` rather than exporting mismatched data.
- Requesting an empty shortlist export returns `400 EMPTY_SHORTLIST_EXPORT`.

### 5. Secret & Privacy Hygiene
- Exports never include `edxso_sid` cookies, internal server paths, environment variables, API keys, raw Transformer embedding vectors, or unselected records from the source dataset pool.
- Free-text session review notes are **excluded by default** (`includeReviewNotes: false`) and included only when explicitly opted in by the user.
