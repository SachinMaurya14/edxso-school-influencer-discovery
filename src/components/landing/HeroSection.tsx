import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { ILLUSTRATIVE_K12_SAMPLE } from '../../data/illustrativeSample.ts';

export function HeroSection() {
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    ILLUSTRATIVE_K12_SAMPLE.profiles[0].id
  );

  const selectedProfile =
    ILLUSTRATIVE_K12_SAMPLE.profiles.find((p) => p.id === selectedProfileId) ??
    ILLUSTRATIVE_K12_SAMPLE.profiles[0];

  const connectedPosts = ILLUSTRATIVE_K12_SAMPLE.posts.filter((post) =>
    selectedProfile.associatedPostIds.includes(post.id)
  );

  return (
    <section
      id="top"
      className="border-b border-[var(--edx-border)] bg-[var(--edx-canvas)] py-12 sm:py-16 lg:py-20"
    >
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Editorial Statement */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 space-y-6 lg:pt-4"
          >
            <p className="font-data text-xs font-medium text-[var(--edx-accent)]">
              School Influencer Discovery &amp; Intelligence Platform
            </p>

            <h1 className="font-display text-[2.25rem] sm:text-[2.75rem] lg:text-[3.35rem] font-bold tracking-[-0.03em] leading-[1.08] text-[var(--edx-ink)] text-balance">
              Discover the people shaping school education.
            </h1>

            <p className="text-base sm:text-[1.0625rem] leading-relaxed text-[var(--edx-ink-secondary)] max-w-xl">
              Discover relevant school consultants, leaders, education entrepreneurs, and decision-maker networks through topic-driven post engagement and explainable AI analysis.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/app"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap"
              >
                <span>Get Started</span>
                <ArrowRight className="w-4 h-4" />
              </Link>

              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap"
              >
                <span>Explore Workflow</span>
                <ArrowDownRight className="w-4 h-4 text-[var(--edx-ink-secondary)]" />
              </a>
            </div>

            <div className="pt-4 border-t border-[var(--edx-border)] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--edx-ink-muted)]">
              <span>Phrase-initiated discovery</span>
              <span aria-hidden="true">·</span>
              <span>Authorised source traceability</span>
              <span aria-hidden="true">·</span>
              <span>No login required</span>
            </div>
          </motion.div>

          {/* Right Live Interactive Product Visualisation */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] shadow-[var(--edx-shadow-elevated)] overflow-hidden"
          >
            {/* Workspace Preview Bar */}
            <div className="px-4 sm:px-5 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[var(--edx-ink)] font-medium">
                <Search className="w-3.5 h-3.5 text-[var(--edx-accent)] shrink-0" />
                <span>Query Phrase:</span>
                <span className="font-data font-semibold">
                  {ILLUSTRATIVE_K12_SAMPLE.searchPhrase}
                </span>
              </div>
              <span className="text-[11px] text-[var(--edx-ink-muted)]">
                Illustrative Sample Preview · Not live data
              </span>
            </div>

            {/* Stage Flow Summary Strip */}
            <div className="grid grid-cols-3 border-b border-[var(--edx-border)] divide-x divide-[var(--edx-border)] bg-[var(--edx-surface)]">
              <div className="px-4 py-3">
                <p className="text-[11px] text-[var(--edx-ink-muted)]">Post Discovery</p>
                <p className="font-data text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                  {ILLUSTRATIVE_K12_SAMPLE.posts.length} / 5 posts
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] text-[var(--edx-ink-muted)]">Deduplicated</p>
                <p className="font-data text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                  {ILLUSTRATIVE_K12_SAMPLE.profiles.length} profiles
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[11px] text-[var(--edx-ink-muted)]">Traceability</p>
                <p className="font-data text-sm font-semibold text-[var(--edx-accent)] mt-0.5">
                  Source linked
                </p>
              </div>
            </div>

            {/* Split Interactive Preview: Ranked Illustrative Archetypes + Connected Evidence */}
            <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[var(--edx-border)]">
              {/* Ranked List */}
              <div className="md:col-span-6 p-4 space-y-2">
                <div className="flex items-center justify-between pb-1">
                  <span className="text-xs font-semibold text-[var(--edx-ink)]">
                    Illustrative Ranked Profiles
                  </span>
                  <span className="text-[11px] text-[var(--edx-ink-muted)]">
                    Select to trace
                  </span>
                </div>

                <div className="space-y-1.5" role="listbox" aria-label="Illustrative ranked profiles">
                  {ILLUSTRATIVE_K12_SAMPLE.profiles.slice(0, 4).map((profile) => {
                    const isSelected = profile.id === selectedProfile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => setSelectedProfileId(profile.id)}
                        className={`w-full text-left p-3 border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--edx-accent-surface)] border-[var(--edx-accent)]'
                            : 'bg-[var(--edx-surface)] border-[var(--edx-border)] hover:bg-[var(--edx-canvas)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--edx-ink)] truncate">
                            {profile.name}
                          </span>
                          <span className="font-data text-xs font-semibold text-[var(--edx-accent)] shrink-0">
                            {profile.semanticRelevanceScore ?? '—'} (Sample)
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5 truncate">
                          {profile.currentRole}
                        </p>
                        <p className="text-[11px] text-[var(--edx-ink-muted)] mt-1">
                          {profile.categoryLabel} · {profile.associatedPostIds.length} source posts · Confidence: {profile.evidenceConfidence}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Connected Source Posts & Evidence */}
              <div className="md:col-span-6 p-4 bg-[var(--edx-canvas)] space-y-3.5">
                <div>
                  <p className="text-[11px] font-medium text-[var(--edx-accent)]">
                    Selected Profile Evidence Trace
                  </p>
                  <p className="text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                    {selectedProfile.name}
                  </p>
                  <p className="text-xs text-[var(--edx-ink-secondary)]">
                    {selectedProfile.organisation} · {selectedProfile.location ?? 'Location unavailable'}
                  </p>
                </div>

                <div className="p-3 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                  <p className="text-[11px] font-semibold text-[var(--edx-ink)]">
                    Illustrative Ranking Rationale
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                    {selectedProfile.rankingExplanation}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-[var(--edx-ink-muted)]">
                    Associated Source Posts ({connectedPosts.length})
                  </p>
                  {connectedPosts.map((post) => (
                    <div
                      key={post.id}
                      className="p-2.5 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-muted)]">
                        <span className="font-data uppercase">{post.id}</span>
                        <span className="font-data">{post.publicationDate} · {post.commentCompleteness}</span>
                      </div>
                      <p className="font-medium text-[var(--edx-ink)] truncate">
                        {post.author}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
