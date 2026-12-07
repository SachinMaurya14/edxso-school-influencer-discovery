# EDXSO — Ranking Methodology (`ranking-v1.0.0`)

## 1. Taxonomy (`taxonomy-v1.0.0`)

### Positive Target School-Ecosystem Categories (10)
1. `school_education_consultant` — School / Education Consultant
2. `former_principal_headteacher` — Former Principal / Headteacher
3. `school_director_leader` — School Director / Institutional Leader
4. `school_owner_proprietor` — School Owner / Proprietor
5. `education_trustee_governance` — Education Trustee / Governance
6. `education_entrepreneur` — Education Entrepreneur
7. `school_network_partnerships` — School Network / Partnerships
8. `multi_school_advisor` — Multi-School Academic / Ops Advisor
9. `school_procurement_decision_support` — School Procurement / Decision Support
10. `other_school_ecosystem_professional` — Other School Ecosystem Professional

### Negative & Uncertain Categories (7)
- `unrelated_sales_professional`
- `unrelated_technology_professional`
- `student_early_career`
- `individual_tutor`
- `unrelated_business_professional`
- `insufficient_professional_context` (abstention when no substantive occupational fields exist)
- `conflicting_professional_evidence`

## 2. Contrastive Multi-Prototype Classification

For each assessable profile's L2-normalized 384-dim `occupationalVector`:
- Category similarity combines `0.60 × mean(top-2 prototype cosines) + 0.40 × centroid cosine`.
- The best positive school-ecosystem category is compared contrastively against the best negative non-target baseline.
- Profiles with narrow positive-vs-negative margins are flagged `classificationAmbiguous = true` for manual review.
- Secondary positive categories within a tight similarity margin are surfaced without erasing the primary class.

## 3. Five-Dimension Relevance Aggregation

Weights are validated to sum strictly to `1.00`:

| Dimension | Weight | Contrastive Signal |
| --- | --- | --- |
| School Ecosystem Relevance | `35%` | Occupational embedding vs school-ecosystem positive & non-school negative anchors |
| Decision-Maker Access | `25%` | Occupational embedding vs principal/board/trustee advisory anchors vs non-leadership baseline |
| Multi-School Involvement | `20%` | Occupational embedding vs multi-academy/network/district anchors vs single-classroom/individual baseline |
| Target Role Alignment | `15%` | Best positive taxonomy category contrastive margin vs strongest competing negative class |
| Topic Engagement Relevance | `5%` | Commenter's own deduplicated comment embedding vs active search phrase embedding (never overrides occupational fit) |

### Conservative Missing-Evidence Policy
- Missing or unassessable dimensions receive `status: 'unknown'` and contribute `0` points (never optimistic imputation).
- `supportedScoreRange` (`min` to `max`) transparently bounds how much an unknown dimension could have shifted the score.
- Profiles lacking any substantive occupational fields (e.g. name + location only) abstain cleanly (`status: 'insufficient_evidence'`, `relevanceScore: null`, `rank: null`).

### Relevance Bands
- **High:** `>= 75`
- **Moderate:** `50` to `< 75`
- **Low:** `< 50`
- **Insufficient Evidence / Analysis Failed:** Unranked (`null` score)

## 4. Deterministic Ranking Order & Rank Immutability (Phase 07)

1. Ranked assessable profiles strictly precede unranked profiles (`insufficient_evidence`, then `failed`).
2. Descending `unroundedRelevanceScore`.
3. Descending heuristic `evidenceConfidence.index` for exact score ties.
4. Ascending `resolvedProfileId` as final stable tie-breaker.

### Phase 07 Results Presentation Invariants
- **Exact Score Reconciliation:** Across all ranked profiles, the sum of the 5 dimension `contribution` values reconciles with `unroundedRelevanceScore` (audited max discrepancy `0.000000`), and displayed `relevanceScore` equals `Math.round(unroundedRelevanceScore)`. Any `0.5×` non-target adjustment on Dimension 4 (`Target Role Alignment`) is explicitly disclosed in the Evidence Dossier.
- **Rank & Score Immutability:** Filtering, alternate sorting (`score_asc`, `confidence_desc`, `name_asc`, etc.), shortlisting, and session manual review decisions **never** mutate stored `rank` or `relevanceScore`. Score sorts always keep `relevanceScore === null` profiles after ranked profiles.

## 5. Phase 09 Held-Out Evaluation Audit (`ranking-v1.0.0`, Frozen)

- Frozen weights, thresholds, and prototypes were evaluated without modification on the `130`-record held-out synthetic benchmark (`data/evaluation/heldout.json`, `humanValidated: false`).
- Across all `130` held-out analyses, weighted dimension contributions reconciled to `unroundedRelevanceScore` with `maxScoreReconciliationError = 0` (`0` discrepancies), `611/611` evidence references resolved verbatim to source fields, and `8/8` sparse-context profiles abstained cleanly (`relevanceScore: null`, `rank: null`) with `0` accidental abstentions on relevant records.
- See `docs/EVALUATION_RESULTS.md` for full `M1` (BM25) vs `M2` (pure cosine) vs `M3` (production hybrid) ranking comparisons and deterministic bootstrap 95% confidence intervals.
