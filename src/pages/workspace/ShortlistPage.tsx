import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  Columns2,
  Download,
  Eye,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../../shared/aiSchemas.ts';
import type { ReviewDecisionStatus } from '../../../shared/schemas.ts';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import {
  downloadRunExportApi,
  formatBytesCompact,
  type ExportDownloadMetadata,
} from '../../features/intelligence/intelligenceApi.ts';
import { ComparisonModal } from '../../features/people/ComparisonModal.tsx';
import { REVIEW_STATUS_META } from '../../features/people/resultsTypes.ts';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

type ShortlistSortKey =
  | 'rank_asc'
  | 'score_desc'
  | 'confidence_desc'
  | 'posts_desc'
  | 'name_asc';

export function ShortlistPage() {
  const {
    state,
    runData,
    removeShortlist,
    bulkRemoveShortlist,
    clearShortlist,
    toggleShortlist,
    updateReviewDecision,
    comparisonIds,
    toggleComparison,
    removeComparison,
  } = useWorkspaceSession();

  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);

  // Filter & sort state
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [bandFilter, setBandFilter] = useState('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | ReviewDecisionStatus>('all');
  const [sortBy, setSortBy] = useState<ShortlistSortKey>('rank_asc');

  // Shortlist export state
  const [exportBusy, setExportBusy] = useState<'csv' | 'json' | null>(null);
  const [exportSuccess, setExportSuccess] = useState<ExportDownloadMetadata | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const reviewDecisions = state.reviewDecisions ?? {};

  const shortlistedProfiles = useMemo(
    () => runData.profiles.filter((profile) => state.shortlistedIds.includes(profile.id)),
    [runData.profiles, state.shortlistedIds]
  );

  const summaryStats = useMemo(() => {
    let ranked = 0;
    let high = 0;
    let reviewed = 0;
    for (const profile of shortlistedProfiles) {
      const analysis = runData.profileAnalysesById[profile.id] ?? null;
      if (analysis && analysis.relevanceScore !== null) {
        ranked += 1;
        if (analysis.relevanceBand === 'high') high += 1;
      }
      const decision = reviewDecisions[profile.id];
      if (decision && decision.status !== 'not_reviewed') {
        reviewed += 1;
      }
    }
    return {
      total: shortlistedProfiles.length,
      ranked,
      unranked: shortlistedProfiles.length - ranked,
      high,
      reviewed,
    };
  }, [shortlistedProfiles, runData.profileAnalysesById, reviewDecisions]);

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = shortlistedProfiles.filter((profile) => {
      const analysis = runData.profileAnalysesById[profile.id] ?? null;
      const decision = reviewDecisions[profile.id] ?? null;
      const status: ReviewDecisionStatus = decision?.status ?? 'not_reviewed';

      if (q) {
        const hay = [
          profile.name,
          profile.currentRole ?? '',
          profile.organisation ?? '',
          profile.location ?? '',
          analysis?.primaryCategoryLabel ?? '',
          decision?.note ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (categoryFilter !== 'all' && analysis?.primaryCategory !== categoryFilter) {
        return false;
      }

      if (bandFilter !== 'all') {
        if (bandFilter === 'unranked') {
          if (analysis && analysis.relevanceScore !== null) return false;
        } else if (analysis?.relevanceBand !== bandFilter) {
          return false;
        }
      }

      if (reviewFilter !== 'all' && status !== reviewFilter) {
        return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      const anA = runData.profileAnalysesById[a.id] ?? null;
      const anB = runData.profileAnalysesById[b.id] ?? null;
      switch (sortBy) {
        case 'score_desc':
          return (anB?.relevanceScore ?? -1) - (anA?.relevanceScore ?? -1) || a.name.localeCompare(b.name);
        case 'confidence_desc':
          return (
            (anB?.evidenceConfidence.index ?? -1) - (anA?.evidenceConfidence.index ?? -1) ||
            a.name.localeCompare(b.name)
          );
        case 'posts_desc':
          return b.distinctPostCount - a.distinctPostCount || b.commentCount - a.commentCount;
        case 'name_asc':
          return a.name.localeCompare(b.name);
        case 'rank_asc':
        default:
          return (anA?.rank ?? 99999) - (anB?.rank ?? 99999) || a.name.localeCompare(b.name);
      }
    });
  }, [
    shortlistedProfiles,
    runData.profileAnalysesById,
    reviewDecisions,
    query,
    categoryFilter,
    bandFilter,
    reviewFilter,
    sortBy,
  ]);

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => state.shortlistedIds.includes(id)),
    [selectedIds, state.shortlistedIds]
  );

  const allVisibleSelected =
    filteredAndSorted.length > 0 &&
    filteredAndSorted.every((p) => validSelectedIds.includes(p.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredAndSorted.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...validSelectedIds, ...filteredAndSorted.map((p) => p.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRowSelect = (profileId: string) => {
    setSelectedIds((prev) =>
      prev.includes(profileId) ? prev.filter((id) => id !== profileId) : [...prev, profileId]
    );
  };

  const handleConfirmClear = async () => {
    await clearShortlist();
    setSelectedIds([]);
    setConfirmClear(false);
  };

  const handleConfirmBulkRemove = async () => {
    await bulkRemoveShortlist(validSelectedIds);
    setSelectedIds([]);
    setConfirmBulkRemove(false);
  };

  const handleShortlistDownload = async (format: 'csv' | 'json') => {
    if (!runData.run) return;
    setExportBusy(format);
    setExportError(null);
    setExportSuccess(null);
    try {
      const meta = await downloadRunExportApi(runData.run.runId, {
        format,
        scope: 'shortlist',
        recordType: format === 'json' ? 'bundle' : 'professionals',
        includeBom: format === 'csv',
        includeReviewNotes: false,
        expectedDatasetId: runData.run.datasetId,
        expectedAnalysisRunId: runData.analysis?.analysisRunId ?? undefined,
      });
      setExportSuccess(meta);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Shortlist export failed.');
    } finally {
      setExportBusy(null);
    }
  };

  const hasFilters =
    query.trim() !== '' ||
    categoryFilter !== 'all' ||
    bandFilter !== 'all' ||
    reviewFilter !== 'all';

  return (
    <div className="space-y-5">
      <WorkspacePageHeader
        title="Shortlisted profiles"
        description="Manage, filter, compare, and export shortlisted professionals from your active discovery run with full source traceability."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {shortlistedProfiles.length > 0 && runData.run && (
              <>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleShortlistDownload('csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[#E7F3F0] hover:text-[#0F766E] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {exportBusy === 'csv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Shortlist CSV</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleShortlistDownload('json')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[#E7F3F0] hover:text-[#0F766E] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {exportBusy === 'json' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Shortlist JSON</span>
                </button>
              </>
            )}
            {comparisonIds.length >= 2 && runData.run && (
              <button
                type="button"
                onClick={() => setComparisonOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--edx-accent)] bg-[var(--edx-accent-surface)] border border-[var(--edx-accent)]/35 rounded-[var(--edx-radius-md)] cursor-pointer whitespace-nowrap"
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Compare ({comparisonIds.length})</span>
              </button>
            )}
            <Link
              to="/app/people"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
            >
              People Explorer
            </Link>
          </div>
        }
      />

      {exportSuccess && (
        <div
          role="status"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#E7F3F0] border border-[#0F766E]/35 text-xs text-[#0F766E] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Exported <strong className="font-data">{exportSuccess.filename}</strong> (
            {formatBytesCompact(exportSuccess.byteLength)}
            {exportSuccess.rowCount !== null ? ` · ${exportSuccess.rowCount} shortlisted` : ''}).
          </span>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{exportError}</span>
        </div>
      )}

      {confirmClear && (
        <div
          role="alert"
          className="px-4 py-3 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#991b1b]"
        >
          <span>
            Clear all {shortlistedProfiles.length} shortlisted profile
            {shortlistedProfiles.length === 1 ? '' : 's'} from this session? (AI scores and
            session review notes remain intact.)
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="px-3 py-1.5 font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmClear()}
              className="px-3 py-1.5 font-semibold text-white bg-[#b91c1c] hover:bg-[#991b1b] rounded-[var(--edx-radius-sm)] cursor-pointer"
            >
              Confirm Clear
            </button>
          </div>
        </div>
      )}

      {confirmBulkRemove && validSelectedIds.length > 0 && (
        <div
          role="alert"
          className="px-4 py-3 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#991b1b]"
        >
          <span>
            Remove {validSelectedIds.length} selected profile
            {validSelectedIds.length === 1 ? '' : 's'} from your session shortlist?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmBulkRemove(false)}
              className="px-3 py-1.5 font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmBulkRemove()}
              className="px-3 py-1.5 font-semibold text-white bg-[#b91c1c] hover:bg-[#991b1b] rounded-[var(--edx-radius-sm)] cursor-pointer"
            >
              Remove Selected ({validSelectedIds.length})
            </button>
          </div>
        </div>
      )}

      {shortlistedProfiles.length === 0 ? (
        <EmptyState
          icon={BookmarkCheck}
          title="No professionals shortlisted in this session"
          description="Only validated resolved identities belonging to your active extraction run can be shortlisted. Select profiles in People Explorer, Network Intelligence, or an Evidence Dossier to build your working shortlist."
          primaryAction={
            <Link
              to="/app/people"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Browse People Explorer
            </Link>
          }
          footnote="Shortlist selections and review notes clear automatically when you start a new discovery run, replace the dataset, or clear/expire your temporary session."
        />
      ) : (
        <>
          {/* Summary Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--edx-ink-muted)]">Shortlisted Total</p>
              <p className="font-data tabular-nums text-lg font-semibold text-[#0F766E] mt-0.5">
                {summaryStats.total}
              </p>
            </div>
            <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--edx-ink-muted)]">Ranked / Unranked</p>
              <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
                {summaryStats.ranked} / {summaryStats.unranked}
              </p>
            </div>
            <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--edx-ink-muted)]">High Relevance</p>
              <p className="font-data tabular-nums text-lg font-semibold text-[#0F766E] mt-0.5">
                {summaryStats.high}
              </p>
            </div>
            <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--edx-ink-muted)]">Reviewed in Session</p>
              <p className="font-data tabular-nums text-lg font-semibold text-[var(--edx-ink)] mt-0.5">
                {summaryStats.reviewed}
              </p>
            </div>
          </section>

          {/* Filter, Sort & Bulk Action Toolbar */}
          <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--edx-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search shortlist..."
                  aria-label="Search shortlisted profiles"
                  className="w-full min-h-9 sm:h-8 pl-8 pr-2.5 text-base sm:text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter shortlist by category"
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
                value={bandFilter}
                onChange={(e) => setBandFilter(e.target.value)}
                aria-label="Filter shortlist by relevance band"
                className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                <option value="all">All relevance bands</option>
                <option value="high">High relevance</option>
                <option value="moderate">Moderate relevance</option>
                <option value="low">Low relevance</option>
                <option value="unranked">Unranked</option>
              </select>

              <select
                value={reviewFilter}
                onChange={(e) =>
                  setReviewFilter(e.target.value as 'all' | ReviewDecisionStatus)
                }
                aria-label="Filter shortlist by review decision"
                className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                <option value="all">All review statuses</option>
                {(Object.keys(REVIEW_STATUS_META) as ReviewDecisionStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {REVIEW_STATUS_META[key].label}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ShortlistSortKey)}
                aria-label="Sort shortlist"
                className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                <option value="rank_asc">Sort: Rank (best first)</option>
                <option value="score_desc">Sort: Relevance score (high–low)</option>
                <option value="confidence_desc">Sort: Confidence (high–low)</option>
                <option value="posts_desc">Sort: Distinct posts (most first)</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
              </select>
            </div>

            <div className="pt-2 border-t border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-data tabular-nums text-[11px] text-[var(--edx-ink-secondary)]">
                  Showing {filteredAndSorted.length} of {shortlistedProfiles.length} shortlisted
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setCategoryFilter('all');
                      setBandFilter('all');
                      setReviewFilter('all');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    <X className="w-3 h-3" />
                    Reset filters
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {validSelectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkRemove(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-sm)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Selected ({validSelectedIds.length})
                  </button>
                )}
                {!confirmClear && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#b91c1c] bg-[var(--edx-surface)] hover:bg-[#fef2f2] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Shortlist
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Table */}
          <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px]">
              <thead>
                <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs text-[var(--edx-ink-secondary)]">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible shortlisted profiles"
                      className="accent-[#0F766E]"
                    />
                  </th>
                  <th className="py-3 px-3 font-semibold w-16">Rank</th>
                  <th className="py-3 px-4 font-semibold">Professional</th>
                  <th className="py-3 px-4 font-semibold">Role &amp; AI Category</th>
                  <th className="py-3 px-4 font-semibold text-right">Relevance / Confidence</th>
                  <th className="py-3 px-4 font-semibold">Session Review Decision</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edx-border)] text-xs">
                {filteredAndSorted.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-8 px-4 text-center text-[var(--edx-ink-muted)]"
                    >
                      No shortlisted profiles match your current filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredAndSorted.map((profile) => {
                    const analysis = runData.profileAnalysesById[profile.id] ?? null;
                    const decision = reviewDecisions[profile.id] ?? null;
                    const currentStatus: ReviewDecisionStatus =
                      decision?.status ?? 'not_reviewed';
                    const inCompare = comparisonIds.includes(profile.id);
                    const isChecked = validSelectedIds.includes(profile.id);

                    return (
                      <tr key={profile.id} className="hover:bg-[var(--edx-canvas)] align-top">
                        <td className="py-3.5 px-4">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleRowSelect(profile.id)}
                            aria-label={`Select ${profile.name}`}
                            className="accent-[#0F766E]"
                          />
                        </td>
                        <td className="py-3.5 px-3 font-data font-bold text-[var(--edx-ink)] tabular-nums">
                          {analysis?.rank ? `#${analysis.rank}` : 'Unranked'}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[var(--edx-ink)]">{profile.name}</p>
                          <p className="text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                            {profile.location ?? 'Location unavailable'} ·{' '}
                            <span className="font-data tabular-nums">
                              {profile.distinctPostCount}p / {profile.commentCount}c
                            </span>
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[var(--edx-ink)]">
                            {profile.currentRole ?? 'Role unavailable'}
                            {profile.organisation ? ` · ${profile.organisation}` : ''}
                          </p>
                          <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                            {analysis ? analysis.primaryCategoryLabel : 'Unanalysed'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-data tabular-nums whitespace-nowrap">
                          {analysis ? (
                            <div>
                              <span className="font-bold text-[var(--edx-ink)]">
                                {analysis.relevanceScore !== null
                                  ? `${analysis.relevanceScore}/100`
                                  : 'Unranked'}
                              </span>
                              <span className="block text-[11px] text-[var(--edx-ink-muted)]">
                                Conf {analysis.evidenceConfidence.index}% (
                                {analysis.evidenceConfidence.band})
                              </span>
                            </div>
                          ) : (
                            <span className="text-[var(--edx-ink-muted)]">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <select
                            aria-label={`Session review status for ${profile.name}`}
                            value={currentStatus}
                            onChange={(e) =>
                              void updateReviewDecision(
                                profile.id,
                                e.target.value as ReviewDecisionStatus,
                                decision?.note ?? ''
                              )
                            }
                            className="w-full min-h-8 px-2 py-1 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                          >
                            {(Object.keys(REVIEW_STATUS_META) as ReviewDecisionStatus[]).map(
                              (key) => (
                                <option key={key} value={key}>
                                  {REVIEW_STATUS_META[key].label}
                                </option>
                              )
                            )}
                          </select>
                          {decision?.note && (
                            <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-1 break-words">
                              Note: {decision.note}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to={`/app/people?profileId=${encodeURIComponent(profile.id)}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[var(--edx-accent)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Dossier</span>
                            </Link>
                            <button
                              type="button"
                              onClick={() => toggleComparison(profile.id)}
                              disabled={!inCompare && comparisonIds.length >= 3}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-[var(--edx-radius-sm)] cursor-pointer disabled:opacity-50 ${
                                inCompare
                                  ? 'bg-[var(--edx-accent-surface)] text-[var(--edx-accent)] border-[var(--edx-accent)]/40'
                                  : 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)]'
                              }`}
                            >
                              <Columns2 className="w-3.5 h-3.5" />
                              <span>{inCompare ? 'Added' : 'Compare'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeShortlist(profile.id)}
                              aria-label={`Remove ${profile.name} from shortlist`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#b91c1c] hover:bg-[#fef2f2] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {comparisonOpen && runData.run && comparisonIds.length >= 2 && (
        <ComparisonModal
          runId={runData.run.runId}
          profileIds={comparisonIds}
          shortlistedIds={state.shortlistedIds}
          reviewDecisions={reviewDecisions}
          onToggleShortlist={toggleShortlist}
          onRemoveFromComparison={removeComparison}
          onInspectProfile={() => {
            setComparisonOpen(false);
          }}
          onClose={() => setComparisonOpen(false)}
        />
      )}
    </div>
  );
}

export default ShortlistPage;
