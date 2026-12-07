import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertCircle,
  GitFork,
  Maximize2,
  RotateCcw,
  Search,
  Table as TableIcon,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../../shared/aiSchemas.ts';
import type {
  NetworkPostNode,
  NetworkProfileNode,
  NetworkRelationshipEdge,
  NetworkResponse,
  NetworkUnresolvedNode,
} from '../../../shared/intelligenceSchemas.ts';
import type { ReviewDecisionStatus } from '../../../shared/schemas.ts';
import {
  fetchRunNetworkApi,
  type NetworkApiFilters,
} from '../intelligence/intelligenceApi.ts';
import { useWorkspaceSession } from '../session/SessionContext.tsx';
import {
  PostGraphNode,
  ProfileGraphNode,
  UnresolvedGroupNode,
  type PostFlowNode,
  type ProfileFlowNode,
  type UnresolvedFlowNode,
} from './GraphNodes.tsx';
import {
  NetworkInspector,
  type SelectedNetworkEntity,
} from './NetworkInspector.tsx';

type AnyGraphNode = PostFlowNode | ProfileFlowNode | UnresolvedFlowNode;

const NODE_TYPES = {
  post: PostGraphNode,
  profile: ProfileGraphNode,
  unresolved_group: UnresolvedGroupNode,
} as const;

interface NetworkWorkspaceProps {
  runId: string;
}

