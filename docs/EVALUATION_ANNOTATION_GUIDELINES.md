# EDXSO — Evaluation Annotation Guidelines & Rubric

**Dataset Version:** `eval-corpus-v1.0.0`  
**Annotation Provenance:** `ai_authored_rubric_synthetic`  
**Human Domain Validation Status:** `humanValidated: false` (**Pending human education-domain review**)

> **Important Scientific Disclosure:** Every record in `/data/evaluation/development.json` and `/data/evaluation/heldout.json` is explicitly tagged `SYNTHETIC_EVALUATION_RECORD` with synthetic personas, organisations, and comments. Labels were authored deterministically against the rubric below for reproducible offline benchmarking and have **not** been validated by independent human education-domain reviewers or evaluated on real-world LinkedIn data. Treat all reported metrics as provisional internal benchmark findings until independent human review is completed.

---

## 1. Purpose & Separation of Concerns

The EDXSO evaluation rubric separates two distinct analytical judgements so ranking quality is never conflated with fine-grained taxonomy accuracy:

1. **Graded Relevance (`expectedRelevanceGrade`)** — How valuable the commenter is as a target K-12 school-ecosystem influencer, advisor, or institutional decision-maker for a discovery scenario (`3`, `2`, `1`, `0`, or `uncertain`).
2. **Professional Category Classification (`expectedPrimaryCategory`, `expectedSecondaryCategories`, `acceptableAlternativePrimaryCategories`)** — Which specific occupational category or non-target class from `taxonomy-v1.0.0` best describes the profile based strictly on supplied occupational evidence.

---

## 2. Graded Relevance Scale

| Grade | Label | Binary Relevance (`>= 2`) | Criteria & Qualifying Evidence |
| --- | --- | --- | --- |
| **`3`** | **Highly Relevant** | **Relevant (`1`)** | Strong, explicit occupational alignment with target K-12 school-ecosystem influencers: multi-school/MAT/district executives, school proprietors/founders, education governance chairs/trustees, former principals/headteachers advising schools, or dedicated K-12 institutional consultants and procurement leaders with demonstrated multi-school or decision-maker reach. |
| **`2`** | **Relevant** | **Relevant (`1`)** | Clear K-12 school-ecosystem relevance with institutional influence or advisory scope (e.g., single-school executive head, regional curriculum accreditation coordinator, school-focused EdTech founder working directly with school leadership, or institutional school operations director) even when multi-school reach is narrower than Grade `3`. |
| **`1`** | **Marginally Relevant** | **Not Relevant (`0`)** | Weak or tangential K-12 school connection without clear multi-school advisory authority or institutional decision-maker access (e.g., classroom teacher with no leadership/advisory remit, narrow school logistics vendor, or early-stage K-12 adjacent specialist). |
| **`0`** | **Not Relevant** | **Not Relevant (`0`)** | Occupational context is clearly outside target K-12 school-ecosystem roles despite possible keyword overlap or enthusiastic commenting on K-12 posts (e.g., higher-education faculty/administrators, corporate L&D managers, general B2B SaaS sales reps, software engineers, hospital/enterprise procurement, individual private tutors, or students). |
| **`uncertain`** | **Uncertain / Insufficient or Conflicting Evidence** | **Excluded from binary P/R/NDCG/MAP/MRR; tracked separately** | Assigned to profiles that either (a) lack substantive occupational fields (`currentRole`, `organisation`, `headlineOrSummary`, `professionalEvidence` all missing/empty, leaving only name/location/comments) or (b) contain explicit unresolved occupational field conflicts across source records (`hasFieldConflicts: true`). |

### Mandatory Grounding Rules for Relevance Labelling
- **Comment engagement alone never earns Grade `2` or `3`.** A commenter with no occupational evidence who posts an enthusiastic reply about `"K12 B2B Sales"` must be labelled `uncertain` (`insufficient_professional_context`), never promoted to relevant.
- **Keyword overlap alone never earns Grade `2` or `3`.** A corporate sales manager who mentions `"B2B sales"` or a university dean who mentions `"education"` is a **hard negative** (Grade `0`), not a K-12 school influencer.
- **Missing fields must never be inferred.** If `location` or `organisation` is absent, annotators judge strictly on what is supplied.

