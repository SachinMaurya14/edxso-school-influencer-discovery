import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Compass, Database, MinusCircle } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { MetricCard } from '../../components/workspace/MetricCard.tsx';
import { PipelineStepper } from '../../components/workspace/PipelineStepper.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { getProviderSpec, getRecencyLabel } from '../../features/discovery/discoveryMetadata.ts';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function OverviewPage() {
  const { state, runData, overviewMetrics, readinessItems, isRunningDiscovery } =
    useWorkspaceSession();
  const providerSpec = getProviderSpec(state.config.providerPreference);
  const activeDataset = state.activeDataset;
  const activeRun = state.activeRun;

  const activeAnalysis =
    state.activeAnalysis && activeRun && state.activeAnalysis.runId === activeRun.runId
      ? state.activeAnalysis
      : null;

  const multiPostProfileCount = runData.profiles.filter((p) => p.distinctPostCount > 1).length;

  const topRankedPreview = activeAnalysis
    ? runData.profiles
        .map((profile) => ({
          profile,
          analysis: runData.profileAnalysesById[profile.id] ?? null,
        }))
        .filter((item) => item.analysis !== null && item.analysis.rank !== null)
        .sort((a, b) => (a.analysis?.rank ?? 9999) - (b.analysis?.rank ?? 9999))
        .slice(0, 5)
    : [];

  const formattedUpdated = (() => {
    try {
      return new Date(
        activeAnalysis
          ? activeAnalysis.completedAt
          : activeRun
          ? activeRun.completedAt
          : state.updatedAt
      ).toLocaleString();
    } catch {
      return activeAnalysis
        ? activeAnalysis.completedAt
        : activeRun
        ? activeRun.completedAt
        : state.updatedAt;
    }
  })();

  const runStateLabel = isRunningDiscovery
    ? 'Running discovery & AI ranking...'
    : activeRun
    ? activeRun.selectedDiscoveredPosts === 0
      ? 'Completed · 0 eligible posts'
      : activeAnalysis
      ? activeRun.status === 'partial'
        ? `Ranked (${activeAnalysis.rankedProfileCount}) · Partial source coverage`
        : `Ranked (${activeAnalysis.rankedProfileCount}) · ${activeAnalysis.highRelevanceCount} high relevance`
      : activeRun.status === 'partial'
      ? 'Extraction complete (partial coverage)'
      : 'Extraction complete'
    : activeDataset
    ? 'Dataset loaded · Ready to run'
    : 'No discovery run yet';

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        title="Overview"
        description="Track your active discovery run, source dataset pool, top-ranked professionals, and export readiness."
        action={
          <Link
            to="/app/discovery"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap"
          >
            <span>{activeRun ? 'New discovery' : 'Run discovery'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />

      {/* Compact 2-Column Mobile / 4-Column Desktop Run Metrics */}
      <section aria-label="Discovery run metrics" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[var(--edx-ink-secondary)]">
            Discovery run metrics
          </h2>
          <span className="text-[11px] text-[var(--edx-ink-muted)]">
            Derived strictly from the active discovery run
          </span>
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          <MetricCard
            label="Selected posts"
            value={overviewMetrics.postsDiscovered}
            helper={overviewMetrics.postsHelper}
          />
          <MetricCard
            label="Resolved profiles"
            value={overviewMetrics.uniqueProfiles}
            helper={overviewMetrics.uniqueProfilesHelper}
            emphasis={overviewMetrics.hasCompletedRun}
          />
          <MetricCard
            label="High relevance"
            value={overviewMetrics.highRelevanceProfiles}
            helper={overviewMetrics.highRelevanceHelper}
          />
          <MetricCard
            label="Comment coverage"
            value={overviewMetrics.coverageValue}
            helper={overviewMetrics.coverageHelper}
          />
        </div>
      </section>

      {/* Active Source Dataset Pool (Strictly Distinct from Run Results) */}
      <section
        aria-label="Active source dataset"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 min-w-0">
          <Database className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm font-bold text-[var(--edx-ink)]">
                Source dataset pool:
              </h2>
              <span className="text-xs font-semibold text-[var(--edx-accent)]">
                {activeDataset ? activeDataset.datasetName : 'None loaded'}
              </span>
            </div>
            {activeDataset ? (
              <p className="text-xs text-[var(--edx-ink-secondary)]">
                {activeDataset.isSynthetic ? 'Synthetic test fixture' : 'Authorised user import'} ·{' '}
                <span className="font-data">
                  {activeDataset.postCount} source posts · {activeDataset.commentCount} comments ·{' '}
                  {activeDataset.profileCount} profiles
                </span>
              </p>
            ) : (
              <p className="text-xs text-[var(--edx-ink-secondary)]">
                Activate the offline test dataset or import an authorised JSON/CSV dataset in Data Sources.
              </p>
            )}
          </div>
        </div>

        <Link
          to="/app/data-sources"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] whitespace-nowrap shrink-0"
        >
          <span>{activeDataset ? 'Manage data sources' : 'Configure data sources'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </section>

      {/* Populated Results vs. Clean Empty State */}
      {!overviewMetrics.hasCompletedRun ? (
        <EmptyState
          icon={Compass}
          title="No discovery run completed yet"
          description={
            activeDataset
              ? `“${activeDataset.datasetName}” is loaded in your session. Run discovery to select matching posts, resolve commenters, and rank school-ecosystem professionals.`
              : 'Load the offline test dataset or import an authorised dataset, then run a topic phrase search in Discovery.'
          }
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              <span>Open Discovery</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
          secondaryAction={
            <Link
              to="/app/data-sources"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
            >
              View Data Sources
            </Link>
          }
          footnote="Source dataset pool counts are kept separate from discovery run metrics."
        />
      ) : (
        <div className="space-y-6">
          {/* Top-Ranked Professionals Preview */}
          {topRankedPreview.length > 0 && (
            <section
              aria-labelledby="overview-top-ranked-heading"
              className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2
                    id="overview-top-ranked-heading"
                    className="font-display text-sm font-bold text-[var(--edx-ink)]"
                  >
                    Top-ranked professionals
                  </h2>
                  <p className="text-[11px] text-[var(--edx-ink-secondary)]">
                    “{activeRun?.searchPhrase}” · Ranked by local semantic relevance
                  </p>
                </div>
                <Link
                  to="/app/people"
                  className="text-xs font-semibold text-[var(--edx-accent)] hover:underline whitespace-nowrap"
                >
                  View all in People Explorer →
                </Link>
              </div>

              {/* Mobile Compact Cards */}
              <div className="divide-y divide-[var(--edx-border)] sm:hidden">
                {topRankedPreview.map(({ profile, analysis }) => (
                  <Link
                    key={profile.id}
                    to={`/app/people?profileId=${encodeURIComponent(profile.id)}`}
                    className="block p-4 hover:bg-[var(--edx-canvas)] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--edx-ink)] truncate">
                        <span className="font-data text-[var(--edx-ink-muted)] mr-1.5">
                          #{analysis?.rank}
                        </span>
                        {profile.name}
                      </span>
                      <span className="font-data text-xs font-bold text-[var(--edx-accent)] shrink-0">
                        {analysis?.relevanceScore}/100
                      </span>
                    </div>
                    <p className="text-xs text-[var(--edx-ink-secondary)] truncate">
                      {profile.currentRole ?? 'Role unavailable'}
                      {profile.organisation ? ` · ${profile.organisation}` : ''}
                    </p>
                    <p className="text-[11px] text-[var(--edx-ink-muted)]">
                      {analysis?.primaryCategoryLabel} · Confidence {analysis?.evidenceConfidence.index}%
                    </p>
                  </Link>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full min-w-[600px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                      <th className="py-2.5 px-4 font-semibold w-16">Rank</th>
                      <th className="py-2.5 px-4 font-semibold">Professional</th>
                      <th className="py-2.5 px-4 font-semibold">Category</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Relevance</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Confidence</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Dossier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--edx-border)]">
                    {topRankedPreview.map(({ profile, analysis }) => (
                      <tr key={profile.id} className="hover:bg-[var(--edx-canvas)]">
                        <td className="py-2.5 px-4 font-data font-bold text-[var(--edx-ink)]">
                          #{analysis?.rank}
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-[var(--edx-ink)]">{profile.name}</p>
                          <p className="text-[11px] text-[var(--edx-ink-secondary)]">
                            {profile.currentRole ?? 'Role unavailable'}
                            {profile.organisation ? ` · ${profile.organisation}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 text-[var(--edx-ink-secondary)]">
                          {analysis?.primaryCategoryLabel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-data font-bold text-[var(--edx-accent)]">
                          {analysis?.relevanceScore}/100
                        </td>
                        <td className="py-2.5 px-4 text-right font-data text-[var(--edx-ink-secondary)]">
                          {analysis?.evidenceConfidence.index}%
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <Link
                            to={`/app/people?profileId=${encodeURIComponent(profile.id)}`}
                            className="font-semibold text-[var(--edx-accent)] hover:underline whitespace-nowrap"
                          >
                            Inspect →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Intelligence Workspace Navigation Cards */}
          {activeRun && (
            <section
              aria-label="Workspace modules"
              className="grid grid-cols-1 md:grid-cols-3 gap-4"
            >
              <Link
                to="/app/network"
                className="bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:border-[var(--edx-accent)]/50 rounded-[var(--edx-radius-lg)] p-4 space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--edx-ink)]">
                  <span>Relationship network</span>
                  <span className="font-data text-[var(--edx-accent)]">
                    {activeRun.relationshipCount} links
                  </span>
                </div>
                <p className="text-xs text-[var(--edx-ink-secondary)]">
                  {multiPostProfileCount} multi-post bridge professional
                  {multiPostProfileCount === 1 ? '' : 's'} across {activeRun.selectedDiscoveredPosts}{' '}
                  selected posts.
                </p>
              </Link>

              <Link
                to="/app/analytics"
                className="bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:border-[var(--edx-accent)]/50 rounded-[var(--edx-radius-lg)] p-4 space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--edx-ink)]">
                  <span>Discovery analytics</span>
                  <span className="font-data text-[var(--edx-accent)]">
                    {activeAnalysis ? `${activeAnalysis.rankedProfileCount} ranked` : 'Extraction'}
                  </span>
                </div>
                <p className="text-xs text-[var(--edx-ink-secondary)]">
                  Score distribution, category breakdown, evidence confidence scatter, and post overlap.
                </p>
              </Link>

              <Link
                to="/app/exports"
                className="bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:border-[var(--edx-accent)]/50 rounded-[var(--edx-radius-lg)] p-4 space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--edx-ink)]">
                  <span>Exports &amp; shortlist</span>
                  <span className="font-data text-[var(--edx-accent)]">
                    {state.shortlistedIds.length} shortlisted
                  </span>
                </div>
                <p className="text-xs text-[var(--edx-ink-secondary)]">
                  Download traceable CSV tables and versioned JSON bundles for complete runs or shortlists.
                </p>
              </Link>
            </section>
          )}
        </div>
      )}

      {/* Compact Pipeline Status */}
      <PipelineStepper stages={state.stages} />

      {/* Collapsible Session & Readiness Details */}
      <details className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
        <summary className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] cursor-pointer text-xs font-semibold text-[var(--edx-ink)] flex items-center justify-between select-none">
          <span>Session &amp; pipeline readiness details</span>
          <span className="text-[11px] font-normal text-[var(--edx-ink-muted)]">
            {runStateLabel}
          </span>
        </summary>

        <div className="border-t border-[var(--edx-border)] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--edx-border)]">
          <dl className="lg:col-span-5 divide-y divide-[var(--edx-border)] text-xs">
            <div className="px-5 py-3 flex items-start justify-between gap-4">
              <dt className="text-[var(--edx-ink-muted)]">Search phrase</dt>
              <dd className="font-medium text-[var(--edx-ink)] text-right">
                {activeRun?.searchPhrase || state.config.searchPhrase || 'Not set'}
              </dd>
            </div>
            <div className="px-5 py-3 flex items-start justify-between gap-4">
              <dt className="text-[var(--edx-ink-muted)]">Data provider</dt>
              <dd className="font-medium text-[var(--edx-ink)] text-right">
                {activeRun?.providerLabel ?? providerSpec.name}
              </dd>
            </div>
            <div className="px-5 py-3 flex items-start justify-between gap-4">
              <dt className="text-[var(--edx-ink-muted)]">Time range</dt>
              <dd className="font-data text-[var(--edx-ink)] text-right">
                {getRecencyLabel(
                  activeRun?.recencyWindow ?? state.config.recencyWindow,
                  activeRun?.customDateRange ?? state.config.customDateRange
                )}
              </dd>
            </div>
            <div className="px-5 py-3 flex items-start justify-between gap-4">
              <dt className="text-[var(--edx-ink-muted)]">Last updated</dt>
              <dd className="font-data text-[var(--edx-ink-secondary)] text-right">
                {formattedUpdated}
              </dd>
            </div>
            <div className="px-5 py-3 flex items-start justify-between gap-4">
              <dt className="text-[var(--edx-ink-muted)]">Session ID</dt>
              <dd className="font-mono text-[11px] text-[var(--edx-ink-muted)] text-right">
                {state.sessionId.slice(0, 12)}
              </dd>
            </div>
          </dl>

          <ul className="lg:col-span-7 divide-y divide-[var(--edx-border)]">
            {readinessItems.map((item) => {
              const Icon =
                item.state === 'ready'
                  ? CheckCircle2
                  : item.state === 'configured' || item.state === 'pending'
                  ? Clock
                  : MinusCircle;

              const colorClass =
                item.state === 'ready'
                  ? 'text-[var(--edx-accent)]'
                  : item.state === 'configured'
                  ? 'text-[#0369a1]'
                  : 'text-[var(--edx-ink-muted)]';

              return (
                <li
                  key={item.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">{item.label}</p>
                    <p className="text-xs text-[var(--edx-ink-secondary)]">{item.detail}</p>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${colorClass}`}>
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{item.statusLabel}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </details>
    </div>
  );
}

export default OverviewPage;
