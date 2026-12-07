# EDXSO — Project Specification

## 1. Product Objective

**EDXSO — School Influencer Discovery & Intelligence Platform** discovers and ranks relevant professionals across the K-12 school education ecosystem based on their engagement with topic-specific LinkedIn posts. Rather than starting from a known seed profile, discovery begins with a user-supplied search phrase (default evaluation phrase: **`K12 B2B Sales`**).

## 2. Core Pipeline & Functional Requirements

The platform is engineered around six sequential stages:

1. **Phrase Input** — Accept a topic search phrase (default: `K12 B2B Sales`).
2. **Post Discovery** — Discover up to **five** recent relevant LinkedIn posts from an authorised data source. Never fabricate posts to satisfy the five-post target when fewer eligible records exist.
3. **Commenter Extraction** — Extract all available authorised commenter records, preserve comment retrieval completeness metadata, and deduplicate profiles across posts.
4. **AI Analysis** — Evaluate professional context and commentary using semantic AI methods rather than exact keyword matching alone.
5. **Ranking** — Score and rank relevant professionals with separate relevance and evidence-confidence measurements plus human-readable explanations.
6. **Results** — Present ranked profiles, source traceability, and CSV/JSON exports.

### Target Professionals

- School and education consultants or advisors
- Former principals and headteachers
- School directors, owners, and trustees
- Education entrepreneurs
- School network professionals
- Professionals working with multiple schools
- Professionals with evidenced relationships with school decision-makers

### Required Data Fields

**Posts:** Post URL, author, publication date, short content snippet, source information, comment retrieval completeness.

**Commenter Profiles:** Name, LinkedIn profile URL, current professional role, organisation, location (where available, never fabricated), school ecosystem indicators, semantic relevance score, ranking explanation, supporting evidence, associated source posts.

## 3. Approved Technology Stack

- **Frontend:** React 19, TypeScript (strict), Vite, Tailwind CSS v4, Motion (`motion/react`), Lucide React, React Router (`react-router-dom`)
- **Backend:** Unified Node.js + Express server (`server.ts`) mounting Vite middleware in development and serving compiled static assets in production
- **Contracts & Validation:** Zod (`shared/schemas.ts`, `shared/providerSchemas.ts`, `shared/discoverySchemas.ts`, `shared/aiSchemas.ts`, `shared/intelligenceSchemas.ts`, `shared/exportSchemas.ts`, `shared/evaluationSchemas.ts`)
- **Semantic AI Runtime (Phase 06):** Local server-side `@huggingface/transformers` (ONNX Runtime CPU) running `Xenova/all-MiniLM-L6-v2` (384-dim, Apache-2.0) with contrastive prototype classification and deterministic 5-dimension scoring
- **Visualisation & Export Runtime (Phase 08):** Lazy-loaded React Flow (`@xyflow/react`) bipartite network graph, lazy-loaded Recharts (`recharts`) analytics, and server-side RFC-4180 CSV + versioned JSON (`1.0.0`) export engine
- **Benchmarking & Security Hardening (Phase 09):** Frozen offline IR benchmarking (`M1` BM25 vs `M2` pure cosine vs `M3` production hybrid), classification/robustness/evidence/extraction verification suites, security headers/CSP, sliding-window rate limiting, and scientific Evaluation Dashboard (`/app/evaluation`)

## 4. Mandatory Architectural Constraints

- No authentication, login, signup, password reset, or account management
- No payment or subscription flows
- No unnecessary Firebase Authentication or mandatory external database dependency
- Session-scoped, bounded in-memory server storage with TTL eviction + structured client session state
- Server-side secret handling for all future API keys
- Full traceable CSV and versioned JSON export support (completed in Phase 08)

## 5. Responsible Data-Access Rules

- No unauthorised LinkedIn scraping; never bypass authentication, CAPTCHA, rate limits, or access restrictions
- Planned modular data-provider architecture supporting:
  1. Clearly labelled synthetic test datasets
  2. Authorised CSV or JSON imports
  3. Official APIs where appropriate permissions exist
  4. Licensed data providers with verified access rights
- Never present synthetic records as real people or silently replace failed live retrieval with synthetic records
- Never claim complete commenter extraction when only partial source records are available
- Never send real personal profile data to an AI service unless terms and data-processing agreements permit

## 6. Planned Routes & Development Phases

**Planned Routes:** `/` (Landing), `/app` (Overview), `/app/discovery`, `/app/posts`, `/app/people`, `/app/network`, `/app/analytics`, `/app/shortlist`, `/app/exports`, `/app/data-sources`, `/app/evaluation`.

- **Phase 01:** Project foundation, design system, and four-option visual exploration *(completed)*
- **Phase 02:** Complete premium landing page using Design B + Design A editorial typography *(completed)*
- **Phase 03:** Application workspace, dashboard shell, and session architecture *(completed)*
- **Phase 04:** Modular data provider engine, authorised JSON/CSV dataset import, and data integrity *(completed)*
- **Phase 05:** Post discovery, commenter extraction, identity resolution, and traceable results *(completed)*
- **Phase 06:** Genuine semantic AI analysis, professional classification, explainable scoring, and ranking *(completed)*
- **Phase 07:** Advanced People Explorer, explainable Evidence Dossier, side-by-side comparison, session review decisions, and integrated results *(completed)*
- **Phase 08:** Interactive network intelligence, discovery analytics, advanced shortlist management, and verified traceable CSV/JSON exports *(completed)*
- **Phase 09:** Independent AI benchmarking, scientific evaluation, security hardening, performance testing, and final QA *(completed)*
- **Phase 10:** Final release hardening, Mode A/B operating modes, container & deployment packaging, GitHub repository preparation, and submission documentation *(completed)*

## 7. Mandatory Acceptance Criteria

1. Strict separation between authorised real records and clearly labelled synthetic/illustrative samples.
2. Complete source traceability from every ranked profile back to supporting comments and source posts.
3. No unavailable fields invented (`location: null` handled gracefully).
4. Transparent comment completeness reporting (`complete`, `partial`, `unknown`, `unavailable`).
5. Zero authentication barriers along `Landing -> Get Started -> Workspace -> Discovery -> Results -> Export`.
