import { useState } from 'react';
import {
  Briefcase,
  Building2,
  GraduationCap,
  Landmark,
  Lightbulb,
  Network,
  Share2,
  UsersRound,
} from 'lucide-react';
import { TARGET_PROFESSIONAL_GROUPS } from '../../data/landingContent.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

const CATEGORY_ICONS: Record<string, typeof Briefcase> = {
  consultants: Briefcase,
  principals: GraduationCap,
  'decision-makers': UsersRound,
  directors: Building2,
  'owners-trustees': Landmark,
  entrepreneurs: Lightbulb,
  'network-pros': Network,
  'multi-school': Share2,
};

export function ProfessionalEcosystemSection() {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('consultants');

  const allCategories = TARGET_PROFESSIONAL_GROUPS.flatMap((group) =>
    group.categories.map((cat) => ({ ...cat, layer: group.layer }))
  );
  const selectedCategory =
    allCategories.find((c) => c.id === selectedCategoryId) ?? allCategories[0];

  return (
    <RevealSection className="py-16 sm:py-20 bg-[var(--edx-surface)] border-b border-[var(--edx-border)]">
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
          <div className="lg:col-span-7">
            <SectionHeading
              eyebrow="Who You Can Discover"
              title="Eight school-ecosystem roles structured by influence layer."
              description="EDXSO focuses on the practitioners, trustees, advisors, and multi-school operators whose engagement shapes school procurement and instructional decisions."
            />
          </div>
          <div className="lg:col-span-5">
            <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
              <p className="font-data text-[11px] text-[var(--edx-accent)] font-medium">
                Active Directory Focus · {selectedCategory.layer}
              </p>
              <p className="text-sm font-semibold text-[var(--edx-ink)] mt-1">
                {selectedCategory.title}
              </p>
              <p className="text-xs text-[var(--edx-ink-secondary)] mt-1">
                Signals evaluated: {selectedCategory.ecosystemSignals}
              </p>
            </div>
          </div>
        </div>

        {/* Structured Three-Layer Editorial Directory */}
        <div className="divide-y divide-[var(--edx-border)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden bg-[var(--edx-surface)]">
          {TARGET_PROFESSIONAL_GROUPS.map((group) => (
            <div
              key={group.layer}
              className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--edx-border)]"
            >
              <div className="lg:col-span-4 p-6 bg-[var(--edx-surface-subtle)] space-y-2">
                <h3 className="font-display text-base font-bold text-[var(--edx-ink)]">
                  {group.layer}
                </h3>
                <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                  {group.summary}
                </p>
              </div>

              <div className="lg:col-span-8 divide-y divide-[var(--edx-border)]">
                {group.categories.map((cat) => {
                  const Icon = CATEGORY_ICONS[cat.id] ?? Briefcase;
                  const isActive = cat.id === selectedCategory.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`w-full text-left px-6 py-4 flex items-start gap-4 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--edx-accent-surface)]/55'
                          : 'bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)]'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-[var(--edx-radius-md)] border flex items-center justify-center shrink-0 mt-0.5 ${
                          isActive
                            ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] border-[var(--edx-accent)]'
                            : 'bg-[var(--edx-canvas)] text-[var(--edx-ink-secondary)] border-[var(--edx-border)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-[var(--edx-ink)]">{cat.title}</p>
                        <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                          {cat.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </RevealSection>
  );
}
