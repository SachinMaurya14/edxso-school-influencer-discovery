interface MetricCardProps {
  label: string;
  value: string;
  helper: string;
  emphasis?: boolean;
}

export function MetricCard({ label, value, helper, emphasis = false }: MetricCardProps) {
  return (
    <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] p-4 sm:p-5 space-y-1.5">
      <p className="text-xs font-medium text-[var(--edx-ink-secondary)]">{label}</p>
      <p
        className={`font-data text-xl sm:text-2xl font-semibold tracking-tight ${
          emphasis ? 'text-[var(--edx-accent)]' : 'text-[var(--edx-ink)]'
        }`}
      >
        {value}
      </p>
      <p className="text-xs text-[var(--edx-ink-muted)] leading-snug">{helper}</p>
    </div>
  );
}
