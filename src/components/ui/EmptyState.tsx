import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  footnote?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  footnote,
}: EmptyStateProps) {
  return (
    <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] px-6 py-10 sm:px-8 sm:py-12">
      <div className="max-w-lg mx-auto text-center space-y-4">
        <div className="w-10 h-10 mx-auto rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] flex items-center justify-center text-[var(--edx-ink-secondary)]">
          <Icon className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h3 className="font-display text-base sm:text-lg font-bold text-[var(--edx-ink)]">
            {title}
          </h3>
          <p className="text-sm leading-relaxed text-[var(--edx-ink-secondary)]">
            {description}
          </p>
        </div>
        {(primaryAction || secondaryAction) && (
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {primaryAction}
            {secondaryAction}
          </div>
        )}
        {footnote && (
          <p className="text-xs text-[var(--edx-ink-muted)] pt-2">
            {footnote}
          </p>
        )}
      </div>
    </div>
  );
}
