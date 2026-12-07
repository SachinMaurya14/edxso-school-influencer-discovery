import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { RevealSection } from '../ui/RevealSection.tsx';

export function FinalCTA() {
  return (
    <RevealSection className="py-16 sm:py-24 bg-[var(--edx-surface)] border-b border-[var(--edx-border)]">
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto text-center space-y-6">
          <p className="font-data text-xs font-medium text-[var(--edx-accent)]">
            EDXSO Intelligence Workspace
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.15] text-[var(--edx-ink)] text-balance">
            From a search phrase to relevant school-network intelligence.
          </h2>
          <p className="text-base leading-relaxed text-[var(--edx-ink-secondary)]">
            Enter the workspace with no login barrier to run topic discovery on the offline test dataset, inspect explainable semantic rankings, explore relationship networks, and export traceable CSV or JSON reports.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-4">
            <Link
              to="/app"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap"
            >
              <span>Get Started</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#responsible-data"
              className="inline-flex items-center justify-center px-5 py-3.5 text-sm font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap"
            >
              Review Data Governance
            </a>
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
