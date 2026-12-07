import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ErrorStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function ErrorState({ title, description, action }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="bg-[var(--edx-surface)] border border-[#fecaca] rounded-[var(--edx-radius-lg)] p-6 space-y-3"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-[#b91c1c] shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <h3 className="font-display text-sm font-bold text-[var(--edx-ink)]">{title}</h3>
          <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">{description}</p>
        </div>
      </div>
      {action && <div className="pl-8">{action}</div>}
    </div>
  );
}
