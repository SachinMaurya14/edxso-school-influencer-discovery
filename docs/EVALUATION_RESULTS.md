# EDXSO — Scientific Evaluation Results (Held-Out Synthetic Benchmark)

**Run Executed:** `2026-12-06` (`schemaVersion: eval-report-v1.0.0`)  
**Partition Evaluated:** `heldout` (`130` records across `8` scenarios; `118` evaluable + `12` uncertain)  
**Frozen Config Fingerprint:** `b1310092a6448320...` | **Dataset SHA-256:** `ead1f9528f5bab01...`  
**Leakage Check:** `PASS` (`0` fixture/prototype/partition overlaps) | **AI Smoke Test:** `PASS` (`repeatabilityMaxAbsDiff: 0`)  
**Human Validation Status:** **`humanValidated: false` (Provisional synthetic rubric evaluation — not real-world LinkedIn performance)**

---

## 1. Headline Model Comparison (`M1` vs `M2` vs `M3`)

All metrics are macro-averaged across the 8 held-out scenarios. `@20` metrics are `null` because scenario evaluable pools contain `13–18` records (`< 20`).

| Metric | `M1` Lexical / BM25 | `M2` Pure Transformer Cosine | `M3` EDXSO Production Hybrid | `M3` vs `M1` | `M3` vs `M2` |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Precision@5** | `0.8500` | `0.8250` | **`1.0000`** | `+0.1500` | `+0.1750` |
| **Precision@10** | `0.6625` | `0.6750` | **`0.7625`** | `+0.1000` | `+0.0875` |
| **Recall@5** | `0.5554` | `0.5482` | **`0.6496`** | `+0.0942` | `+0.1014` |
| **Recall@10** | `0.8643` | `0.8844` | **`0.9750`** | `+0.1107` | `+0.0906` |
| **F1@5** | `0.6686` | `0.6561` | **`0.7836`** | `+0.1150` | `+0.1275` |
| **F1@10** | `0.7464` | `0.7619` | **`0.8508`** | `+0.1044` | `+0.0889` |
| **NDCG@5** | `0.7681` | `0.7601` | **`0.8955`** | `+0.1274` | `+0.1354` |
| **NDCG@10** | `0.8254` | `0.8667` | **`0.9583`** | `+0.1329` | `+0.0916` |
| **MAP** | `0.8282` | `0.8784` | **`0.9845`** | `+0.1563` | `+0.1061` |
| **MRR** | `0.9375` | `1.0000` | **`1.0000`** | `+0.0625` | `0.0000` |
| **Scored Coverage** | `100.0%` (`130/130`) | `100.0%` (`130/130`) | `93.85%` (`122/130`, `8` abstained) | Abstains on sparse profiles | Abstains on sparse profiles |

### Deterministic 95% Percentile Bootstrap Confidence Intervals (`2,000` resamples across 8 scenarios)

| Metric | `M1` 95% CI | `M2` 95% CI | `M3` 95% CI |
| --- | --- | --- | --- |
| **NDCG@10** | `0.8254` `[0.7138, 0.9157]` | `0.8667` `[0.7915, 0.9315]` | **`0.9583` `[0.9278, 0.9816]`** |
| **MAP** | `0.8282` `[0.7407, 0.9054]` | `0.8784` `[0.7905, 0.9607]` | **`0.9845` `[0.9735, 0.9940]`** |
| **Precision@10** | `0.6625` `[0.6125, 0.7125]` | `0.6750` `[0.6500, 0.7000]` | **`0.7625` `[0.7125, 0.8250]`** |

> **Interpretation:** Across the 8 synthetic held-out scenarios, `M3` achieves non-overlapping 95% bootstrap intervals over both `M1` and `M2` on `MAP` and `Precision@10`, and over `M1` on `NDCG@10` (with minimal upper-tail overlap on `M2` NDCG@10). Note that `M3`'s benchmark runtime (`694.7 ms`) benefits from the shared text-embedding cache warmed during `M2` (`2,771.8 ms`); standalone production pipeline latency is reported separately in `docs/PERFORMANCE_BENCHMARKS.md`.

