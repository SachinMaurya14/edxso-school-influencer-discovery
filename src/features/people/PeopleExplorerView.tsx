import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Cpu,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  NegativeOrUncertainCategoryIdSchema,
  POSITIVE_CATEGORY_IDS,
  type ProfileAiAnalysis,
  type RankingsFacetCounts,
  type RunAnalysisSummary,
} from '../../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  DiscoveryRunSummary,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
  UnresolvedCommenterRecord,
} from '../../../shared/discoverySchemas.ts';
import type { ProfileReviewDecision, ReviewDecisionStatus } from '../../../shared/schemas.ts';
import {
  fetchRunRankingsApi,
  type PaginatedRankingsResponse,
  type RankedProfileItem,
} from '../ai/aiApi.ts';
import { ComparisonModal } from './ComparisonModal.tsx';
import { EvidencePanel } from './EvidencePanel.tsx';
import {
  REVIEW_STATUS_META,
  createDefaultPeopleFilters,
  type ExplorerSortKey,
  type PeopleExplorerFilters,
} from './resultsTypes.ts';

export interface PeopleExplorerViewProps {
  run: DiscoveryRunSummary;
  analysis: RunAnalysisSummary | null;
  posts: DiscoveredPostRecord[];
  allProfiles: ResolvedProfessionalProfile[];
  profileAnalysesById: Record<string, ProfileAiAnalysis>;
  comments: ExtractedCommentEvent[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
  shortlistedIds: string[];
  reviewDecisions: Record<string, ProfileReviewDecision>;
  filters: PeopleExplorerFilters;
  onChangeFilters: (
    updater:
      | PeopleExplorerFilters
      | ((prev: PeopleExplorerFilters) => PeopleExplorerFilters)
  ) => void;
  onResetFilters: () => void;
  comparisonIds: string[];
  onToggleComparison: (profileId: string) => { accepted: boolean; reason: string | null };
  onRemoveComparison: (profileId: string) => void;
  onClearComparison: () => void;
  onToggleShortlist: (profileId: string) => void;
  onSaveReviewDecision: (
    profileId: string,
    status: ReviewDecisionStatus,
    note: string
  ) => Promise<{ ok: true; decision: ProfileReviewDecision | null } | { ok: false; error: string }>;
  onTriggerAnalysis?: (forceReanalyse: boolean) => void;
  isAnalysing?: boolean;
  initialProfileId?: string | null;
  initialPostId?: string | null;
  initialBand?: string | null;
  initialCategory?: string | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  school_education_consultant: 'School / Education Consultant',
  former_principal_headteacher: 'Former Principal / Headteacher',
  school_director_leader: 'School Director / Leader',
  education_entrepreneur: 'Education Entrepreneur',
  school_network_partnerships: 'School Network / Partnerships',
  multi_school_advisor: 'Multi-School Advisor',
  education_trustee_governance: 'Education Trustee / Governance',
  school_procurement_decision_support: 'School Procurement & Decision Support',
  other_school_ecosystem_professional: 'Other School Ecosystem Professional',
  classroom_teacher_only: 'Classroom Teacher (Non-Decision)',
  individual_tutor: 'Individual Tutor',
  student_or_parent: 'Student / Parent',
  unrelated_sales_professional: 'Unrelated Sales Professional',
  unrelated_technology_professional: 'Unrelated Technology Professional',
  unrelated_business_professional: 'Unrelated Business Professional',
  insufficient_professional_context: 'Insufficient Professional Context',
};

function parseScoreBound(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, num));
}

function bandShortLabel(band: ProfileAiAnalysis['relevanceBand']): string {
  switch (band) {
    case 'high':
      return 'High';
    case 'moderate':
      return 'Moderate';
    case 'low':
      return 'Low';
    case 'insufficient_evidence':
      return 'Insufficient';
    case 'analysis_failed':
      return 'Failed';
  }
}

function bandTextColor(band: ProfileAiAnalysis['relevanceBand']): string {
  switch (band) {
    case 'high':
      return 'text-[var(--edx-accent)]';
    case 'moderate':
      return 'text-[#1d4ed8]';
    case 'low':
      return 'text-[var(--edx-ink-secondary)]';
    case 'insufficient_evidence':
      return 'text-[#b45309]';
    case 'analysis_failed':
      return 'text-[#b91c1c]';
  }
}

function confidenceTextColor(band: 'high' | 'moderate' | 'limited'): string {
  if (band === 'high') return 'text-[var(--edx-accent)]';
  if (band === 'moderate') return 'text-[#1d4ed8]';
  return 'text-[#b45309]';
}

