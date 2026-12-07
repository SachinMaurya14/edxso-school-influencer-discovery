import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  MinusCircle,
  Slash,
} from 'lucide-react';
import type { PipelineStageStatus } from '../../../shared/schemas.ts';

const STATUS_META: Record<
  PipelineStageStatus,
  { label: string; textClass: string; icon: typeof Circle }
> = {
  idle: { label: 'Idle', textClass: 'text-[var(--edx-ink-muted)]', icon: Circle },
  ready: { label: 'Ready', textClass: 'text-[var(--edx-accent)]', icon: CheckCircle2 },
  running: { label: 'Running', textClass: 'text-[#0369a1]', icon: Loader2 },
  completed: { label: 'Completed', textClass: 'text-[var(--edx-accent)]', icon: CheckCircle2 },
  partial: { label: 'Partial', textClass: 'text-[#b45309]', icon: Clock },
  failed: { label: 'Failed', textClass: 'text-[#b91c1c]', icon: AlertCircle },
  cancelled: { label: 'Cancelled', textClass: 'text-[var(--edx-ink-muted)]', icon: Ban },
  unavailable: { label: 'Unavailable', textClass: 'text-[var(--edx-ink-muted)]', icon: MinusCircle },
};

interface StageStatusProps {
  status: PipelineStageStatus;
}

export function StageStatus({ status }: StageStatusProps) {
  const meta = STATUS_META[status] ?? {
    label: status,
    textClass: 'text-[var(--edx-ink-muted)]',
    icon: Slash,
  };
  const Icon = meta.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
