import { useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Database, FileSearch, Search, ShieldAlert, Users } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ILLUSTRATIVE_K12_SAMPLE, PIPELINE_STAGES } from '../../data/illustrativeSample.ts';
import { ROLE_FILTER_OPTIONS, usePreviewState } from '../../features/design-exploration/usePreviewState.ts';
import { RevealSection } from '../ui/RevealSection.tsx';
import { SectionHeading } from '../ui/SectionHeading.tsx';

type ShowcaseTab = 'discovery' | 'posts' | 'people' | 'evidence';

const SHOWCASE_TABS: { id: ShowcaseTab; label: string; icon: typeof Search }[] = [
  { id: 'discovery', label: 'Discovery', icon: Search },
  { id: 'posts', label: 'Discovered Posts', icon: Database },
  { id: 'people', label: 'People Intelligence', icon: Users },
  { id: 'evidence', label: 'Evidence & Traceability', icon: FileSearch },
];

export function ProductShowcase() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('people');
  const [evidenceExpanded, setEvidenceExpanded] = useState<boolean>(true);
  const {
    posts,
    filteredProfiles,
    roleFilter,
    setRoleFilter,
    toggleSort,
    selectedProfile,
    setSelectedProfileId,
    phraseInput,
    setPhraseInput,
  } = usePreviewState('profile-01');

  const activeProfile = selectedProfile ?? ILLUSTRATIVE_K12_SAMPLE.profiles[0];

  return (
    <RevealSection
      id="product"
      className="py-16 sm:py-20 bg-[var(--edx-surface)] border-b border-[var(--edx-border)]"
    >
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <SectionHeading
            eyebrow="Interactive Product Preview"
            title="Explore the discovery workspace with illustrative records."
            description="See how EDXSO structures search runs, retrieved posts, deduplicated school-ecosystem profiles, and source-linked evidence explanations."
          />
          <p className="text-xs text-[var(--edx-ink-muted)] max-w-sm">
            All names, posts, and sample indices shown below are illustrative archetypes for preview only.
          </p>
        </div>

        {/* Interactive Workspace Frame */}
        <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] bg-[var(--edx-surface)] shadow-[var(--edx-shadow-subtle)] overflow-hidden">
          {/* Tab Switcher Bar */}
          <div className="px-4 sm:px-6 py-3 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Product showcase views"
              className="flex flex-wrap items-center gap-1.5"
            >
              {SHOWCASE_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={isActive}
                    aria-controls={`panel-${tab.id}`}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border border-[var(--edx-border)] shadow-xs'
                        : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[var(--edx-accent)]' : ''}`} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
              Illustrative Sample · Phrase: {phraseInput || 'K12 B2B Sales'}
            </span>
          </div>

          {/* Tab Panel Content */}
          <div className="p-5 sm:p-6">
            <AnimatePresence mode="wait">
              {activeTab === 'discovery' && (
                <motion.div
                  key="discovery"
                  role="tabpanel"
                  id="panel-discovery"
                  aria-labelledby="tab-discovery"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-6"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 space-y-4 p-5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                      <div>
                        <label
                          htmlFor="showcase-phrase-input"
                          className="block text-xs font-semibold text-[var(--edx-ink)] mb-1.5"
                        >
                          Topic Search Phrase (Illustrative)
                        </label>
                        <input
                          id="showcase-phrase-input"
                          type="text"
                          value={phraseInput}
                          onChange={(e) => setPhraseInput(e.target.value)}
                          className="w-full px-3 py-2 text-base sm:text-sm bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
                        />
                        <p className="text-[11px] text-[var(--edx-ink-muted)] mt-1.5">
                          Example evaluation phrase: K12 B2B Sales. Run full discovery inside the workspace.
                        </p>
                      </div>

                      <div className="pt-3 border-t border-[var(--edx-border)] space-y-2 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-[var(--edx-ink-muted)]">Data Source Mode</span>
                          <span className="font-medium text-[var(--edx-ink)]">Illustrative Preview</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[var(--edx-ink-muted)]">Target Post Cap</span>
                          <span className="font-data text-[var(--edx-ink)]">Up to 5 eligible posts</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[var(--edx-ink-muted)]">Execution</span>
                          <span className="font-medium text-[var(--edx-accent)]">Available in Workspace</span>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {PIPELINE_STAGES.map((stage) => (
                        <div
                          key={stage.id}
                          className="p-4 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-surface)] space-y-1"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-data font-semibold text-[var(--edx-accent)]">
                              Stage {stage.stepNumber}
                            </span>
                            <span className="text-[11px] text-[var(--edx-ink-muted)]">Illustrative</span>
                          </div>
                          <p className="text-sm font-semibold text-[var(--edx-ink)]">{stage.label}</p>
                          <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed">
                            {stage.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === 'posts' && (
                <motion.div
                  key="posts"
                  role="tabpanel"
                  id="panel-posts"
                  aria-labelledby="tab-posts"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--edx-ink-secondary)]">
                    <span>
                      Showing {posts.length} illustrative post records · Target cap: 5 posts per run
                    </span>
                    <span className="text-[var(--edx-ink-muted)]">
                      Comment retrieval completeness disclosed per record
                    </span>
                  </div>

                  <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[640px]">
                      <thead>
                        <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs text-[var(--edx-ink-secondary)]">
                          <th className="py-3 px-4 font-semibold">Post &amp; Author</th>
                          <th className="py-3 px-4 font-semibold">Snippet</th>
                          <th className="py-3 px-4 font-semibold">Date</th>
                          <th className="py-3 px-4 font-semibold">Source &amp; Completeness</th>
                          <th className="py-3 px-4 font-semibold text-right">Comments</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--edx-border)] text-xs">
                        {posts.map((post) => (
                          <tr key={post.id} className="hover:bg-[var(--edx-canvas)]">
                            <td className="py-3.5 px-4 align-top">
                              <p className="font-data text-[11px] text-[var(--edx-accent)] uppercase">
                                {post.id}
                              </p>
                              <p className="font-semibold text-[var(--edx-ink)] mt-0.5">
                                {post.author}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 align-top max-w-xs text-[var(--edx-ink-secondary)] leading-relaxed">
                              {post.contentSnippet}
                            </td>
                            <td className="py-3.5 px-4 align-top font-data whitespace-nowrap text-[var(--edx-ink)]">
                              {post.publicationDate}
                            </td>
                            <td className="py-3.5 px-4 align-top">
                              <p className="font-medium text-[var(--edx-ink)] capitalize">
                                Retrieval: {post.commentCompleteness}
                              </p>
                              <p className="text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                                {post.sourceInfo.providerLabel}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 align-top text-right font-data font-semibold text-[var(--edx-ink)]">
                              {post.extractedCommentCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </motion.div>
              )}

              {activeTab === 'people' && (
                <motion.div
                  key="people"
                  role="tabpanel"
                  id="panel-people"
                  aria-labelledby="tab-people"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ROLE_FILTER_OPTIONS.map((opt) => {
                        const active = roleFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setRoleFilter(opt.value)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-[var(--edx-radius-sm)] border transition-colors whitespace-nowrap cursor-pointer ${
                              active
                                ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] border-[var(--edx-accent)]'
                                : 'bg-[var(--edx-surface)] text-[var(--edx-ink-secondary)] border-[var(--edx-border)] hover:text-[var(--edx-ink)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <span className="text-xs text-[var(--edx-ink-muted)]">
                      Click any row to inspect evidence in Traceability tab
                    </span>
                  </div>

                  <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[660px]">
                      <thead>
                        <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-xs text-[var(--edx-ink-secondary)]">
                          <th className="py-3 px-4 font-semibold">
                            <button
                              type="button"
                              onClick={() => toggleSort('name')}
                              className="inline-flex items-center gap-1.5 hover:text-[var(--edx-ink)] cursor-pointer"
                            >
                              <span>Archetype &amp; Role</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-semibold">School Ecosystem Indicators</th>
                          <th className="py-3 px-4 font-semibold text-right">
                            <button
                              type="button"
                              onClick={() => toggleSort('posts')}
                              className="inline-flex items-center gap-1.5 hover:text-[var(--edx-ink)] cursor-pointer"
                            >
                              <span>Posts</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-semibold text-right">
                            <button
                              type="button"
                              onClick={() => toggleSort('score')}
                              className="inline-flex items-center gap-1.5 hover:text-[var(--edx-ink)] cursor-pointer"
                            >
                              <span>Illustrative Index</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--edx-border)] text-xs">
                        {filteredProfiles.map((profile) => {
                          const isSelected = activeProfile.id === profile.id;
                          return (
                            <tr
                              key={profile.id}
                              onClick={() => {
                                setSelectedProfileId(profile.id);
                                setActiveTab('evidence');
                              }}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[var(--edx-accent-surface)]/65'
                                  : 'hover:bg-[var(--edx-canvas)]'
                              }`}
                            >
                              <td className="py-3.5 px-4 align-top">
                                <p className="font-semibold text-[var(--edx-ink)]">{profile.name}</p>
                                <p className="text-[var(--edx-ink-secondary)] mt-0.5">
                                  {profile.currentRole} · {profile.organisation}
                                </p>
                                <p className="text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                                  {profile.categoryLabel} · {profile.location ?? 'Location unavailable'}
                                </p>
                              </td>
                              <td className="py-3.5 px-4 align-top text-[var(--edx-ink-secondary)]">
                                <ul className="space-y-1">
                                  {profile.ecosystemIndicators.map((ind) => (
                                    <li key={ind.label}>
                                      {ind.label} ({ind.sourcePostId})
                                    </li>
                                  ))}
                                </ul>
                              </td>
                              <td className="py-3.5 px-4 align-top text-right font-data text-[var(--edx-ink)]">
                                {profile.associatedPostIds.length}
                              </td>
                              <td className="py-3.5 px-4 align-top text-right">
                                <span className="font-data font-semibold text-[var(--edx-accent)]">
                                  {profile.semanticRelevanceScore ?? '—'}
                                </span>
                                <p className="text-[11px] text-[var(--edx-ink-muted)] mt-0.5">
                                  Confidence: {profile.evidenceConfidence}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </motion.div>
              )}

              {activeTab === 'evidence' && (
                <motion.div
                  key="evidence"
                  role="tabpanel"
                  id="panel-evidence"
                  aria-labelledby="tab-evidence"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                >
                  {/* Profile Selector Rail */}
                  <div className="lg:col-span-4 space-y-2">
                    <p className="text-xs font-semibold text-[var(--edx-ink-secondary)] pb-1">
                      Select Illustrative Archetype
                    </p>
                    {ILLUSTRATIVE_K12_SAMPLE.profiles.map((profile) => {
                      const isSelected = activeProfile.id === profile.id;
                      return (
                        <button
                          key={profile.id}
                          type="button"
                          onClick={() => setSelectedProfileId(profile.id)}
                          className={`w-full text-left p-3 border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--edx-accent-surface)] border-[var(--edx-accent)]'
                              : 'bg-[var(--edx-canvas)] border-[var(--edx-border)] hover:bg-[var(--edx-surface)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--edx-ink)]">{profile.name}</span>
                            <span className="font-data text-[var(--edx-accent)]">
                              {profile.semanticRelevanceScore ?? '—'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5 truncate">
                            {profile.categoryLabel} · {profile.location ?? 'Location unavailable'}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Expandable Evidence & Traceability Dossier */}
                  <div className="lg:col-span-8 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)] overflow-hidden">
                    <div className="p-5 bg-[var(--edx-surface)] border-b border-[var(--edx-border)] flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="font-data text-[11px] text-[var(--edx-accent)]">
                          Illustrative Dossier · {activeProfile.id.toUpperCase()}
                        </p>
                        <h3 className="font-display text-lg font-bold text-[var(--edx-ink)] mt-0.5">
                          {activeProfile.name}
                        </h3>
                        <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
                          {activeProfile.currentRole} · {activeProfile.organisation}
                        </p>
                      </div>
                      <div className="text-right font-data text-xs">
                        <p className="font-semibold text-[var(--edx-accent)]">
                          Sample Index: {activeProfile.semanticRelevanceScore ?? '—'} / 100
                        </p>
                        <p className="text-[var(--edx-ink-muted)] mt-0.5">
                          Evidence Confidence: {activeProfile.evidenceConfidence}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 space-y-4">
                      {activeProfile.location === null && (
                        <div className="p-3 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] flex items-start gap-2.5 text-xs text-[var(--edx-ink-secondary)]">
                          <ShieldAlert className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
                          <span>
                            Missing-field notice: Location is unavailable in this sample source record and is never fabricated.
                          </span>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-[var(--edx-ink)]">
                          Relevance Assessment Explanation
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--edx-ink-secondary)]">
                          {activeProfile.rankingExplanation}
                        </p>
                      </div>

                      <div className="border-t border-[var(--edx-border)] pt-3">
                        <button
                          type="button"
                          onClick={() => setEvidenceExpanded((prev) => !prev)}
                          aria-expanded={evidenceExpanded}
                          className="w-full flex items-center justify-between text-xs font-semibold text-[var(--edx-ink)] py-1 cursor-pointer"
                        >
                          <span>
                            Supporting Evidence &amp; Associated Posts ({activeProfile.supportingEvidence.length})
                          </span>
                          {evidenceExpanded ? (
                            <ChevronUp className="w-4 h-4 text-[var(--edx-ink-muted)]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[var(--edx-ink-muted)]" />
                          )}
                        </button>

                        {evidenceExpanded && (
                          <div className="mt-3 space-y-2.5">
                            {activeProfile.supportingEvidence.map((ev, idx) => {
                              const sourcePost = posts.find((p) => p.id === ev.sourcePostId);
                              return (
                                <div
                                  key={`${ev.sourcePostId}-${idx}`}
                                  className="p-3.5 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-xs space-y-1.5"
                                >
                                  <p className="text-[var(--edx-ink)] italic">“{ev.excerpt}”</p>
                                  <p className="text-[var(--edx-ink-secondary)]">{ev.signalNote}</p>
                                  {sourcePost && (
                                    <p className="font-data text-[11px] text-[var(--edx-ink-muted)] pt-1 border-t border-[var(--edx-border)]">
                                      Source: {sourcePost.id} · {sourcePost.author} · {sourcePost.publicationDate} (Comments: {sourcePost.commentCompleteness})
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </RevealSection>
  );
}