---

## 2. Per-Scenario Ranking Breakdown (`Held-Out`)

| Scenario | Evaluable (`Rel`) | `M1` P@5 / NDCG@10 / AP | `M2` P@5 / NDCG@10 / AP | `M3` P@5 / NDCG@10 / AP |
| --- | :---: | --- | --- | --- |
| `sc-01-k12-b2b-sales` (`K12 B2B Sales`) | `18` (`10`) | `0.600` / `0.4973` / `0.6134` | `0.600` / `0.6540` / `0.6786` | **`1.000` / `0.8630` / `0.9698`** |
| `sc-02-school-procurement` (`School procurement`) | `18` (`10`) | `1.000` / `0.7232` / `0.8321` | `0.600` / `0.7757` / `0.7841` | **`1.000` / `0.9309` / `0.9809`** |
| `sc-03-leadership-consulting` | `14` (`8`) | `0.800` / `0.9540` / `0.8553` | `0.800` / `0.8614` / `0.8432` | **`1.000` / `0.9694` / `0.9861`** |
| `sc-04-edtech-partnerships` | `14` (`7`) | `0.800` / `0.9245` / `0.8955` | `1.000` / `0.9446` / `1.0000` | **`1.000` / `0.9569` / `1.0000`** |
| `sc-05-school-network-dev` | `13` (`7`) | `1.000` / `0.8708` / `0.9325` | `1.000` / `0.8835` / `1.0000` | **`1.000` / `0.9831` / `1.0000`** |
| `sc-06-multi-school-advisory` | `14` (`7`) | `0.800` / `0.8256` / `0.7953` | `0.600` / `0.8762` / `0.7393` | **`1.000` / `0.9860` / `0.9821`** |
| `sc-07-governance-trustees` | `13` (`7`) | `0.800` / `0.8168` / `0.7015` | `1.000` / `0.9734` / `1.0000` | **`1.000` / `0.9825` / `1.0000`** |
| `sc-08-school-operations` | `14` (`7`) | `1.000` / `0.9907` / `1.0000` | `1.000` / `0.9650` / `0.9821` | **`1.000` / `0.9942` / `0.9571`** |

Notice how `sc-01-k12-b2b-sales` and `sc-02-school-procurement` are the hardest scenarios for lexical (`M1`) and raw cosine (`M2`) baselines because they contain dense B2B sales / procurement hard negatives; `M3`'s contrastive negative prototypes suppress those traps effectively.

---

## 3. Professional Category Classification (`M3`, Separate from Ranking)

- **Unambiguous Primary Category Accuracy (`n = 94`):** `64.89%`
- **Any-Supported Primary Category Accuracy (`n = 130`):** `68.46%`
- **Macro-F1:** `0.6012` | **Micro-F1:** `0.6154`
- **Multi-Label Set Metrics (`n = 130`):** Mean Precision `0.6090`, Mean Recall `0.7000`, Mean F1 `0.6267`, Mean Jaccard `0.5686`, Exact Match Rate `39.23%`.

