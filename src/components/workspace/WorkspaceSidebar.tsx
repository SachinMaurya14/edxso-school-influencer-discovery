import { useEffect, useRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowLeft, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';
import { WORKSPACE_NAV_ITEMS } from './workspaceNav.ts';

interface WorkspaceSidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function WorkspaceSidebar({ mobileOpen, onCloseMobile }: WorkspaceSidebarProps) {
  const { state, syncStatus, sidebarCollapsed, setSidebarCollapsed } = useWorkspaceSession();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  const workspaceItems = WORKSPACE_NAV_ITEMS.filter((i) => i.section === 'workspace');
  const systemItems = WORKSPACE_NAV_ITEMS.filter((i) => i.section === 'system');

  const renderNavSection = (
    title: string,
    items: typeof workspaceItems,
    isCompact: boolean,
    isMobile: boolean
  ) => (
    <div className="space-y-1">
      {!isCompact && (
        <p className="px-3 pt-2 pb-1 text-[11px] font-semibold text-[var(--edx-ink-muted)]">
          {title}
        </p>
      )}
      {items.map((item) => {
        const Icon = item.icon;
        const countSuffix =
          item.to === '/app/shortlist' && state.shortlistedIds.length > 0
            ? state.shortlistedIds.length
            : null;

        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={isCompact ? item.label : undefined}
            aria-label={isCompact ? item.label : undefined}
            onClick={isMobile ? onCloseMobile : undefined}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap ${
                isCompact ? 'justify-center px-2' : ''
              } ${
                isActive
                  ? 'bg-[var(--edx-accent-surface)] text-[var(--edx-accent)] font-semibold'
                  : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)]'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!isCompact && <span className="truncate flex-1">{item.label}</span>}
            {!isCompact && countSuffix !== null && (
              <span className="font-data text-[11px] font-semibold text-[var(--edx-accent)]">
                {countSuffix}
              </span>
            )}
          </NavLink>
        );
      })}
    </div>
  );

  const renderSidebarBody = (isCompact: boolean, isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[var(--edx-surface)]">
      {/* Brand + Collapse / Close */}
      <div
        className={`h-14 px-3.5 border-b border-[var(--edx-border)] flex items-center ${
          isCompact ? 'justify-center' : 'justify-between gap-2'
        }`}
      >
        {!isCompact && (
          <div className="min-w-0">
            <Link
              to="/app"
              onClick={isMobile ? onCloseMobile : undefined}
              className="font-display text-base font-bold tracking-tight text-[var(--edx-ink)] block leading-none"
            >
              EDXSO
            </Link>
            <p className="text-[11px] text-[var(--edx-ink-muted)] truncate mt-1">
              School Intelligence
            </p>
          </div>
        )}

        {isMobile ? (
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCloseMobile}
            aria-label="Close workspace navigation"
            className="w-10 h-10 inline-flex items-center justify-center rounded-[var(--edx-radius-md)] text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-[var(--edx-radius-md)] text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation Lists */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {renderNavSection('Workspace', workspaceItems, isCompact, isMobile)}
        <div className="border-t border-[var(--edx-border)] pt-2">
          {renderNavSection('System', systemItems, isCompact, isMobile)}
        </div>
      </nav>

      {/* Bottom Session Info & Back to Website */}
      <div className="p-3 border-t border-[var(--edx-border)] space-y-2 bg-[var(--edx-canvas)]/60">
        {!isCompact && (
          <details className="px-2.5 py-1.5 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[11px]">
            <summary className="cursor-pointer font-medium text-[var(--edx-ink-secondary)] select-none">
              {syncStatus === 'synced'
                ? 'Temporary session active'
                : syncStatus === 'connecting'
                ? 'Connecting session...'
                : 'Local session'}
            </summary>
            <p className="mt-1.5 pt-1.5 border-t border-[var(--edx-border)] text-[var(--edx-ink-muted)] leading-relaxed">
              Isolated server session. Clears automatically after inactivity or reset.
              <span className="block font-mono text-[10px] mt-1 truncate">
                ID: {state.sessionId.slice(0, 12)}
              </span>
            </p>
          </details>
        )}

        <Link
          to="/"
          onClick={isMobile ? onCloseMobile : undefined}
          title={isCompact ? 'Back to website' : undefined}
          aria-label={isCompact ? 'Back to website' : undefined}
          className={`flex items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface)] border border-transparent hover:border-[var(--edx-border)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap ${
            isCompact ? 'justify-center px-2' : ''
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          {!isCompact && <span>Back to website</span>}
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className={`hidden lg:block shrink-0 border-r border-[var(--edx-border)] transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[240px]'
        }`}
      >
        <div className="sticky top-0 h-screen">
          {renderSidebarBody(sidebarCollapsed, false)}
        </div>
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation menu"
        >
          <div className="w-[264px] max-w-[82vw] h-full border-r border-[var(--edx-border)] shadow-[var(--edx-shadow-elevated)]">
            {renderSidebarBody(false, true)}
          </div>
          <button
            type="button"
            aria-label="Dismiss navigation drawer"
            onClick={onCloseMobile}
            className="flex-1 bg-[#0f172a]/35 cursor-pointer"
          />
        </div>
      )}
    </>
  );
}
