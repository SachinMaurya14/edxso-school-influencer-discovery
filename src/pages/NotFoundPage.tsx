import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';

export function NotFoundPage() {
  const location = useLocation();

  return (
    <div className="min-h-screen bg-[var(--edx-canvas)] text-[var(--edx-ink)] flex flex-col">
      <header className="bg-[var(--edx-surface)] border-b border-[var(--edx-border)]">
        <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="font-display text-lg font-bold tracking-tight text-[var(--edx-ink)]">
            EDXSO
          </Link>
          <Link
            to="/app"
            className="px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
          >
            Open Workspace
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-8 text-center space-y-4">
          <div className="w-10 h-10 mx-auto rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] flex items-center justify-center text-[var(--edx-accent)]">
            <Compass className="w-5 h-5" />
          </div>
          <p className="font-data text-xs font-semibold text-[var(--edx-ink-muted)]">404 · Route Not Found</p>
          <h1 className="font-display text-xl font-bold text-[var(--edx-ink)]">
            This page does not exist
          </h1>
          <p className="text-sm text-[var(--edx-ink-secondary)] leading-relaxed">
            No EDXSO route matches <span className="font-data text-xs text-[var(--edx-ink)]">{location.pathname}</span>. Return to the landing page or workspace overview.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Landing Page</span>
            </Link>
            <Link
              to="/app"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Workspace Overview
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

export default NotFoundPage;
