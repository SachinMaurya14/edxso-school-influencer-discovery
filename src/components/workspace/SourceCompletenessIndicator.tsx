import type { CommentCompleteness } from '../../../shared/schemas.ts';

interface SourceCompletenessIndicatorProps {
  completeness: CommentCompleteness;
  commentCount: number;
}

export function SourceCompletenessIndicator({
  completeness,
  commentCount,
}: SourceCompletenessIndicatorProps) {
  const labelMap: Record<CommentCompleteness, { label: string; colorClass: string }> = {
    complete: { label: 'Complete', colorClass: 'text-[var(--edx-accent)]' },
    partial: { label: 'Partial', colorClass: 'text-[#b45309]' },
    unknown: { label: 'Unknown', colorClass: 'text-[#475569]' },
    unavailable: { label: 'Unavailable', colorClass: 'text-[var(--edx-ink-muted)]' },
  };

  const info = labelMap[completeness];

  return (
    <span className="text-xs">
      <span className={`font-semibold ${info.colorClass}`}>{info.label}</span>
      <span className="text-[var(--edx-ink-muted)] font-data"> · {commentCount} comments</span>
    </span>
  );
}
