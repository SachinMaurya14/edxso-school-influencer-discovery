import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Search,
  Users,
} from 'lucide-react';
import type { PostAiSummary, ProfileAiAnalysis } from '../../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../../shared/discoverySchemas.ts';
import type { CommentCompleteness } from '../../../shared/schemas.ts';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { isSafeExternalUrl } from '../../lib/urlSafety.ts';

interface PostsTableProps {
  posts: DiscoveredPostRecord[];
  comments?: ExtractedCommentEvent[];
  profiles?: ResolvedProfessionalProfile[];
  profileAnalysesById?: Record<string, ProfileAiAnalysis>;
  postAiSummaries?: Record<string, PostAiSummary>;
  focusedPostId?: string | null;
  hasCompletedRun?: boolean;
  searchPhrase?: string | null;
  loading?: boolean;
}

const COMPLETENESS_LABEL: Record<CommentCompleteness, { label: string; colorClass: string }> = {
  complete: { label: 'Complete', colorClass: 'text-[var(--edx-accent)]' },
  partial: { label: 'Partial', colorClass: 'text-[#b45309]' },
  unknown: { label: 'Unknown', colorClass: 'text-[#0369a1]' },
  unavailable: { label: 'Unavailable', colorClass: 'text-[var(--edx-ink-muted)]' },
};

