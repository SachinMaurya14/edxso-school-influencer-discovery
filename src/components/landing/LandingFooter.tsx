import { Link } from 'react-router-dom';

export function LandingFooter() {
  return (
    <footer className="bg-[var(--edx-canvas)] py-12">
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-[var(--edx-border)]">
          <div className="md:col-span-5 space-y-2.5">
            <a
              href="#top"
              className="font-display text-lg font-bold tracking-tight text-[var(--edx-ink)] inline-block"
            >
              EDXSO
            </a>
            <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)] max-w-sm">
              School Influencer Discovery &amp; Intelligence Platform for identifying and evaluating K-12 education professionals from topic-specific post engagement.
            </p>
          </div>

          <div className="md:col-span-4 space-y-2.5">
            <p className="text-xs font-semibold text-[var(--edx-ink)]">Platform</p>
            <ul className="space-y-2 text-xs text-[var(--edx-ink-secondary)]">
              <li>
                <a href="#how-it-works" className="hover:text-[var(--edx-ink)] transition-colors">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#product" className="hover:text-[var(--edx-ink)] transition-colors">
                  Product Preview
                </a>
              </li>
              <li>
                <a href="#ai-intelligence" className="hover:text-[var(--edx-ink)] transition-colors">
                  AI Intelligence &amp; Explainability
                </a>
              </li>
              <li>
                <a href="#responsible-data" className="hover:text-[var(--edx-ink)] transition-colors">
                  Responsible Data
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-2.5">
            <p className="text-xs font-semibold text-[var(--edx-ink)]">Workspace</p>
            <ul className="space-y-2 text-xs text-[var(--edx-ink-secondary)]">
              <li>
                <Link to="/app" className="hover:text-[var(--edx-ink)] transition-colors font-medium text-[var(--edx-accent)]">
                  Open Workspace
                </Link>
              </li>
              <li>
                <Link to="/app/discovery" className="hover:text-[var(--edx-ink)] transition-colors">
                  Run Discovery
                </Link>
              </li>
              <li>
                <Link to="/app/data-sources" className="hover:text-[var(--edx-ink)] transition-colors">
                  Data Sources
                </Link>
              </li>
              <li>
                <Link to="/app/evaluation" className="hover:text-[var(--edx-ink)] transition-colors">
                  AI Evaluation
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--edx-ink-muted)]">
          <span>EDXSO · School Ecosystem Intelligence</span>
          <span>Session-scoped · No authentication required · Local CPU semantic inference</span>
        </div>
      </div>
    </footer>
  );
}
