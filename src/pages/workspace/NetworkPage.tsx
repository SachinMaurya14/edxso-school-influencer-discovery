import { Link } from 'react-router-dom';
import { Network } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { NetworkWorkspace } from '../../features/network/NetworkWorkspace.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function NetworkPage() {
  const { state } = useWorkspaceSession();
  const activeRun = state.activeRun;

  return (
    <div className="space-y-5">
      <WorkspacePageHeader
        title="Post-to-commenter network"
        description={
          activeRun
            ? `Interactive bipartite engagement graph for “${activeRun.searchPhrase}” (${activeRun.isSynthetic ? 'synthetic evaluation fixture' : 'user-supplied authorised import'}).`
            : 'Trace how extracted professionals engage across topic-specific LinkedIn posts and discussion threads.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {activeRun && (
              <Link
                to="/app/analytics"
                className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                Open Analytics
              </Link>
            )}
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
            >
              {activeRun ? 'New Discovery Run' : 'Go to Discovery'}
            </Link>
          </div>
        }
      />

      {!activeRun ? (
        <EmptyState
          icon={Network}
          title="No post-to-commenter network available"
          description="Run discovery against an active dataset to generate the validated bipartite graph connecting selected source posts and deduplicated professionals."
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Configure Discovery
            </Link>
          }
          footnote="EDXSO renders observed post-to-commenter relationships only and never fabricates profile-to-profile social links."
        />
      ) : activeRun.selectedDiscoveredPosts === 0 ? (
        <EmptyState
          icon={Network}
          title="Zero matching posts in current run"
          description={`Discovery run ${activeRun.runId} matched 0 eligible posts for “${activeRun.searchPhrase}”. No nodes or edges exist to plot.`}
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Adjust Search Phrase
            </Link>
          }
        />
      ) : (
        <NetworkWorkspace runId={activeRun.runId} />
      )}
    </div>
  );
}

export default NetworkPage;
