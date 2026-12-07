import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Loader2,
} from 'lucide-react';
import type {
  CanonicalCommentRecord,
  CanonicalDatasetMetadata,
  CanonicalPostRecord,
  CanonicalProfileRecord,
  ImportValidationReport,
  PaginationMeta,
} from '../../../shared/providerSchemas.ts';
import { SourceCompletenessIndicator } from '../../components/workspace/SourceCompletenessIndicator.tsx';
import { isSafeExternalUrl } from '../../lib/urlSafety.ts';
import {
  ApiClientError,
  fetchCurrentDatasetComments,
  fetchCurrentDatasetPosts,
  fetchCurrentDatasetProfiles,
} from './dataSourcesApi.ts';

type InspectorTab = 'posts' | 'comments' | 'profiles' | 'diagnostics';

interface DatasetRecordInspectorProps {
  dataset: CanonicalDatasetMetadata;
  validationReport: ImportValidationReport | null;
}

const PAGE_SIZE = 10;

function SafeUrlDisplay({ url, isSynthetic }: { url: string; isSynthetic: boolean }) {
  if (!isSynthetic && isSafeExternalUrl(url)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-data text-[11px] text-[var(--edx-accent)] hover:underline break-all"
      >
        <span>{url}</span>
        <ExternalLink className="w-3 h-3 shrink-0" />
      </a>
    );
  }
  return (
    <span className="font-data text-[11px] text-[var(--edx-ink-muted)] break-all">
      {url} {isSynthetic ? '(non-live synthetic URL)' : '(non-live reference)'}
    </span>
  );
}