export function PostsTable({
  posts,
  comments = [],
  profiles = [],
  profileAnalysesById = {},
  postAiSummaries = {},
  focusedPostId = null,
  hasCompletedRun = false,
  searchPhrase = null,
  loading = false,
}: PostsTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [completenessFilter, setCompletenessFilter] = useState<'all' | CommentCompleteness>('all');
  const [sortBy, setSortBy] = useState<'order' | 'date' | 'comments'>('order');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [expandedId, setExpandedId] = useState<string | null>(focusedPostId);

  useEffect(() => {
    if (focusedPostId) {
      setExpandedId(focusedPostId);
    }
  }, [focusedPostId]);

  const profileById = useMemo(() => {
    const map = new Map<string, ResolvedProfessionalProfile>();
    for (const p of profiles) {
      map.set(p.id, p);
    }
    return map;
  }, [profiles]);

  const commentsByPostId = useMemo(() => {
    const map = new Map<string, ExtractedCommentEvent[]>();
    for (const c of comments) {
      const list = map.get(c.postId);
      if (list) list.push(c);
      else map.set(c.postId, [c]);
    }
    return map;
  }, [comments]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return posts
      .filter((post) => {
        if (completenessFilter !== 'all' && post.commentCompleteness !== completenessFilter) {
          return false;
        }
        if (!query) return true;
        return (
          post.authorName.toLowerCase().includes(query) ||
          post.contentSnippet.toLowerCase().includes(query) ||
          post.provenance.providerLabel.toLowerCase().includes(query) ||
          (post.matchEvidence.matchedText?.toLowerCase().includes(query) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'order') {
          return sortDir === 'asc'
            ? a.retrievalOrder - b.retrievalOrder
            : b.retrievalOrder - a.retrievalOrder;
        }
        const diff =
          sortBy === 'date'
            ? Date.parse(a.publishedAt) - Date.parse(b.publishedAt)
            : a.retrievedCommentCount - b.retrievedCommentCount;
        return sortDir === 'asc' ? diff : -diff;
      });
  }, [posts, searchQuery, completenessFilter, sortBy, sortDir]);

  const toggleSort = (field: 'order' | 'date' | 'comments') => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'order' ? 'asc' : 'desc');
    }
  };

  if (loading) {
    return (
      <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-6 text-xs text-[var(--edx-ink-secondary)]">
        Loading selected discovery posts...
      </div>
    );
  }

  if (posts.length === 0) {
    if (hasCompletedRun) {
      return (
        <EmptyState
          icon={FileText}
          title="Discovery completed with 0 matching posts"
          description={`No eligible posts in the active dataset matched “${searchPhrase ?? 'your query'}” within the selected recency window. EDXSO does not fabricate posts when no source matches qualify.`}
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Adjust Phrase or Recency
            </Link>
          }
          footnote="Try a wider recency window (e.g., Last 90 days), related-term lexical mode, or a different topic phrase."
        />
      );
    }

    return (
      <EmptyState
        icon={FileText}
        title="No discovered posts in this session yet"
        description="Run discovery against an active dataset to select up to five recent posts matching your search phrase with full source provenance and comment retrieval completeness."
        primaryAction={
          <Link
            to="/app/discovery"
            className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
          >
            Go to Discovery Workspace
          </Link>
        }
        footnote="No synthetic or placeholder posts are shown before a discovery run executes."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[var(--edx-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter selected posts by author, snippet, or matched text..."
            aria-label="Filter discovered posts"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="posts-completeness-filter" className="text-xs text-[var(--edx-ink-muted)]">
            Completeness:
          </label>
          <select
            id="posts-completeness-filter"
            value={completenessFilter}
            onChange={(e) => setCompletenessFilter(e.target.value as 'all' | CommentCompleteness)}
            className="px-2.5 py-2 text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
          >
            <option value="all">All ({posts.length})</option>
            <option value="complete">Complete</option>
            <option value="partial">Partial</option>
            <option value="unknown">Unknown</option>
            <option value="unavailable">Unavailable</option>
          </select>
        </div>
      </div>

      {/* Responsive Table */}
      <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs text-[var(--edx-ink-secondary)]">
              <th className="py-3 px-4 font-semibold w-10" aria-label="Expand details" />
              <th className="py-3 px-3 font-semibold w-16">
                <button
                  type="button"
                  onClick={() => toggleSort('order')}
                  className="inline-flex items-center gap-1 hover:text-[var(--edx-ink)] cursor-pointer"
                >
                  <span>#</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-3 px-4 font-semibold">Author &amp; Post Snippet</th>
              <th className="py-3 px-4 font-semibold">
                <button
                  type="button"
                  onClick={() => toggleSort('date')}
                  className="inline-flex items-center gap-1 hover:text-[var(--edx-ink)] cursor-pointer"
                >
                  <span>Published</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-3 px-4 font-semibold">Source &amp; Match</th>
              <th className="py-3 px-4 font-semibold">Completeness</th>
              <th className="py-3 px-4 font-semibold">Associated Profiles AI Summary</th>
              <th className="py-3 px-4 font-semibold text-right">
                <button
                  type="button"
                  onClick={() => toggleSort('comments')}
                  className="inline-flex items-center gap-1 hover:text-[var(--edx-ink)] cursor-pointer ml-auto"
                >
                  <span>Comments / People</span>
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--edx-border)] text-xs">
            {filteredPosts.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 px-4 text-center text-[var(--edx-ink-muted)]">
                  No selected posts match the current search or completeness filter.
                </td>
              </tr>
            ) : (
              filteredPosts.map((post) => {
                const isExpanded = expandedId === post.id;
                const isFocused = focusedPostId === post.id;
                const compMeta = COMPLETENESS_LABEL[post.commentCompleteness];
                const safeLink =
                  !post.provenance.isSynthetic && isSafeExternalUrl(post.originalUrl);
                const postComments = commentsByPostId.get(post.id) ?? [];
                const aiSummary = postAiSummaries[post.id] ?? null;

                return (
                  <Fragment key={post.id}>
                    <tr
                      className={`hover:bg-[var(--edx-canvas)] transition-colors align-top ${
                        isFocused ? 'bg-[var(--edx-accent-surface)]/40' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : post.id)}
                          aria-expanded={isExpanded}
                          aria-label={`Toggle details and commenters for post by ${post.authorName}`}
                          className="p-1 text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-3 font-data font-semibold text-[var(--edx-ink)]">
                        #{post.retrievalOrder}
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <p className="font-semibold text-[var(--edx-ink)]">{post.authorName}</p>
                        <p className="text-[var(--edx-ink-secondary)] line-clamp-2 mt-0.5 leading-relaxed">
                          {post.contentSnippet}
                        </p>
                        <p className="font-data text-[11px] text-[var(--edx-accent)] mt-1">
                          {post.matchEvidence.matchStatus === 'exact_phrase'
                            ? `Exact match: "${post.matchEvidence.matchedText ?? post.matchEvidence.normalizedQuery}"`
                            : `Related lexical terms: ${post.matchEvidence.matchedTerms.join(', ')}`}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-data text-[var(--edx-ink-secondary)] whitespace-nowrap">
                        {post.publishedAt.slice(0, 10)}
                      </td>
                      <td className="py-3.5 px-4 text-[var(--edx-ink-secondary)]">
                        <p className="font-medium text-[var(--edx-ink)]">
                          {post.provenance.providerLabel}
                        </p>
                        <p className="text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                          {post.provenance.isSynthetic
                            ? 'Synthetic fixture (non-real)'
                            : 'User-supplied import'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`font-semibold ${compMeta.colorClass}`}>
                          {compMeta.label}
                        </span>
                        {post.knownCommentTotal !== null && (
                          <p className="font-data text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                            Known total: {post.knownCommentTotal}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {aiSummary && aiSummary.associatedProfileCount > 0 ? (
                          <div className="space-y-0.5 font-data tabular-nums">
                            <p className="text-[var(--edx-ink)] font-semibold">
                              <span className="text-[var(--edx-accent)]">
                                {aiSummary.highRelevanceCount} high
                              </span>{' '}
                              · {aiSummary.moderateRelevanceCount} mod · {aiSummary.lowRelevanceCount}{' '}
                              low
                            </p>
                            <p className="text-[11px] font-sans text-[var(--edx-ink-muted)]">
                              {aiSummary.rankedCount} ranked
                              {aiSummary.unrankedCount > 0
                                ? ` · ${aiSummary.unrankedCount} unranked`
                                : ''}
                              {aiSummary.manualReviewCount > 0
                                ? ` · ${aiSummary.manualReviewCount} review`
                                : ''}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--edx-ink-muted)]">
                            {post.uniqueResolvedCommenterCount === 0
                              ? 'No resolved profiles'
                              : 'AI summary pending'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <p className="font-data font-semibold text-[var(--edx-ink)] tabular-nums">
                          {post.retrievedCommentCount} events
                        </p>
                        <p className="font-data text-[11px] text-[var(--edx-ink-secondary)] mt-0.5 tabular-nums">
                          {post.uniqueResolvedCommenterCount} unique
                          {post.unresolvedCommentCount > 0
                            ? ` · ${post.unresolvedCommentCount} unresolved`
                            : ''}
                        </p>
                        <Link
                          to={`/app/people?postId=${encodeURIComponent(post.id)}`}
                          className="inline-block text-[11px] font-semibold text-[var(--edx-accent)] hover:underline mt-1"
                        >
                          Filter People →
                        </Link>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-[var(--edx-canvas)]">
                        <td colSpan={8} className="px-6 py-4 space-y-4">
                          {/* Post Full Metadata & Match Evidence */}
                          <div className="space-y-2.5 text-xs">
                            <p className="text-[var(--edx-ink)] leading-relaxed">
                              {post.contentSnippet}
                            </p>

                            <div className="p-3 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                              <p className="font-semibold text-[var(--edx-ink)]">
                                Qualification &amp; Matching Evidence
                              </p>
                              <p className="text-[var(--edx-ink-secondary)]">
                                {post.matchEvidence.qualificationReason}
                              </p>
                              <p className="text-[11px] text-[var(--edx-ink-muted)]">
                                Supporting snippet: “{post.matchEvidence.supportingSnippet}”
                              </p>
                            </div>

                            {post.coverageWarning && (
                              <div className="p-2.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-sm)] flex items-start gap-2 text-[#92400e]">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{post.coverageWarning}</span>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 text-[11px] text-[var(--edx-ink-muted)]">
                              <div>
                                <span className="block font-semibold text-[var(--edx-ink-secondary)]">
                                  Post ID / Source ID
                                </span>
                                <span className="font-data break-all">
                                  {post.id}
                                  {post.sourcePostId ? ` (${post.sourcePostId})` : ''}
                                </span>
                              </div>
                              <div>
                                <span className="block font-semibold text-[var(--edx-ink-secondary)]">
                                  Comment Breakdown
                                </span>
                                <span className="font-data">
                                  {post.retrievedCommentCount} retrieved ·{' '}
                                  {post.uniqueResolvedCommenterCount} unique ·{' '}
                                  {post.unresolvedCommentCount} unresolved ·{' '}
                                  {post.duplicateCommentCount} duplicate
                                </span>
                              </div>
                              <div>
                                <span className="block font-semibold text-[var(--edx-ink-secondary)]">
                                  Provenance &amp; Completeness Basis
                                </span>
                                <span>
                                  {post.provenance.completenessBasis.replace(/_/g, ' ')}
                                  {post.completenessNote ? ` — ${post.completenessNote}` : ''}
                                </span>
                              </div>
                              <div>
                                <span className="block font-semibold text-[var(--edx-ink-secondary)]">
                                  Original Reference URL
                                </span>
                                {safeLink ? (
                                  <a
                                    href={post.originalUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[var(--edx-accent)] hover:underline break-all"
                                  >
                                    <span>Open source post</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ) : (
                                  <span className="font-data break-all text-[var(--edx-ink-muted)]">
                                    {post.originalUrl} (non-live synthetic reference)
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Associated Commenters & Comment Events for This Post */}
                          <div className="border-t border-[var(--edx-border)] pt-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold text-[var(--edx-ink)] inline-flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                                <span>
                                  Extracted Comment Events for Post #{post.retrievalOrder} (
                                  {postComments.length})
                                </span>
                              </h3>
                              <Link
                                to={`/app/people?postId=${encodeURIComponent(post.id)}`}
                                className="text-[11px] font-semibold text-[var(--edx-accent)] hover:underline"
                              >
                                Filter People Explorer by this post →
                              </Link>
                            </div>

                            {postComments.length === 0 ? (
                              <p className="text-xs text-[var(--edx-ink-muted)]">
                                No comment records were available for this post in the source dataset.
                              </p>
                            ) : (
                              <ul className="divide-y divide-[var(--edx-border)] bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] max-h-72 overflow-y-auto">
                                {postComments.map((comment) => {
                                  const resolved = comment.resolvedProfileId
                                    ? profileById.get(comment.resolvedProfileId)
                                    : null;
                                  const resolvedAnalysis = resolved
                                    ? profileAnalysesById[resolved.id] ?? null
                                    : null;
                                  return (
                                    <li key={comment.id} className="p-3 space-y-1">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-[var(--edx-ink)]">
                                          {resolved ? (
                                            <Link
                                              to={`/app/people?profileId=${encodeURIComponent(resolved.id)}`}
                                              className="text-[var(--edx-accent)] hover:underline"
                                            >
                                              {resolved.name}
                                            </Link>
                                          ) : (
                                            'Unresolved Commenter Identity'
                                          )}
                                          {resolved?.currentRole && (
                                            <span className="font-normal text-[var(--edx-ink-secondary)]">
                                              {' '}
                                              · {resolved.currentRole}
                                              {resolved.organisation
                                                ? `, ${resolved.organisation}`
                                                : ''}
                                            </span>
                                          )}
                                          {resolvedAnalysis && (
                                            <span className="font-data text-[11px] font-normal text-[var(--edx-ink-muted)]">
                                              {' '}
                                              ·{' '}
                                              {resolvedAnalysis.relevanceScore !== null
                                                ? `Score ${resolvedAnalysis.relevanceScore} (#${resolvedAnalysis.rank})`
                                                : 'Unranked'}
                                            </span>
                                          )}
                                        </span>
                                        <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                                          {comment.parentCommentId ? 'Reply · ' : ''}
                                          {comment.publishedAt
                                            ? comment.publishedAt.slice(0, 10)
                                            : 'No timestamp'}
                                        </span>
                                      </div>
                                      <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed">
                                        {comment.content}
                                      </p>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
