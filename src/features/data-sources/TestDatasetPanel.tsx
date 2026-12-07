import { CheckCircle2, Database, FileSpreadsheet, Info, Loader2 } from 'lucide-react';
import type { TestFixtureInspectionResponse } from './dataSourcesApi.ts';

interface TestDatasetPanelProps {
  inspection: TestFixtureInspectionResponse['inspection'] | null;
  loading: boolean;
  error: string | null;
  isActive: boolean;
  activating: boolean;
  hasOtherActiveDataset: boolean;
  onActivate: () => Promise<void>;
}

export function TestDatasetPanel({
  inspection,
  loading,
  error,
  isActive,
  activating,
  hasOtherActiveDataset,
  onActivate,
}: TestDatasetPanelProps) {
  if (loading) {
    return (
      <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-6 flex items-center gap-2.5 text-xs text-[var(--edx-ink-secondary)]">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--edx-accent)]" />
        <span>Loading offline synthetic fixture metadata...</span>
      </div>
    );
  }

  if (error || !inspection) {
    return (
      <div
        role="alert"
        className="bg-[var(--edx-surface)] border border-[#fecaca] rounded-[var(--edx-radius-lg)] p-5 text-xs text-[#991b1b]"
      >
        {error ?? 'Synthetic fixture metadata could not be loaded.'}
      </div>
    );
  }

  const { metadata, samplePosts, sampleProfiles } = inspection;

  return (
    <section
      aria-labelledby="test-fixture-inspection-heading"
      className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
    >
      <div className="px-5 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[var(--edx-accent)] shrink-0" />
            <h2
              id="test-fixture-inspection-heading"
              className="font-display text-sm font-bold text-[var(--edx-ink)]"
            >
              Labelled Synthetic Test Dataset Inspection
            </h2>
          </div>
          <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
            Offline deterministic fixture ({metadata.schemaVersion}) · Synthetic evaluation data only
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onActivate()}
          disabled={activating}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          {activating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Activating...</span>
            </>
          ) : isActive ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Re-activate Test Dataset</span>
            </>
          ) : hasOtherActiveDataset ? (
            <span>Replace Active with Test Dataset</span>
          ) : (
            <span>Activate Test Dataset for Session</span>
          )}
        </button>
      </div>

      <div className="p-5 space-y-5">
        {/* Explicit synthetic provenance disclosure */}
        <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[var(--edx-ink-secondary)]">
          <Info className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--edx-ink)]">
              Synthetic Test Provenance · Non-Real Archetypes &amp; Reserved .invalid URLs
            </p>
            <p className="leading-relaxed">{metadata.sourceDescription}</p>
            {metadata.dateStrategyNote && (
              <p className="text-[11px] text-[var(--edx-ink-muted)] leading-relaxed">
                Reference clock: <span className="font-data">{metadata.referenceTimestamp}</span> —{' '}
                {metadata.dateStrategyNote}
              </p>
            )}
          </div>
        </div>

        {/* Actual derived fixture counts */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
            <p className="text-[11px] font-medium text-[var(--edx-ink-muted)]">Source Posts</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
              {metadata.postCount}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              Includes ≥6 recent K12 B2B Sales posts
            </p>
          </div>
          <div className="p-3.5 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
            <p className="text-[11px] font-medium text-[var(--edx-ink-muted)]">Comment Events</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
              {metadata.commentCount}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              Separate from unique profile count
            </p>
          </div>
          <div className="p-3.5 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
            <p className="text-[11px] font-medium text-[var(--edx-ink-muted)]">Source Profiles</p>
            <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
              {metadata.profileCount}
            </p>
            <p className="text-[11px] text-[var(--edx-ink-secondary)]">
              Diverse school &amp; non-target archetypes
            </p>
          </div>
          <div className="p-3.5 border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
            <p className="text-[11px] font-medium text-[var(--edx-ink-muted)]">
              Fixture Completeness
            </p>
            <p className="font-data text-xs font-semibold text-[var(--edx-ink)] mt-1 leading-relaxed">
              {metadata.completenessBreakdown.complete} complete ·{' '}
              {metadata.completenessBreakdown.partial} partial
              <br />
              {metadata.completenessBreakdown.unknown} unknown ·{' '}
              {metadata.completenessBreakdown.unavailable} unavailable
            </p>
          </div>
        </div>

        {/* Supported topic examples */}
        <div>
          <h3 className="text-xs font-semibold text-[var(--edx-ink)] mb-2">
            Supported Evaluation Topics
          </h3>
          <div className="flex flex-wrap gap-2">
            {metadata.supportedTopics.map((topic) => (
              <span
                key={topic}
                className="px-2.5 py-1 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]"
              >
                {topic}
              </span>
            ))}
          </div>
        </div>

        {/* Sample Records Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--edx-ink)] flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                Sample Synthetic Posts (First {samplePosts.length} of {metadata.postCount})
              </span>
              <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">Synthetic</span>
            </div>
            <ul className="divide-y divide-[var(--edx-border)] text-xs">
              {samplePosts.map((post) => (
                <li key={post.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--edx-ink)] truncate">
                      {post.authorName}
                    </span>
                    <span className="font-data text-[11px] text-[var(--edx-ink-muted)] shrink-0">
                      {post.publishedAt.slice(0, 10)} · {post.commentCompleteness}
                    </span>
                  </div>
                  <p className="text-[var(--edx-ink-secondary)] line-clamp-2 leading-relaxed">
                    {post.contentSnippet}
                  </p>
                  <p className="font-data text-[11px] text-[var(--edx-ink-muted)] truncate">
                    {post.originalUrl} (non-live synthetic URL)
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--edx-ink)]">
                Sample Synthetic Profiles (First {sampleProfiles.length} of {metadata.profileCount})
              </span>
              <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">No AI scores</span>
            </div>
            <ul className="divide-y divide-[var(--edx-border)] text-xs">
              {sampleProfiles.map((prof) => (
                <li key={prof.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--edx-ink)]">{prof.name}</span>
                    <span className="font-data text-[11px] text-[var(--edx-ink-muted)] shrink-0">
                      {prof.location ?? 'Location unavailable'}
                    </span>
                  </div>
                  <p className="text-[var(--edx-ink-secondary)]">
                    {prof.currentRole ?? 'Role unavailable'}
                    {prof.organisation ? ` · ${prof.organisation}` : ''}
                  </p>
                  <p className="font-data text-[11px] text-[var(--edx-ink-muted)] truncate">
                    {prof.originalProfileUrl} (non-live)
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