| Category | Support | Predicted | TP | Precision | Recall | F1 | Note |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `school_education_consultant` | 7 | 6 | 2 | `0.3333` | `0.2857` | `0.3077` | Frequently overlaps with multi-school advisor / procurement |
| `former_principal_headteacher` | 8 | 9 | 5 | `0.5556` | `0.6250` | `0.5883` | — |
| `school_director_leader` | 8 | 12 | 4 | `0.3333` | `0.5000` | `0.4000` | Overlaps with governance & former principal |
| `school_owner_proprietor` | 6 | 7 | 6 | `0.8571` | `1.0000` | `0.9231` | Strong separation |
| `education_trustee_governance` | 9 | 16 | 9 | `0.5625` | `1.0000` | `0.7200` | High recall, pulls some school leaders |
| `education_entrepreneur` | 8 | 6 | 6 | `1.0000` | `0.7500` | `0.8571` | High precision |
| `school_network_partnerships` | 5 | 10 | 3 | `0.3000` | `0.6000` | `0.4000` | Overlaps with consultant / advisor |
| `multi_school_advisor` | 6 | 6 | 3 | `0.5000` | `0.5000` | `0.5000` | — |
| `school_procurement_decision_support` | 7 | 9 | 3 | `0.3333` | `0.4286` | `0.3750` | — |
| `other_school_ecosystem_professional` | 6 | 8 | 4 | `0.5000` | `0.6667` | `0.5714` | — |
| `unrelated_sales_professional` | 8 | 7 | 6 | `0.8571` | `0.7500` | `0.8000` | Strong negative separation |
| `unrelated_technology_professional` | 8 | 6 | 6 | `1.0000` | `0.7500` | `0.8571` | Strong negative separation |
| `student_early_career` | 8 | 4 | 4 | `1.0000` | `0.5000` | `0.6667` | — |
| `individual_tutor` | 7 | 8 | 7 | `0.8750` | `1.0000` | `0.9333` | Strong negative separation |
| `unrelated_business_professional` | 17 | 8 | 4 | `0.5000` | `0.2353` | `0.3200` | Hard negatives often split across other negative/weak positive classes |
| `insufficient_professional_context` | 8 | 8 | 8 | `1.0000` | `1.0000` | `1.0000` | Exact abstention gate |
| `conflicting_professional_evidence` | **4** | **0** | **0** | `null` | `0.0000` | `0.0000` | **Low support (`< 5`) & known model gap (see below)** |

### Genuine Model Findings & Weaknesses Surfaced by Classification Evaluation
1. **`conflicting_professional_evidence` Primary Class Recall (`0/4`):** Production `M3` correctly detects all `4/4` conflicting records via `conflictWarnings` and `manualReviewRecommended = true` (see Section 4), but does **not** override `primaryCategory` to `conflicting_professional_evidence`, leaving it on the closest occupational prototype. This explains the `0.0000` primary-class F1 on that low-support category.
2. **Fine-Grained Positive Sub-Role Overlap:** While `M3` separates relevant school-ecosystem professionals from non-targets cleanly in ranking (`P@5 = 1.00`, `MAP = 0.9845`), fine-grained distinction among adjacent advisory roles (`school_education_consultant`, `school_network_partnerships`, `multi_school_advisor`, `school_procurement_decision_support`) has much lower single-label precision (`0.30–0.50`). Multi-label secondary categories partially mitigate this (`any-supported` accuracy `68.5%`), confirming why ranking explanations present secondary categories alongside primary labels.

---

## 4. Robustness, Hard Negatives, Paraphrases & Abstention

### A. Hard Negatives (`n = 26` keyword-trap non-targets)
| Model | Mean Score | Mean Rank (higher = better suppression) | False Positive Top-5 Rate | False Positive Top-10 Rate | High-Band (`>=75`) False Positives |
| --- | ---: | ---: | ---: | ---: | ---: |
| `M1` Lexical | `37.50` | `9.08` | `15.4%` | `61.5%` | `0.0%` |
| `M2` Pure Cosine | `59.04` | `9.54` | `23.1%` | `53.8%` | `19.2%` |
| **`M3` Production Hybrid** | **`31.32`** | **`11.19`** | **`0.0%`** | **`46.2%`** | **`0.0%`** |

> Raw non-contrastive cosine similarity (`M2`) actually increases Top-5 false positives (`23.1%`) and promotes `19.2%` of hard negatives into the High (`>= 75`) band because MiniLM cosine scores cluster high on shared education/business vocabulary. `M3`'s contrastive negative anchors completely eliminate Top-5 and High-band false positives on this slice.

