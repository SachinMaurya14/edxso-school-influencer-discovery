import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { AnalyticsWorkspace } from '../../features/analytics/AnalyticsWorkspace.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function AnalyticsPage() {
  const { state } = useWorkspaceSession();
  const activeRun = state.activeRun;

  return (
    <div className="space-y-5">
      <WorkspacePageHeader
        title="Discovery analytics"
        description={
          activeRun
            ? `Real run distributions, evidence confidence, 5-dimension scoring, source coverage, and cross-post overlap for “${activeRun.searchPhrase}”.`
            : 'Score distributions, role breakdowns, evidence confidence, and source coverage derived strictly from completed discovery runs.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {activeRun && (
              <Link
                to="/app/exports"
                className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                Export Results
              </Link>
            )}
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
            >
              {activeRun ? 'New Discovery Run' : 'Open Discovery'}
            </Link>
          </div>
        }
      />

      {!activeRun ? (
        <EmptyState
          icon={BarChart3}
          title="No analytics data available yet"
          description="Analytics visualisations populate strictly from completed discovery and semantic ranking runs. No placeholder charts or fabricated averages are displayed."
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Configure Discovery
            </Link>
          }
          footnote="All score distributions, category breakdowns, and source coverage metrics reflect the active session run."
        />
      ) : (
        <AnalyticsWorkspace runId={activeRun.runId} />
      )}
    </div>
  );
}

export default AnalyticsPage;
