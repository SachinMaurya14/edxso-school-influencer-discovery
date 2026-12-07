# EDXSO — AI Evaluation & Benchmarking Methodology

**Schema Version:** `eval-report-v1.0.0`  
**Frozen Production Config Hash:** `b1310092a64483207e7314585c09524923ef93c5323c526bf42cf6a7091b27a1`  
**Dataset SHA-256 Fingerprint:** `ead1f9528f5bab0197c93e7c6a92166b4c80ec0126f43310265f5b99d0420c13`  
**Benchmark Partition Reported:** `heldout` (`n = 130` records across `8` scenarios; `development` partition `n = 50` strictly separated)

---

## 1. Experimental Integrity & Frozen Production Configuration

Before executing any held-out evaluation, the complete production AI configuration is snapshotted and cryptographically fingerprinted via `buildFrozenModelConfiguration()` (`server/evaluation/types.ts`):

- **Embedding Model:** `Xenova/all-MiniLM-L6-v2` (pinned Hugging Face commit `751bff37182d3f1213fa05d7196b954e230abad9`, `dtype: "q8"`, `384` dimensions, L2-normalised mean pooling, CPU ONNX Runtime, single-sequence inference inside bounded `batchSize = 16` loops for zero INT8 padding drift).
- **Taxonomy & Ranking Versions:** `taxonomy-v1.0.0` (10 positive school-ecosystem categories + 7 negative/uncertain categories) and `ranking-v1.0.0`.
- **Dimension Weights (frozen, sum = `1.00`):**
  - School Ecosystem Relevance: `0.35`
  - Decision-Maker Access & Authority: `0.25`
  - Multi-School Involvement: `0.20`
  - Target Professional-Role Alignment: `0.15`
  - Topic Engagement Relevance: `0.05`
- **Relevance Band Thresholds:** High `>= 75`, Moderate `50–74`, Low `< 50`, Unranked `null` (insufficient evidence / failure).
- **Prototype Bank Digest:** Deterministic SHA-256 over all positive/negative category prototypes and contrastive dimension anchors in `server/ai/prototypes.ts`.
- **No Held-Out Tuning Guarantee:** None of the production weights, thresholds, calibration curves, or prototype descriptions were modified based on held-out benchmark outcomes.

---

## 2. Benchmark Corpus Design & Leakage Verification

The corpus (`scripts/buildEvaluationCorpus.ts`) spans **8 realistic K-12 B2B discovery scenarios**:

1. `sc-01-k12-b2b-sales` — `K12 B2B Sales` (held-out `n = 20`, relevant `10`)
2. `sc-02-school-procurement` — `School procurement` (held-out `n = 20`, relevant `10`)
3. `sc-03-leadership-consulting` — `School leadership consulting` (held-out `n = 15`, relevant `8`)
4. `sc-04-edtech-partnerships` — `EdTech institutional partnerships` (held-out `n = 15`, relevant `7`)
5. `sc-05-school-network-dev` — `School network development` (held-out `n = 15`, relevant `7`)
6. `sc-06-multi-school-advisory` — `Multi-school academic advisory` (held-out `n = 15`, relevant `7`)
7. `sc-07-governance-trustees` — `Education governance and trustees` (held-out `n = 15`, relevant `7`)
8. `sc-08-school-operations` — `Institutional school operations` (held-out `n = 15`, relevant `7`)

### Held-Out Grade & Slice Composition (`n = 130`)
- **Grades:** Grade 3 (`42`), Grade 2 (`21`), Grade 1 (`11`), Grade 0 (`44`), Uncertain (`12`).
- **Diagnostic Slices:** Hard Negatives (`26`), Semantic Paraphrases (`17`), Conflicting Evidence (`4`), Insufficient Context (`8`).

### Automated Leakage & Contamination Audit (`server/evaluation/benchmarkLoader.ts`)
Every benchmark execution verifies before scoring:
- Zero record ID or person name overlap with `data/fixtures/k12-discovery-test-dataset.json`.
- Zero near-duplicate text overlap (token Jaccard `>= 0.70`) between evaluation records and the Phase 04 fixture.
- Zero verbatim prototype copy leakage from `server/ai/prototypes.ts`.
- Zero ID, `archetypeGroupId`, or near-duplicate overlap between `development` (`n = 50`) and `heldout` (`n = 130`).

---

## 3. Compared Models (`M1` vs `M2` vs `M3`)

All three models evaluate the exact same candidate records per scenario using identical tie-breaking (`score DESC`, tie-breaker `recordId ASC` for baselines; production deterministic tie-breaking for M3):

| Model ID | Description | Transformer Inference | Contrastive Prototypes & 5D Aggregation | Abstention on Missing Occupational Context |
| --- | --- | --- | --- | --- |
| **`M1` — Keyword / Lexical Baseline** | Okapi BM25 (`k1 = 1.5`, `b = 0.75`) over query phrase + static school-ecosystem keyword vocabulary across profile text and comments (`server/evaluation/keywordBaseline.ts`). | No | No | No (scores all candidates; comment keywords can elevate sparse profiles) |
| **`M2` — Pure Semantic Embedding Baseline** | Direct cosine similarity using the same `Xenova/all-MiniLM-L6-v2` model against a single scenario-query + target-role description vector without contrastive negatives, 5-dimension weights, or abstention gate (`server/evaluation/embeddingBaseline.ts`). | Yes | No | No (raw cosine only) |
| **`M3` — EDXSO Production Hybrid Semantic Engine** | Exact frozen production pipeline (`server/ai/rankingService.ts`): PII-stripped context construction, evidence gate / abstention, contrastive multi-prototype classification (`0.60 * top2 + 0.40 * centroid`), 5-dimension weighted scoring, separate heuristic evidence-confidence index, and verbatim source-grounded explanations (`server/evaluation/hybridEvaluator.ts`). | Yes | Yes | Yes (`insufficient_evidence`, `relevanceScore: null`, `rank: null`) |

