import { useState } from 'react';
import {
  ArrowRight,
  Cpu,
  FileSpreadsheet,
  FileText,
  ListOrdered,
  Search,
  Users,
} from 'lucide-react';
import { WORKFLOW_STAGE_DETAILS } from '../../data/landingContent.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

const STAGE_ICONS = [Search, FileText, Users, Cpu, ListOrdered, FileSpreadsheet];

export function WorkflowSection() {
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const activeStage = WORKFLOW_STAGE_DETAILS[activeIndex];
  const ActiveIcon = STAGE_ICONS[activeIndex];

  return (
    <RevealSection
      id="how-it-works"
      className="py-16 sm:py-20 bg-[var(--edx-canvas)] border-b border-[var(--edx-border)]"
    >
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <SectionHeading
            eyebrow="How It Works"
            title="Six sequential stages from topic phrase to verified shortlist."
            description="Every discovery run follows a transparent, traceable pipeline. Select any stage below to inspect its inputs, transformations, and outputs."
          />
        </div>

        {/* Desktop Horizontal Connected Pipeline / Mobile Vertical Sequence */}
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          {WORKFLOW_STAGE_DETAILS.map((stage, index) => {
            const Icon = STAGE_ICONS[index];
            const isActive = index === activeIndex;
            const isLast = index === WORKFLOW_STAGE_DETAILS.length - 1;

            return (
              <div key={stage.id} className="relative flex flex-col md:flex-row items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  aria-pressed={isActive}
                  className={`flex-1 text-left p-4 border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                    isActive
                      ? 'bg-[var(--edx-surface)] border-[var(--edx-accent)] shadow-[var(--edx-shadow-subtle)]'
                      : 'bg-[var(--edx-surface)] border-[var(--edx-border)] hover:border-[var(--edx-border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-data text-xs font-semibold ${
                        isActive ? 'text-[var(--edx-accent)]' : 'text-[var(--edx-ink-muted)]'
                      }`}
                    >
                      {stage.stepNumber}
                    </span>
                    <Icon
                      className={`w-4 h-4 ${
                        isActive ? 'text-[var(--edx-accent)]' : 'text-[var(--edx-ink-muted)]'
                      }`}
                    />
                  </div>
                  <div>
                    <p className="font-display text-sm font-semibold text-[var(--edx-ink)]">
                      {stage.title}
                    </p>
                    <p className="text-xs text-[var(--edx-ink-secondary)] mt-1 line-clamp-2 md:hidden">
                      {stage.description}
                    </p>
                  </div>
                </button>

                {!isLast && (
                  <div
                    aria-hidden="true"
                    className="hidden md:flex items-center justify-center text-[var(--edx-border-strong)] shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Active Stage Inspection Panel */}
        <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
          <div className="px-5 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--edx-ink)]">
              Pipeline Stage {activeStage.stepNumber} of 06
            </span>
            <span className="text-[var(--edx-ink-muted)]">
              Select any stage above to inspect inputs and outputs
            </span>
          </div>

          <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-center gap-2.5 text-[var(--edx-accent)]">
                <ActiveIcon className="w-5 h-5" />
                <span className="font-data text-xs font-semibold">
                  Stage {activeStage.stepNumber} · {activeStage.title}
                </span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[var(--edx-ink)]">
                {activeStage.title}
              </h3>
              <p className="text-sm leading-relaxed text-[var(--edx-ink-secondary)]">
                {activeStage.description}
              </p>
              <p className="text-xs text-[var(--edx-ink-muted)] pt-1">
                {activeStage.statusNote}
              </p>
            </div>

            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                <p className="text-xs font-medium text-[var(--edx-ink-muted)]">
                  Stage Input
                </p>
                <p className="text-sm font-semibold text-[var(--edx-ink)]">
                  {activeStage.inputLabel}
                </p>
              </div>

              <div className="p-4 bg-[var(--edx-accent-surface)]/65 border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-md)] space-y-1.5">
                <p className="text-xs font-medium text-[var(--edx-accent)]">
                  Stage Output
                </p>
                <p className="text-sm font-semibold text-[var(--edx-ink)]">
                  {activeStage.outputLabel}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