---

## 3. Professional Category Labelling (`taxonomy-v1.0.0`)

Each record specifies:
- `expectedPrimaryCategory`: Single primary class from the 17 taxonomy categories (10 positive school-ecosystem classes + 7 negative/uncertain classes).
- `expectedSecondaryCategories`: Zero or more valid co-occurring secondary categories when a profile spans overlapping institutional duties (e.g., a former headteacher now operating as a multi-school consultant).
- `acceptableAlternativePrimaryCategories`: Used transparently when two adjacent positive school-ecosystem roles are genuinely co-equal (for example, `school_director_leader` and `education_trustee_governance` for an executive governor). Classification reports **both** strict unambiguous primary accuracy (records where `acceptableAlternativePrimaryCategories` is empty, `n = 94` on held-out) and any-supported primary accuracy (`n = 130`).

### Slice & Diagnostic Tags (`sliceTags`)
Records are tagged to enable structured error analysis without changing grading rules:
- `hard_negative` (`n = 26` held-out): Deliberate keyword traps (higher-ed, corporate L&D, generic B2B SaaS sales, enterprise procurement, facility/catering vendors, individual tutors) commenting on K-12 threads.
- `semantic_paraphrase` (`n = 17` held-out): Relevant school leaders, MAT/trust executives, bursars, and governance advisors described with indirect or UK/international terminology that avoids literal query keywords.
- `conflicting_evidence` (`n = 4` held-out): Records with contradictory occupational attributes across source observations (`hasFieldConflicts: true`).
- `insufficient_context` (`n = 8` held-out): Commenters with comment activity but zero substantive occupational metadata.

---

## 4. Partitioning & Leakage Prevention Rules

1. **Two Strict Partitions:**
   - `data/evaluation/development.json` (`50` records across 8 scenarios): Reserved for pipeline diagnostics and sanity verification.
   - `data/evaluation/heldout.json` (`130` records across 8 scenarios): Locked evaluation set used strictly for final reporting. **Production M3 parameters, weights, thresholds, and prototypes were frozen prior to held-out execution and were never tuned against held-out results.**
2. **Grouped Archetype Split:** Each record belongs to a distinct `archetypeGroupId`. No `archetypeGroupId`, `recordId`, or synthetic person name may appear in both `development` and `heldout`.
3. **Zero Fixture / Prototype Leakage:** Automated leakage checks confirm:
   - Zero ID or name overlap with `data/fixtures/k12-discovery-test-dataset.json`.
   - Zero near-duplicate text overlap (token Jaccard `>= 0.70`) between evaluation records and either the Phase 04 test fixture or the opposite partition.
   - Zero verbatim copies of `server/ai/prototypes.ts` descriptions inside evaluation records.

---

## 5. Conducting Independent Human Review

To transition this benchmark from `humanValidated: false` to a human-validated dataset:

1. Open `/data/evaluation/annotation-review-template.csv` (180 rows covering all `development` and `heldout` records, pre-populated with synthetic text fields and blank `human_relevance_grade`, `human_primary_category`, `human_secondary_categories`, `reviewer_id`, `review_notes`, and `adjudication_status` columns).
2. Assign at least **two independent education-domain reviewers** blinded to model outputs and prior synthetic labels.
3. Have each reviewer assign `human_relevance_grade` (`3`, `2`, `1`, `0`, `uncertain`) and `human_primary_category` strictly using Section 2 and Section 3 above.
4. Measure inter-annotator agreement (Cohen's kappa / Krippendorff's alpha) before adjudicating disagreements and updating the corpus metadata (`humanValidated: true`, `annotationSource: human_adjudicated`).
