import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  AlertCircle,
  BarChart3,
  Info,
  Table as TableIcon,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../../shared/aiSchemas.ts';
import type {
  AnalyticsResponse,
  AnalyticsScope,
  ScatterProfilePoint,
} from '../../../shared/intelligenceSchemas.ts';
import { fetchRunAnalyticsApi } from '../intelligence/intelligenceApi.ts';
import { useWorkspaceSession } from '../session/SessionContext.tsx';

interface AnalyticsWorkspaceProps {
  runId: string;
}

const TEAL_PRIMARY = '#0F766E';
const TEAL_LIGHT = '#5EEAD4';
const SLATE_DARK = '#334155';
const SLATE_MID = '#64748B';
const SLATE_MUTED = '#94A3B8';
const AMBER_WARN = '#D97706';

function getScatterColor(band: ScatterProfilePoint['relevanceBand']): string {
  switch (band) {
    case 'high':
      return TEAL_PRIMARY;
    case 'moderate':
      return SLATE_DARK;
    case 'low':
      return SLATE_MUTED;
    default:
      return AMBER_WARN;
  }
}

export function AnalyticsWorkspace({ runId }: AnalyticsWorkspaceProps) {
  const navigate = useNavigate();
  const { state } = useWorkspaceSession();

  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'charts' | 'tables'>('charts');
  const [dimensionMetric, setDimensionMetric] = useState<'contribution' | 'normalized'>(
    'contribution'
  );

  // Filters
  const [scope, setScope] = useState<AnalyticsScope>('all');
  const [category, setCategory] = useState<string>('all');
  const [band, setBand] = useState<string>('all');
  const [postId, setPostId] = useState<string>('all');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchRunAnalyticsApi(runId, {
        scope,
        category: category !== 'all' ? category : undefined,
        band: band !== 'all' ? band : undefined,
        postId: postId !== 'all' ? postId : undefined,
      });
      setAnalytics(response);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load discovery analytics.'
      );
    } finally {
      setLoading(false);
    }
  }, [runId, scope, category, band, postId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics, state.shortlistedIds.length, state.updatedAt]);

  const hasFilters =
    scope !== 'all' || category !== 'all' || band !== 'all' || postId !== 'all';

  const handleClearFilters = () => {
    setScope('all');
    setCategory('all');
    setBand('all');
    setPostId('all');
  };

  const categoryChartData = useMemo(() => {
    if (!analytics) return [];
    return analytics.categoryDistribution.items
      .filter((item) => item.primaryCount > 0 || item.secondaryCount > 0)
      .slice(0, 10)
      .map((item) => ({
        ...item,
        shortLabel:
          item.label.length > 26 ? `${item.label.slice(0, 25)}…` : item.label,
      }));
  }, [analytics]);

  const confidenceBandData = useMemo(() => {
    if (!analytics) return [];
    return [
      {
        band: 'High confidence',
        count: analytics.evidenceConfidence.bandCounts.high,
        color: TEAL_PRIMARY,
      },
      {
        band: 'Moderate confidence',
        count: analytics.evidenceConfidence.bandCounts.moderate,
        color: SLATE_DARK,
      },
      {
        band: 'Limited confidence',
        count: analytics.evidenceConfidence.bandCounts.limited,
        color: AMBER_WARN,
      },
    ];
  }, [analytics]);

  const dimensionChartData = useMemo(() => {
    if (!analytics) return [];
    return analytics.dimensionAnalytics.dimensions.map((d) => ({
      ...d,
      shortLabel: d.label.replace(' Relevance', '').replace(' Involvement', ''),
      assessablePoints: d.averageContributionAssessable ?? 0,
      allRankedPoints: d.averageContributionAllRanked ?? 0,
      normalizedPercent:
        d.averageNormalizedValue !== null
          ? Number((d.averageNormalizedValue * 100).toFixed(1))
          : 0,
    }));
  }, [analytics]);

  if (loading && !analytics) {
    return (
      <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-10 text-center text-xs text-[var(--edx-ink-secondary)]">
        Computing discovery analytics from stored session results...
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div
        role="alert"
        className="bg-[#FEF2F2] border border-[#FCA5A5] rounded-[var(--edx-radius-lg)] p-4 text-xs text-[#991B1B]"
      >
        {error ?? 'Discovery analytics are unavailable for this run.'}
      </div>
    );
  }

  const { runSummary, appliedFilters } = analytics;

  return (
    <div className="space-y-5">
      {/* Run Summary Strip (always whole-run totals) */}
      <section aria-label="Complete run summary metrics" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-muted)]">
          <span className="font-semibold uppercase tracking-wider text-[var(--edx-ink-secondary)]">
            Complete Discovery Run Totals
          </span>
          <span className="font-data tabular-nums">
            Run {analytics.runId} · {analytics.isSynthetic ? 'Synthetic fixture' : 'Authorised import'}
            {analytics.modelId ? ` · ${analytics.modelId}` : ' · AI unavailable'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {[
            { label: 'Selected Posts', value: runSummary.selectedPosts },
            { label: 'Comments', value: runSummary.retrievedCommentEvents },
            { label: 'Unique Profiles', value: runSummary.uniqueResolvedProfiles },
            { label: 'Ranked', value: runSummary.rankedProfiles, accent: true },
            { label: 'Unranked', value: runSummary.unrankedProfiles },
            { label: 'High Relevance', value: runSummary.highRelevanceProfiles, accent: true },
            { label: 'Multi-Post', value: runSummary.multiPostProfiles },
            { label: 'Shortlisted', value: runSummary.shortlistSize },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] px-3 py-2.5"
            >
              <p className="text-[11px] text-[var(--edx-ink-muted)] truncate">{stat.label}</p>
              <p
                className={`font-data tabular-nums text-lg font-semibold mt-0.5 ${
                  stat.accent ? 'text-[#0F766E]' : 'text-[var(--edx-ink)]'
                }`}
              >
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Filter & View Controls */}
      <section
        aria-label="Analytics filters"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Population scope"
              className="inline-flex rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] p-0.5"
            >
              {(
                [
                  { id: 'all', label: 'All extracted' },
                  { id: 'ranked', label: 'Ranked only' },
                  { id: 'shortlisted', label: `Shortlisted (${runSummary.shortlistSize})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScope(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-[var(--edx-radius-sm)] whitespace-nowrap ${
                    scope === item.id
                      ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] shadow-2xs'
                      : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter analytics by primary category"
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
              aria-label="Filter analytics by relevance band"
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
              value={postId}
              onChange={(e) => setPostId(e.target.value)}
              aria-label="Filter analytics by source post"
              className="h-8 px-2.5 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
            >
              <option value="all">All source posts</option>
              {analytics.postCoverage.posts.map((p) => (
                <option key={p.postId} value={p.postId}>
                  {p.shortLabel} · {p.authorName}
                </option>
              ))}
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
              >
                <X className="w-3 h-3" />
                Reset filters
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Analytics presentation mode"
            className="inline-flex rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('charts')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[var(--edx-radius-sm)] whitespace-nowrap ${
                viewMode === 'charts'
                  ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] shadow-2xs'
                  : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Charts
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tables')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[var(--edx-radius-sm)] whitespace-nowrap ${
                viewMode === 'tables'
                  ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] shadow-2xs'
                  : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              Tabular Data
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-secondary)]">
          <span>
            Profile charts reflect{' '}
            <strong className="font-data tabular-nums text-[var(--edx-ink)]">
              {appliedFilters.filteredProfileCount} of {appliedFilters.totalRunProfileCount}
            </strong>{' '}
            resolved profiles
            {appliedFilters.isFiltered ? ' (filtered subset)' : ' (complete discovery run)'}.
            Post coverage and overlap matrices always report the complete discovery run.
          </span>
          {!analytics.analysisAvailable && (
            <span className="inline-flex items-center gap-1 text-[#92400E] font-medium">
              <AlertCircle className="w-3.5 h-3.5" />
              AI ranking not yet completed; extraction-only metrics shown.
            </span>
          )}
        </div>
      </section>

      {viewMode === 'charts' ? (
        <div className="space-y-5">
          {/* Row 1: Relevance Score Distribution & Category Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 1. Relevance Score Distribution */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    Relevance Score Distribution
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Mutually exclusive score bins (0–100) for ranked profiles only.
                  </p>
                </div>
                <div className="text-right font-data tabular-nums text-[11px] text-[var(--edx-ink-secondary)]">
                  <p>
                    Mean:{' '}
                    <strong className="text-[var(--edx-ink)]">
                      {analytics.relevanceDistribution.meanScore !== null
                        ? analytics.relevanceDistribution.meanScore.toFixed(1)
                        : '—'}
                    </strong>
                    {' · '}Median:{' '}
                    <strong className="text-[var(--edx-ink)]">
                      {analytics.relevanceDistribution.medianScore !== null
                        ? analytics.relevanceDistribution.medianScore.toFixed(1)
                        : '—'}
                    </strong>
                  </p>
                  <p className="text-[#92400E] mt-0.5">
                    Unranked (null score):{' '}
                    <strong>{analytics.relevanceDistribution.unrankedCount}</strong>
                  </p>
                </div>
              </div>

              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.relevanceDistribution.bins}
                    margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{
                        fontSize: 12,
                        borderRadius: 8,
                        borderColor: '#E2E8F0',
                      }}
                    />
                    <Bar dataKey="count" name="Ranked profiles" radius={[4, 4, 0, 0]}>
                      {analytics.relevanceDistribution.bins.map((bin) => (
                        <Cell
                          key={bin.id}
                          fill={
                            bin.min >= 80
                              ? TEAL_PRIMARY
                              : bin.min >= 60
                              ? '#14B8A6'
                              : bin.min >= 40
                              ? SLATE_DARK
                              : SLATE_MUTED
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="pt-2 border-t border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-secondary)]">
                <span>{analytics.relevanceDistribution.interpretationNote}</span>
                <Link
                  to="/app/people?band=high"
                  className="text-[#0F766E] font-semibold hover:underline shrink-0"
                >
                  Inspect high-relevance profiles →
                </Link>
              </div>
            </section>

            {/* 2. Primary & Multi-Label Secondary Category Distribution */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    Professional Category Distribution
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Click any category bar to filter People Explorer by primary category.
                  </p>
                </div>
                <div className="text-right font-data tabular-nums text-[11px] text-[var(--edx-ink-secondary)]">
                  <p>
                    School targets:{' '}
                    <strong className="text-[#0F766E]">
                      {analytics.categoryDistribution.positivePrimaryTotal}
                    </strong>
                  </p>
                  <p>
                    Non-target / uncertain:{' '}
                    <strong className="text-[var(--edx-ink)]">
                      {analytics.categoryDistribution.negativeOrUncertainPrimaryTotal}
                    </strong>
                  </p>
                </div>
              </div>

              {categoryChartData.length === 0 ? (
                <div className="h-[250px] flex items-center justify-center text-xs text-[var(--edx-ink-muted)]">
                  No analysed categories in the selected scope.
                </div>
              ) : (
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={categoryChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortLabel"
                        width={165}
                        tick={{ fontSize: 10, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
                        contentStyle={{
                          fontSize: 12,
                          borderRadius: 8,
                          borderColor: '#E2E8F0',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="primaryCount"
                        name="Primary category"
                        fill={TEAL_PRIMARY}
                        radius={[0, 3, 3, 0]}
                        className="cursor-pointer"
                        onClick={(entry) => {
                          const catId = (entry as { categoryId?: string })?.categoryId;
                          if (catId) {
                            navigate(`/app/people?category=${encodeURIComponent(catId)}`);
                          }
                        }}
                      />
                      <Bar
                        dataKey="secondaryCount"
                        name="Secondary (multi-label)"
                        fill={TEAL_LIGHT}
                        radius={[0, 3, 3, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                {analytics.categoryDistribution.multiLabelNote}
              </p>
            </section>
          </div>

          {/* Row 2: Evidence Confidence & Relevance vs Confidence Scatter */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 3A. Evidence Confidence Breakdown */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                  Evidence Confidence & Quality Signals
                </h2>
                <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                  Evidence confidence measures source completeness independently from relevance.
                </p>
              </div>

              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={confidenceBandData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="band"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
                    />
                    <Bar dataKey="count" name="Profiles" radius={[4, 4, 0, 0]}>
                      {confidenceBandData.map((item) => (
                        <Cell key={item.band} fill={item.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <dl className="grid grid-cols-3 gap-2.5 pt-2 border-t border-[var(--edx-border)] text-xs">
                <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <dt className="text-[11px] text-[var(--edx-ink-muted)]">Missing Context</dt>
                  <dd className="font-data tabular-nums text-base font-semibold text-[var(--edx-ink)] mt-0.5">
                    {analytics.evidenceConfidence.missingContextCount}
                  </dd>
                </div>
                <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <dt className="text-[11px] text-[var(--edx-ink-muted)]">Conflicting Fields</dt>
                  <dd className="font-data tabular-nums text-base font-semibold text-[var(--edx-ink)] mt-0.5">
                    {analytics.evidenceConfidence.conflictingFieldsCount}
                  </dd>
                </div>
                <div className="p-2.5 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <dt className="text-[11px] text-[var(--edx-ink-muted)]">Manual Review</dt>
                  <dd className="font-data tabular-nums text-base font-semibold text-[#92400E] mt-0.5">
                    {analytics.evidenceConfidence.manualReviewRecommendedCount}
                  </dd>
                </div>
              </dl>
            </section>

            {/* 3B. Relevance vs Confidence Scatter Plot */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    Relevance vs. Evidence Confidence
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Click any plotted professional to open their Evidence Dossier.
                  </p>
                </div>
                {analytics.evidenceConfidence.unrankedExcludedFromScatter > 0 && (
                  <span className="text-[11px] font-data text-[#92400E]">
                    {analytics.evidenceConfidence.unrankedExcludedFromScatter} unranked omitted
                  </span>
                )}
              </div>

              {analytics.evidenceConfidence.scatterPoints.length === 0 ? (
                <div className="h-[260px] flex items-center justify-center text-xs text-[var(--edx-ink-muted)]">
                  No ranked profiles available to plot in this scope.
                </div>
              ) : (
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 10, right: 16, left: -8, bottom: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis
                        type="number"
                        dataKey="confidenceIndex"
                        name="Evidence Confidence"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#475569' }}
                        label={{
                          value: 'Evidence Confidence (0–100)',
                          position: 'insideBottom',
                          offset: -10,
                          fontSize: 11,
                          fill: '#475569',
                        }}
                      />
                      <YAxis
                        type="number"
                        dataKey="relevanceScore"
                        name="Relevance Score"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#475569' }}
                      />
                      <ZAxis range={[65, 65]} />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as ScatterProfilePoint;
                          return (
                            <div className="bg-white border border-[#E2E8F0] rounded-[8px] p-2.5 shadow-sm text-xs space-y-0.5 max-w-[240px]">
                              <p className="font-semibold text-[#0F172A]">{pt.name}</p>
                              <p className="text-[11px] text-[#475569] truncate">
                                {pt.currentRole ?? 'Role unavailable'}
                              </p>
                              <p className="font-data tabular-nums text-[11px] text-[#0F766E] pt-1">
                                Relevance {pt.relevanceScore}/100 · Confidence {pt.confidenceIndex}/100
                              </p>
                              <p className="text-[10px] text-[#64748B]">
                                Click dot to open Evidence Dossier
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Scatter
                        data={analytics.evidenceConfidence.scatterPoints}
                        className="cursor-pointer"
                        onClick={(pt) => {
                          const raw = pt as unknown as {
                            payload?: ScatterProfilePoint;
                            profileId?: string;
                          };
                          const profileId = raw?.payload?.profileId ?? raw?.profileId;
                          if (profileId) {
                            navigate(`/app/people?profileId=${encodeURIComponent(profileId)}`);
                          }
                        }}
                      >
                        {analytics.evidenceConfidence.scatterPoints.map((pt) => (
                          <Cell key={pt.profileId} fill={getScatterColor(pt.relevanceBand)} />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}

              <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                {analytics.evidenceConfidence.methodologyNote}
              </p>
            </section>
          </div>

          {/* Row 3: 5-Dimension Scoring Analytics & Post Engagement / Source Coverage */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 4. 5-Dimension Scoring Analytics */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    5-Dimension Scoring Breakdown
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Separates weighted point contribution from raw normalized score (0–100%).
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Dimension metric toggle"
                  className="inline-flex rounded-[var(--edx-radius-sm)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => setDimensionMetric('contribution')}
                    className={`px-2 py-0.5 rounded-[3px] font-medium ${
                      dimensionMetric === 'contribution'
                        ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)]'
                        : 'text-[var(--edx-ink-secondary)]'
                    }`}
                  >
                    Weighted pts
                  </button>
                  <button
                    type="button"
                    onClick={() => setDimensionMetric('normalized')}
                    className={`px-2 py-0.5 rounded-[3px] font-medium ${
                      dimensionMetric === 'normalized'
                        ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)]'
                        : 'text-[var(--edx-ink-secondary)]'
                    }`}
                  >
                    Normalized %
                  </button>
                </div>
              </div>

              <div className="h-[225px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dimensionChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={dimensionMetric === 'normalized' ? [0, 100] : [0, 35]}
                      tick={{ fontSize: 11, fill: '#475569' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortLabel"
                      width={150}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {dimensionMetric === 'contribution' ? (
                      <>
                        <Bar
                          dataKey="assessablePoints"
                          name="Avg pts (assessable)"
                          fill={TEAL_PRIMARY}
                          radius={[0, 3, 3, 0]}
                        />
                        <Bar
                          dataKey="allRankedPoints"
                          name="Avg pts (all ranked)"
                          fill={SLATE_MUTED}
                          radius={[0, 3, 3, 0]}
                        />
                      </>
                    ) : (
                      <Bar
                        dataKey="normalizedPercent"
                        name="Mean normalized % (assessable)"
                        fill={TEAL_PRIMARY}
                        radius={[0, 3, 3, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="pt-2 border-t border-[var(--edx-border)] space-y-1 text-[11px] text-[var(--edx-ink-secondary)]">
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-data tabular-nums">
                  {analytics.dimensionAnalytics.dimensions.map((d) => (
                    <span key={d.key}>
                      {d.label.split(' ')[0]}: {d.assessableCount} assessable /{' '}
                      {d.missingOrUnknownCount} missing
                    </span>
                  ))}
                </div>
                <p className="text-[var(--edx-ink-muted)]">
                  {analytics.dimensionAnalytics.missingPolicyNote}
                </p>
              </div>
            </section>

            {/* 5. Post Engagement & Source Coverage */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    Post Engagement & Source Coverage
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Complete run view across all {analytics.postCoverage.totalPosts} selected posts.
                  </p>
                </div>
                <div className="text-right font-data tabular-nums text-[11px]">
                  <p className="font-semibold text-[#0F766E]">
                    {analytics.postCoverage.supportedKnownDenominator !== null
                      ? `${analytics.postCoverage.supportedRetrievedNumerator}/${analytics.postCoverage.supportedKnownDenominator} (${analytics.postCoverage.supportedCoveragePercent}%)`
                      : 'Known totals unavailable'}
                  </p>
                  <p className="text-[var(--edx-ink-muted)]">
                    {analytics.postCoverage.knownTotalPostsIncluded} known-total ·{' '}
                    {analytics.postCoverage.knownTotalPostsExcluded} unknown excluded
                  </p>
                </div>
              </div>

              <div className="h-[225px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.postCoverage.posts}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="retrievedCommentCount"
                      name="Retrieved comments"
                      fill={TEAL_PRIMARY}
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="uniqueResolvedCommenterCount"
                      name="Unique resolved profiles"
                      fill={SLATE_DARK}
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="unresolvedCommentCount"
                      name="Unresolved comments"
                      fill={AMBER_WARN}
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-secondary)] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                <span>{analytics.postCoverage.coverageDisclosure}</span>
              </p>
            </section>
          </div>

          {/* Row 4: Cross-Post Participation & Post-to-Post Shared Commenter Overlap Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-5">
            {/* 6A. Cross-Post Participation Buckets */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                    Cross-Post Participation
                  </h2>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                    Distinct selected posts commented on per resolved professional.
                  </p>
                </div>
                <div className="text-right font-data tabular-nums text-[11px] text-[var(--edx-ink-secondary)]">
                  <p>
                    Max:{' '}
                    <strong className="text-[var(--edx-ink)]">
                      {analytics.crossPostParticipation.maxDistinctPosts}
                    </strong>{' '}
                    posts
                  </p>
                  <p>
                    Mean:{' '}
                    <strong className="text-[var(--edx-ink)]">
                      {analytics.crossPostParticipation.averageDistinctPosts.toFixed(2)}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.crossPostParticipation.buckets}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#E2E8F0' }}
                    />
                    <Bar dataKey="count" name="Unique professionals" radius={[4, 4, 0, 0]}>
                      {analytics.crossPostParticipation.buckets.map((b, idx) => (
                        <Cell
                          key={b.label}
                          fill={idx === 0 ? SLATE_MID : TEAL_PRIMARY}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="pt-2 border-t border-[var(--edx-border)] flex items-center justify-between text-[11px] text-[var(--edx-ink-secondary)]">
                <span>Repeated comments on the same post count as 1 distinct post.</span>
                <Link
                  to="/app/network"
                  className="text-[#0F766E] font-semibold hover:underline shrink-0"
                >
                  Inspect Network →
                </Link>
              </div>
            </section>

            {/* 6B. Post-to-Post Shared Commenter Overlap Matrix */}
            <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--edx-ink)]">
                  Post-to-Post Shared Commenter Overlap Matrix
                </h2>
                <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                  Diagonal shows unique resolved commenters per post; off-diagonal cells show shared
                  commenters between pairs of posts.
                </p>
              </div>

              {analytics.crossPostParticipation.overlapMatrix.posts.length === 0 ? (
                <p className="text-xs text-[var(--edx-ink-muted)] py-8 text-center">
                  No posts available for overlap analysis.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse font-data tabular-nums">
                    <thead>
                      <tr className="border-b border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-secondary)]">
                        <th className="py-2 pr-3 text-left font-sans font-semibold">Post</th>
                        {analytics.crossPostParticipation.overlapMatrix.posts.map((p) => (
                          <th key={p.postId} className="py-2 px-2 text-center font-semibold">
                            {p.shortLabel}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--edx-border)]">
                      {analytics.crossPostParticipation.overlapMatrix.posts.map((rowPost, i) => (
                        <tr key={rowPost.postId}>
                          <th className="py-2 pr-3 text-left font-sans font-medium text-[var(--edx-ink)] whitespace-nowrap">
                            {rowPost.shortLabel}{' '}
                            <span className="text-[11px] font-normal text-[var(--edx-ink-muted)]">
                              ({rowPost.authorName.split(' ')[0]})
                            </span>
                          </th>
                          {analytics.crossPostParticipation.overlapMatrix.cells[i].map(
                            (count, j) => {
                              const isDiag = i === j;
                              const cellTone = isDiag
                                ? 'bg-[#F1F5F9] text-[#0F172A] font-semibold'
                                : count > 0
                                ? 'bg-[#E7F3F0] text-[#0F766E] font-semibold'
                                : 'text-[#94A3B8]';
                              return (
                                <td
                                  key={`${rowPost.postId}-${j}`}
                                  className={`py-2 px-2 text-center border-l border-[var(--edx-border)] ${cellTone}`}
                                >
                                  {count}
                                </td>
                              );
                            }
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="pt-2 border-t border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                {analytics.crossPostParticipation.overlapMatrix.disclaimer}
              </p>
            </section>
          </div>
        </div>
      ) : (
        /* Accessible Tabular Summary View */
        <div className="space-y-5">
          <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
            <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs font-semibold text-[var(--edx-ink)]">
              Relevance Score Bins (Ranked Only; Unranked = {analytics.relevanceDistribution.unrankedCount})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] text-[11px] text-[var(--edx-ink-secondary)]">
                    <th className="py-2 px-4">Score Bin</th>
                    <th className="py-2 px-4 text-right">Ranked Profiles</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)] font-data tabular-nums">
                  {analytics.relevanceDistribution.bins.map((bin) => (
                    <tr key={bin.id}>
                      <td className="py-2 px-4 font-sans text-[var(--edx-ink)]">{bin.label}</td>
                      <td className="py-2 px-4 text-right font-semibold text-[var(--edx-ink)]">
                        {bin.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
            <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs font-semibold text-[var(--edx-ink)]">
              5-Dimension Scoring Table
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] text-[11px] text-[var(--edx-ink-secondary)]">
                    <th className="py-2 px-4">Dimension</th>
                    <th className="py-2 px-4 text-right">Weight</th>
                    <th className="py-2 px-4 text-right">Assessable</th>
                    <th className="py-2 px-4 text-right">Missing</th>
                    <th className="py-2 px-4 text-right">Mean Normalized</th>
                    <th className="py-2 px-4 text-right">Avg Pts (Assessable)</th>
                    <th className="py-2 px-4 text-right">Avg Pts (All Ranked)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)] font-data tabular-nums">
                  {analytics.dimensionAnalytics.dimensions.map((d) => (
                    <tr key={d.key}>
                      <td className="py-2 px-4 font-sans font-medium text-[var(--edx-ink)]">
                        {d.label}
                      </td>
                      <td className="py-2 px-4 text-right">{Math.round(d.weight * 100)}%</td>
                      <td className="py-2 px-4 text-right">{d.assessableCount}</td>
                      <td className="py-2 px-4 text-right">{d.missingOrUnknownCount}</td>
                      <td className="py-2 px-4 text-right">
                        {d.averageNormalizedValue !== null
                          ? `${(d.averageNormalizedValue * 100).toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="py-2 px-4 text-right">
                        {d.averageContributionAssessable !== null
                          ? `${d.averageContributionAssessable.toFixed(2)} / ${d.maxPoints}`
                          : '—'}
                      </td>
                      <td className="py-2 px-4 text-right">
                        {d.averageContributionAllRanked !== null
                          ? `${d.averageContributionAllRanked.toFixed(2)} / ${d.maxPoints}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
            <div className="px-4 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs font-semibold text-[var(--edx-ink)]">
              Post Engagement & Coverage Table ({analytics.postCoverage.supportedRetrievedNumerator}/
              {analytics.postCoverage.supportedKnownDenominator ?? '—'} known-total coverage)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] text-[11px] text-[var(--edx-ink-secondary)]">
                    <th className="py-2 px-4">Post</th>
                    <th className="py-2 px-4">Author</th>
                    <th className="py-2 px-4">Completeness</th>
                    <th className="py-2 px-4 text-right">Retrieved</th>
                    <th className="py-2 px-4 text-right">Known Total</th>
                    <th className="py-2 px-4 text-right">Unique Profiles</th>
                    <th className="py-2 px-4 text-right">Unresolved</th>
                    <th className="py-2 px-4 text-right">High Relevance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--edx-border)] font-data tabular-nums">
                  {analytics.postCoverage.posts.map((p) => (
                    <tr key={p.postId}>
                      <td className="py-2 px-4 font-medium text-[var(--edx-ink)]">
                        {p.shortLabel}
                      </td>
                      <td className="py-2 px-4 font-sans text-[var(--edx-ink)]">{p.authorName}</td>
                      <td className="py-2 px-4 font-sans capitalize text-[var(--edx-ink-secondary)]">
                        {p.commentCompleteness}
                      </td>
                      <td className="py-2 px-4 text-right">{p.retrievedCommentCount}</td>
                      <td className="py-2 px-4 text-right">
                        {p.knownCommentTotal !== null ? p.knownCommentTotal : 'Unknown'}
                      </td>
                      <td className="py-2 px-4 text-right">{p.uniqueResolvedCommenterCount}</td>
                      <td className="py-2 px-4 text-right">{p.unresolvedCommentCount}</td>
                      <td className="py-2 px-4 text-right text-[#0F766E] font-semibold">
                        {p.highRelevanceCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
