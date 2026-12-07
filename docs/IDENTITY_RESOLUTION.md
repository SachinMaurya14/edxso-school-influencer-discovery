# EDXSO — Phase 05 Identity Resolution & Source Traceability

## 1. Core Conservative Resolution Policy (`server/discovery/identityResolution.ts`)

EDXSO's identity resolution engine deduplicates commenter profiles across single and multiple discovered posts while strictly preventing false merges between distinct professionals:

- **Strong Signals Only:** Two source profile records are candidates for merging **only** when they share:
  1. An identical **offline canonicalised profile URL** (`canonicalProfileUrl`, produced by Phase 04's `normalizeAndValidateUrl` which strips `utm_*`, `trk`, `lipi`, `licu`, `trkInfo`, fragments, and trailing slashes and normalises LinkedIn hostnames without making any network requests), **or**
  2. An identical **provider-namespaced source identifier** (`${sourceProvider}::${sourceProfileId}`) provided neither record carries a conflicting canonical profile URL.
- **Forbidden Weak Merge Signals:** EDXSO **never** merges profiles on personal name, display name, role title, organisation, location, or headline similarity. Distinct individuals sharing the same name (e.g., the two `"Jordan Patel (Synthetic)"` profiles in the synthetic fixture) always remain separate `ResolvedProfessionalProfile` records with distinct IDs.
- **Deterministic Identifiers:** Resolved profile IDs are derived deterministically as `res-prof-<sha256-12>` from the canonical URL (when present) or provider-namespaced key so repeated runs over the same source data produce stable IDs.

---

## 2. Conflict Detection & Transitive-Merge Blocking

When merging records, the resolver explicitly guards against corrupted or inconsistent source identifiers:

1. **Conflicting URLs for the Same Source ID (`CONFLICTING_URLS_FOR_SOURCE_ID`):** If two records share a `sourceProfileId` within the same provider namespace but carry **different** non-null canonical profile URLs, they are **not merged**. Each record stays in its own resolved profile and an `IdentityConflictRecord` is emitted.
2. **Transitive Merge Blocking (`TRANSITIVE_MERGE_BLOCKED`):** If record `A` and record `B` would connect transitively across groups whose canonical URLs conflict, the resolver refuses the unsafe transitive union, records a `TRANSITIVE_MERGE_BLOCKED` conflict, and keeps the conflicting identities separate.
3. **Conflicting Professional Field Values (`CONFLICTING_FIELD_VALUES`):** When two validly merged records (e.g., equivalent canonical LinkedIn URLs) disagree on non-empty values for `name`, `currentRole`, `organisation`, `location`, `headline`, or `aboutSummary`, EDXSO does **not** silently overwrite one value with another:
   - The deterministic primary value (first non-empty value in canonical source-ID sort order) populates the top-level field.
   - All distinct observed values with their exact `sourceProfileIds` are preserved in `profile.fieldConflicts: FieldConflict[]` and recorded in `run.identityConflicts`.

---

## 3. Professional Field Reconciliation & Missing Data Policy

- **Missing-Field Fill Without Fabrication:** If one merged variant omits an optional field (e.g., `location: null` or missing `organisation`) and another merged variant supplies an explicit non-empty value, the resolved profile adopts the explicit value and records which `sourceProfileId` contributed it.
- **No Fabricated Attributes:** When no merged source record supplies `location`, `currentRole`, `organisation`, `headline`, or `aboutSummary`, the field remains `null` and `profileDataCompleteness` accurately reflects `"complete"`, `"partial"`, or `"minimal"`.
- **Source-Supplied vs. AI-Inferred Indicators:** Any `sourceSuppliedIndicators` provided by the dataset are kept distinct from AI-inferred categories; no AI-inferred school-ecosystem categories or scores are generated in Phase 05.

---

## 4. Unresolved Commenter Handling

If a comment event references a missing or unresolvable profile ID (or contains no strong identity fields):
- The comment event is **never** silently discarded — it remains in `run.comments` and contributes to `retrievedCommentEvents` and the parent post's `retrievedCommentCount`.
- An explicit `UnresolvedCommenterRecord` is added to `run.unresolvedCommenters` referencing the `commentId`, `postId`, `sourceProfileId` (if any), and reason (`MISSING_PROFILE_REFERENCE` / `INSUFFICIENT_IDENTITY_SIGNALS`).
- `post.unresolvedCommenterCount` and `counts.unresolvedCommenterRecords` surface the exact count in the Discovery Summary, Discovered Posts table, and Overview.

---

## 5. Source Traceability & Post-to-Commenter Relationship Graph (`server/discovery/relationshipBuilder.ts`)

Every `ResolvedProfessionalProfile` preserves full audit lineage:
- `sourceProfileIds`: All merged provider profile IDs.
- `originalProfileUrls` + `canonicalProfileUrl`: Original unedited URLs alongside the offline canonical form.
- `identityEvidence`: Merge strategy (`single_record`, `canonical_url_match`, `source_id_match`), `mergedRecordCount`, and exact merge reason.
- `associatedPostIds`: Sorted distinct IDs of discovered posts where the professional commented.
- `associatedCommentIds`: All extracted comment-event IDs authored by the resolved profile across selected posts.

### Relationship Contract (`DiscoveryRelationshipRecord`)
- One unique `(resolvedProfileId, postId)` relationship record is generated per professional-post pair regardless of how many comments that person posted on the thread.
- Repeated comments on the same post increment `commentCount` and append to `commentIds` on the single relationship record (preserving `firstCommentedAt` and `lastCommentedAt`).
- **Evidence Boundary:** A post-to-commenter relationship establishes **engagement with a source post only**. It does **not** claim or fabricate an established business relationship with school decision-makers.
- This validated relationship contract directly feeds Phase 06 (semantic scoring context) and Phase 08 (interactive network graph visualisation).