function NetworkCanvasInner({ runId }: NetworkWorkspaceProps) {
  const { state, toggleShortlist } = useWorkspaceSession();
  const { fitView } = useReactFlow();

  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph');
  const [network, setNetwork] = useState<NetworkResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filter state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [postId, setPostId] = useState<string>('all');
  const [category, setCategory] = useState<string>('all');
  const [band, setBand] = useState<string>('all');
  const [minConfidence, setMinConfidence] = useState<string>('');
  const [reviewStatus, setReviewStatus] = useState<'all' | ReviewDecisionStatus>('all');
  const [rankedState, setRankedState] = useState<'all' | 'ranked' | 'unranked'>('all');
  const [shortlistedOnly, setShortlistedOnly] = useState<boolean>(false);
  const [multiPostOnly, setMultiPostOnly] = useState<boolean>(false);

  // Interactive selection & dragged positions
  const [selected, setSelected] = useState<SelectedNetworkEntity | null>(null);
  const [draggedPositions, setDraggedPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [shortlistBusyId, setShortlistBusyId] = useState<string | null>(null);

  const loadNetwork = useCallback(async () => {
    setLoading(true);
    setError(null);
    const parsedMinConf =
      minConfidence.trim() !== '' && Number.isFinite(Number(minConfidence))
        ? Number(minConfidence)
        : null;

    const filters: NetworkApiFilters = {
      q: searchQuery.trim() || undefined,
      postId: postId !== 'all' ? postId : undefined,
      category: category !== 'all' ? category : undefined,
      band: band !== 'all' ? band : undefined,
      minConfidence: parsedMinConf,
      reviewStatus,
      rankedState,
      shortlistedOnly,
      multiPostOnly,
    };

    try {
      const response = await fetchRunNetworkApi(runId, filters);
      setNetwork(response);
      // Clear selection if selected entity is no longer visible after filtering
      setSelected((prev) => {
        if (!prev) return null;
        if (prev.kind === 'post') {
          const match = response.postNodes.find((p) => p.postId === prev.node.postId);
          return match ? { kind: 'post', node: match } : null;
        }
        if (prev.kind === 'profile') {
          const match = response.profileNodes.find((p) => p.profileId === prev.node.profileId);
          return match ? { kind: 'profile', node: match } : null;
        }
        if (prev.kind === 'unresolved') {
          const match = response.unresolvedNodes.find((u) => u.id === prev.node.id);
          return match ? { kind: 'unresolved', node: match } : null;
        }
        const matchEdge = response.edges.find((e) => e.id === prev.edge.id);
        return matchEdge ? { kind: 'edge', edge: matchEdge } : null;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load relationship network.'
      );
    } finally {
      setLoading(false);
    }
  }, [
    runId,
    searchQuery,
    postId,
    category,
    band,
    minConfidence,
    reviewStatus,
    rankedState,
    shortlistedOnly,
    multiPostOnly,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNetwork();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [loadNetwork, state.shortlistedIds.length, state.updatedAt]);

  const postById = useMemo(() => {
    const map = new Map<string, NetworkPostNode>();
    for (const p of network?.postNodes ?? []) {
      map.set(p.postId, p);
    }
    return map;
  }, [network]);

  const profileById = useMemo(() => {
    const map = new Map<string, NetworkProfileNode>();
    for (const p of network?.profileNodes ?? []) {
      map.set(p.profileId, p);
    }
    return map;
  }, [network]);

  const unresolvedById = useMemo(() => {
    const map = new Map<string, NetworkUnresolvedNode>();
    for (const u of network?.unresolvedNodes ?? []) {
      map.set(u.id, u);
    }
    return map;
  }, [network]);

  const edgeById = useMemo(() => {
    const map = new Map<string, NetworkRelationshipEdge>();
    for (const e of network?.edges ?? []) {
      map.set(e.id, e);
    }
    return map;
  }, [network]);

  // Compute connected neighborhood for visual highlight/dimming
  const highlightSets = useMemo(() => {
    if (!selected || !network) {
      return { active: false, nodes: new Set<string>(), edges: new Set<string>() };
    }
    const nodes = new Set<string>();
    const edges = new Set<string>();

    if (selected.kind === 'post') {
      nodes.add(selected.node.id);
      for (const e of network.edges) {
        if (e.sourceNodeId === selected.node.id) {
          edges.add(e.id);
          nodes.add(e.targetNodeId);
        }
      }
    } else if (selected.kind === 'profile') {
      nodes.add(selected.node.id);
      for (const e of network.edges) {
        if (e.targetNodeId === selected.node.id) {
          edges.add(e.id);
          nodes.add(e.sourceNodeId);
        }
      }
    } else if (selected.kind === 'unresolved') {
      nodes.add(selected.node.id);
      for (const e of network.edges) {
        if (e.targetNodeId === selected.node.id) {
          edges.add(e.id);
          nodes.add(e.sourceNodeId);
        }
      }
    } else if (selected.kind === 'edge') {
      edges.add(selected.edge.id);
      nodes.add(selected.edge.sourceNodeId);
      nodes.add(selected.edge.targetNodeId);
    }

    return { active: true, nodes, edges };
  }, [selected, network]);

  const flowNodes: AnyGraphNode[] = useMemo(() => {
    if (!network) return [];
    const postFlow: PostFlowNode[] = network.postNodes.map((post) => {
      const isHit = highlightSets.nodes.has(post.id);
      return {
        id: post.id,
        type: 'post',
        position: draggedPositions[post.id] ?? post.position,
        selected: selected?.kind === 'post' && selected.node.id === post.id,
        data: {
          record: post,
          highlighted: highlightSets.active && isHit,
          dimmed: highlightSets.active && !isHit,
        },
      };
    });

    const profileFlow: ProfileFlowNode[] = network.profileNodes.map((prof) => {
      const isHit = highlightSets.nodes.has(prof.id);
      return {
        id: prof.id,
        type: 'profile',
        position: draggedPositions[prof.id] ?? prof.position,
        selected: selected?.kind === 'profile' && selected.node.id === prof.id,
        data: {
          record: prof,
          highlighted: highlightSets.active && isHit,
          dimmed: highlightSets.active && !isHit,
        },
      };
    });

    const unresolvedFlow: UnresolvedFlowNode[] = network.unresolvedNodes.map((u) => {
      const isHit = highlightSets.nodes.has(u.id);
      return {
        id: u.id,
        type: 'unresolved_group',
        position: draggedPositions[u.id] ?? u.position,
        selected: selected?.kind === 'unresolved' && selected.node.id === u.id,
        data: {
          record: u,
          highlighted: highlightSets.active && isHit,
          dimmed: highlightSets.active && !isHit,
        },
      };
    });

    return [...postFlow, ...profileFlow, ...unresolvedFlow];
  }, [network, draggedPositions, highlightSets, selected]);

  const flowEdges: Edge[] = useMemo(() => {
    if (!network) return [];
    return network.edges.map((edge) => {
      const isSelected = selected?.kind === 'edge' && selected.edge.id === edge.id;
      const isHighlighted = highlightSets.edges.has(edge.id);
      const isDimmed = highlightSets.active && !isHighlighted;
      const isUnresolved = edge.edgeKind === 'post_unresolved';
      const strokeColor = isUnresolved
        ? '#B45309'
        : isSelected || isHighlighted
        ? '#0F766E'
        : edge.commentCount > 1
        ? '#0F766E'
        : '#94A3B8';

      return {
        id: edge.id,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
        type: 'default',
        selected: isSelected,
        label: edge.commentCount > 1 ? `${edge.commentCount} comments` : undefined,
        labelStyle: {
          fontSize: 10,
          fontWeight: 600,
          fill: isUnresolved ? '#92400E' : '#0F766E',
        },
        labelBgStyle: {
          fill: '#FFFFFF',
          fillOpacity: 0.92,
        },
        style: {
          stroke: strokeColor,
          strokeWidth: isSelected ? 2.8 : isHighlighted ? 2.2 : edge.commentCount > 1 ? 2 : 1.35,
          strokeDasharray: isUnresolved ? '4 4' : undefined,
          opacity: isDimmed ? 0.14 : 1,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 12,
          height: 12,
          color: strokeColor,
        },
      };
    });
  }, [network, highlightSets, selected]);

  const handleNodeDrag = useCallback((_event: unknown, node: Node) => {
    setDraggedPositions((prev) => ({
      ...prev,
      [node.id]: node.position,
    }));
  }, []);

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      if (node.type === 'post') {
        const post = network?.postNodes.find((p) => p.id === node.id);
        if (post) setSelected({ kind: 'post', node: post });
      } else if (node.type === 'profile') {
        const prof = network?.profileNodes.find((p) => p.id === node.id);
        if (prof) setSelected({ kind: 'profile', node: prof });
      } else if (node.type === 'unresolved_group') {
        const group = unresolvedById.get(node.id);
        if (group) setSelected({ kind: 'unresolved', node: group });
      }
    },
    [network, unresolvedById]
  );

  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      const record = edgeById.get(edge.id);
      if (record) setSelected({ kind: 'edge', edge: record });
    },
    [edgeById]
  );

  const handleResetView = useCallback(() => {
    setDraggedPositions({});
    setSelected(null);
    window.requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 220 });
    });
  }, [fitView]);

  const handleFitView = useCallback(() => {
    void fitView({ padding: 0.16, duration: 220 });
  }, [fitView]);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setPostId('all');
    setCategory('all');
    setBand('all');
    setMinConfidence('');
    setReviewStatus('all');
    setRankedState('all');
    setShortlistedOnly(false);
    setMultiPostOnly(false);
  }, []);

  const handleToggleShortlist = useCallback(
    async (profileId: string) => {
      setShortlistBusyId(profileId);
      try {
        await toggleShortlist(profileId);
      } finally {
        setShortlistBusyId(null);
      }
    },
    [toggleShortlist]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    postId !== 'all' ||
    category !== 'all' ||
    band !== 'all' ||
    minConfidence.trim() !== '' ||
    reviewStatus !== 'all' ||
    rankedState !== 'all' ||
    shortlistedOnly ||
    multiPostOnly;

  const metrics = network?.metrics;

  return (
    <div className="space-y-4">
      {/* Network Metrics Strip */}
      {metrics && (
        <section
          aria-label="Run network summary metrics"
          className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3"
        >
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Source Post Nodes</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
              {metrics.totalPostNodes}
            </p>
          </div>
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Resolved Profiles</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
              {metrics.totalProfileNodes}
            </p>
          </div>
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Relationship Edges</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[#0F766E] mt-0.5">
              {metrics.totalRelationshipEdges}
            </p>
          </div>
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Multi-Post Bridges</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[#0F766E] mt-0.5">
              {metrics.multiPostProfileCount}
            </p>
          </div>
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Max Distinct Posts</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
              {metrics.maxDistinctPostParticipation}
            </p>
          </div>
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Avg Posts / Profile</p>
            <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
              {metrics.averageDistinctPostParticipation.toFixed(2)}
            </p>
          </div>
        </section>
      )}

      {/* Filter & View Controls */}
      <section
        aria-label="Network filters and view controls"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-[var(--edx-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes by name, role, organisation, or comment..."
              aria-label="Search network nodes"
              className="w-full h-9 pl-8 pr-3 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)] placeholder:text-[var(--edx-ink-muted)] focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Visualization mode"
              className="inline-flex rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[var(--edx-radius-sm)] whitespace-nowrap ${
                  viewMode === 'graph'
                    ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] shadow-2xs'
                    : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
                }`}
              >
                <GitFork className="w-3.5 h-3.5" />
                Graph View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[var(--edx-radius-sm)] whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] shadow-2xs'
                    : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                Table Alternative
              </button>
            </div>

            {viewMode === 'graph' && (
              <>
                <button
                  type="button"
                  onClick={handleFitView}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Fit View
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset View
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <select
            value={postId}
            onChange={(e) => setPostId(e.target.value)}
            aria-label="Filter by source post"
            className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
          >
            <option value="all">All source posts</option>
            {(network?.metrics.postParticipationSummary ?? []).map((p) => (
              <option key={p.postId} value={p.postId}>
                Post #{p.retrievalOrder} · {p.authorName}
              </option>
            ))}
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by primary category"
            className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
          >
            <option value="all">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={band}
            onChange={(e) => setBand(e.target.value)}
            aria-label="Filter by relevance band"
            className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
          >
            <option value="all">All relevance bands</option>
            <option value="high">High relevance</option>
            <option value="moderate">Moderate relevance</option>
            <option value="low">Low relevance</option>
            <option value="insufficient_evidence">Insufficient context</option>
            <option value="unranked">Unranked</option>
          </select>

          <select
            value={reviewStatus}
            onChange={(e) => setReviewStatus(e.target.value as 'all' | ReviewDecisionStatus)}
            aria-label="Filter by review status"
            className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
          >
            <option value="all">All review statuses</option>
            <option value="relevant_for_review">Relevant for review</option>
            <option value="needs_evidence">Needs evidence</option>
            <option value="not_shortlisted">Not shortlisted</option>
            <option value="not_reviewed">Not reviewed</option>
          </select>

          <select
            value={rankedState}
            onChange={(e) => setRankedState(e.target.value as 'all' | 'ranked' | 'unranked')}
            aria-label="Filter by ranked state"
            className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
          >
            <option value="all">Ranked & unranked</option>
            <option value="ranked">Ranked only</option>
            <option value="unranked">Unranked only</option>
          </select>

          <input
            type="number"
            min={0}
            max={100}
            value={minConfidence}
            onChange={(e) => setMinConfidence(e.target.value)}
            placeholder="Min confidence (0–100)"
            aria-label="Minimum evidence confidence"
            className="h-8 px-2.5 text-xs font-data tabular-nums bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)] placeholder:text-[var(--edx-ink-muted)]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--edx-border)] text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-[var(--edx-ink-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={multiPostOnly}
                onChange={(e) => setMultiPostOnly(e.target.checked)}
                className="accent-[#0F766E]"
              />
              Multi-post profiles only (2+ posts)
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--edx-ink-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={shortlistedOnly}
                onChange={(e) => setShortlistedOnly(e.target.checked)}
                className="accent-[#0F766E]"
              />
              Shortlisted only
            </label>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
              >
                <X className="w-3 h-3" />
                Clear filters
              </button>
            )}
          </div>

          {network && (
            <p className="text-[11px] font-data tabular-nums text-[var(--edx-ink-secondary)]">
              Showing{' '}
              <strong className="text-[var(--edx-ink)]">
                {network.visibleCounts.posts}/{network.totalCounts.posts}
              </strong>{' '}
              posts ·{' '}
              <strong className="text-[var(--edx-ink)]">
                {network.visibleCounts.profiles}/{network.totalCounts.profiles}
              </strong>{' '}
              profiles ·{' '}
              <strong className="text-[var(--edx-ink)]">
                {network.visibleCounts.relationships}/{network.totalCounts.relationships}
              </strong>{' '}
              edges
              {network.visibleCounts.unresolvedGroups > 0
                ? ` · ${network.visibleCounts.unresolvedGroups} unresolved group`
                : ''}
            </p>
          )}
        </div>
      </section>

      {network?.displayLimit.applied && network.displayLimit.notice && (
        <div
          role="status"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#FFFBEB] border border-[#F59E0B]/40 text-xs text-[#92400E] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{network.displayLimit.notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {/* Main Content: Graph Canvas + Inspector OR Accessible Table Alternative */}
      {viewMode === 'graph' ? (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4 items-stretch">
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-secondary)]">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0F766E]" />
                  High relevance / Post anchor
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#334155]" />
                  Moderate relevance
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] border border-dashed border-[#64748B] bg-[#F8FAFC]" />
                  Unranked / Insufficient context
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] border border-dashed border-[#B45309] bg-[#FFFBEB]" />
                  Unresolved group
                </span>
              </div>
              {selected && (
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-[#0F766E] font-medium hover:underline"
                >
                  Clear selection
                </button>
              )}
            </div>

            <div className="h-[620px] w-full relative bg-[#F8FAFC]">
              {loading && !network ? (
                <div className="h-full flex items-center justify-center text-xs text-[var(--edx-ink-secondary)]">
                  Loading validated bipartite relationship graph...
                </div>
              ) : flowNodes.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-[var(--edx-ink)]">
                    No nodes match the current filter selection
                  </p>
                  <p className="text-xs text-[var(--edx-ink-secondary)] max-w-md">
                    Clear or relax your network filters to display all posts and resolved
                    professionals from this run.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="mt-2 px-3 py-1.5 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] rounded-[var(--edx-radius-sm)]"
                    >
                      Reset Network Filters
                    </button>
                  )}
                </div>
              ) : (
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={NODE_TYPES}
                  onNodeDrag={handleNodeDrag}
                  onNodeDragStop={handleNodeDrag}
                  onNodeClick={handleNodeClick}
                  onEdgeClick={handleEdgeClick}
                  onPaneClick={() => setSelected(null)}
                  fitView
                  fitViewOptions={{ padding: 0.16 }}
                  minZoom={0.25}
                  maxZoom={1.75}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="#CBD5E1" gap={20} size={1} />
                  <Controls showInteractive={false} />
                  <MiniMap
                    pannable
                    zoomable
                    nodeColor={(n) => {
                      if (n.type === 'post') return '#0F766E';
                      if (n.type === 'unresolved_group') return '#F59E0B';
                      return '#475569';
                    }}
                    maskColor="rgba(248, 250, 252, 0.72)"
                  />
                </ReactFlow>
              )}
            </div>
          </div>

          <div className="min-h-[420px] xl:h-[662px]">
            <NetworkInspector
              selected={selected}
              postById={postById}
              profileById={profileById}
              edges={network?.edges ?? []}
              engagementDisclaimer={
                network?.metrics.engagementDisclaimer ??
                'Edges represent observed commenting activity on selected source posts only.'
              }
              onClearSelection={() => setSelected(null)}
              onSelectPost={(pid) => {
                const match = postById.get(pid);
                if (match) setSelected({ kind: 'post', node: match });
              }}
              onSelectProfile={(profId) => {
                const match = profileById.get(profId);
                if (match) setSelected({ kind: 'profile', node: match });
              }}
              onToggleShortlist={handleToggleShortlist}
              shortlistBusyId={shortlistBusyId}
            />
          </div>
        </div>
      ) : (
        /* Accessible Tabular Alternative */
        <section
          aria-label="Accessible relationship table"
          className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
        >
          <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--edx-ink)]">
              Post-to-Professional Relationships (Tabular Alternative)
            </span>
            <span className="font-data tabular-nums text-[var(--edx-ink-secondary)]">
              {network?.edges.length ?? 0} visible edge
              {(network?.edges.length ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] text-[11px] font-semibold text-[var(--edx-ink-secondary)]">
                  <th className="py-2.5 px-4">Source Post</th>
                  <th className="py-2.5 px-4">Professional / Group</th>
                  <th className="py-2.5 px-4">Primary Category</th>
                  <th className="py-2.5 px-4 text-right">Relevance</th>
                  <th className="py-2.5 px-4 text-right">Distinct Posts</th>
                  <th className="py-2.5 px-4 text-right">Edge Comments</th>
                  <th className="py-2.5 px-4">First Comment Snippet</th>
                  <th className="py-2.5 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edx-border)]">
                {(network?.edges ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-8 px-4 text-center text-[var(--edx-ink-muted)]"
                    >
                      No relationships match the active filters.
                    </td>
                  </tr>
                ) : (
                  (network?.edges ?? []).map((edge) => {
                    const post = postById.get(edge.postId);
                    const prof = edge.resolvedProfileId
                      ? profileById.get(edge.resolvedProfileId)
                      : null;
                    return (
                      <tr key={edge.id} className="hover:bg-[var(--edx-surface-subtle)]">
                        <td className="py-2.5 px-4 align-top">
                          <span className="font-medium text-[var(--edx-ink)]">
                            {post
                              ? `Post #${post.retrievalOrder} · ${post.authorName}`
                              : edge.postId}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 align-top">
                          {prof ? (
                            <div>
                              <p className="font-semibold text-[var(--edx-ink)]">{prof.name}</p>
                              <p className="text-[11px] text-[var(--edx-ink-muted)]">
                                {prof.currentRole ?? 'Role unavailable'}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[#92400E] font-medium">
                              Unresolved commenters
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 align-top text-[var(--edx-ink-secondary)]">
                          {prof?.primaryCategoryLabel ?? '—'}
                        </td>
                        <td className="py-2.5 px-4 align-top text-right font-data tabular-nums">
                          {prof && prof.relevanceScore !== null
                            ? `${prof.relevanceScore}/100`
                            : 'Unranked'}
                        </td>
                        <td className="py-2.5 px-4 align-top text-right font-data tabular-nums">
                          {prof ? prof.distinctPostCount : '—'}
                        </td>
                        <td className="py-2.5 px-4 align-top text-right font-data tabular-nums">
                          {edge.commentCount}
                        </td>
                        <td className="py-2.5 px-4 align-top max-w-xs text-[var(--edx-ink-secondary)]">
                          <span className="line-clamp-2">
                            {edge.comments[0]?.content ?? '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 align-top text-right whitespace-nowrap">
                          {prof ? (
                            <Link
                              to={`/app/people?profileId=${encodeURIComponent(prof.profileId)}`}
                              className="text-[#0F766E] font-semibold hover:underline"
                            >
                              Dossier
                            </Link>
                          ) : (
                            <Link
                              to={`/app/posts?postId=${encodeURIComponent(edge.postId)}`}
                              className="text-[#0F766E] font-semibold hover:underline"
                            >
                              Post
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export function NetworkWorkspace({ runId }: NetworkWorkspaceProps) {
  return (
    <ReactFlowProvider>
      <NetworkCanvasInner runId={runId} />
    </ReactFlowProvider>
  );
}
