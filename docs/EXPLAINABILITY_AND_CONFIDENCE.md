# EDXSO — Explainability & Evidence Confidence

## 1. Strict Separation of Relevance vs Evidence Confidence

EDXSO computes and displays two distinct quantities for every profile:
1. **Semantic Relevance Score (`0–100` or `null`)**: Measures how strongly the supplied occupational evidence aligns with target K-12 school-ecosystem personas and the active topic.
2. **Evidence Confidence Index (`0–100`, `high` / `moderate` / `limited`)**: A transparent **heuristic index** measuring how complete, consistent, and unambiguous the supplied evidence is. It is **not** a calibrated Bayesian probability.

### Evidence Confidence Safeguards
- **Comment repetition does not inflate confidence:** Posting 5 comments on a thread yields the exact same confidence index as posting 1 comment.
- **Source comment coverage is disclosed separately:** Partial comment coverage on a LinkedIn post is reported at the run/post level and is never conflated with individual profile evidence confidence.
- **Field conflicts reduce confidence and route to manual review:** Any preserved Phase 05 `fieldConflicts` incur a confidence penalty, surface explicit conflict warnings, and set `manualReviewRecommended = true`.
- **Ambiguous classification margin routes to manual review:** Narrow positive-vs-negative semantic separation reduces confidence and recommends human inspection.

## 2. Source-Grounded Explanations & Honest Scope

Every ranked profile explanation (`explanationBuilder.ts`) is constructed strictly from verified source fields and deterministic dimension contributions:
- **Verbatim `EvidenceReference` objects** cite exact `sourceRecordId`, `sourceField`, verbatim `excerpt`, and `claimType` (`explicit_source_fact` vs `semantic_inference`).
- **Clear epistemic boundary:** Commenting on a post demonstrates discussion engagement only; explanations never claim verified personal relationships with school decision-makers unless explicitly evidenced in supplied source records.
- **Aggregation transparency:** The 5-dimension score breakdown explains the deterministic weighted formula over contrastive cosine similarities — not internal Transformer attention weights. Cosine similarities are geometric vector alignments, not probabilities.

## 3. Live Evidence Traceability Verification & Manual Review Separation (Phase 07)

- **Verified Citations:** `GET /api/discovery/runs/:runId/analysis/:profileId` runs `verifyEvidenceTraceability()` against the active discovery run's stored `posts`, `comments`, and `profile.sourceRecordIds`. Every resolved reference links directly to its source post or record; any unresolved reference triggers an explicit unresolved-reference error banner inside the Evidence Dossier rather than being silently dropped.
- **Human Review Independence:** Analysts can record session-scoped review decisions (`not_reviewed`, `relevant_for_review`, `needs_evidence`, `not_shortlisted`) and bounded plain-text notes (up to `500` characters) inside the Evidence Dossier or Shortlist. Manual review actions never overwrite AI relevance scores, categories, or heuristic confidence indices.
