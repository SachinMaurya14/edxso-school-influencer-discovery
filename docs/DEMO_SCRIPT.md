# EDXSO — Timed Demonstration Video Script

**Target Runtime:** 6:30 – 7:30 minutes  
**Recommended Resolution:** `1920x1080` (desktop browser at `1440px` viewport, DevTools closed, clean bookmark bar)  
**Target Environment:** Public Mode A (`public_synthetic_demo`) or Local Mode B (`local_authorised_research`)

---

## Scene 1 — Opening & Landing Page (`00:00 – 00:45`)
- **On Screen:** Open `/` (Landing Page). Scroll slowly past the hero, 6-stage pipeline overview, and responsible data-access section.
- **Narration:** *"Welcome to EDXSO — the School Influencer Discovery & Intelligence Platform for K-12 education networks. Instead of starting from a single known profile or scraping LinkedIn, EDXSO starts from a topic search phrase like `K12 B2B Sales`, ingests authorised or clearly labelled synthetic datasets, runs local CPU Transformer inference, and produces traceable, evidence-grounded rankings with zero login friction."*
- **Action:** Click **Get Started** to enter `/app/data-sources`.

---

## Scene 2 — Responsible Data Sources & Mode A Disclosure (`00:45 – 01:30`)
- **On Screen:** `/app/data-sources`. Point cursor to the **Mode A — Public Synthetic Demonstration** notice banner and the **Built-In K-12 Test Dataset** card (`21` posts, `101` comments, `54` source profiles).
- **Narration:** *"In public cloud deployments, EDXSO defaults to Mode A — Public Synthetic Demonstration. User upload endpoints are enforced off on the server with HTTP 403 before large payloads are even parsed, and the workspace transparently uses our deterministic synthetic K-12 fixture. When run locally in Mode B, researchers can also validate and import authorised JSON or RFC-4180 CSV files."*
- **Action:** Confirm the Built-In K-12 Test Dataset is active (or click **Activate Test Dataset**), then navigate to **Discovery** (`/app/discovery`).

---

## Scene 3 — Phrase-Based 6-Stage Discovery Pipeline (`01:30 – 02:30`)
- **On Screen:** `/app/discovery`. Enter/keep **`K12 B2B Sales`**, `30d` window, `strict_phrase` matching, AI analysis enabled. Click **Run Discovery**.
- **Narration:** *"Running `K12 B2B Sales` executes all six stages on the server: phrase post discovery, commenter extraction, deterministic identity resolution, local ONNX CPU embeddings via `Xenova/all-MiniLM-L6-v2` (`q8`, 384 dimensions), zero-shot 17-category semantic classification, and 5-dimension contrastive relevance scoring."*
- **Expected Numbers to Highlight on Screen:**
  - `5` selected posts (from `21` source posts)
  - `41` retrieved comment events
  - `34` resolved unique professionals (`39` unique relationships)
  - `33` ranked professionals + `1` insufficient-context unranked abstention
  - `34/47` (`72.3%`) supported comment coverage — explicitly labelled **`partial`** retrieval

---

## Scene 4 — People Explorer, Evidence Dossier & Comparison (`02:30 – 04:00`)
- **On Screen:** Navigate to `/app/people`. Sort/filter, open a top-ranked professional's **Evidence Dossier**, then inspect the `1` unranked abstention profile, then open **Side-by-Side Comparison** on 2–3 profiles and shortlist 1–2 candidates.
- **Narration:** *"Every ranked professional includes a transparent 5-dimension breakdown—School Ecosystem 35%, Decision-Maker Access 25%, Multi-School Involvement 20%, Target Role Alignment 15%, and Topic Engagement 5%—reconciling exactly with zero rounding discrepancy. Notice Evidence Confidence is scored separately from Relevance, and every claim links directly to verbatim profile fields or comment excerpts. Where occupational context is missing, EDXSO safely abstains rather than fabricating a score."*

---

## Scene 5 — Network Graph & Discovery Analytics (`04:00 – 05:00`)
- **On Screen:** Open `/app/network` (pan, zoom, click a node to inspect post-to-commenter edges across `39` relationships, toggle Tabular View). Then open `/app/analytics` (score distribution, clickable category chart, relevance-vs-confidence scatter, `72.3%` coverage breakdown, cross-post overlap matrix).
- **Narration:** *"Both the interactive React Flow network graph and Recharts analytics view are lazy-loaded so they never bloat the landing bundle, and both include keyboard-accessible tabular views."*

---

## Scene 6 — Shortlist & Traceable CSV/JSON Exports (`05:00 – 05:45`)
- **On Screen:** Visit `/app/shortlist`, then `/app/exports`. Preview and download a **Professionals CSV** and a **Complete JSON v1.0.0 Bundle**.
- **Narration:** *"Exports preserve full relational traceability across posts, comments, profiles, and AI metadata. CSV cells apply spreadsheet formula-injection neutralisation, free-text review notes stay private unless opted in, and validated sample exports are included directly in `reports/submission-samples/`."*

---

## Scene 7 — Held-Out Synthetic AI Evaluation & Honest Caveats (`05:45 – 07:15`)
- **On Screen:** Navigate to `/app/evaluation`. Scroll through the synthetic provenance banner, `M1`/`M2`/`M3` comparison chart & table, evidence grounding audit, and classification metrics.
- **Narration (Must Include Honest Scientific Disclosures):**
  - *"Finally, our Scientific Evaluation Dashboard compares three models on an independent, zero-leakage `180`-record synthetic corpus (`50` development / `130` held-out across `8` scenarios) using the frozen `ranking-v1.0.0` configuration."*
  - *"Our production hybrid model `M3` reaches `Precision@5 = 1.0000`, `NDCG@10 = 0.9583`, `MAP = 0.9845`, and `MRR = 1.0000`, outperforming lexical `M1` (`MAP 0.8282`) and pure embedding `M2` (`MAP 0.8784`), with `611/611` evidence references resolved verbatim and `8/8` insufficient-context abstentions."*
  - *"Equally important are our honest limitations: all evaluation labels are synthetic (`humanValidated: false`) and do not claim validated real-world LinkedIn generalisation. Furthermore, fine-grained zero-shot classification remains harder than ranking—unambiguous primary-category accuracy is `64.89%` (`Macro-F1 0.6012`), multi-label exact match is `39.23%`, and conflicting-evidence primary recall is `0/4`, though `4/4` conflicting records are safely flagged for human review."*

---

## Scene 8 — Closing (`07:15 – 07:30`)
- **On Screen:** Return briefly to `/app` Overview or `README.md`.
- **Narration:** *"EDXSO is reproducible via `npm run prepare:model`, `npm test`, and our 17-check standalone production smoke test, and is packaged with a non-root container and complete technical documentation. Thank you for watching."*
