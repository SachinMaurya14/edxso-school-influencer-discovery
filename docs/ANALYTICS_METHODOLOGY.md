# EDXSO — Discovery Analytics Methodology

## Purpose & Data Grounding

The Discovery Analytics workspace (`/app/analytics`) is powered by `GET /api/discovery/runs/:runId/analytics` and `server/intelligence/analyticsService.ts`, rendered via lazy-loaded Recharts (`recharts`) charts plus an accessible tabular data view.

Every metric is derived strictly from the active session's stored `DiscoveryRunResult`, `RunAnalysisResult`, shortlist IDs, and review decisions. No placeholder metrics, external benchmarks, or Phase 09 offline IR metrics (`Precision@K`, `Recall@K`, `NDCG@K`, `MAP`) are displayed.

## Scope Separation

- **Complete Run Totals (`runSummary`, `postCoverage`, `crossPostParticipation`):** Always reflect the complete active discovery run so source coverage and cross-post participation cannot be misinterpreted as whole-run totals when profile filters are active.
- **Filtered Profile Analytics (`relevanceDistribution`, `categoryDistribution`, `evidenceConfidence`, `dimensionAnalytics`):** Support filtering by population scope (`all`, `ranked`, `shortlisted`), primary category, relevance band, and source post. The UI clearly states the exact filtered vs. whole-run profile count.

## Metric Definitions

### 1. Relevance Score Distribution
- Mutually exclusive bins: `0–19`, `20–39`, `40–59`, `60–79`, `80–100`.
- **Null-Score Separation:** Profiles with `relevanceScore === null` (insufficient context, failed analysis, or extraction-only runs) are excluded from score bins, mean, median, and scatter plots, and reported separately as `unrankedCount`.

### 2. Primary & Multi-Label Secondary Categories
- Each analysed profile has exactly one `primaryCategory` (`sum(primaryCount) === analysedCount`).
- Secondary categories are multi-label (`secondaryCount` may sum to more than `analysedCount`) and are explicitly distinguished in chart legends and footnotes.
- Clicking a primary category bar navigates to `/app/people?category=<categoryId>`.

### 3. Evidence Confidence & Scatter Plot
- Evidence confidence (`0–100`, bands `high` / `moderate` / `limited`) measures source completeness and consistency independently from semantic relevance.
- The Relevance-vs-Confidence scatter plot maps each ranked profile (`X = evidenceConfidence.index`, `Y = relevanceScore`) and opens `/app/people?profileId=<profileId>` on click.

### 4. 5-Dimension Scoring Breakdown
- Reports both **Weighted Contribution (points)** and **Normalized Value (0–1 / 0–100%)** across all five weighted dimensions (`school_ecosystem_relevance`, `decision_maker_access`, `multi_school_involvement`, `target_role_alignment`, `topic_engagement_relevance`).
- Explicitly separates `assessableCount` from `missingOrUnknownCount`, displaying average weighted points over assessable profiles alongside the average across all ranked profiles.

### 5. Post Engagement & Source Coverage
- Dynamically calculates supported retrieval coverage **strictly over posts with a known comment total** (`knownCommentTotal !== null`).
- Posts with `knownCommentTotal === null` (unknown total) are explicitly excluded from the numerator and denominator and disclosed (`knownTotalPostsExcluded`). On the default `K12 B2B Sales` synthetic fixture, this yields `34/47` (`72.3%`) across 4 known-total posts with 1 unknown-total post excluded.

### 6. Cross-Post Participation & Post-to-Post Overlap Matrix
- Buckets resolved professionals by distinct selected posts (`1 post`, `2 posts`, `3+ posts`), never conflating repeated comments on the same post with multi-post engagement.
- The symmetric `N × N` overlap matrix reports each post's unique resolved commenters on the diagonal and shared commenters between pairs of selected posts off-diagonal.
