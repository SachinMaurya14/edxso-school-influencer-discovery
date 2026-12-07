# EDXSO — Network Intelligence Architecture & Semantics

## Overview

The Network Intelligence workspace (`/app/network`) provides an interactive bipartite relationship graph built with React Flow (`@xyflow/react`) backed by `GET /api/discovery/runs/:runId/network` and `server/intelligence/networkService.ts`.

It consumes **only** the validated `DiscoveryRunResult` and optional `RunAnalysisResult` already stored in session memory. It never triggers additional AI inference, never fabricates social graph links, and never includes unselected posts from the source dataset pool.

## Graph Topology & Node Types

The graph is strictly bipartite:

1. **Source Post Nodes (`nodeType: 'post'`)** — Positioned along the left axis in deterministic `retrievalOrder`. Displays author name, publication date, snippet, unique resolved commenter count, retrieved-vs-known comment count, and comment completeness status.
2. **Resolved Professional Nodes (`nodeType: 'profile'`)** — Placed deterministically across two columns to minimize edge crossings:
   - **Center bridge column:** Multi-post professionals (`distinctPostCount >= 2`) sorted by distinct post count and relevance score.
   - **Right clustered column:** Single-post commenters clustered vertically next to their anchor post.
   - **Unranked distinction:** Profiles without a numeric relevance score render with dashed slate styling and an explicit `Unranked` label (never plotted as `0/100`).
3. **Unresolved Commenter Group Nodes (`nodeType: 'unresolved_group'`)** — Optional dashed amber summary nodes representing comment events that lacked sufficient identity metadata to resolve to a profile. Identities are never fabricated or merged speculatively.

## Relationship Edges & Engagement Disclaimer

- Exactly one `post_profile` edge is created per validated `DiscoveryRelationshipRecord` (`rel_<postId>__<resolvedProfileId>`).
- Repeated comments by the same resolved professional on the same post aggregate onto that single edge (`commentCount`, `commentIds[]`, verbatim `comments[]`), while `distinctPostCount` strictly counts distinct selected posts.
- **Engagement Disclaimer:** Edges represent observed commenting activity on the selected source posts only. They do not represent the full LinkedIn social graph or prove personal relationships or decision-maker access.

## Controls, Display Limits & Accessibility

- **Graph Controls:** Pan, zoom, `Controls`, `MiniMap`, Fit View, Reset View (restores deterministic server layout), node drag, click-to-inspect for posts/profiles/edges/unresolved groups, and connected-neighbor highlighting with non-connected dimming.
- **Full-Population Filtering:** Search text (`q`), source post (`postId`), primary category (`category`), relevance band (`band`), minimum/maximum evidence confidence, shortlist-only, review status, multi-post-only, and ranked/unranked state.
- **Explicit Display Limits:** Defaults to `150` visible profile nodes (hard server cap `250`) to maintain browser responsiveness on large runs. When truncated, an explicit banner discloses matched vs. visible counts.
- **Accessible Tabular Alternative:** Users can switch directly between `Graph View` and `Table Alternative` for full keyboard and screen-reader inspection of every visible edge and direct Evidence Dossier navigation.
