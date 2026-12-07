import { ArrowRight } from 'lucide-react';
import type { StageExecutionState } from '../../../shared/schemas.ts';
import { STAGE_LABELS } from '../../features/session/sessionLogic.ts';
import { StageStatus } from './StageStatus.tsx';

interface PipelineStepperProps {
  stages: StageExecutionState[];
  detailed?: boolean;
}

export function PipelineStepper({ stages, detailed = false }: PipelineStepperProps) {
  return (
    <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
      <div className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-sm font-bold text-[var(--edx-ink)]">
          Discovery pipeline
        </h2>
        <span className="font-data text-xs text-[var(--edx-ink-muted)]">
          6 stages
        </span>
      </div>

      {!detailed ? (
        <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {stages.map((stage, idx) => {
            const info = STAGE_LABELS[stage.stageId];
            return (
              <div key={stage.stageId} className="flex items-stretch gap-2">
                <div className="flex-1 p-3 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)] flex flex-col justify-between gap-2.5">
                  <div className="space-y-0.5">
                    <span className="font-data text-[11px] font-semibold text-[var(--edx-ink-muted)]">
                      {info.step}
                    </span>
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">{info.title}</p>
                  </div>
                  <div className="space-y-1">
                    <StageStatus status={stage.status} />
                    {stage.recordCount !== null && (
                      <p className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                        {stage.recordCount} records
                      </p>
                    )}
                  </div>
                </div>
                {idx < stages.length - 1 && (
                  <div
                    aria-hidden="true"
                    className="hidden lg:flex items-center text-[var(--edx-border-strong)] shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="divide-y divide-[var(--edx-border)]">
          {stages.map((stage) => {
            const info = STAGE_LABELS[stage.stageId];
            return (
              <div
                key={stage.stageId}
                className="px-5 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
              >
                <div className="md:col-span-4 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-data text-xs font-semibold text-[var(--edx-accent)]">
                      {info.step}
                    </span>
                    <p className="text-sm font-semibold text-[var(--edx-ink)]">{info.title}</p>
                  </div>
                  <p className="text-xs text-[var(--edx-ink-secondary)] pl-6">{info.summary}</p>
                </div>

                <div className="md:col-span-2 flex items-center md:pt-0.5">
                  <StageStatus status={stage.status} />
                </div>

                <div className="md:col-span-6 space-y-1 text-xs text-[var(--edx-ink-secondary)]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-data text-[11px] text-[var(--edx-ink-muted)]">
                    {stage.startedAt && <span>Started: {stage.startedAt}</span>}
                    {stage.finishedAt && <span>Finished: {stage.finishedAt}</span>}
                    {stage.recordCount !== null && <span>Records: {stage.recordCount}</span>}
                    {stage.sourceMetadata && <span>Source: {stage.sourceMetadata}</span>}
                    {!stage.startedAt &&
                      !stage.finishedAt &&
                      stage.recordCount === null &&
                      !stage.sourceMetadata && (
                        <span>
                          {stage.status === 'unavailable'
                            ? 'Awaiting discovery execution'
                            : stage.status === 'ready'
                            ? 'Input validated and stored in session'
                            : 'Awaiting valid configuration'}
                        </span>
                      )}
                  </div>
                  {stage.completenessNote && (
                    <p className="text-xs text-[var(--edx-ink-secondary)]">
                      Completeness: {stage.completenessNote}
                    </p>
                  )}
                  {stage.warning && (
                    <p className="text-xs text-[#b45309]">Warning: {stage.warning}</p>
                  )}
                  {stage.error && (
                    <p className="text-xs text-[#b91c1c]">Error: {stage.error}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