export function DatasetRecordInspector({
  dataset,
  validationReport,
}: DatasetRecordInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('posts');
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [posts, setPosts] = useState<CanonicalPostRecord[]>([]);
  const [comments, setComments] = useState<CanonicalCommentRecord[]>([]);
  const [profiles, setProfiles] = useState<CanonicalProfileRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);

  // Reset pagination when dataset changes
  useEffect(() => {
    setPage(1);
  }, [dataset.datasetId]);

  useEffect(() => {
    if (activeTab === 'diagnostics') {
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    async function loadPage() {
      setLoading(true);
      setError(null);
      try {
        if (activeTab === 'posts') {
          const res = await fetchCurrentDatasetPosts(page, PAGE_SIZE);
          if (!cancelled) {
            setPosts(res.items);
            setPagination(res.pagination);
          }
        } else if (activeTab === 'comments') {
          const res = await fetchCurrentDatasetComments(page, PAGE_SIZE);
          if (!cancelled) {
            setComments(res.items);
            setPagination(res.pagination);
          }
        } else if (activeTab === 'profiles') {
          const res = await fetchCurrentDatasetProfiles(page, PAGE_SIZE);
          if (!cancelled) {
            setProfiles(res.items);
            setPagination(res.pagination);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load source dataset records.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPage();
    return () => {
      cancelled = true;
    };
  }, [activeTab, page, dataset.datasetId, dataset.importedAt]);

  const tabs: { id: InspectorTab; label: string; count: number }[] = [
    { id: 'posts', label: 'Source Posts', count: dataset.postCount },
    { id: 'comments', label: 'Comment Events', count: dataset.commentCount },
    { id: 'profiles', label: 'Source Profiles', count: dataset.profileCount },
    {
      id: 'diagnostics',
      label: 'Diagnostics',
      count: validationReport?.diagnostics.length ?? dataset.warningCount,
    },
  ];

  const handleTabChange = (tab: InspectorTab) => {
    setActiveTab(tab);
    setPage(1);
  };

  return (
    <section
      aria-labelledby="record-inspector-heading"
      className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
    >
      <div className="px-5 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="record-inspector-heading"
            className="font-display text-sm font-bold text-[var(--edx-ink)]"
          >
            Source Dataset Record Inspector
          </h2>
          <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
            Server-paginated ({PAGE_SIZE} / page) ·{' '}
            {dataset.isSynthetic ? 'Synthetic Fixture' : 'User-Supplied Import'}
          </span>
        </div>

        <div className="flex items-start gap-2 text-xs text-[var(--edx-ink-secondary)]">
          <Info className="w-3.5 h-3.5 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <p>
            These are raw validated <strong>source dataset records</strong> available to the provider engine—not phrase-filtered discovery results or AI-ranked recommendations.
          </p>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Dataset record collections"
        className="flex flex-wrap border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] px-4"
      >
        {tabs.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleTabChange(tab.id)}
              className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                selected
                  ? 'border-[var(--edx-accent)] text-[var(--edx-accent)]'
                  : 'border-transparent text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
              }`}
            >
              {tab.label}{' '}
              <span className="font-data text-[11px] opacity-80">({tab.count})</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {loading && (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--edx-ink-secondary)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--edx-accent)]" />
            <span>Loading page {page}...</span>
          </div>
        )}

        {error && !loading && (
          <div
            role="alert"
            className="p-3.5 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] text-xs text-[#991b1b]"
          >
            {error}
          </div>
        )}

        {!loading && !error && activeTab === 'posts' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--edx-border)] text-[var(--edx-ink-muted)]">
                  <th className="py-2.5 pr-4 font-semibold">Post ID &amp; Date</th>
                  <th className="py-2.5 pr-4 font-semibold">Author &amp; Snippet</th>
                  <th className="py-2.5 pr-4 font-semibold">Completeness</th>
                  <th className="py-2.5 font-semibold">Source URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edx-border)]">
                {posts.map((post) => (
                  <tr key={post.id} className="align-top">
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <div className="font-data font-semibold text-[var(--edx-ink)]">
                        {post.id}
                      </div>
                      <div className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                        {post.publishedAt.slice(0, 10)}
                      </div>
                    </td>
                    <td className="py-3 pr-4 max-w-md space-y-1">
                      <div className="font-semibold text-[var(--edx-ink)]">
                        {post.authorName}
                      </div>
                      <p className="text-[var(--edx-ink-secondary)] leading-relaxed">
                        {post.contentSnippet}
                      </p>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap space-y-1">
                      <SourceCompletenessIndicator
                        completeness={post.commentCompleteness}
                        commentCount={post.retrievedCommentCount}
                      />
                      <div className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                        Known total:{' '}
                        {post.knownCommentTotal !== null ? post.knownCommentTotal : 'Unknown'}
                      </div>
                    </td>
                    <td className="py-3 max-w-xs">
                      <SafeUrlDisplay
                        url={post.originalUrl}
                        isSynthetic={post.provenance.isSynthetic}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && activeTab === 'comments' && (
          <div className="overflow-x-auto">
            {comments.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--edx-ink-muted)]">
                This dataset contains zero comment records.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] text-[var(--edx-ink-muted)]">
                    <th className="py-2.5 pr-4 font-semibold">Comment ID</th>
                    <th className="py-2.5 pr-4 font-semibold">Post / Profile Ref</th>
                    <th className="py-2.5 pr-4 font-semibold">Timestamp</th>
                    <th className="py-2.5 font-semibold">Permitted Comment Text</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)]">
                  {comments.map((cmt) => (
                    <tr key={cmt.id} className="align-top">
                      <td className="py-3 pr-4 font-data font-semibold text-[var(--edx-ink)] whitespace-nowrap">
                        {cmt.id}
                        {cmt.parentCommentId && (
                          <div className="text-[11px] font-normal text-[var(--edx-ink-muted)]">
                            reply to {cmt.parentCommentId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-data text-[11px] text-[var(--edx-ink-secondary)] whitespace-nowrap">
                        <div>post: {cmt.postId}</div>
                        <div>profile: {cmt.commenterProfileId}</div>
                      </td>
                      <td className="py-3 pr-4 font-data text-[11px] text-[var(--edx-ink-muted)] whitespace-nowrap">
                        {cmt.publishedAt ? cmt.publishedAt.slice(0, 16).replace('T', ' ') : 'Unavailable'}
                      </td>
                      <td className="py-3 text-[var(--edx-ink-secondary)] leading-relaxed max-w-lg">
                        {cmt.content}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'profiles' && (
          <div className="overflow-x-auto">
            {profiles.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--edx-ink-muted)]">
                This dataset contains zero profile records.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] text-[var(--edx-ink-muted)]">
                    <th className="py-2.5 pr-4 font-semibold">Profile</th>
                    <th className="py-2.5 pr-4 font-semibold">Role &amp; Organisation</th>
                    <th className="py-2.5 pr-4 font-semibold">Location &amp; Missing Fields</th>
                    <th className="py-2.5 font-semibold">Profile URL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)]">
                  {profiles.map((prof) => (
                    <tr key={prof.id} className="align-top">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <div className="font-semibold text-[var(--edx-ink)]">{prof.name}</div>
                        <div className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                          {prof.id}
                        </div>
                      </td>
                      <td className="py-3 pr-4 max-w-sm space-y-0.5">
                        <div className="text-[var(--edx-ink)]">
                          {prof.currentRole ?? (
                            <span className="text-[var(--edx-ink-muted)]">Role unavailable</span>
                          )}
                        </div>
                        <div className="text-[var(--edx-ink-secondary)]">
                          {prof.organisation ?? (
                            <span className="text-[var(--edx-ink-muted)]">
                              Organisation unavailable
                            </span>
                          )}
                        </div>
                        {prof.headlineOrSummary && (
                          <p className="text-[11px] text-[var(--edx-ink-muted)] line-clamp-2 pt-0.5">
                            {prof.headlineOrSummary}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap space-y-0.5">
                        <div className="text-[var(--edx-ink-secondary)]">
                          {prof.location ?? 'Location unavailable'}
                        </div>
                        {prof.dataCompleteness.missingFields.length > 0 && (
                          <div className="font-data text-[11px] text-[#b45309]">
                            Missing: {prof.dataCompleteness.missingFields.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 max-w-xs">
                        <SafeUrlDisplay
                          url={prof.originalProfileUrl}
                          isSynthetic={prof.provenance.isSynthetic}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {!loading && activeTab === 'diagnostics' && (
          <div className="space-y-4 text-xs">
            {validationReport ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                    <span className="block text-[11px] text-[var(--edx-ink-muted)]">
                      Missing Role
                    </span>
                    <span className="font-data font-bold text-[var(--edx-ink)]">
                      {validationReport.missingFieldStats.missingRole}
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                    <span className="block text-[11px] text-[var(--edx-ink-muted)]">
                      Missing Organisation
                    </span>
                    <span className="font-data font-bold text-[var(--edx-ink)]">
                      {validationReport.missingFieldStats.missingOrganisation}
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                    <span className="block text-[11px] text-[var(--edx-ink-muted)]">
                      Missing Location
                    </span>
                    <span className="font-data font-bold text-[var(--edx-ink)]">
                      {validationReport.missingFieldStats.missingLocation}
                    </span>
                  </div>
                  <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                    <span className="block text-[11px] text-[var(--edx-ink-muted)]">
                      Missing Comment Total
                    </span>
                    <span className="font-data font-bold text-[var(--edx-ink)]">
                      {validationReport.missingFieldStats.missingKnownCommentTotal}
                    </span>
                  </div>
                </div>

                {validationReport.diagnostics.length === 0 ? (
                  <p className="py-6 text-center text-[var(--edx-ink-secondary)]">
                    No validation errors or warnings recorded for this dataset.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--edx-border)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                    {validationReport.diagnostics.map((d, idx) => (
                      <li key={`${d.location}-${idx}`} className="p-3 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-data font-semibold text-[var(--edx-ink)]">
                            {d.location} · {d.code}
                          </span>
                          <span className="font-data text-[11px] uppercase text-[#b45309]">
                            {d.severity}
                          </span>
                        </div>
                        <p className="text-[var(--edx-ink-secondary)]">{d.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="py-6 text-center text-[var(--edx-ink-muted)]">
                No import diagnostics available.
              </p>
            )}
          </div>
        )}

        {/* Pagination Controls */}
        {activeTab !== 'diagnostics' && pagination && pagination.totalPages > 1 && (
          <div className="mt-4 pt-3 border-t border-[var(--edx-border)] flex items-center justify-between gap-3 text-xs">
            <span className="font-data text-[var(--edx-ink-muted)]">
              Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total records)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!pagination.hasPreviousPage || loading}
                className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={!pagination.hasNextPage || loading}
                className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
