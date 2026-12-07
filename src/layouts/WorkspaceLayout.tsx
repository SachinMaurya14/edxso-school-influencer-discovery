import { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ChevronDown, X } from 'lucide-react';
import { ConfirmationDialog } from '../components/ui/ConfirmationDialog.tsx';
import { ErrorBoundary } from '../components/ui/ErrorBoundary.tsx';
import { LoadingState } from '../components/ui/LoadingState.tsx';
import { WorkspaceHeader } from '../components/workspace/WorkspaceHeader.tsx';
import { WorkspaceSidebar } from '../components/workspace/WorkspaceSidebar.tsx';
import { SessionProvider, useWorkspaceSession } from '../features/session/SessionContext.tsx';

function WorkspaceShellInner() {
  const location = useLocation();
  const { state, syncNotice, dismissSyncNotice, clearSession } = useWorkspaceSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [sourceDetailsOpen, setSourceDetailsOpen] = useState(false);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  useEffect(() => {
    if (wasMobileOpenRef.current && !mobileMenuOpen) {
      mobileMenuTriggerRef.current?.focus();
    }
    wasMobileOpenRef.current = mobileMenuOpen;
  }, [mobileMenuOpen]);

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await clearSession();
    } finally {
      setClearing(false);
      setConfirmClearOpen(false);
    }
  };

  const activeDataset = state.activeDataset;

  return (
    <div className="min-h-screen bg-[var(--edx-canvas)] text-[var(--edx-ink)] flex">
      <WorkspaceSidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <WorkspaceHeader
          ref={mobileMenuTriggerRef}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onRequestClearSession={() => setConfirmClearOpen(true)}
        />

        {/* Single persistent, concise synthetic-data disclosure with expandable details */}
        {activeDataset?.isSynthetic && (
          <div className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] px-4 sm:px-6 py-2 text-xs text-[var(--edx-ink-secondary)]">
            <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="font-semibold text-[var(--edx-ink)]">Synthetic test data.</strong>{' '}
                No live LinkedIn access. All profiles and <span className="font-mono text-[11px]">.invalid</span> URLs are non-real evaluation records.
              </span>
              <button
                type="button"
                onClick={() => setSourceDetailsOpen((prev) => !prev)}
                aria-expanded={sourceDetailsOpen}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--edx-accent)] hover:underline cursor-pointer shrink-0"
              >
                <span>{sourceDetailsOpen ? 'Hide source details' : 'Source details'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${sourceDetailsOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
            {sourceDetailsOpen && (
              <div className="max-w-[1320px] mx-auto mt-2 pt-2 border-t border-[var(--edx-border)] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[var(--edx-ink-secondary)]">
                <div>
                  <span className="font-semibold text-[var(--edx-ink)]">Dataset:</span>{' '}
                  {activeDataset.datasetName} (v{activeDataset.schemaVersion})
                </div>
                <div>
                  <span className="font-semibold text-[var(--edx-ink)]">Pool size:</span>{' '}
                  <span className="font-data">
                    {activeDataset.postCount} posts · {activeDataset.commentCount} comments · {activeDataset.profileCount} profiles
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[var(--edx-ink)]">Coverage:</span>{' '}
                  <span className="font-data">
                    {activeDataset.completenessBreakdown.complete} complete, {activeDataset.completenessBreakdown.partial} partial, {activeDataset.completenessBreakdown.unavailable} unavailable
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {syncNotice && (
          <div
            role="status"
            className="bg-[var(--edx-accent-surface)] border-b border-[var(--edx-border)] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--edx-ink)]"
          >
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={dismissSyncNotice}
              aria-label="Dismiss session notice"
              className="p-1 text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <ErrorBoundary>
            <Suspense fallback={<LoadingState />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Reset current workspace session?"
        description="This clears your saved search phrase, discovery configuration, active dataset, shortlist selections, and temporary server session state."
        confirmLabel="Reset Session"
        onConfirm={() => void handleConfirmClear()}
        onCancel={() => setConfirmClearOpen(false)}
        busy={clearing}
      />
    </div>
  );
}

export function WorkspaceLayout() {
  return (
    <SessionProvider>
      <WorkspaceShellInner />
    </SessionProvider>
  );
}

export default WorkspaceLayout;
