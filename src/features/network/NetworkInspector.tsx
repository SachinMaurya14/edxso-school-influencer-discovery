import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  ExternalLink,
  FileText,
  GitFork,
  MessageSquare,
  User,
  X,
} from 'lucide-react';
import type {
  NetworkPostNode,
  NetworkProfileNode,
  NetworkRelationshipEdge,
  NetworkUnresolvedNode,
} from '../../../shared/intelligenceSchemas.ts';

export type SelectedNetworkEntity =
  | { kind: 'post'; node: NetworkPostNode }
  | { kind: 'profile'; node: NetworkProfileNode }
  | { kind: 'unresolved'; node: NetworkUnresolvedNode }
  | { kind: 'edge'; edge: NetworkRelationshipEdge };

interface NetworkInspectorProps {
  selected: SelectedNetworkEntity | null;
  postById: ReadonlyMap<string, NetworkPostNode>;
  profileById: ReadonlyMap<string, NetworkProfileNode>;
  edges: NetworkRelationshipEdge[];
  engagementDisclaimer: string;
  onClearSelection: () => void;
  onSelectPost: (postId: string) => void;
  onSelectProfile: (profileId: string) => void;
  onToggleShortlist: (profileId: string) => Promise<void>;
  shortlistBusyId: string | null;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Timestamp unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatReviewLabel(status: string): string {
  switch (status) {
    case 'relevant_for_review':
      return 'Relevant for review';
    case 'needs_evidence':
      return 'Needs evidence';
    case 'not_shortlisted':
      return 'Not shortlisted';
    default:
      return 'Not reviewed';
  }
}

export function NetworkInspector({
  selected,
  postById,
  profileById,
  edges,
  engagementDisclaimer,
  onClearSelection,
  onSelectPost,
  onSelectProfile,
  onToggleShortlist,
  shortlistBusyId,
}: NetworkInspectorProps) {
  if (!selected) {
    return (
      <aside className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-3 h-full">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--edx-ink)]">
          <GitFork className="w-4 h-4 text-[#0F766E]" />
          <span>Evidence Inspector</span>
        </div>
        <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed">
          Select any source post node, resolved professional node, or connecting edge on the graph
          to inspect its exact comment provenance, scores, and cross-post participation.
        </p>
        <div className="pt-2 border-t border-[var(--edx-border)] space-y-1.5 text-[11px] text-[var(--edx-ink-secondary)]">
          <p className="font-semibold text-[var(--edx-ink)]">Bipartite Graph Rules</p>
          <ul className="space-y-1 list-disc pl-4">
            <li>Left column: Selected source posts from this run.</li>
            <li>Center column: Multi-post bridge professionals (2+ distinct posts).</li>
            <li>Right column: Single-post commenters clustered by post.</li>
            <li>No synthetic profile-to-profile social edges are fabricated.</li>
          </ul>
        </div>
        <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)] leading-relaxed">
          {engagementDisclaimer}
        </p>
      </aside>
    );
  }

  if (selected.kind === 'post') {
    const post = selected.node;
    const connectedEdges = edges.filter(
      (e) => e.postId === post.postId && e.edgeKind === 'post_profile'
    );

    return (
      <aside className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden flex flex-col h-full">
        <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
            <h3 className="text-xs font-semibold text-[var(--edx-ink)] truncate">
              Source Post #{post.retrievalOrder}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="p-1 text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] rounded-[var(--edx-radius-sm)]"
            aria-label="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-xs flex-1">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--edx-ink)]">{post.authorName}</p>
            <p className="text-[11px] text-[var(--edx-ink-muted)] font-data tabular-nums">
              Published {formatDateTime(post.publishedAt)} · ID {post.postId}
            </p>
          </div>

          <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] p-3">
            {post.contentSnippet}
          </p>

          <dl className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Retrieved Comments</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                {post.retrievedCommentCount}
                {post.knownCommentTotal !== null ? ` / ${post.knownCommentTotal}` : ' (total unknown)'}
              </dd>
            </div>
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Unique Commenters</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                {post.uniqueResolvedCommenterCount}
                {post.unresolvedCommentCount > 0 ? ` (+${post.unresolvedCommentCount} unres.)` : ''}
              </dd>
            </div>
          </dl>

          {post.coverageWarning && (
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[#FFFBEB] border border-[#F59E0B]/40 text-[11px] text-[#92400E] leading-relaxed">
              {post.coverageWarning}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Link
              to={`/app/people?postId=${encodeURIComponent(post.postId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-sm)]"
            >
              Filter People Explorer
              <ArrowUpRight className="w-3 h-3" />
            </Link>
            <Link
              to={`/app/posts?postId=${encodeURIComponent(post.postId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-sm)]"
            >
              Inspect Source Post
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>

          <div className="pt-2 border-t border-[var(--edx-border)] space-y-2">
            <p className="text-[11px] font-semibold text-[var(--edx-ink)]">
              Visible Connected Professionals ({connectedEdges.length})
            </p>
            {connectedEdges.length === 0 ? (
              <p className="text-[11px] text-[var(--edx-ink-muted)]">
                No resolved profiles match the active graph filters for this post.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--edx-border)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] max-h-56 overflow-y-auto">
                {connectedEdges.map((edge) => {
                  const prof = edge.resolvedProfileId
                    ? profileById.get(edge.resolvedProfileId)
                    : null;
                  if (!prof) return null;
                  return (
                    <li key={edge.id}>
                      <button
                        type="button"
                        onClick={() => onSelectProfile(prof.profileId)}
                        className="w-full px-2.5 py-2 text-left hover:bg-[var(--edx-surface-subtle)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-[var(--edx-ink)] truncate">
                            {prof.name}
                          </p>
                          <p className="text-[10px] text-[var(--edx-ink-muted)] truncate">
                            {prof.currentRole ?? 'Role unavailable'}
                          </p>
                        </div>
                        <span className="font-data tabular-nums text-[11px] text-[#0F766E] shrink-0">
                          {prof.relevanceScore !== null ? `${prof.relevanceScore}/100` : 'Unranked'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </aside>
    );
  }

  if (selected.kind === 'profile') {
    const profile = selected.node;
    const connectedEdges = edges.filter(
      (e) => e.resolvedProfileId === profile.profileId && e.edgeKind === 'post_profile'
    );
    const busy = shortlistBusyId === profile.profileId;

    return (
      <aside className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden flex flex-col h-full">
        <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 text-[#0F766E] shrink-0" />
            <h3 className="text-xs font-semibold text-[var(--edx-ink)] truncate">
              Resolved Professional
            </h3>
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="p-1 text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] rounded-[var(--edx-radius-sm)]"
            aria-label="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-xs flex-1">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--edx-ink)]">{profile.name}</p>
            <p className="text-xs text-[var(--edx-ink-secondary)]">
              {profile.currentRole ?? 'Role unavailable'}
              {profile.organisation ? ` · ${profile.organisation}` : ''}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-muted)] font-data">
              {profile.primaryCategoryLabel ?? 'No AI category assigned'} ·{' '}
              {formatReviewLabel(profile.reviewStatus)}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Relevance Score</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                {profile.relevanceScore !== null
                  ? `${profile.relevanceScore}/100 (Rank #${profile.rank})`
                  : 'Unranked'}
              </dd>
            </div>
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Evidence Confidence</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                {profile.evidenceConfidenceIndex !== null
                  ? `${profile.evidenceConfidenceIndex}/100 (${profile.evidenceConfidenceBand})`
                  : 'Unavailable'}
              </dd>
            </div>
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Distinct Posts</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[#0F766E] mt-0.5">
                {profile.distinctPostCount}
              </dd>
            </div>
            <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
              <dt className="text-[var(--edx-ink-muted)]">Comment Events</dt>
              <dd className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                {profile.commentCount}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Link
              to={`/app/people?profileId=${encodeURIComponent(profile.profileId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-sm)]"
            >
              Open Evidence Dossier
              <ArrowUpRight className="w-3 h-3" />
            </Link>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onToggleShortlist(profile.profileId)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-[var(--edx-radius-sm)] border ${
                profile.isShortlisted
                  ? 'border-[#0F766E] bg-[#E7F3F0] text-[#0F766E]'
                  : 'border-[var(--edx-border)] bg-[var(--edx-surface)] text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)]'
              } disabled:opacity-50`}
            >
              <Bookmark className="w-3 h-3" />
              {profile.isShortlisted ? 'Shortlisted' : 'Shortlist'}
            </button>
          </div>

          <div className="pt-2 border-t border-[var(--edx-border)] space-y-2">
            <p className="text-[11px] font-semibold text-[var(--edx-ink)]">
              Post Engagement Evidence ({connectedEdges.length} visible post
              {connectedEdges.length === 1 ? '' : 's'})
            </p>
            <div className="space-y-2">
              {connectedEdges.map((edge) => {
                const post = postById.get(edge.postId);
                return (
                  <div
                    key={edge.id}
                    className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)] space-y-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPost(edge.postId)}
                      className="text-left text-[11px] font-semibold text-[#0F766E] hover:underline"
                    >
                      {post
                        ? `Post #${post.retrievalOrder} · ${post.authorName}`
                        : edge.postId}{' '}
                      ({edge.commentCount} comment{edge.commentCount === 1 ? '' : 's'})
                    </button>
                    {edge.comments.map((c) => (
                      <p
                        key={c.commentId}
                        className="text-[11px] text-[var(--edx-ink-secondary)] leading-relaxed pl-2 border-l border-[var(--edx-border)]"
                      >
                        “{c.content}”
                      </p>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  if (selected.kind === 'unresolved') {
    const group = selected.node;
    const post = postById.get(group.postId);
    return (
      <aside className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden flex flex-col h-full">
        <div className="px-4 py-3 bg-[#FFFBEB] border-b border-[#F59E0B]/40 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
            <h3 className="text-xs font-semibold text-[#92400E] truncate">
              Unresolved Commenters
            </h3>
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="p-1 text-[#92400E] hover:text-[#78350F] rounded-[var(--edx-radius-sm)]"
            aria-label="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs flex-1">
          <p className="text-[var(--edx-ink)] font-semibold">
            {group.unresolvedCommentCount} unresolved comment event
            {group.unresolvedCommentCount === 1 ? '' : 's'}
          </p>
          <p className="text-[var(--edx-ink-secondary)] leading-relaxed">{group.note}</p>
          {post && (
            <button
              type="button"
              onClick={() => onSelectPost(post.postId)}
              className="text-xs font-semibold text-[#0F766E] hover:underline"
            >
              Inspect source Post #{post.retrievalOrder} ({post.authorName})
            </button>
          )}
          <div className="pt-2 border-t border-[var(--edx-border)] text-[11px] font-data text-[var(--edx-ink-muted)]">
            Comment IDs: {group.commentIds.join(', ')}
          </div>
        </div>
      </aside>
    );
  }

  // Edge inspection
  const { edge } = selected;
  const post = postById.get(edge.postId);
  const profile = edge.resolvedProfileId ? profileById.get(edge.resolvedProfileId) : null;

  return (
    <aside className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden flex flex-col h-full">
      <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#0F766E] shrink-0" />
          <h3 className="text-xs font-semibold text-[var(--edx-ink)] truncate">
            Comment Engagement Edge
          </h3>
        </div>
        <button
          type="button"
          onClick={onClearSelection}
          className="p-1 text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] rounded-[var(--edx-radius-sm)]"
          aria-label="Clear selection"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto text-xs flex-1">
        <div className="space-y-2 p-3 rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-[var(--edx-ink-muted)]">
              Source Post
            </span>
            <p className="font-semibold text-[var(--edx-ink)]">
              {post ? `Post #${post.retrievalOrder} · ${post.authorName}` : edge.postId}
            </p>
          </div>
          <div className="pt-1.5 border-t border-[var(--edx-border)]">
            <span className="text-[10px] uppercase tracking-wider text-[var(--edx-ink-muted)]">
              Engaging Commenter
            </span>
            <p className="font-semibold text-[var(--edx-ink)]">
              {profile ? profile.name : 'Unresolved commenter group'}
            </p>
          </div>
          <p className="text-[11px] font-data tabular-nums text-[#0F766E] pt-1">
            {edge.commentCount} source comment event{edge.commentCount === 1 ? '' : 's'} aggregated
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-[var(--edx-ink)]">
            Verbatim Source Comment Evidence
          </p>
          {edge.comments.map((c) => (
            <div
              key={c.commentId}
              className="p-3 rounded-[var(--edx-radius-sm)] bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] space-y-1"
            >
              <p className="text-xs text-[var(--edx-ink)] leading-relaxed">“{c.content}”</p>
              <p className="text-[10px] font-data text-[var(--edx-ink-muted)]">
                {formatDateTime(c.publishedAt)} · {c.commentId}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {profile && (
            <Link
              to={`/app/people?profileId=${encodeURIComponent(profile.profileId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-sm)]"
            >
              Open Dossier
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          )}
          {post && (
            <Link
              to={`/app/posts?postId=${encodeURIComponent(post.postId)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-sm)]"
            >
              Inspect Post
            </Link>
          )}
        </div>

        <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)] leading-relaxed">
          {engagementDisclaimer}
        </p>
      </div>
    </aside>
  );
}
