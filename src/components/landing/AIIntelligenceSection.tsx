import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AI_ARCHETYPE_EVALUATIONS } from '../../data/landingContent.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

const AI_METHODOLOGY_STEPS = [
  { label: 'Professional Context', note: 'Headline, role, organisation' },
  { label: 'Semantic Embeddings', note: 'Beyond exact keyword matches' },
  { label: 'Structured Classification', note: 'School ecosystem categories' },
  { label: 'Evidence Analysis', note: 'Multi-school & peer signals' },
  { label: 'Relevance Ranking', note: 'Separated relevance & confidence' },
];

export function AIIntelligenceSection() {
  const [selectedId, setSelectedId] = useState<string>(AI_ARCHETYPE_EVALUATIONS[0].id);

  const selectedArchetype =
    AI_ARCHETYPE_EVALUATIONS.find((item) => item.id === selectedId) ??
    AI_ARCHETYPE_EVALUATIONS[0];

  return (
    <RevealSection
      id="ai-intelligence"
      className="py-16 sm:py-20 bg-[var(--edx-canvas)] border-b border-[var(--edx-border)]"
    >
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
          <div className="lg:col-span-8">
            <SectionHeading
              eyebrow="AI Intelligence & Explainability (Local Semantic Engine)"
              title="Evaluates school-ecosystem context beyond literal keywords."
              description="Local server-side Transformer embeddings (Xenova/all-MiniLM-L6-v2), contrastive multi-prototype classification, and deterministic 5-dimension scoring explain why each extracted professional ranks where they do—while disclosing incomplete source evidence."
            />
          </div>
          <div className="lg:col-span-4 lg:text-right">
            <p className="text-xs text-[var(--edx-ink-muted)]">
              Local CPU inference · Held-out benchmark suite available in workspace
            </p>
          </div>
        </div>

        {/* 5-Step Methodology Pipeline */}
        <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 sm:p-6">
          <p className="font-data text-[11px] font-medium text-[var(--edx-ink-muted)] mb-4">
            Hybrid Semantic Evaluation Architecture
          </p>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {AI_METHODOLOGY_STEPS.map((step, index) => (
              <div key={step.label} className="flex items-stretch gap-2">
                <div className="flex-1 p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                  <span className="font-data text-[11px] text-[var(--edx-accent)] font-semibold">
                    0{index + 1}
                  </span>
                  <p className="text-xs font-semibold text-[var(--edx-ink)] mt-1">
                    {step.label}
                  </p>
                  <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-1">
                    {step.note}
                  </p>
                </div>
                {index < AI_METHODOLOGY_STEPS.length - 1 && (
                  <div
                    aria-hidden="true"
                    className="hidden md:flex items-center text-[var(--edx-border-strong)] shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Archetype Evidence Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-2">
            <p className="text-xs font-semibold text-[var(--edx-ink)] pb-1">
              Evaluation Criteria by Archetype
            </p>
            {AI_ARCHETYPE_EVALUATIONS.map((item) => {
              const active = item.id === selectedArchetype.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  aria-pressed={active}
                  className={`w-full text-left p-4 border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--edx-surface)] border-[var(--edx-accent)] shadow-[var(--edx-shadow-subtle)]'
                      : 'bg-[var(--edx-surface)]/70 border-[var(--edx-border)] hover:bg-[var(--edx-surface)]'
                  }`}
                >
                  <p className="text-sm font-semibold text-[var(--edx-ink)]">{item.label}</p>
                  <p className="text-xs text-[var(--edx-ink-secondary)] mt-1 line-clamp-2">
                    {item.roleSummary}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
            <div className="px-6 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--edx-ink)]">
                Assessment Dimensions · {selectedArchetype.label}
              </span>
              <span className="text-[11px] text-[var(--edx-ink-muted)]">
                Illustrative archetype example
              </span>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={selectedArchetype.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="p-6 space-y-5"
              >
                <p className="text-sm text-[var(--edx-ink-secondary)] leading-relaxed">
                  {selectedArchetype.roleSummary}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">
                      Semantic Role Understanding
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                      {selectedArchetype.semanticFocus}
                    </p>
                  </div>

                  <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">
                      Multi-School Involvement
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                      {selectedArchetype.multiSchoolSignal}
                    </p>
                  </div>

                  <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">
                      Decision-Maker Relationship Evidence
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                      {selectedArchetype.relationshipEvidence}
                    </p>
                  </div>

                  <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--edx-ink)]">
                      Missing-Data &amp; Confidence Separation
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                      {selectedArchetype.missingDataHandling} {selectedArchetype.confidenceOutlook}
                    </p>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
