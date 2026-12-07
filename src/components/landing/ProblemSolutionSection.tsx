import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { WORKFLOW_COMPARISON } from '../../data/landingContent.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

export function ProblemSolutionSection() {
  const [focusedStep, setFocusedStep] = useState<string>('01');

  return (
    <RevealSection className="py-16 sm:py-20 bg-[var(--edx-surface)] border-b border-[var(--edx-border)]">
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
          <div className="lg:col-span-7">
            <SectionHeading
              eyebrow="The Problem and the Solution"
              title="Replace fragmented manual thread inspection with structured evidence."
              description="Identifying school ecosystem advisors and decision-makers from topic discussions manually requires opening dozens of posts, scrolling incomplete threads, and piecing together profile context across disconnected tabs."
            />
          </div>
          <div className="lg:col-span-5 lg:text-right">
            <p className="text-xs text-[var(--edx-ink-muted)]">
              Select any row below to inspect how each manual step maps to EDXSO.
            </p>
          </div>
        </div>

        <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden bg-[var(--edx-surface)]">
          {/* Table Header */}
          <div className="hidden md:grid md:grid-cols-12 border-b border-[var(--edx-border)] bg-[var(--edx-surface-subtle)] text-xs font-semibold text-[var(--edx-ink-secondary)]">
            <div className="md:col-span-1 px-4 py-3">Step</div>
            <div className="md:col-span-5 px-5 py-3 border-l border-[var(--edx-border)]">
              Manual Research Workflow
            </div>
            <div className="md:col-span-6 px-5 py-3 border-l border-[var(--edx-border)] text-[var(--edx-accent)]">
              EDXSO Structured Workflow
            </div>
          </div>

          <div className="divide-y divide-[var(--edx-border)]">
            {WORKFLOW_COMPARISON.map((row) => {
              const isFocused = focusedStep === row.step;
              return (
                <button
                  key={row.step}
                  type="button"
                  onClick={() => setFocusedStep(row.step)}
                  className={`w-full text-left grid grid-cols-1 md:grid-cols-12 transition-colors cursor-pointer ${
                    isFocused
                      ? 'bg-[var(--edx-accent-surface)]/45'
                      : 'bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)]'
                  }`}
                >
                  <div className="md:col-span-1 px-4 py-4 flex items-center md:justify-center">
                    <span className="font-data text-xs font-semibold text-[var(--edx-ink-muted)]">
                      {row.step}
                    </span>
                  </div>

                  <div className="md:col-span-5 px-4 sm:px-5 pb-3 md:py-4 md:border-l border-[var(--edx-border)] space-y-1">
                    <p className="text-[11px] font-medium text-[var(--edx-ink-muted)] md:hidden">
                      Manual workflow
                    </p>
                    <p className="text-sm font-semibold text-[var(--edx-ink)]">
                      {row.manualTitle}
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                      {row.manualDetail}
                    </p>
                  </div>

                  <div className="md:col-span-6 px-4 sm:px-5 pb-4 md:py-4 md:border-l border-[var(--edx-border)] space-y-1">
                    <p className="text-[11px] font-medium text-[var(--edx-accent)] md:hidden">
                      EDXSO workflow
                    </p>
                    <p className="text-sm font-semibold text-[var(--edx-ink)] flex items-center gap-2">
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--edx-accent)] shrink-0" />
                      <span>{row.edxsoTitle}</span>
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)] pl-5.5">
                      {row.edxsoDetail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