---

## 4. Metric Definitions & Policies

### Binary & Graded Ranking Metrics (`server/evaluation/rankingMetrics.ts`)
- **Binary Relevance Threshold:** `expectedRelevanceGrade >= 2` (Grades `3` and `2` are relevant; Grades `1` and `0` are non-relevant).
- **Uncertain Record Policy (`exclude_uncertain_from_ranking_track_separately`):** The 12 `uncertain` records (`8` insufficient context + `4` conflicting evidence) are excluded from Precision/Recall/F1/NDCG/MAP/MRR denominators and evaluated explicitly in the Abstention & Conflict Robustness suite so models are neither rewarded nor arbitrarily penalized for abstaining on unassessable records.
- **Abstention Ranking Policy:** Any assessable record where a model abstains (`score === null`) is placed below all ranked candidates (penalizing accidental abstention on relevant profiles without inventing a score).
- **Cutoff Policy (`evaluate_at_min_k_and_null_when_scenario_smaller`):** Every held-out scenario has `13–18` evaluable candidates (`>= 10`), so `K = 5` and `K = 10` are computed across all 8 scenarios. Because no scenario reaches `20` evaluable candidates, `@20` metrics are explicitly reported as `null` rather than padded or distorted.
- **Exact Formulas:**
  - $\text{Precision@K} = \frac{1}{K} \sum_{i=1}^{K} \mathbb{I}[\text{rel}_i \ge 2]$
  - $\text{Recall@K} = \frac{1}{|R|} \sum_{i=1}^{K} \mathbb{I}[\text{rel}_i \ge 2]$ where $|R|$ is total relevant evaluable records in the scenario
  - $\text{F1@K} = \frac{2 \cdot \text{P@K} \cdot \text{R@K}}{\text{P@K} + \text{R@K}}$
  - $\text{DCG@K} = \sum_{i=1}^{K} \frac{2^{g_i} - 1}{\log_2(i + 1)}$, $\text{NDCG@K} = \frac{\text{DCG@K}}{\text{IDCG@K}}$ using exact grades $g_i \in \{0, 1, 2, 3\}$
  - $\text{AP} = \frac{1}{|R|} \sum_{i=1}^{N} \text{Precision@}i \cdot \mathbb{I}[\text{rel}_i \ge 2]$, $\text{MAP} = \frac{1}{S} \sum_{s=1}^{S} \text{AP}_s$
  - $\text{MRR} = \frac{1}{S} \sum_{s=1}^{S} \frac{1}{\text{firstRelevantRank}_s}$
- **Uncertainty Quantification:** Deterministic seeded percentile bootstrap (`2,000` resamples across the `8` scenarios; seeds `20260901`, `20260902`, `20260903`) for macro `NDCG@10`, `MAP`, and `Precision@10`. Because $S = 8$ scenarios is modest, confidence intervals are wide and comparative claims are explicitly marked provisional.

### Classification Metrics (`server/evaluation/classificationMetrics.ts`)
Computed strictly on `M3` independently of ranking:
- Unambiguous primary category accuracy (`n = 94` records with no alternative primary label).
- Any-supported primary category accuracy (`n = 130`, counting primary or declared acceptable alternative).
- Per-category Precision, Recall, F1, and support across all 17 categories, flagging any category with `support < 5` (`lowSupportWarning: true`).
- Macro-F1 (across supported classes), Micro-F1, and full primary-category confusion matrix.
- Multi-label set Precision, Recall, F1, Jaccard similarity, and exact-match rate comparing `{primary} U secondary` against `{expectedPrimary} U expectedSecondary`.

### Evidence Integrity, Extraction & Identity Audits (`server/evaluation/evidenceMetrics.ts`)
1. **100% M3 Evidence Grounding Audit:** Verifies every `EvidenceReference` resolves to a real source profile/comment field, every excerpt is a verbatim substring of the source text, every dimension `evidenceRefIds` maps to a valid reference `id`, every ranked `unroundedRelevanceScore` reconciles with $\sum_d (\text{normalizedValue}_d \times w_d \times 100)$ within `1e-4`, missing fields are never fabricated, and comment-only profiles are never elevated to high relevance.
2. **Independent Extraction & Identity Resolution Suite:** Runs real production `DiscoveryService` over a dedicated multi-page (`pageSize = 3`) synthetic dataset verifying post retrieval precision/recall, the 5-post cap, recency boundaries, `<5` posts and zero-match behaviour, duplicate comment removal, partial coverage preservation, LinkedIn URL canonicalization, namesake separation, conflicting source ID isolation, unresolved commenter separation, and zero referential integrity errors.
3. **Live `K12 B2B Sales` Regression Verification:** Re-runs the Phase 04 `k12-discovery-test-dataset.json` end-to-end through `DiscoveryService` + `SemanticRankingService` and asserts exact baseline invariants (`5` posts, `41` comments, `34` profiles, `39` relationships, `33` ranked + `1` unranked, `34/47` = `72.3%` coverage, `partial` status).

---

## 5. Reproducibility

```bash
# Regenerate evaluation corpus and review template (deterministic)
npx tsx scripts/buildEvaluationCorpus.ts

# Run complete frozen benchmark suite and regenerate reports/evaluation/*
npm run evaluate

# Run performance & scaling benchmarks (writes reports/evaluation/performance-benchmarks.json)
npm run benchmark:perf
```
