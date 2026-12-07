import type { ReactNode } from 'react';

interface WorkspacePageHeaderProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function WorkspacePageHeader({ title, description, action }: WorkspacePageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--edx-border)]">
      <div className="space-y-1 min-w-0">
        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--edx-ink)]">
          {title}
        </h1>
        <p className="text-sm text-[var(--edx-ink-secondary)] max-w-2xl leading-relaxed">
          {description}
        </p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
