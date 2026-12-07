# EDXSO — Phase 06 Semantic AI Implementation Verification Audit

**Audit Scope:** Mandatory pre-Phase 07 verification of the Phase 06 semantic AI engine (`server/ai/`) against the canonical synthetic test fixture (`data/fixtures/k12-discovery-test-dataset.json`) for the default evaluation phrase **`K12 B2B Sales`**.

> **Honest Scope Disclosure:** This audit verifies deterministic execution, mathematical score reconciliation, evidence traceability, abstention behaviour, and semantic sanity on EDXSO's synthetic evaluation fixture. It is **not** an independent Information Retrieval benchmark (`Precision@K`, `Recall@K`, `NDCG@K`, `MAP`), which remains scheduled for Phase 09.

## 1. Runtime & Model Configuration Verified

- **Model ID:** `Xenova/all-MiniLM-L6-v2`
- **Pinned Revision:** `751bff37182d3f1213fa05d7196b954e230abad9`
- **Quantisation & Runtime:** `dtype: "q8"` on server-side CPU (`@huggingface/transformers` + ONNX Runtime)
- **Embedding Dimension:** `384` (L2-normalised mean-pooled embeddings)
- **Taxonomy & Ranking Config:** `taxonomy-v1.0.0` / `ranking-v1.0.0`
- **Client Bundle Isolation:** Zero `@huggingface/transformers` or `onnxruntime` modules bundled in `dist/assets/*.js`

## 2. Extraction & Semantic AI Pipeline Counts (`K12 B2B Sales`)

| Metric | Verified Value |
| --- | --- |
| Source Fixture Posts Scanned | `21` |
| Eligible Matching Posts (`strict_phrase`, `30d`) | `6` |
| Selected Discovered Posts (cap `5`) | `5` |
| Comment Coverage Across Selected Posts | `2` complete, `2` partial, `1` unknown |
| Retrieved Comment Events | `41` (`0` duplicates) |
| Resolved Unique Profiles | `34` (`2` merged identities, `0` unresolved commenters) |
| Unique Profile–Post Relationships | `39` |
| Analysed & Ranked Profiles | `33` (`4` high `>=75`, `17` moderate `50–74`, `12` low `<50`) |
| Insufficient Evidence (Abstained, Unranked) | `1` (`Alex Morgan (Synthetic #47)`, score `null`, rank `null`, confidence `4/100`) |
| Failed Per-Profile Analyses | `0` |
| Profiles Flagged for Manual Review | `3` |
| Model Inference Duration | `691.67 ms` (`2403.18 ms` total including cold model load) |

## 3. Mathematical Reconciliation & Traceability Integrity

- **5-Dimension Contribution Sum vs `unroundedRelevanceScore`:**
  - Maximum absolute reconciliation discrepancy across all 33 ranked profiles: **`0.000000`** (`maxReconcileErr = 0`).
  - Displayed integer rounding mismatches (`Math.round(unroundedRelevanceScore) !== relevanceScore`): **`0`**.
  - Profiles receiving the documented `0.5×` non-target adjustment on Dimension 4 (`Target Role Alignment`): **`9`** (clearly disclosed inside the Phase 07 Evidence Dossier).
  - Profiles with at least one `unknown` dimension (`0` conservative contribution, bounded `supportedScoreRange`): **`1`**.
- **Source Evidence Traceability:**
  - Total `EvidenceReference` citations verified across all 34 profiles: **`166 / 166` resolved (`0` broken references)** against `profile.sourceRecordIds`, `run.comments`, and `run.posts`.
  - Phase 07 adds live runtime verification via `verifyEvidenceTraceability()` so any broken reference is explicitly flagged with an error banner rather than silently hidden.

## 4. Audited Ranking Distribution (`K12 B2B Sales`)

### Top 10 Ranked Professionals

| Rank | Name | Role & Organisation | Primary Category | Score (Unrounded) | Confidence |
| --- | --- | --- | --- | --- | --- |
| `#1` | Omar Farooq (Synthetic #23) | Head of Institutional Partnerships (K-12), Global Schools Alliance | `school_network_partnerships` | `80` (`80.31`) | `100` |
| `#2` | Dr. Evelyn Harper (Synthetic #20) | Multi-School Academic Advisor, Heartland Schools Cooperative | `multi_school_advisor` | `80` (`79.53`) | `100` |
| `#3` | Jordan Patel (Synthetic) | School Network Procurement Advisor, Crown Academy Schools Trust | `school_procurement_decision_support` | `78` (`77.61`) | `100` |
| `#4` | Priya Subramanian (Synthetic #03) | School Transformation Consultant, Beacon Learning Advisors | `school_education_consultant` | `75` (`74.60`) | `100` |
| `#5` | Hannah Lindqvist (Synthetic #05) | Principal Emeritus & Governance Fellow | `former_principal_headteacher` | `74` (`74.46`) | `100` |
| `#6` | Rebecca Thorne (Synthetic #51) | Independent K-12 Governance Consultant | `education_trustee_governance` | `74` (`73.51`) | `89` |
| `#7` | Farah Siddiqui (Synthetic #31) | District Implementation Architect | `multi_school_advisor` | `72` (`72.47`) | `100` |
| `#8` | Arthur Pendelton (Synthetic #04) | Former High School Principal & Leadership Mentor | `former_principal_headteacher` | `69` (`68.96`) | `100` |
| `#9` | Sanjay Verma (Synthetic #18) | Head of School Network Operations | `school_procurement_decision_support` | `68` (`68.50`) | `98` |
| `#10` | Rachel Brooks-Kerr (Synthetic #17) | VP of School Network Development | `school_network_partnerships` | `68` (`68.01`) | `100` |

### Bottom 6 Records (Non-Target Separation & Abstention Gate)

| Rank | Name | Primary Category | Score | Confidence | Notes |
| --- | --- | --- | --- | --- | --- |
| `#29` | Victor Ramirez (Synthetic) | `unrelated_sales_professional` | `7` | High | Non-K12 sales separated cleanly |
| `#30` | Kevin Park (Synthetic) | `unrelated_technology_professional` | `6` | High | Unrelated software engineering separated |
| `#31` | Samira Haddad (Synthetic) | `individual_tutor` | `6` | High | Individual tutoring separated from multi-school influence |
| `#32` | Jordan Patel (Synthetic) | `unrelated_business_professional` | `5` | High | Non-education profile kept distinct from `#3` |
| `#33` | Lauren Abbott (Synthetic) | `unrelated_sales_professional` | `1` | High | Non-school outbound sales separated |
| `Unranked` | Alex Morgan (Synthetic #47) | `insufficient_professional_context` | `null` | `4` | Abstained cleanly; manual review flagged |

## 5. Audit Conclusion

Phase 06's semantic AI engine meets all mathematical, traceability, PII-isolation, and deterministic ranking invariants required to power the Phase 07 Results Intelligence workspace.
