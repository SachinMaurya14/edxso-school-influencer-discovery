import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Compass, Loader2, Users } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { PeopleExplorerView } from '../../features/people/PeopleExplorerView.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function PeoplePage() {
  const {
    state,
    runData,
    isLoadingRunData,
    isAnalysingRun,
    analyseCurrentRun,
    peopleFilters,
    setPeopleFilters,
    resetPeopleFilters,
    comparisonIds,
    toggleComparison,
    removeComparison,
    clearComparison,
    toggleShortlist,
    updateReviewDecision,
  } = useWorkspaceSession();

  const [searchParams] = useSearchParams();
  const initialProfileId = searchParams.get('profileId');
  const initialPostId = searchParams.get('postId');
  const initialBand = searchParams.get('band');
  const initialCategory = searchParams.get('category');

  const activeRun = runData.run;

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        title="People Explorer"
        description="Filter, compare, and audit semantically ranked school-ecosystem professionals with exact 5-dimension breakdowns, separate evidence confidence, and verifiable source traceability."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {activeRun && (
              <Link
                to="/app/shortlist"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                <span>Shortlist ({state.shortlistedIds.length})</span>
              </Link>
            )}
            <Link
              to="/app/discovery"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{activeRun ? 'New Discovery Run' : 'Open Discovery'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        }
      />

      {isLoadingRunData && !activeRun ? (
        <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-10 flex items-center justify-center gap-2.5 text-xs text-[var(--edx-ink-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--edx-accent)]" />
          <span>Loading active discovery run and semantic rankings…</span>
        </div>
      ) : !activeRun ? (
        <EmptyState
          icon={Users}
          title="No professionals discovered in this session yet"
          description={
            state.activeDataset
              ? `Source dataset “${state.activeDataset.datasetName}” is active in your session. Run phrase discovery and local semantic AI ranking to explore ranked profiles and evidence dossiers.`
              : 'Activate the synthetic test dataset or import an authorised JSON/CSV dataset, then execute a discovery run to inspect ranked school-ecosystem professionals.'
          }
          primaryAction={
            <Link
              to={state.activeDataset ? '/app/discovery' : '/app/data-sources'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              <span>
                {state.activeDataset ? 'Run Discovery & AI Ranking' : 'Configure Data Sources'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
          secondaryAction={
            <Link
              to={state.activeDataset ? '/app/data-sources' : '/app/discovery'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
            >
              <span>{state.activeDataset ? 'Manage Data Sources' : 'Open Discovery'}</span>
            </Link>
          }
          footnote="Source dataset pools are never mixed into People Explorer until a discovery run extracts commenters from matched posts."
        />
      ) : activeRun.counts.resolvedUniqueProfiles === 0 ? (
        <EmptyState
          icon={Users}
          title="Discovery run completed with 0 resolved commenter profiles"
          description={`The discovery run for “${activeRun.searchPhrase}” found ${activeRun.counts.selectedDiscoveredPosts} matching posts and ${activeRun.counts.retrievedCommentEvents} comment events, yielding 0 resolved unique profiles.`}
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              <span>Adjust Search in Discovery</span>
            </Link>
          }
          secondaryAction={
            <Link
              to="/app/posts"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
            >
              <span>Inspect Discovered Posts</span>
            </Link>
          }
        />
      ) : (
        <PeopleExplorerView
          run={activeRun}
          analysis={runData.analysis}
          posts={runData.posts}
          allProfiles={runData.profiles}
          profileAnalysesById={runData.profileAnalysesById}
          comments={runData.comments}
          unresolvedCommenters={runData.unresolvedCommenters}
          shortlistedIds={state.shortlistedIds}
          reviewDecisions={state.reviewDecisions ?? {}}
          filters={peopleFilters}
          onChangeFilters={setPeopleFilters}
          onResetFilters={resetPeopleFilters}
          comparisonIds={comparisonIds}
          onToggleComparison={toggleComparison}
          onRemoveComparison={removeComparison}
          onClearComparison={clearComparison}
          onToggleShortlist={toggleShortlist}
          onSaveReviewDecision={updateReviewDecision}
          onTriggerAnalysis={(force) => void analyseCurrentRun(force)}
          isAnalysing={isAnalysingRun}
          initialProfileId={initialProfileId}
          initialPostId={initialPostId}
          initialBand={initialBand}
          initialCategory={initialCategory}
        />
      )}
    </div>
  );
}

export default PeoplePage;