export function PeopleExplorerView({
  run,
  analysis,
  posts,
  allProfiles,
  profileAnalysesById,
  comments,
  unresolvedCommenters,
  shortlistedIds,
  reviewDecisions,
  filters,
  onChangeFilters,
  onResetFilters,
  comparisonIds,
  onToggleComparison,
  onRemoveComparison,
  onClearComparison,
  onToggleShortlist,
  onSaveReviewDecision,
  onTriggerAnalysis,
  isAnalysing = false,
  initialProfileId = null,
  initialPostId = null,
  initialBand = null,
  initialCategory = null,
}: PeopleExplorerViewProps) {
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(initialProfileId);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [comparisonNotice, setComparisonNotice] = useState<string | null>(null);

  const [queryResponse, setQueryResponse] = useState<PaginatedRankingsResponse | null>(null);
  const [queryLoading, setQueryLoading] = useState(true);
  const [queryError, setQueryError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const lastTriggerElRef = useRef<HTMLElement | null>(null);

  // Track responsive viewport breakpoint (< 1280px uses drawer overlay for Evidence Dossier)
  useEffect(() => {
    const updateViewport = () => {
      setIsMobileViewport(window.innerWidth < 1280);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  // Apply URL deep-link params when navigated from Posts / Overview / Shortlist
  useEffect(() => {
    if (initialPostId) {
      onChangeFilters((prev) => ({ ...prev, postId: initialPostId, page: 1 }));
      setShowMoreFilters(true);
    }
  }, [initialPostId, onChangeFilters]);

  useEffect(() => {
    if (initialBand) {
      onChangeFilters((prev) => ({ ...prev, band: initialBand, page: 1 }));
    }
  }, [initialBand, onChangeFilters]);

  useEffect(() => {
    if (initialCategory) {
      onChangeFilters((prev) => ({ ...prev, category: initialCategory, page: 1 }));
    }
  }, [initialCategory, onChangeFilters]);

  useEffect(() => {
    if (initialProfileId) {
      setSelectedProfileId(initialProfileId);
    }
  }, [initialProfileId]);

  // Keep search input synchronized when filters are externally reset
  useEffect(() => {
    setSearchDraft(filters.q);
  }, [filters.q]);

  // Debounce search text into filters.q
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchDraft !== filters.q) {
        onChangeFilters((prev) => ({ ...prev, q: searchDraft, page: 1 }));
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchDraft, filters.q, onChangeFilters]);

  // Build stable signature for shortlist/review changes so server facets & review/shortlist filters stay live
  const reviewSignature = useMemo(() => {
    const keys = Object.keys(reviewDecisions).sort();
    return keys.map((k) => `${k}:${reviewDecisions[k].status}:${reviewDecisions[k].updatedAt}`).join('|');
  }, [reviewDecisions]);
  const shortlistSignature = useMemo(() => shortlistedIds.join(','), [shortlistedIds]);

  // Server-driven rankings query with stale-response cancellation
  useEffect(() => {
    const controller = new AbortController();
    const seq = ++requestSeqRef.current;
    setQueryLoading(true);
    setQueryError(null);

    fetchRunRankingsApi(run.runId, {
      page: filters.page,
      pageSize: filters.pageSize,
      q: filters.q,
      category: filters.category,
      includeSecondary: filters.includeSecondary,
      band: filters.band,
      minScore: parseScoreBound(filters.minScore),
      maxScore: parseScoreBound(filters.maxScore),
      confidence: filters.confidence,
      minConfidence: parseScoreBound(filters.minConfidence),
      maxConfidence: parseScoreBound(filters.maxConfidence),
      postId: filters.postId,
      hasProfileUrl: filters.hasProfileUrl,
      missingContext: filters.missingContext,
      hasConflicts: filters.hasConflicts,
      manualReviewOnly: filters.manualReviewOnly,
      insufficientOnly: filters.insufficientOnly,
      shortlistedOnly: filters.shortlistedOnly,
      rankedState: filters.rankedState,
      reviewStatus: filters.reviewStatus,
      sort: filters.sort,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setQueryResponse(res);
      })
      .catch((err) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setQueryError(
          err instanceof Error ? err.message : 'Unable to fetch ranked professionals.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted && seq === requestSeqRef.current) {
          setQueryLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    run.runId,
    analysis?.analysisRunId,
    filters,
    shortlistSignature,
    reviewSignature,
  ]);

  const items: RankedProfileItem[] = queryResponse?.items ?? [];
  const facets: RankingsFacetCounts | undefined = queryResponse?.facets;
  const pagination = queryResponse?.pagination;

  const profileById = useMemo(() => {
    const map = new Map<string, ResolvedProfessionalProfile>();
    for (const p of allProfiles) map.set(p.id, p);
    for (const item of items) map.set(item.profile.id, item.profile);
    return map;
  }, [allProfiles, items]);

  const postMap = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  const shortlistedSet = useMemo(() => new Set(shortlistedIds), [shortlistedIds]);
  const comparisonSet = useMemo(() => new Set(comparisonIds), [comparisonIds]);

  const selectedProfile = selectedProfileId ? profileById.get(selectedProfileId) ?? null : null;
  const selectedAnalysis = useMemo(() => {
    if (!selectedProfileId) return null;
    const fromPage = items.find((i) => i.profile.id === selectedProfileId)?.analysis;
    return fromPage ?? profileAnalysesById[selectedProfileId] ?? null;
  }, [selectedProfileId, items, profileAnalysesById]);

  const updateFilter = useCallback(
    <K extends keyof PeopleExplorerFilters>(key: K, value: PeopleExplorerFilters[K]) => {
      onChangeFilters((prev) => ({
        ...prev,
        [key]: value,
        page: key === 'page' ? (value as number) : 1,
      }));
    },
    [onChangeFilters]
  );

  const handleCloseDossier = useCallback(() => {
    setSelectedProfileId(null);
    if (isMobileViewport && lastTriggerElRef.current) {
      lastTriggerElRef.current.focus();
      lastTriggerElRef.current = null;
    }
  }, [isMobileViewport]);

  const handleSelectProfile = useCallback((profileId: string, triggerEl?: HTMLElement | null) => {
    if (triggerEl) {
      lastTriggerElRef.current = triggerEl;
    }
    setSelectedProfileId(profileId);
  }, []);

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLTableRowElement>,
    profileId: string,
    rowIndex: number
  ) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleSelectProfile(profileId, event.currentTarget);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = document.getElementById(`people-row-${rowIndex + 1}`);
      next?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = document.getElementById(`people-row-${rowIndex - 1}`);
      prev?.focus();
    }
  };

  const handleComparisonCheckbox = (profileId: string) => {
    setComparisonNotice(null);
    const res = onToggleComparison(profileId);
    if (!res.accepted && res.reason) {
      setComparisonNotice(res.reason);
    }
  };

  // Build active filter chips list
  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (filters.q.trim()) {
      chips.push({
        id: 'q',
        label: `Search: “${filters.q.trim()}”`,
        onRemove: () => {
          setSearchDraft('');
          updateFilter('q', '');
        },
      });
    }
    if (filters.category !== 'all') {
      const catLabel =
        filters.category === 'positive'
          ? 'Positive target categories'
          : filters.category === 'negative_or_uncertain'
          ? 'Non-target / uncertain'
          : CATEGORY_LABELS[filters.category] ?? filters.category;
      chips.push({
        id: 'category',
        label: `Category: ${catLabel}${filters.includeSecondary ? ' (+secondary)' : ''}`,
        onRemove: () =>
          onChangeFilters((prev) => ({
            ...prev,
            category: 'all',
            includeSecondary: false,
            page: 1,
          })),
      });
    }
    if (filters.band !== 'all') {
      chips.push({
        id: 'band',
        label: `Band: ${filters.band.replace('_', ' ')}`,
        onRemove: () => updateFilter('band', 'all'),
      });
    }
    if (filters.minScore.trim() || filters.maxScore.trim()) {
      chips.push({
        id: 'scoreRange',
        label: `Score: ${filters.minScore || '0'}–${filters.maxScore || '100'}`,
        onRemove: () =>
          onChangeFilters((prev) => ({ ...prev, minScore: '', maxScore: '', page: 1 })),
      });
    }
    if (filters.confidence !== 'all') {
      chips.push({
        id: 'confidence',
        label: `Confidence: ${filters.confidence}`,
        onRemove: () => updateFilter('confidence', 'all'),
      });
    }
    if (filters.minConfidence.trim() || filters.maxConfidence.trim()) {
      chips.push({
        id: 'confRange',
        label: `Confidence: ${filters.minConfidence || '0'}–${filters.maxConfidence || '100'}`,
        onRemove: () =>
          onChangeFilters((prev) => ({
            ...prev,
            minConfidence: '',
            maxConfidence: '',
            page: 1,
          })),
      });
    }
    if (filters.postId !== 'all') {
      const post = postMap.get(filters.postId);
      chips.push({
        id: 'postId',
        label: `Post: ${post ? post.authorName : filters.postId}`,
        onRemove: () => updateFilter('postId', 'all'),
      });
    }
    if (filters.hasProfileUrl !== 'all') {
      chips.push({
        id: 'hasProfileUrl',
        label: filters.hasProfileUrl === 'yes' ? 'Has profile URL' : 'Missing profile URL',
        onRemove: () => updateFilter('hasProfileUrl', 'all'),
      });
    }
    if (filters.missingContext !== 'all') {
      chips.push({
        id: 'missingContext',
        label:
          filters.missingContext === 'missing' ? 'Missing context fields' : 'Complete context',
        onRemove: () => updateFilter('missingContext', 'all'),
      });
    }
    if (filters.rankedState !== 'all') {
      chips.push({
        id: 'rankedState',
        label: filters.rankedState === 'ranked' ? 'Ranked only' : 'Unranked only',
        onRemove: () => updateFilter('rankedState', 'all'),
      });
    }
    if (filters.reviewStatus !== 'all') {
      chips.push({
        id: 'reviewStatus',
        label: `Review: ${REVIEW_STATUS_META[filters.reviewStatus].shortLabel}`,
        onRemove: () => updateFilter('reviewStatus', 'all'),
      });
    }
    if (filters.manualReviewOnly) {
      chips.push({
        id: 'manualReviewOnly',
        label: 'Manual review recommended',
        onRemove: () => updateFilter('manualReviewOnly', false),
      });
    }
    if (filters.hasConflicts) {
      chips.push({
        id: 'hasConflicts',
        label: 'Conflicting evidence',
        onRemove: () => updateFilter('hasConflicts', false),
      });
    }
    if (filters.shortlistedOnly) {
      chips.push({
        id: 'shortlistedOnly',
        label: 'Shortlisted only',
        onRemove: () => updateFilter('shortlistedOnly', false),
      });
    }
    if (filters.insufficientOnly) {
      chips.push({
        id: 'insufficientOnly',
        label: 'Insufficient evidence only',
        onRemove: () => updateFilter('insufficientOnly', false),
      });
    }
    return chips;
  }, [filters, postMap, onChangeFilters, updateFilter]);

  const handleClearAllFilters = () => {
    setSearchDraft('');
    onResetFilters();
  };

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (filters.minScore || filters.maxScore) count++;
    if (filters.minConfidence || filters.maxConfidence) count++;
    if (filters.postId !== 'all') count++;
    if (filters.hasProfileUrl !== 'all') count++;
    if (filters.missingContext !== 'all') count++;
    if (filters.rankedState !== 'all') count++;
    if (filters.reviewStatus !== 'all') count++;
    if (filters.manualReviewOnly) count++;
    if (filters.hasConflicts) count++;
    if (filters.shortlistedOnly) count++;
    if (filters.includeSecondary) count++;
    return count;
  }, [filters]);

  const startIndex = pagination ? (pagination.page - 1) * pagination.pageSize + 1 : 0;
  const endIndex = pagination
    ? Math.min(pagination.totalItems, pagination.page * pagination.pageSize)
    : 0;

  return (
    <div className="space-y-5">
      {/* Results Intelligence Summary Strip */}
      <section
        aria-label="Run results summary"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3 border-b border-[var(--edx-border)]">
          <div className="space-y-0.5">
            <p className="text-xs text-[var(--edx-ink-secondary)]">
              Active query:{' '}
              <strong className="text-[var(--edx-ink)]">“{run.searchPhrase}”</strong> ·{' '}
              <span>{run.providerLabel}</span>
              {run.isSynthetic && (
                <span className="text-[#92400e] font-medium"> (Synthetic fixture)</span>
              )}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">
              {analysis
                ? `Ranked locally via ${analysis.modelId} (${analysis.rankingConfigVersion} · ${analysis.prototypeLibraryVersion})`
                : 'Extraction complete — semantic AI ranking not yet generated for this run.'}
            </p>
          </div>

          {onTriggerAnalysis && (
            <button
              type="button"
              disabled={isAnalysing}
              onClick={() => onTriggerAnalysis(Boolean(analysis))}
              className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer disabled:opacity-60 self-start md:self-auto whitespace-nowrap"
            >
              {isAnalysing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--edx-accent)]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
              )}
              <span>
                {isAnalysing
                  ? 'Running Semantic AI…'
                  : analysis
                  ? 'Re-run Semantic AI'
                  : 'Run Semantic AI Ranking'}
              </span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Extracted profiles</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] tabular-nums mt-0.5">
              {run.counts.resolvedUniqueProfiles}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              {run.counts.selectedDiscoveredPosts} posts · {run.counts.retrievedCommentEvents} comments
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Ranked professionals</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] tabular-nums mt-0.5">
              {analysis ? analysis.rankedProfileCount : '—'}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              {analysis
                ? `${analysis.insufficientEvidenceCount} unranked · ${analysis.failedAnalysisCount} failed`
                : 'Pending AI'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">High relevance (≥75)</p>
            <p className="font-data text-lg font-bold text-[var(--edx-accent)] tabular-nums mt-0.5">
              {analysis ? analysis.highRelevanceCount : '—'}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              {analysis
                ? `${analysis.moderateRelevanceCount} mod · ${analysis.lowRelevanceCount} low`
                : 'Not scored'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Manual review flags</p>
            <p className="font-data text-lg font-bold text-[#b45309] tabular-nums mt-0.5">
              {analysis ? analysis.manualReviewCount : '—'}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              {facets ? `${facets.missingContextCount} missing context` : 'Context check'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Source coverage</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] tabular-nums mt-0.5">
              {run.counts.postsCompleteCoverage}/{run.counts.selectedDiscoveredPosts}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              Complete posts (separate from AI)
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">Session curation</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] tabular-nums mt-0.5">
              {shortlistedIds.length}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              Shortlisted · {Object.keys(reviewDecisions).length} reviewed
            </p>
          </div>
        </div>

        {unresolvedCommenters.length > 0 && (
          <p className="text-[11px] text-[#92400e] bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-sm)] px-3 py-2">
            {unresolvedCommenters.length} extracted comment event
            {unresolvedCommenters.length === 1 ? ' was' : 's were'} preserved as unresolved
            commenter records due to missing identity signals and are excluded from ranked profiles.
          </p>
        )}
      </section>

      {/* Search, Filter & Sort Toolbar */}
      <section
        aria-label="Filter and sort professionals"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-3.5"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          {/* Search Input */}
          <div className="md:col-span-4 relative">
            <Search
              className="w-4 h-4 text-[var(--edx-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search name, role, org, location, explanation..."
              aria-label="Search professionals"
              className="w-full min-h-10 pl-9 pr-3 py-2 text-base sm:text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            />
          </div>

          {/* Category Filter */}
          <div className="md:col-span-3">
            <select
              aria-label="Filter by professional category"
              value={filters.category}
              onChange={(e) => updateFilter('category', e.target.value)}
              className="w-full min-h-10 px-2.5 py-2 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            >
              <option value="all">
                All categories ({facets?.totalProfiles ?? run.counts.resolvedUniqueProfiles})
              </option>
              <option value="positive">
                Positive school-ecosystem targets ({facets?.positiveCategoryCount ?? 0})
              </option>
              <option value="negative_or_uncertain">
                Non-target or uncertain ({facets?.negativeOrUncertainCount ?? 0})
              </option>
              <optgroup label="Positive Target Categories">
                {POSITIVE_CATEGORY_IDS.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat] ?? cat} ({facets?.byPrimaryCategory[cat] ?? 0})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Non-Target / Uncertain Categories">
                {NegativeOrUncertainCategoryIdSchema.options.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat] ?? cat} ({facets?.byPrimaryCategory[cat] ?? 0})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Relevance Band */}
          <div className="md:col-span-2">
            <select
              aria-label="Filter by relevance band"
              value={filters.band}
              onChange={(e) => updateFilter('band', e.target.value)}
              className="w-full min-h-10 px-2.5 py-2 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            >
              <option value="all">All relevance bands</option>
              <option value="high">High ≥75 ({facets?.byRelevanceBand.high ?? 0})</option>
              <option value="moderate">
                Moderate 50–74 ({facets?.byRelevanceBand.moderate ?? 0})
              </option>
              <option value="low">Low &lt;50 ({facets?.byRelevanceBand.low ?? 0})</option>
              <option value="insufficient_evidence">
                Insufficient ({facets?.byRelevanceBand.insufficient_evidence ?? 0})
              </option>
              {(facets?.byRelevanceBand.analysis_failed ?? 0) > 0 && (
                <option value="analysis_failed">
                  Failed ({facets?.byRelevanceBand.analysis_failed ?? 0})
                </option>
              )}
            </select>
          </div>

          {/* Sort */}
          <div className="md:col-span-2">
            <select
              aria-label="Sort professionals"
              value={filters.sort}
              onChange={(e) => updateFilter('sort', e.target.value as ExplorerSortKey)}
              className="w-full min-h-10 px-2.5 py-2 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            >
              <option value="rank_asc">Sort: AI Rank (default)</option>
              <option value="score_desc">Score: High → Low</option>
              <option value="score_asc">Score: Low → High</option>
              <option value="confidence_desc">Confidence: High → Low</option>
              <option value="confidence_asc">Confidence: Low → High</option>
              <option value="posts_desc">Posts engaged: Most</option>
              <option value="posts_asc">Posts engaged: Fewest</option>
              <option value="comments_desc">Comments: Most</option>
              <option value="comments_asc">Comments: Fewest</option>
              <option value="name_asc">Name: A → Z</option>
              <option value="name_desc">Name: Z → A</option>
              <option value="org_asc">Organisation: A → Z</option>
              <option value="org_desc">Organisation: Z → A</option>
            </select>
          </div>

          {/* Toggle More Filters */}
          <div className="md:col-span-1 flex justify-end">
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              aria-expanded={showMoreFilters}
              className={`w-full min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[var(--edx-radius-md)] border cursor-pointer whitespace-nowrap ${
                showMoreFilters || advancedFilterCount > 0
                  ? 'bg-[var(--edx-accent-surface)] text-[var(--edx-accent)] border-[var(--edx-accent)]/40'
                  : 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="md:hidden lg:inline">Filters</span>
              {advancedFilterCount > 0 && (
                <span className="font-data text-[11px] font-bold">({advancedFilterCount})</span>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Filters */}
        {showMoreFilters && (
          <div className="pt-3.5 border-t border-[var(--edx-border)] space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label
                  htmlFor="filter-confidence-band"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Evidence confidence band
                </label>
                <select
                  id="filter-confidence-band"
                  value={filters.confidence}
                  onChange={(e) => updateFilter('confidence', e.target.value)}
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">All confidence bands</option>
                  <option value="high">High ({facets?.byConfidenceBand.high ?? 0})</option>
                  <option value="moderate">
                    Moderate ({facets?.byConfidenceBand.moderate ?? 0})
                  </option>
                  <option value="limited">
                    Limited ({facets?.byConfidenceBand.limited ?? 0})
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1">
                  Relevance score range (0–100)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Min"
                    aria-label="Minimum relevance score"
                    value={filters.minScore}
                    onChange={(e) => updateFilter('minScore', e.target.value)}
                    className="w-full min-h-9 px-2 py-1.5 font-data bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                  />
                  <span className="text-[var(--edx-ink-muted)]">–</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Max"
                    aria-label="Maximum relevance score"
                    value={filters.maxScore}
                    onChange={(e) => updateFilter('maxScore', e.target.value)}
                    className="w-full min-h-9 px-2 py-1.5 font-data bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1">
                  Confidence index range (0–100)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Min"
                    aria-label="Minimum confidence index"
                    value={filters.minConfidence}
                    onChange={(e) => updateFilter('minConfidence', e.target.value)}
                    className="w-full min-h-9 px-2 py-1.5 font-data bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                  />
                  <span className="text-[var(--edx-ink-muted)]">–</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Max"
                    aria-label="Maximum confidence index"
                    value={filters.maxConfidence}
                    onChange={(e) => updateFilter('maxConfidence', e.target.value)}
                    className="w-full min-h-9 px-2 py-1.5 font-data bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="filter-source-post"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Source discovered post
                </label>
                <select
                  id="filter-source-post"
                  value={filters.postId}
                  onChange={(e) => updateFilter('postId', e.target.value)}
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">All discovered posts ({posts.length})</option>
                  {posts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.authorName} ({p.publishedAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-profile-url"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Profile URL availability
                </label>
                <select
                  id="filter-profile-url"
                  value={filters.hasProfileUrl}
                  onChange={(e) =>
                    updateFilter('hasProfileUrl', e.target.value as 'all' | 'yes' | 'no')
                  }
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">All URLs</option>
                  <option value="yes">Has URL ({facets?.withProfileUrlCount ?? 0})</option>
                  <option value="no">Missing URL ({facets?.withoutProfileUrlCount ?? 0})</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-missing-context"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Profile context completeness
                </label>
                <select
                  id="filter-missing-context"
                  value={filters.missingContext}
                  onChange={(e) =>
                    updateFilter('missingContext', e.target.value as 'all' | 'missing' | 'complete')
                  }
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">All profiles</option>
                  <option value="complete">
                    Complete context ({facets?.completeContextCount ?? 0})
                  </option>
                  <option value="missing">
                    Missing context ({facets?.missingContextCount ?? 0})
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-ranked-state"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Ranking status
                </label>
                <select
                  id="filter-ranked-state"
                  value={filters.rankedState}
                  onChange={(e) =>
                    updateFilter('rankedState', e.target.value as 'all' | 'ranked' | 'unranked')
                  }
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">Ranked &amp; unranked</option>
                  <option value="ranked">Ranked only ({facets?.rankedCount ?? 0})</option>
                  <option value="unranked">Unranked only ({facets?.unrankedCount ?? 0})</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-review-status"
                  className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
                >
                  Session review status
                </label>
                <select
                  id="filter-review-status"
                  value={filters.reviewStatus}
                  onChange={(e) =>
                    updateFilter(
                      'reviewStatus',
                      e.target.value as 'all' | ReviewDecisionStatus
                    )
                  }
                  className="w-full min-h-9 px-2.5 py-1.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value="all">All review statuses</option>
                  <option value="not_reviewed">
                    Not reviewed ({facets?.byReviewStatus.not_reviewed ?? 0})
                  </option>
                  <option value="relevant_for_review">
                    Relevant for review ({facets?.byReviewStatus.relevant_for_review ?? 0})
                  </option>
                  <option value="needs_evidence">
                    Needs more evidence ({facets?.byReviewStatus.needs_evidence ?? 0})
                  </option>
                  <option value="not_shortlisted">
                    Not shortlisted ({facets?.byReviewStatus.not_shortlisted ?? 0})
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--edx-ink-secondary)]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.includeSecondary}
                  onChange={(e) => updateFilter('includeSecondary', e.target.checked)}
                  className="accent-[var(--edx-accent)]"
                />
                <span>Include secondary categories when category filter is active</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.manualReviewOnly}
                  onChange={(e) => updateFilter('manualReviewOnly', e.target.checked)}
                  className="accent-[var(--edx-accent)]"
                />
                <span>Manual review only ({facets?.manualReviewCount ?? 0})</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.hasConflicts}
                  onChange={(e) => updateFilter('hasConflicts', e.target.checked)}
                  className="accent-[var(--edx-accent)]"
                />
                <span>Conflicting evidence ({facets?.hasConflictsCount ?? 0})</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.shortlistedOnly}
                  onChange={(e) => updateFilter('shortlistedOnly', e.target.checked)}
                  className="accent-[var(--edx-accent)]"
                />
                <span>Shortlisted only ({facets?.shortlistedCount ?? 0})</span>
              </label>
            </div>
          </div>
        )}

        {/* Active Filter Chips & Result Count */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--edx-border)] text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.length > 0 ? (
              <>
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--edx-ink-muted)] mr-1">
                  <Filter className="w-3 h-3" />
                  Active:
                </span>
                {activeChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[var(--edx-accent-surface)] text-[var(--edx-ink)] border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-sm)] hover:bg-[var(--edx-accent-surface)]/80 cursor-pointer"
                  >
                    <span>{chip.label}</span>
                    <X className="w-3 h-3 text-[var(--edx-accent)]" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[var(--edx-accent)] hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Clear all</span>
                </button>
              </>
            ) : (
              <span className="text-[11px] text-[var(--edx-ink-muted)]">
                Showing complete run population ordered by{' '}
                <strong className="text-[var(--edx-ink-secondary)]">
                  {filters.sort === 'rank_asc' ? 'AI semantic rank' : filters.sort.replace('_', ' ')}
                </strong>
                . Stored AI ranks never mutate when sorting or filtering.
              </span>
            )}
          </div>

          <div className="font-data text-[11px] text-[var(--edx-ink-secondary)] tabular-nums shrink-0">
            {queryLoading && !queryResponse ? (
              'Loading results…'
            ) : pagination ? (
              <>
                {pagination.totalItems === 0
                  ? '0 matches'
                  : `Showing ${startIndex}–${endIndex} of ${pagination.totalItems}`}{' '}
                ({queryResponse?.totalUnfiltered ?? run.counts.resolvedUniqueProfiles} total)
              </>
            ) : null}
          </div>
        </div>
      </section>

      {/* Compact Comparison Selection Toolbar */}
      {comparisonIds.length > 0 && (
        <section
          aria-label="Profile comparison selection"
          className="px-4 py-3 bg-[var(--edx-accent-surface)]/65 border border-[var(--edx-accent)]/35 rounded-[var(--edx-radius-md)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--edx-ink)]">
              <Columns2 className="w-4 h-4 text-[var(--edx-accent)]" />
              <span>Compare ({comparisonIds.length}/3):</span>
            </span>
            {comparisonIds.map((id) => {
              const p = profileById.get(id);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[11px] text-[var(--edx-ink)]"
                >
                  <span className="truncate max-w-[160px]">{p ? p.name : id}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveComparison(id)}
                    aria-label={`Remove ${p ? p.name : id} from comparison`}
                    className="text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {comparisonIds.length === 1 && (
              <span className="text-[11px] text-[var(--edx-ink-secondary)]">
                Select 1 or 2 more profiles to compare side by side.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClearComparison}
              className="px-2.5 py-1.5 text-xs font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={comparisonIds.length < 2}
              onClick={() => setComparisonOpen(true)}
              className="min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-[var(--edx-radius-md)] bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] hover:bg-[var(--edx-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Compare Side by Side ({comparisonIds.length})</span>
            </button>
          </div>
        </section>
      )}

      {comparisonNotice && (
        <div
          role="status"
          className="px-3.5 py-2.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] text-xs text-[#92400e] flex items-center justify-between gap-2"
        >
          <span>{comparisonNotice}</span>
          <button
            type="button"
            onClick={() => setComparisonNotice(null)}
            className="text-[#92400e] hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {queryError && (
        <div
          role="alert"
          className="p-4 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] text-xs text-[#991b1b] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{queryError}</span>
        </div>
      )}

      {/* Main Split-Pane Workspace: Results Table + Evidence Dossier */}
      <div
        className={`grid grid-cols-1 gap-5 items-start ${
          selectedProfile && !isMobileViewport ? 'xl:grid-cols-12' : ''
        }`}
      >
        <div
          className={`bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden ${
            selectedProfile && !isMobileViewport ? 'xl:col-span-7' : ''
          }`}
        >
          {items.length === 0 && !queryLoading ? (
            <div className="p-8 text-center space-y-3">
              <p className="font-display text-sm font-bold text-[var(--edx-ink)]">
                No professionals match the active filters
              </p>
              <p className="text-xs text-[var(--edx-ink-secondary)] max-w-md mx-auto">
                {activeChips.length > 0
                  ? 'Try widening your score or confidence range, clearing a category filter, or resetting all active filters.'
                  : 'No commenter profiles were extracted in this discovery run.'}
              </p>
              {activeChips.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="min-h-9 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset all filters</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto relative">
              {queryLoading && (
                <div className="absolute top-2 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--edx-surface)]/95 border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[11px] text-[var(--edx-ink-secondary)] shadow-xs">
                  <Loader2 className="w-3 h-3 animate-spin text-[var(--edx-accent)]" />
                  <span>Updating…</span>
                </div>
              )}

              <table className="w-full min-w-[740px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                    <th className="py-2.5 pl-3 pr-1.5 w-9" aria-label="Select for comparison">
                      <span className="sr-only">Compare</span>
                    </th>
                    <th className="py-2.5 px-2 w-16 font-semibold">AI Rank</th>
                    <th className="py-2.5 px-3 font-semibold">Professional &amp; Source Role</th>
                    <th className="py-2.5 px-3 font-semibold">AI Category</th>
                    <th className="py-2.5 px-3 font-semibold text-right w-28">Relevance</th>
                    <th className="py-2.5 px-3 font-semibold text-right w-28">Confidence</th>
                    <th className="py-2.5 px-2 font-semibold text-right w-24">Activity</th>
                    <th className="py-2.5 pl-2 pr-3 font-semibold text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)]">
                  {items.map(({ profile, analysis: itemAnalysis }, idx) => {
                    const isSelected = selectedProfileId === profile.id;
                    const isShortlisted = shortlistedSet.has(profile.id);
                    const isCompared = comparisonSet.has(profile.id);
                    const review = reviewDecisions[profile.id];
                    const reviewMeta = review ? REVIEW_STATUS_META[review.status] : null;

                    return (
                      <tr
                        key={profile.id}
                        id={`people-row-${idx}`}
                        tabIndex={0}
                        onClick={(e) => handleSelectProfile(profile.id, e.currentTarget)}
                        onKeyDown={(e) => handleRowKeyDown(e, profile.id, idx)}
                        aria-selected={isSelected}
                        className={`cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--edx-accent)] ${
                          isSelected
                            ? 'bg-[var(--edx-accent-surface)]/55'
                            : 'hover:bg-[var(--edx-canvas)]'
                        }`}
                      >
                        <td
                          className="py-3 pl-3 pr-1.5 align-top"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isCompared}
                            disabled={!isCompared && comparisonIds.length >= 3}
                            onChange={() => handleComparisonCheckbox(profile.id)}
                            aria-label={`Select ${profile.name} for side-by-side comparison`}
                            className="mt-0.5 accent-[var(--edx-accent)] cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>

                        <td className="py-3 px-2 align-top font-data tabular-nums whitespace-nowrap">
                          {itemAnalysis?.rank !== null && itemAnalysis?.rank !== undefined ? (
                            <span className="font-bold text-[var(--edx-ink)]">
                              #{itemAnalysis.rank}
                            </span>
                          ) : (
                            <span className="text-[11px] font-sans font-medium text-[#b45309]">
                              Unranked
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div className="font-semibold text-[var(--edx-ink)]">{profile.name}</div>
                          <div className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                            {profile.currentRole ?? (
                              <span className="italic text-[var(--edx-ink-muted)]">
                                Role missing
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--edx-ink-muted)]">
                            {profile.organisation ?? 'Org missing'}
                            {profile.location ? ` · ${profile.location}` : ''}
                            {reviewMeta && review?.status !== 'not_reviewed' && (
                              <span className={`font-medium ${reviewMeta.toneClass}`}>
                                {' '}
                                · {reviewMeta.shortLabel}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top">
                          {itemAnalysis ? (
                            <div className="space-y-0.5">
                              <p className="font-medium text-[var(--edx-ink)]">
                                {itemAnalysis.primaryCategoryLabel}
                              </p>
                              <div className="text-[11px] text-[var(--edx-ink-muted)] flex flex-wrap items-center gap-x-1.5">
                                {itemAnalysis.secondaryCategories.length > 0 && (
                                  <span>+{itemAnalysis.secondaryCategories.length} secondary</span>
                                )}
                                {itemAnalysis.manualReviewRecommended && (
                                  <span className="inline-flex items-center gap-0.5 text-[#b45309] font-medium">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    Review
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--edx-ink-muted)] inline-flex items-center gap-1">
                              <Cpu className="w-3 h-3" />
                              Not scored
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top text-right font-data tabular-nums">
                          {itemAnalysis && itemAnalysis.relevanceScore !== null ? (
                            <div>
                              <span className="font-bold text-sm text-[var(--edx-ink)]">
                                {itemAnalysis.relevanceScore}
                              </span>
                              <span className="text-[10px] text-[var(--edx-ink-muted)]">/100</span>
                              <div className="w-16 h-1.5 bg-[var(--edx-surface-subtle)] rounded-[3px] ml-auto mt-1 overflow-hidden">
                                <div
                                  className="h-full bg-[var(--edx-accent)] rounded-[3px]"
                                  style={{ width: `${itemAnalysis.relevanceScore}%` }}
                                />
                              </div>
                              <span
                                className={`block font-sans text-[10px] font-medium mt-0.5 ${bandTextColor(
                                  itemAnalysis.relevanceBand
                                )}`}
                              >
                                {bandShortLabel(itemAnalysis.relevanceBand)}
                              </span>
                            </div>
                          ) : (
                            <span className="font-sans text-[11px] font-medium text-[#b45309]">
                              {itemAnalysis ? bandShortLabel(itemAnalysis.relevanceBand) : '—'}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top text-right font-data tabular-nums">
                          {itemAnalysis ? (
                            <div>
                              <span
                                className={`font-semibold ${confidenceTextColor(
                                  itemAnalysis.evidenceConfidence.band
                                )}`}
                              >
                                {itemAnalysis.evidenceConfidence.index}%
                              </span>
                              <span className="block font-sans text-[10px] capitalize text-[var(--edx-ink-muted)]">
                                {itemAnalysis.evidenceConfidence.band}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[var(--edx-ink-muted)]">—</span>
                          )}
                        </td>

                        <td className="py-3 px-2 align-top text-right font-data tabular-nums text-[11px] text-[var(--edx-ink-secondary)] whitespace-nowrap">
                          <div>
                            {profile.distinctPostCount}p · {profile.commentCount}c
                          </div>
                          {profile.dataCompleteness.missingFields.length > 0 && (
                            <div className="font-sans text-[10px] text-[#92400e]">
                              {profile.dataCompleteness.missingFields.length} missing
                            </div>
                          )}
                        </td>

                        <td
                          className="py-3 pl-2 pr-3 align-top text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onToggleShortlist(profile.id)}
                              aria-label={
                                isShortlisted
                                  ? `Remove ${profile.name} from shortlist`
                                  : `Add ${profile.name} to shortlist`
                              }
                              className={`min-h-8 min-w-8 inline-flex items-center justify-center rounded-[var(--edx-radius-sm)] border cursor-pointer transition-colors ${
                                isShortlisted
                                  ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] border-[var(--edx-accent)]'
                                  : 'bg-[var(--edx-surface)] text-[var(--edx-ink-secondary)] border-[var(--edx-border)] hover:text-[var(--edx-accent)] hover:bg-[var(--edx-surface-subtle)]'
                              }`}
                            >
                              {isShortlisted ? (
                                <BookmarkCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Bookmark className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleSelectProfile(profile.id, e.currentTarget)}
                              className="min-h-8 px-2 text-[11px] font-semibold text-[var(--edx-accent)] hover:underline cursor-pointer"
                            >
                              {isSelected ? 'Viewing' : 'Inspect'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          {pagination && pagination.totalItems > 0 && (
            <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-t border-[var(--edx-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-[var(--edx-ink-secondary)]">
                <label htmlFor="people-page-size" className="text-[11px]">
                  Rows per page:
                </label>
                <select
                  id="people-page-size"
                  value={filters.pageSize}
                  onChange={(e) =>
                    onChangeFilters((prev) => ({
                      ...prev,
                      pageSize: Number(e.target.value) as 10 | 25 | 50,
                      page: 1,
                    }))
                  }
                  className="min-h-8 px-2 py-1 text-xs font-data bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <span className="font-data text-[11px] text-[var(--edx-ink-muted)] tabular-nums">
                  Page {pagination.page} of {Math.max(1, pagination.totalPages)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!pagination.hasPreviousPage}
                  onClick={() => updateFilter('page', Math.max(1, pagination.page - 1))}
                  className="min-h-9 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[var(--edx-surface)] text-[var(--edx-ink)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] hover:bg-[var(--edx-canvas)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={!pagination.hasNextPage}
                  onClick={() => updateFilter('page', pagination.page + 1)}
                  className="min-h-9 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[var(--edx-surface)] text-[var(--edx-ink)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] hover:bg-[var(--edx-canvas)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Split-Pane Evidence Dossier */}
        {selectedProfile && !isMobileViewport && (
          <div className="xl:col-span-5">
            <EvidencePanel
              runId={run.runId}
              profile={selectedProfile}
              analysis={selectedAnalysis}
              posts={posts}
              comments={comments}
              isShortlisted={shortlistedSet.has(selectedProfile.id)}
              onToggleShortlist={onToggleShortlist}
              isInComparison={comparisonSet.has(selectedProfile.id)}
              comparisonFull={comparisonIds.length >= 3}
              onToggleComparison={handleComparisonCheckbox}
              reviewDecision={reviewDecisions[selectedProfile.id] ?? null}
              onSaveReviewDecision={onSaveReviewDecision}
              onClose={handleCloseDossier}
            />
          </div>
        )}
      </div>

      {/* Mobile / Tablet Drawer Overlay for Evidence Dossier */}
      {selectedProfile && isMobileViewport && (
        <div
          className="fixed inset-0 z-50 bg-[#0f172a]/50 flex items-end sm:items-center justify-center p-2 sm:p-4"
          onClick={handleCloseDossier}
        >
          <div className="w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <EvidencePanel
              runId={run.runId}
              profile={selectedProfile}
              analysis={selectedAnalysis}
              posts={posts}
              comments={comments}
              isShortlisted={shortlistedSet.has(selectedProfile.id)}
              onToggleShortlist={onToggleShortlist}
              isInComparison={comparisonSet.has(selectedProfile.id)}
              comparisonFull={comparisonIds.length >= 3}
              onToggleComparison={handleComparisonCheckbox}
              reviewDecision={reviewDecisions[selectedProfile.id] ?? null}
              onSaveReviewDecision={onSaveReviewDecision}
              onClose={handleCloseDossier}
              isMobileDrawer
            />
          </div>
        </div>
      )}

      {/* Side-by-Side Profile Comparison Modal */}
      {comparisonOpen && comparisonIds.length >= 2 && (
        <ComparisonModal
          runId={run.runId}
          profileIds={comparisonIds}
          shortlistedIds={shortlistedIds}
          reviewDecisions={reviewDecisions}
          onToggleShortlist={onToggleShortlist}
          onRemoveFromComparison={onRemoveComparison}
          onInspectProfile={(id) => setSelectedProfileId(id)}
          onClose={() => setComparisonOpen(false)}
        />
      )}
    </div>
  );
}

export { createDefaultPeopleFilters };
