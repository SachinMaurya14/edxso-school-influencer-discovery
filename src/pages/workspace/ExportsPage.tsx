import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { ExportCentreView } from '../../features/exports/ExportCentreView.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function ExportsPage() {
  const { state } = useWorkspaceSession();
  const activeRun = state.activeRun;

  return (
    <div className="space-y-5">
      <WorkspacePageHeader
        title="Exports"
        description={
          activeRun
            ? `Download verified CSV tables and versioned JSON bundles for “${activeRun.searchPhrase}” with full source IDs, provenance flags, and spreadsheet-safe formatting.`
            : 'Download structured CSV and versioned JSON exports once a discovery run has produced verified records.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {activeRun && (
              <Link
                to="/app/shortlist"
                className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                Shortlist ({state.shortlistedIds.length})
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
          icon={Download}
          title="No discovery run available to export"
          description="Execute a discovery run against the labelled test dataset or an authorised JSON/CSV import to unlock all seven traceable CSV and JSON download formats."
          primaryAction={
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Configure Discovery
            </Link>
          }
          secondaryAction={
            <Link
              to="/app/data-sources"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)]"
            >
              Manage Data Sources
            </Link>
          }
          footnote="EDXSO never exports unselected dataset records, session cookies, credentials, or raw embedding vectors."
        />
      ) : (
        <ExportCentreView />
      )}
    </div>
  );
}

export default ExportsPage;
