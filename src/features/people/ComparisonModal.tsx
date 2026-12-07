import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Columns2,
  Eye,
  Loader2,
  X,
} from 'lucide-react';
import {
  compareRunProfilesApi,
  type CompareProfilesResponse,
} from '../ai/aiApi.ts';
import type { ProfileReviewDecision } from '../../../shared/schemas.ts';
import { REVIEW_STATUS_META } from './resultsTypes.ts';

export interface ComparisonModalProps {
  runId: string;
  profileIds: string[];
  shortlistedIds: string[];
  reviewDecisions: Record<string, ProfileReviewDecision>;
  onToggleShortlist: (profileId: string) => void;
  onRemoveFromComparison: (profileId: string) => void;
  onInspectProfile: (profileId: string) => void;
  onClose: () => void;
}

export function ComparisonModal({
  runId,
  profileIds,
  shortlistedIds,
  reviewDecisions,
  onToggleShortlist,
  onRemoveFromComparison,
  onInspectProfile,
  onClose,
}: ComparisonModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<CompareProfilesResponse | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (profileIds.length < 2) {
      onClose();
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    compareRunProfilesApi(runId, profileIds, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load side-by-side comparison.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [runId, profileIds, onClose]);

  const shortlistedSet = new Set(shortlistedIds);
  const dimensionOrder = data?.items.find((i) => i.analysis)?.analysis?.dimensions ?? [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0f172a]/50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="comparison-modal-title"
    >
      <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Columns2 className="w-4 h-4 text-[var(--edx-accent)] shrink-0" />
            <div className="min-w-0">
              <h2
                id="comparison-modal-title"
                className="font-display text-sm font-bold text-[var(--edx-ink)]"
              >
                Side-by-Side Professional Comparison ({profileIds.length})
              </h2>
              <p className="text-xs text-[var(--edx-ink-secondary)]">
                Consumes stored semantic analysis records for the active run without triggering new
                model inference.
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close comparison dialog"
            className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-[var(--edx-radius-md)] text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface)] border border-transparent hover:border-[var(--edx-border)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-auto flex-1">
          {loading && (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--edx-ink-secondary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--edx-accent)]" />
              <span>Loading stored profile analyses for comparison…</span>
            </div>
          )}

          {error && !loading && (
            <div
              role="alert"
              className="p-4 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] text-xs text-[#991b1b] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Comparison could not be loaded</p>
                <p className="mt-0.5">{error}</p>
              </div>
            </div>
          )}

          {!loading && !error && data && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--edx-border)] align-top">
                    <th className="py-3 pr-4 w-44 text-[11px] font-semibold text-[var(--edx-ink-muted)]">
                      Attribute
                    </th>
                    {data.items.map(({ profile, analysis }) => {
                      const isShortlisted = shortlistedSet.has(profile.id);
                      return (
                        <th key={profile.id} className="py-3 px-3 align-top border-l border-[var(--edx-border)]">
                          <div className="space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-display text-sm font-bold text-[var(--edx-ink)]">
                                  {profile.name}
                                </p>
                                <p className="text-[11px] font-normal text-[var(--edx-ink-secondary)] mt-0.5">
                                  {profile.currentRole ?? 'Role not provided'}
                                </p>
                                <p className="text-[11px] font-normal text-[var(--edx-ink-muted)]">
                                  {profile.organisation ?? 'Organisation not provided'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onRemoveFromComparison(profile.id)}
                                aria-label={`Remove ${profile.name} from comparison`}
                                className="p-1 text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => onToggleShortlist(profile.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-[var(--edx-radius-sm)] border cursor-pointer ${
                                  isShortlisted
                                    ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] border-[var(--edx-accent)]'
                                    : 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)]'
                                }`}
                              >
                                {isShortlisted ? (
                                  <BookmarkCheck className="w-3 h-3" />
                                ) : (
                                  <Bookmark className="w-3 h-3 text-[var(--edx-accent)]" />
                                )}
                                <span>{isShortlisted ? 'Shortlisted' : 'Shortlist'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onInspectProfile(profile.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-[var(--edx-radius-sm)] bg-[var(--edx-surface)] text-[var(--edx-accent)] border border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Evidence</span>
                              </button>
                              {analysis?.rank !== null && analysis?.rank !== undefined ? (
                                <span className="font-data text-[11px] text-[var(--edx-ink-muted)] ml-auto">
                                  Rank #{analysis.rank}
                                </span>
                              ) : (
                                <span className="font-data text-[11px] text-[#b45309] ml-auto">
                                  Unranked
                                </span>
                              )}
                            </div>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>

                <tbody className="divide-y divide-[var(--edx-border)]">
                  {/* Relevance Score */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      Semantic Relevance
                    </td>
                    {data.items.map(({ profile, analysis }) => (
                      <td
                        key={profile.id}
                        className="py-2.5 px-3 border-l border-[var(--edx-border)] font-data tabular-nums"
                      >
                        {analysis && analysis.relevanceScore !== null ? (
                          <div>
                            <span className="text-base font-bold text-[var(--edx-ink)]">
                              {analysis.relevanceScore}
                            </span>
                            <span className="text-[var(--edx-ink-muted)]"> / 100</span>
                            <span className="block text-[11px] font-sans text-[var(--edx-ink-secondary)]">
                              Exact sum: {analysis.unroundedRelevanceScore?.toFixed(2)} · Band:{' '}
                              {analysis.relevanceBand}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#b45309] font-sans font-medium">
                            Unranked ({analysis?.relevanceBand ?? 'not analysed'})
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Evidence Confidence */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      Evidence Confidence
                    </td>
                    {data.items.map(({ profile, analysis }) => (
                      <td
                        key={profile.id}
                        className="py-2.5 px-3 border-l border-[var(--edx-border)] font-data tabular-nums"
                      >
                        {analysis ? (
                          <div>
                            <span className="font-bold text-[var(--edx-ink)]">
                              {analysis.evidenceConfidence.index}/100
                            </span>{' '}
                            <span className="font-sans text-[11px] capitalize text-[var(--edx-ink-secondary)]">
                              ({analysis.evidenceConfidence.band})
                            </span>
                            <span className="block font-sans text-[11px] text-[var(--edx-ink-muted)]">
                              {analysis.evidenceConfidence.availableFieldCount}/
                              {analysis.evidenceConfidence.totalExpectedFields} fields ·{' '}
                              {analysis.evidenceConfidence.assessedDimensionCount}/5 dims
                            </span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Classification */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      AI Classification
                    </td>
                    {data.items.map(({ profile, analysis }) => (
                      <td key={profile.id} className="py-2.5 px-3 border-l border-[var(--edx-border)]">
                        {analysis ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-[var(--edx-ink)]">
                              {analysis.primaryCategoryLabel}
                            </p>
                            {analysis.secondaryCategories.length > 0 && (
                              <p className="text-[11px] text-[var(--edx-ink-muted)]">
                                Secondary:{' '}
                                {analysis.secondaryCategories.map((s) => s.categoryLabel).join(', ')}
                              </p>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* 5 Dimensions */}
                  {dimensionOrder.map((dimMeta, idx) => (
                    <tr key={dimMeta.key} className="bg-[var(--edx-canvas)]/50">
                      <td className="py-2 pr-4 text-[var(--edx-ink-secondary)]">
                        {dimMeta.label}{' '}
                        <span className="font-data text-[10px] text-[var(--edx-ink-muted)]">
                          ({Math.round(dimMeta.weight * 100)}%)
                        </span>
                      </td>
                      {data.items.map(({ profile, analysis }) => {
                        const dim = analysis?.dimensions[idx];
                        return (
                          <td
                            key={profile.id}
                            className="py-2 px-3 border-l border-[var(--edx-border)] font-data tabular-nums"
                          >
                            {!dim || analysis?.status === 'insufficient_evidence' ? (
                              <span className="text-[var(--edx-ink-muted)]">—</span>
                            ) : dim.status === 'unknown' || dim.normalizedValue === null ? (
                              <span className="text-[#b45309] font-sans text-[11px]">
                                Unknown (0.00)
                              </span>
                            ) : (
                              <span>
                                <strong className="text-[var(--edx-ink)]">
                                  {dim.contribution.toFixed(2)}
                                </strong>{' '}
                                <span className="text-[11px] text-[var(--edx-ink-muted)]">
                                  (norm {dim.normalizedValue.toFixed(2)})
                                </span>
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}

                  {/* Engagement Footprint */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      Engagement &amp; Traceability
                    </td>
                    {data.items.map(({ profile, traceabilityReport }) => (
                      <td key={profile.id} className="py-2.5 px-3 border-l border-[var(--edx-border)]">
                        <p className="font-data text-[var(--edx-ink)]">
                          {profile.distinctPostCount} post{profile.distinctPostCount === 1 ? '' : 's'} ·{' '}
                          {profile.commentCount} comment{profile.commentCount === 1 ? '' : 's'}
                        </p>
                        <p className="text-[11px] text-[var(--edx-ink-muted)]">
                          {traceabilityReport.resolvedCount}/{traceabilityReport.totalReferences}{' '}
                          evidence refs verified
                        </p>
                      </td>
                    ))}
                  </tr>

                  {/* Missing Fields & Review Flags */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      Missing Context &amp; Flags
                    </td>
                    {data.items.map(({ profile, analysis }) => (
                      <td key={profile.id} className="py-2.5 px-3 border-l border-[var(--edx-border)]">
                        {profile.dataCompleteness.missingFields.length > 0 ? (
                          <p className="text-[11px] text-[#92400e]">
                            Missing: {profile.dataCompleteness.missingFields.join(', ')}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[var(--edx-ink-secondary)]">
                            Core fields complete
                          </p>
                        )}
                        {analysis?.manualReviewRecommended && (
                          <p className="text-[11px] text-[#b45309] inline-flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Manual review recommended</span>
                          </p>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Analyst Session Review Status */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)]">
                      Session Review Status
                    </td>
                    {data.items.map(({ profile }) => {
                      const decision = reviewDecisions[profile.id];
                      const status = decision?.status ?? 'not_reviewed';
                      const meta = REVIEW_STATUS_META[status];
                      return (
                        <td key={profile.id} className="py-2.5 px-3 border-l border-[var(--edx-border)]">
                          <p className={`font-semibold ${meta.toneClass}`}>{meta.label}</p>
                          {decision?.note && (
                            <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5 break-words">
                              {decision.note}
                            </p>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Explanation */}
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--edx-ink-secondary)] align-top">
                      Ranking Explanation
                    </td>
                    {data.items.map(({ profile, analysis }) => (
                      <td
                        key={profile.id}
                        className="py-2.5 px-3 border-l border-[var(--edx-border)] align-top text-[var(--edx-ink-secondary)] leading-relaxed"
                      >
                        {analysis?.explanation ?? 'Not analysed yet.'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
