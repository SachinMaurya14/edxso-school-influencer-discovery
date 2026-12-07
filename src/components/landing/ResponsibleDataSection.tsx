import { RESPONSIBLE_DATA_PRINCIPLES } from '../../data/landingContent.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

export function ResponsibleDataSection() {
  return (
    <RevealSection
      id="responsible-data"
      className="py-16 sm:py-20 bg-[var(--edx-canvas)] border-b border-[var(--edx-border)]"
    >
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Sticky Summary & Explicit Demonstration Disclosure */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
            <SectionHeading
              eyebrow="Responsible Data Intelligence"
              title="Built around authorised access, honest completeness, and verifiable traceability."
              description="Live LinkedIn post and commenter retrieval requires authorised data providers, official APIs, or user-supplied exports with appropriate permissions. EDXSO never implies privileged LinkedIn access and never fabricates unavailable personal details."
            />

            <div className="p-5 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-2">
              <p className="text-xs font-semibold text-[var(--edx-accent)]">
                Transparent Evaluation &amp; Import Boundaries
              </p>
              <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                Public deployments run exclusively on the clearly labelled offline synthetic K-12 test dataset. Local research deployments also support schema-validated JSON and CSV imports with session-isolated storage.
              </p>
            </div>
          </div>

          {/* Governance Principles List */}
          <div className="lg:col-span-7 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] divide-y divide-[var(--edx-border)]">
            {RESPONSIBLE_DATA_PRINCIPLES.map((principle, index) => (
              <div key={principle.id} className="p-6 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-[var(--edx-ink)]">
                    0{index + 1}. {principle.title}
                  </h3>
                  <span className="font-data text-[11px] text-[var(--edx-accent)]">
                    {principle.rule}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-[var(--edx-ink-secondary)]">
                  {principle.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