### B. Semantic Paraphrases (`n = 17` indirect/UK/international school roles avoiding query keywords)
| Model | Mean Score | Mean Rank (lower = better) | Top-5 Capture | Top-10 Capture |
| --- | ---: | ---: | ---: | ---: |
| `M1` Lexical | `41.30` | `7.53` | `52.9%` | `76.5%` |
| `M2` Pure Cosine | `70.23` | `6.88` | `47.1%` | `76.5%` |
| **`M3` Production Hybrid** | **`65.25`** | **`4.47`** | **`64.7%`** | **`100.0%`** |

### C. Conflicting Evidence (`n = 4`) & Abstention Discipline (`n = 8`)
- **Conflicting Evidence:** `4/4` flagged `manualReviewRecommended = true`, `4/4` emitted explicit `conflictWarnings`, mean evidence confidence `78.75`.
- **Abstention Discipline:** `8/8` (`100%`) correct abstentions on insufficient-context profiles; `0` missed abstentions; `0` accidental abstentions on assessable relevant profiles; `0` unsupported confident classifications.
- **Confidence-Band Stratification:** High confidence band (`n = 121`, `118` evaluable) achieved `100.0%` precision among High-relevance (`>= 75`) predictions; Moderate band (`n = 1`); Limited band (`n = 8`, all unranked abstentions).

---

## 5. Evidence Integrity, Extraction, Identity Resolution & K12 Regression

- **100% M3 Evidence Grounding Audit (`130` analyses, `reports/evaluation/evidence-validation.json`):**
  - `611 / 611` evidence references resolved to valid source profile/comment fields (`0` unresolved, `0` invalid non-verbatim excerpts, `0` unsupported dimension `evidenceRefIds`).
  - `0` weighted-score reconciliation discrepancies across all 130 analyses (`maxScoreReconciliationError = 0`).
  - `0` fabricated missing fields; `0` comment-only profiles inflated to high relevance.
  - `25` records flagged for manual review (conflicts, ambiguity, and sparse-context abstentions).
  - `12`-record stratified structured sample review (`3` high, `3` moderate, `3` low, `3` unranked): `12/12` `allReferencesResolved = true` and `scoreReconciled = true`.
- **Independent Extraction & Identity Resolution Suite (`reports/evaluation/extraction-validation.json`):**
  - **Post Retrieval:** Precision `1.0000`, Recall `1.0000` (`5/5`), 5-post cap enforced, `<5` posts handled without fabrication, zero-match handled cleanly, recency window boundary enforced, multi-page provider traversal (`pageSize = 3`) verified.
  - **Comment Extraction:** Available comment recall `1.0000` (`9/9` unique comments retrieved, `1` duplicate event removed, partial coverage metadata preserved).
  - **Identity Resolution:** Pairwise Precision `1.0000`, Recall `1.0000`, F1 `1.0000` (`2/2` true merges, `0` false merges, `0` missed merges, `0` referential integrity errors; URL variants merged, distinct namesakes separated, conflicting source IDs isolated, unresolved identities kept distinct).
- **Live `K12 B2B Sales` Baseline Regression:** **`PASS` (Exact Match)** — `21` source posts / `101` comments / `54` profiles -> `5` selected posts / `41` retrieved comments / `34` resolved profiles / `39` post–profile relationships -> `33` ranked + `1` insufficient-context unranked, `34/47` (`72.3%`) supported known-total comment coverage, `partial` extraction status.

---

## 6. Generated Benchmark Artifacts (`/reports/evaluation/`)

All 8 reproducible machine-readable artifacts are generated by `npm run evaluate` and served safely via `GET /api/evaluation/reports/:artifactName`:
1. `evaluation-results.json`
2. `model-comparison.csv`
3. `per-scenario-metrics.csv`
4. `classification-results.csv`
5. `predictions.csv`
6. `evidence-validation.json`
7. `extraction-validation.json`
8. `benchmark-manifest.json`
