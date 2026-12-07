import { forwardRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Menu, RotateCcw } from 'lucide-react';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';
import { getRouteNavItem } from './workspaceNav.ts';

interface WorkspaceHeaderProps {
  onOpenMobileMenu: () => void;
  onRequestClearSession: () => void;
}

export const WorkspaceHeader = forwardRef<HTMLButtonElement, WorkspaceHeaderProps>(
  function WorkspaceHeader({ onOpenMobileMenu, onRequestClearSession }, menuButtonRef) {
    const location = useLocation();
    const { state, isRunningDiscovery } = useWorkspaceSession();

    const currentNav = getRouteNavItem(location.pathname);
    const currentBreadcrumb = currentNav?.breadcrumb ?? 'Workspace';

    const sessionStateLabel = isRunningDiscovery
      ? 'Running discovery...'
      : state.activeRun
      ? state.activeRun.selectedDiscoveredPosts === 0
        ? '0 matching posts'
        : `${state.activeRun.selectedDiscoveredPosts} posts · ${state.activeRun.resolvedUniqueProfiles} people`
      : 'No run yet';

    const datasetLabel = state.activeDataset
      ? state.activeDataset.isSynthetic
        ? 'Synthetic test dataset'
        : 'Authorised import'
      : 'No dataset loaded';

    return (
      <header className="sticky top-0 z-30 h-14 bg-[var(--edx-surface)] border-b border-[var(--edx-border)] px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Left: Mobile Menu Button + Breadcrumbs */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open workspace navigation"
            className="lg:hidden w-10 h-10 -ml-1.5 inline-flex items-center justify-center rounded-[var(--edx-radius-md)] text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
            <Link
              to="/app"
              className="text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] transition-colors whitespace-nowrap"
            >
              EDXSO
            </Link>
            <ChevronRight
              className="w-3.5 h-3.5 text-[var(--edx-border-strong)] shrink-0"
              aria-hidden="true"
            />
            <span className="font-semibold text-[var(--edx-ink)] truncate">
              {currentBreadcrumb}
            </span>
          </nav>
        </div>

        {/* Right: Compact Run & Source Summary + Session Reset */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden xl:flex items-center gap-3 text-xs text-[var(--edx-ink-muted)]">
            <span>
              Run:{' '}
              <strong className="font-data font-medium text-[var(--edx-ink)]">
                {sessionStateLabel}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Source:{' '}
              <strong
                className={`font-medium ${
                  state.activeDataset ? 'text-[var(--edx-accent)]' : 'text-[var(--edx-ink)]'
                }`}
              >
                {datasetLabel}
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={onRequestClearSession}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset session</span>
          </button>
        </div>
      </header>
    );
  }
);
