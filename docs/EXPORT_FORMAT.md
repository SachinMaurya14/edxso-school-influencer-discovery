# EDXSO — Traceable Export Format Specification (v1.0.0)

## Supported Export Endpoints

- `GET /api/discovery/runs/:runId/exports/preview` and `POST /api/discovery/runs/:runId/exports/preview` — Returns bounded metadata, exact exported vs. whole-run record counts, estimated file size, column list, and a 3-row sample before download.
- `POST /api/discovery/runs/:runId/exports/download` — Generates and returns the verified UTF-8 CSV or JSON artifact with safe `Content-Disposition`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.

## Available Download Formats

| Export Artifact | Format | Scope | Record Type | Description |
| :--- | :--- | :--- | :--- | :--- |
| Complete Discovery CSV | `csv` | `complete` | `professionals` | All resolved professionals with AI scores, 5 dimensions, confidence, and evidence links |
| Complete Discovery JSON | `json` | `complete` | `bundle` | Versioned (`1.0.0`) complete run bundle with full relational tables & analyses |
| Shortlist CSV | `csv` | `shortlist` | `professionals` | Shortlisted resolved professionals only |
| Shortlist JSON | `json` | `shortlist` | `bundle` | Referentially closed JSON bundle restricted to shortlisted profiles |
| Source Posts CSV | `csv` | `complete` | `posts` | Selected source posts with URLs, timestamps, and completeness status |
| Comment Events CSV | `csv` | `complete` | `comments` | Extracted comment events linked to `post_id` and `resolved_profile_id` |
| Relationships CSV | `csv` | `complete` | `relationships` | Bipartite `(post_id, resolved_profile_id)` edges with aggregated comment counts |
| Filtered People CSV / JSON | `csv` / `json` | `filtered` | `professionals` / `bundle` | Mirrors active People Explorer filter selection |

## JSON Bundle Contract (`schemaVersion: "1.0.0"`)

Top-level sections:
- `schemaVersion`: `"1.0.0"`
- `exportMetadata`: `exportId`, `exportedAt`, `scope`, `isSubset`, `appliedFilters`, `includeReviewNotes`, `recordCounts` (exported counts), `privacyDisclosure`
- `discoveryRun`: `runId`, `searchPhrase`, `matchingMode`, `recencyWindow`, `customDateRange`, `targetPostCount`, `referenceTimestamp`, `completedAt`, `extractionStatus`
- `sourceDataset`: `datasetId`, `datasetName`, `providerId`, `providerLabel`, `sourceType`, `isSynthetic`, `authorisationStatus`, `provenanceDisclosure`
- `extractionSummary`: `wholeRunCounts` (always reflects the complete run before any subsetting)
- `analysisSummary`: `analysisRunId`, `status` (`completed`, `partial`, `failed`, or `unavailable`), ranked/unranked and band counts
- `modelMetadata`: `modelId`, `modelRevision`, `embeddingAlgorithm`, `embeddingDimension`, `rankingConfigVersion` (or `null` for extraction-only runs)
- `rankingConfiguration` & `coverage`: 5-dimension weights, relevance band thresholds, and post/comment retrieval coverage summary
- `posts`, `professionals`, `comments`, `relationships`, `unresolvedCommenters`, `identityConflicts`, `analysisResults`
- `shortlist`: exported shortlisted profile IDs
- `userReviewDecisions`: manual review entries (free-text `note` omitted by default unless `includeReviewNotes: true`)
- `warnings`: deduplicated extraction, coverage, subset, and AI notices

For subset exports (`shortlist` or `filtered`), the server enforces **referential closure**: exported `posts`, `comments`, `relationships`, and `analysisResults` include only records referenced by the exported `professionals`, while `extractionSummary.wholeRunCounts` continues to reflect the complete run.

## CSV Conventions (RFC-4180 UTF-8)

- UTF-8 encoding with optional UTF-8 BOM (`\uFEFF`, enabled by default for Excel compatibility).
- `null` / missing numeric values (such as unranked `relevance_score` or `rank`) serialize as an empty string `""`, **never** `"0"`.
- Low-relevance and unranked profiles are preserved rather than silently dropped.
- Zero-match runs produce a documented metadata-only JSON or header-only CSV.

## Synthetic Relational Join Example

*The following example uses clearly labelled synthetic placeholder IDs to illustrate how all four CSV tables join cleanly.*

1. **`posts.csv`**
   - `discovery_run_id = "run_syn_001"`, `post_id = "post_syn_01"`, `post_author = "Synthetic Author A"`, `is_synthetic = true`
2. **`professionals.csv`**
   - `discovery_run_id = "run_syn_001"`, `profile_id = "prof_syn_07"`, `professional_name = "Synthetic Leader B"`, `relevance_score = 84`, `rank = 1`, `associated_post_ids = ["post_syn_01","post_syn_03"]`
3. **`relationships.csv`**
   - `discovery_run_id = "run_syn_001"`, `relationship_id = "rel_post_syn_01__prof_syn_07"`, `post_id = "post_syn_01"`, `resolved_profile_id = "prof_syn_07"`, `associated_comment_count = 2`, `associated_comment_ids = ["cmt_syn_11","cmt_syn_14"]`
4. **`comments.csv`**
   - `discovery_run_id = "run_syn_001"`, `comment_id = "cmt_syn_11"`, `post_id = "post_syn_01"`, `resolved_profile_id = "prof_syn_07"`, `permitted_comment_text = "Synthetic comment excerpt..."`

Joining on `(discovery_run_id, post_id)`, `(discovery_run_id, profile_id = resolved_profile_id)`, and `(discovery_run_id, comment_id)` allows external analysts to audit every AI score back to the exact source post and verbatim comment text.
