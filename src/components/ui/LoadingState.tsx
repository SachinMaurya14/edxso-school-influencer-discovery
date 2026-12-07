interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading workspace module...' }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-6 space-y-4"
    >
      <div className="h-4 w-44 bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-sm)]" />
      <div className="space-y-2.5">
        <div className="h-3 w-full max-w-2xl bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-sm)]" />
        <div className="h-3 w-full max-w-xl bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-sm)]" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
