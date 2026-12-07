import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Cpu,
  ExternalLink,
  FileText,
  GitMerge,
  Info,
  Loader2,
  MapPin,
  MessageSquare,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  isPositiveCategory,
  type EvidenceTraceabilityReport,
  type ProfileAiAnalysis,
} from '../../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../../shared/discoverySchemas.ts';
import {
  MAX_REVIEW_NOTE_LENGTH,
  type ProfileReviewDecision,
  type ReviewDecisionStatus,
} from '../../../shared/schemas.ts';
import { fetchProfileAnalysisApi } from '../ai/aiApi.ts';
import {
  REVIEW_STATUS_META,
  isLiveExternalProfileUrl,
} from './resultsTypes.ts';

export interface EvidencePanelProps {
  runId: string;
  profile: ResolvedProfessionalProfile;
  analysis: ProfileAiAnalysis | null;
  posts: DiscoveredPostRecord[];
  comments: ExtractedCommentEvent[];
  isShortlisted: boolean;
  onToggleShortlist: (profileId: string) => void;
  isInComparison: boolean;
  comparisonFull: boolean;
  onToggleComparison: (profileId: string) => void;
  reviewDecision: ProfileReviewDecision | null;
  onSaveReviewDecision: (
    profileId: string,
    status: ReviewDecisionStatus,
    note: string
  ) => Promise<{ ok: true; decision: ProfileReviewDecision | null } | { ok: false; error: string }>;
  onClose: () => void;
  isMobileDrawer?: boolean;
}

function formatBandLabel(band: ProfileAiAnalysis['relevanceBand']): string {
  switch (band) {
    case 'high':
      return 'High relevance';
    case 'moderate':
      return 'Moderate relevance';
    case 'low':
      return 'Low relevance';
    case 'insufficient_evidence':
      return 'Insufficient evidence';
    case 'analysis_failed':
      return 'Analysis failed';
  }
}

function bandToneClass(band: ProfileAiAnalysis['relevanceBand']): string {
  switch (band) {
    case 'high':
      return 'text-[var(--edx-accent)]';
    case 'moderate':
      return 'text-[#1d4ed8]';
    case 'low':
      return 'text-[var(--edx-ink-secondary)]';
    case 'insufficient_evidence':
      return 'text-[#b45309]';
    case 'analysis_failed':
      return 'text-[#b91c1c]';
  }
}

function confidenceToneClass(band: 'high' | 'moderate' | 'limited'): string {
  if (band === 'high') return 'text-[var(--edx-accent)]';
  if (band === 'moderate') return 'text-[#1d4ed8]';
  return 'text-[#b45309]';
}

export function EvidencePanel({
  runId,
  profile,
  analysis: initialAnalysis,
  posts: fallbackPosts,
  comments: fallbackComments,
  isShortlisted,
  onToggleShortlist,
  isInComparison,
  comparisonFull,
  onToggleComparison,
  reviewDecision,
  onSaveReviewDecision,
  onClose,
  isMobileDrawer = false,
}: EvidencePanelProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [serverDetail, setServerDetail] = useState<{
    analysis: ProfileAiAnalysis | null;
    associatedPosts: DiscoveredPostRecord[];
    associatedComments: ExtractedCommentEvent[];
    traceabilityReport: EvidenceTraceabilityReport | null;
  } | null>(null);

  const [highlightedTarget, setHighlightedTarget] = useState<{
    type: 'comment' | 'post' | 'field';
    id: string;
  } | null>(null);

  const [reviewStatusDraft, setReviewStatusDraft] = useState<ReviewDecisionStatus>(
    reviewDecision?.status ?? 'not_reviewed'
  );
  const [reviewNoteDraft, setReviewNoteDraft] = useState<string>(reviewDecision?.note ?? '');
  const [savingReview, setSavingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);

  // Reset review drafts when profile or saved decision changes
  useEffect(() => {
    setReviewStatusDraft(reviewDecision?.status ?? 'not_reviewed');
    setReviewNoteDraft(reviewDecision?.note ?? '');
    setReviewFeedback(null);
  }, [profile.id, reviewDecision?.status, reviewDecision?.note]);

  // Fetch authoritative profile analysis + traceability report from server
  useEffect(() => {
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    setHighlightedTarget(null);

    fetchProfileAnalysisApi(runId, profile.id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setServerDetail({
          analysis: res.analysis,
          associatedPosts: res.associatedPosts,
          associatedComments: res.associatedComments,
          traceabilityReport: res.traceabilityReport ?? null,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setDetailError(
          err instanceof Error ? err.message : 'Unable to refresh server traceability dossier.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDetailLoading(false);
        }
      });

    return () => controller.abort();
  }, [runId, profile.id]);

  // Escape key handling & focus for mobile drawer
  useEffect(() => {
    if (!isMobileDrawer) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileDrawer, onClose]);

  const analysis = serverDetail?.analysis ?? initialAnalysis;
  const associatedPosts = useMemo(() => {
    if (serverDetail?.associatedPosts) return serverDetail.associatedPosts;
    const set = new Set(profile.associatedPostIds);
    return fallbackPosts.filter((p) => set.has(p.id));
  }, [serverDetail?.associatedPosts, fallbackPosts, profile.associatedPostIds]);

  const associatedComments = useMemo(() => {
    if (serverDetail?.associatedComments) return serverDetail.associatedComments;
    return fallbackComments.filter((c) => c.resolvedProfileId === profile.id);
  }, [serverDetail?.associatedComments, fallbackComments, profile.id]);

  const traceabilityReport = serverDetail?.traceabilityReport ?? null;
  const traceabilityByRefId = useMemo(() => {
    const map = new Map<
      string,
      EvidenceTraceabilityReport['items'][number]
    >();
    if (traceabilityReport) {
      for (const item of traceabilityReport.items) {
        map.set(item.referenceId, item);
      }
    }
    return map;
  }, [traceabilityReport]);

  const postMap = useMemo(
    () => new Map(associatedPosts.map((p) => [p.id, p])),
    [associatedPosts]
  );

  // Score reconciliation math
  const scoreMath = useMemo(() => {
    if (!analysis) return null;
    const sumContribution = analysis.dimensions.reduce((acc, d) => acc + d.contribution, 0);
    const hasUnknownDimensions = analysis.dimensions.some((d) => d.status === 'unknown');
    const isNonTargetAdjusted =
      analysis.status === 'completed' && !isPositiveCategory(analysis.primaryCategory);
    const unrounded = analysis.unroundedRelevanceScore;
    const rounded = analysis.relevanceScore;
    const roundingDelta =
      unrounded !== null && rounded !== null ? Number((rounded - unrounded).toFixed(2)) : null;
    const reconciliationDiff =
      unrounded !== null ? Math.abs(sumContribution - unrounded) : 0;

    return {
      sumContribution,
      hasUnknownDimensions,
      isNonTargetAdjusted,
      unrounded,
      rounded,
      roundingDelta,
      reconciliationDiff,
    };
  }, [analysis]);

  // Derive concise school ecosystem indicators strictly from assessed dimensions & source fields
  const ecosystemIndicators = useMemo(() => {
    if (!analysis || analysis.status !== 'completed') return [];
    const indicators: string[] = [];
    for (const dim of analysis.dimensions) {
      if (dim.status === 'assessed' && dim.normalizedValue !== null && dim.normalizedValue >= 0.55) {
        indicators.push(`${dim.label} (${dim.contribution.toFixed(1)} pts)`);
      }
    }
    return indicators;
  }, [analysis]);

  const reviewDirty =
    reviewStatusDraft !== (reviewDecision?.status ?? 'not_reviewed') ||
    reviewNoteDraft.trim() !== (reviewDecision?.note ?? '').trim();

  const handleSaveReview = async () => {
    setSavingReview(true);
    setReviewFeedback(null);
    const res = await onSaveReviewDecision(profile.id, reviewStatusDraft, reviewNoteDraft);
    setSavingReview(false);
    if (res.ok) {
      setReviewFeedback({
        tone: 'ok',
        text: 'Saved to your temporary session (does not alter AI score or rank).',
      });
    } else {
      setReviewFeedback({
        tone: 'error',
        text: res.error,
      });
    }
  };

  const handleJumpToEvidence = (
    sourceRecordType: 'profile' | 'comment',
    sourceRecordId: string,
    sourceField: string,
    postId: string | null
  ) => {
    if (sourceRecordType === 'comment') {
      setHighlightedTarget({ type: 'comment', id: sourceRecordId });
      const el = document.getElementById(`dossier-comment-${sourceRecordId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (postId) {
      setHighlightedTarget({ type: 'post', id: postId });
      const el = document.getElementById(`dossier-post-${postId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setHighlightedTarget({ type: 'field', id: sourceField });
    const el = document.getElementById('dossier-identity-section');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const isLiveUrl = isLiveExternalProfileUrl(profile.canonicalProfileUrl);

  return (
    <aside
      aria-label={`Evidence dossier for ${profile.name}`}
      role={isMobileDrawer ? 'dialog' : undefined}
      aria-modal={isMobileDrawer ? 'true' : undefined}
      className={`bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] flex flex-col overflow-hidden ${
        isMobileDrawer ? 'w-full max-h-[90vh] shadow-xl' : 'sticky top-6 max-h-[calc(100vh-3.5rem)]'
      }`}
    >
      {/* Dossier Header */}
      <div className="px-5 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-data text-[var(--edx-ink-muted)]">
            <span>Evidence Dossier</span>
            <span>·</span>
            {analysis?.rank !== null && analysis?.rank !== undefined ? (
              <span className="font-semibold text-[var(--edx-accent)]">Rank #{analysis.rank}</span>
            ) : (
              <span className="font-semibold text-[#b45309]">Unranked</span>
            )}
            <span>·</span>
            <span>{profile.id}</span>
          </div>
          <h2 className="font-display text-base font-bold text-[var(--edx-ink)] mt-1 break-words">
            {profile.name}
          </h2>
          <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
            {profile.currentRole ?? 'Role not provided'}
            {profile.organisation ? ` · ${profile.organisation}` : ' · Organisation not provided'}
          </p>
        </div>

        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Close evidence dossier"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-[var(--edx-radius-md)] text-[var(--edx-ink-muted)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface)] border border-transparent hover:border-[var(--edx-border)] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Action Bar */}
      <div className="px-5 py-2.5 bg-[var(--edx-canvas)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleShortlist(profile.id)}
            className={`min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[var(--edx-radius-md)] border cursor-pointer transition-colors ${
              isShortlisted
                ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] border-[var(--edx-accent)]'
                : 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)]'
            }`}
          >
            {isShortlisted ? (
              <BookmarkCheck className="w-3.5 h-3.5" />
            ) : (
              <Bookmark className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
            )}
            <span>{isShortlisted ? 'Shortlisted' : 'Shortlist'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleComparison(profile.id)}
            disabled={!isInComparison && comparisonFull}
            title={
              !isInComparison && comparisonFull
                ? 'Maximum of 3 profiles selected for comparison'
                : isInComparison
                ? 'Remove from side-by-side comparison'
                : 'Add to side-by-side comparison (2–3 profiles)'
            }
            className={`min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[var(--edx-radius-md)] border transition-colors ${
              isInComparison
                ? 'bg-[var(--edx-accent-surface)] text-[var(--edx-accent)] border-[var(--edx-accent)]/50 cursor-pointer'
                : comparisonFull
                ? 'bg-[var(--edx-surface-subtle)] text-[var(--edx-ink-muted)] border-[var(--edx-border)] cursor-not-allowed opacity-60'
                : 'bg-[var(--edx-surface)] text-[var(--edx-ink)] border-[var(--edx-border)] hover:bg-[var(--edx-surface-subtle)] cursor-pointer'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>{isInComparison ? 'In comparison' : 'Compare'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-data text-[var(--edx-ink-muted)]">
          {detailLoading && (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Verifying links…
            </span>
          )}
          {traceabilityReport && !detailLoading && (
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                traceabilityReport.allResolved ? 'text-[var(--edx-accent)]' : 'text-[#b91c1c]'
              }`}
            >
              {traceabilityReport.allResolved ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              <span>
                {traceabilityReport.resolvedCount}/{traceabilityReport.totalReferences} refs verified
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="p-5 space-y-6 overflow-y-auto flex-1 text-xs">
        {detailError && (
          <div
            role="alert"
            className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] text-[#92400e] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{detailError} Showing cached session snapshot where available.</span>
          </div>
        )}

        {/* Traceability Error Alert if ANY reference failed to resolve */}
        {traceabilityReport && !traceabilityReport.allResolved && (
          <div
            role="alert"
            className="p-3.5 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] text-[#991b1b] space-y-1.5"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Source Traceability Warning: {traceabilityReport.unresolvedCount} of{' '}
                {traceabilityReport.totalReferences} evidence references failed to resolve
              </span>
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {traceabilityReport.items
                .filter((i) => !i.resolved)
                .map((i) => (
                  <li key={i.referenceId}>{i.resolutionError}</li>
                ))}
            </ul>
          </div>
        )}

        {/* SECTION A: Professional Identity */}
        <section id="dossier-identity-section" aria-labelledby="dossier-identity-heading" className="space-y-3">
          <h3
            id="dossier-identity-heading"
            className="font-display text-xs font-bold text-[var(--edx-ink)] border-b border-[var(--edx-border)] pb-1.5"
          >
            1. Professional Identity &amp; Source Record
          </h3>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
            <div
              className={
                highlightedTarget?.type === 'field' && highlightedTarget.id === 'currentRole'
                  ? 'p-2 -m-2 rounded bg-[var(--edx-accent-surface)]/70'
                  : ''
              }
            >
              <dt className="text-[11px] text-[var(--edx-ink-muted)]">Source role (unmodified)</dt>
              <dd className="font-medium text-[var(--edx-ink)] mt-0.5">
                {profile.currentRole ?? (
                  <span className="italic text-[var(--edx-ink-muted)]">Not provided in source</span>
                )}
              </dd>
            </div>
            <div
              className={
                highlightedTarget?.type === 'field' && highlightedTarget.id === 'organisation'
                  ? 'p-2 -m-2 rounded bg-[var(--edx-accent-surface)]/70'
                  : ''
              }
            >
              <dt className="text-[11px] text-[var(--edx-ink-muted)]">Organisation</dt>
              <dd className="font-medium text-[var(--edx-ink)] mt-0.5">
                {profile.organisation ?? (
                  <span className="italic text-[var(--edx-ink-muted)]">Not provided in source</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--edx-ink-muted)]">Location</dt>
              <dd className="text-[var(--edx-ink)] mt-0.5 inline-flex items-center gap-1">
                {profile.location ? (
                  <>
                    <MapPin className="w-3 h-3 text-[var(--edx-ink-muted)] shrink-0" />
                    <span>{profile.location}</span>
                  </>
                ) : (
                  <span className="italic text-[var(--edx-ink-muted)]">Not provided in source</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--edx-ink-muted)]">LinkedIn / Profile URL</dt>
              <dd className="mt-0.5 break-all">
                {profile.canonicalProfileUrl ? (
                  isLiveUrl && !profile.provenance.isSynthetic ? (
                    <a
                      href={profile.canonicalProfileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--edx-accent)] hover:underline font-medium"
                    >
                      <span className="truncate max-w-[210px]">{profile.canonicalProfileUrl}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="font-data text-[11px] text-[var(--edx-ink-secondary)]">
                      {profile.canonicalProfileUrl}{' '}
                      <span className="text-[#92400e] font-sans">
                        (non-live synthetic reference)
                      </span>
                    </span>
                  )
                ) : (
                  <span className="italic text-[var(--edx-ink-muted)]">URL unavailable in source</span>
                )}
              </dd>
            </div>
          </dl>

          {profile.headlineOrSummary && (
            <div
              className={`p-3 rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] ${
                highlightedTarget?.type === 'field' && highlightedTarget.id === 'headlineOrSummary'
                  ? 'bg-[var(--edx-accent-surface)]/75 border-[var(--edx-accent)]'
                  : 'bg-[var(--edx-canvas)]'
              }`}
            >
              <p className="text-[11px] text-[var(--edx-ink-muted)] mb-0.5">
                Source headline / summary
              </p>
              <p className="text-[var(--edx-ink)] leading-relaxed">{profile.headlineOrSummary}</p>
            </div>
          )}

          {profile.professionalEvidence && (
            <div
              className={`p-3 rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] ${
                highlightedTarget?.type === 'field' && highlightedTarget.id === 'professionalEvidence'
                  ? 'bg-[var(--edx-accent-surface)]/75 border-[var(--edx-accent)]'
                  : 'bg-[var(--edx-canvas)]'
              }`}
            >
              <p className="text-[11px] text-[var(--edx-ink-muted)] mb-0.5">
                Source professional context note
              </p>
              <p className="text-[var(--edx-ink)] leading-relaxed">
                {profile.professionalEvidence}
              </p>
            </div>
          )}

          <p className="text-[11px] text-[var(--edx-ink-muted)]">
            Provenance: <strong className="text-[var(--edx-ink-secondary)]">{profile.provenance.providerLabel}</strong>{' '}
            · {profile.distinctPostCount} post{profile.distinctPostCount === 1 ? '' : 's'} ·{' '}
            {profile.commentCount} comment{profile.commentCount === 1 ? '' : 's'}
            {profile.dataCompleteness.missingFields.length > 0
              ? ` · Missing: ${profile.dataCompleteness.missingFields.join(', ')}`
              : ' · Core fields populated'}
          </p>
        </section>

        {/* SECTION B & C: AI Classification & Ranking Explanation */}
        {analysis ? (
          <>
            <section aria-labelledby="dossier-classification-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--edx-border)] pb-1.5">
                <h3
                  id="dossier-classification-heading"
                  className="font-display text-xs font-bold text-[var(--edx-ink)]"
                >
                  2. Semantic Classification &amp; Explanation
                </h3>
                <span className={`font-data text-[11px] font-semibold ${bandToneClass(analysis.relevanceBand)}`}>
                  {formatBandLabel(analysis.relevanceBand)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <div>
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">
                    Semantic Relevance Score
                  </p>
                  <p className="font-data text-2xl font-bold text-[var(--edx-ink)] tabular-nums mt-0.5">
                    {analysis.relevanceScore !== null ? (
                      <>
                        {analysis.relevanceScore}
                        <span className="text-xs font-normal text-[var(--edx-ink-muted)]">
                          {' '}
                          / 100
                        </span>
                      </>
                    ) : (
                      <span className="text-base text-[#b45309]">Unranked</span>
                    )}
                  </p>
                  {analysis.unroundedRelevanceScore !== null && (
                    <p className="font-data text-[11px] text-[var(--edx-ink-muted)] tabular-nums">
                      Exact sum: {analysis.unroundedRelevanceScore.toFixed(2)}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">
                    Evidence Confidence Index
                  </p>
                  <p
                    className={`font-data text-2xl font-bold tabular-nums mt-0.5 ${confidenceToneClass(
                      analysis.evidenceConfidence.band
                    )}`}
                  >
                    {analysis.evidenceConfidence.index}
                    <span className="text-xs font-normal text-[var(--edx-ink-muted)]"> / 100</span>
                  </p>
                  <p className="text-[11px] text-[var(--edx-ink-muted)] capitalize">
                    {analysis.evidenceConfidence.band} confidence · Heuristic index
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] text-[var(--edx-ink-muted)]">
                    AI-inferred primary category
                  </span>
                  <span className="font-semibold text-[var(--edx-ink)]">
                    {analysis.primaryCategoryLabel}
                  </span>
                </div>

                {analysis.secondaryCategories.length > 0 && (
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[11px] text-[var(--edx-ink-muted)]">
                      Secondary semantic categories
                    </span>
                    <span className="text-[var(--edx-ink-secondary)] text-right">
                      {analysis.secondaryCategories
                        .map((s) => `${s.categoryLabel} (${s.similarity.toFixed(2)})`)
                        .join(' · ')}
                    </span>
                  </div>
                )}

                {analysis.competingNegativeCategory && (
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[11px] text-[var(--edx-ink-muted)]">
                      Closest competing non-target
                    </span>
                    <span className="text-[var(--edx-ink-secondary)] font-data text-[11px]">
                      {analysis.competingNegativeCategory.categoryLabel} (sim{' '}
                      {analysis.competingNegativeCategory.similarity.toFixed(3)})
                    </span>
                  </div>
                )}

                {ecosystemIndicators.length > 0 && (
                  <div className="pt-1">
                    <p className="text-[11px] text-[var(--edx-ink-muted)]">
                      Observed school-ecosystem signals
                    </p>
                    <p className="text-[var(--edx-ink-secondary)] mt-0.5">
                      {ecosystemIndicators.join(' · ')}
                    </p>
                  </div>
                )}

                {analysis.classificationAmbiguous && (
                  <p className="p-2.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-sm)] text-[#92400e] flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Classification margin between positive and competing non-target prototypes is
                      narrow; manual review is recommended.
                    </span>
                  </p>
                )}
              </div>

              <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--edx-ink)]">
                  Source-grounded ranking explanation
                </p>
                <p className="text-[var(--edx-ink-secondary)] leading-relaxed">
                  {analysis.explanation}
                </p>
              </div>
            </section>

            {/* SECTION D: Mathematically Accurate 5-Dimension Score Breakdown */}
            <section aria-labelledby="dossier-dimensions-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--edx-border)] pb-1.5">
                <h3
                  id="dossier-dimensions-heading"
                  className="font-display text-xs font-bold text-[var(--edx-ink)]"
                >
                  3. Five-Dimension Relevance Breakdown
                </h3>
                <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
                  Weights sum to 100%
                </span>
              </div>

              {analysis.status === 'insufficient_evidence' ? (
                <div className="p-3.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] text-[#92400e] space-y-1">
                  <p className="font-semibold">Evidence gate active — profile left unranked</p>
                  <p>
                    Insufficient professional context was present in the source record (role,
                    organisation, headline, and evidence notes are missing or too sparse). All 5
                    dimension contributions are held at 0 and no numeric rank is assigned.
                  </p>
                </div>
              ) : (
                <>
                  <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] text-[11px] text-[var(--edx-ink-muted)]">
                          <th className="py-2 px-3 font-semibold">Dimension</th>
                          <th className="py-2 px-2 font-semibold text-right">Wt</th>
                          <th className="py-2 px-2 font-semibold text-right">Norm</th>
                          <th className="py-2 px-3 font-semibold text-right">Points</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--edx-border)]">
                        {analysis.dimensions.map((dim) => {
                          const maxPoints = dim.weight * 100;
                          const pct =
                            maxPoints > 0 ? Math.min(100, (dim.contribution / maxPoints) * 100) : 0;
                          return (
                            <tr key={dim.key} className="align-top">
                              <td className="py-2.5 px-3">
                                <p className="font-medium text-[var(--edx-ink)]">{dim.label}</p>
                                <div className="w-full h-1.5 bg-[var(--edx-surface-subtle)] rounded-[3px] mt-1.5 overflow-hidden">
                                  <div
                                    className="h-full bg-[var(--edx-accent)] rounded-[3px]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                {dim.status === 'unknown' && (
                                  <p className="text-[11px] text-[#b45309] mt-1">
                                    Unknown (no usable source text; contributes 0 without redistributing weight)
                                  </p>
                                )}
                                {dim.key === 'target_role_alignment' && scoreMath?.isNonTargetAdjusted && (
                                  <p className="text-[11px] text-[var(--edx-ink-muted)] mt-1">
                                    0.5× adjustment applied because primary category is non-target
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-data tabular-nums text-[var(--edx-ink-muted)]">
                                {Math.round(dim.weight * 100)}%
                              </td>
                              <td className="py-2.5 px-2 text-right font-data tabular-nums text-[var(--edx-ink-secondary)]">
                                {dim.status === 'unknown' || dim.normalizedValue === null
                                  ? '—'
                                  : dim.normalizedValue.toFixed(3)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-data tabular-nums font-semibold text-[var(--edx-ink)]">
                                {dim.contribution.toFixed(2)}
                                <span className="text-[10px] font-normal text-[var(--edx-ink-muted)]">
                                  /{maxPoints}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[var(--edx-canvas)] border-t border-[var(--edx-border)]">
                          <td colSpan={3} className="py-2.5 px-3 font-semibold text-[var(--edx-ink)]">
                            Exact weighted sum → Rounded relevance score
                          </td>
                          <td className="py-2.5 px-3 text-right font-data tabular-nums font-bold text-[var(--edx-ink)] whitespace-nowrap">
                            {scoreMath?.sumContribution.toFixed(2)} →{' '}
                            <span className="text-[var(--edx-accent)]">
                              {analysis.relevanceScore ?? '—'}
                            </span>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Reconciliation & Range Disclosure */}
                  <div className="text-[11px] text-[var(--edx-ink-secondary)] space-y-1">
                    <p>
                      Formula: each dimension contributes{' '}
                      <code className="font-data">weight × 100 × normalizedValue</code>. The stored
                      relevance score is <code className="font-data">Math.round(sum)</code>
                      {scoreMath?.roundingDelta !== null &&
                      scoreMath?.roundingDelta !== 0 &&
                      scoreMath ? (
                        <>
                          {' '}
                          (exact sum{' '}
                          <span className="font-data tabular-nums">
                            {scoreMath.unrounded?.toFixed(2)}
                          </span>{' '}
                          rounds by{' '}
                          <span className="font-data tabular-nums">
                            {scoreMath.roundingDelta > 0 ? '+' : ''}
                            {scoreMath.roundingDelta.toFixed(2)}
                          </span>{' '}
                          to <span className="font-data font-semibold">{scoreMath.rounded}</span>).
                        </>
                      ) : (
                        '.'
                      )}
                    </p>
                    {analysis.supportedScoreRange && scoreMath?.hasUnknownDimensions && (
                      <p className="text-[#92400e]">
                        Unknown dimension bounds: if missing dimensions scored full value, score
                        range would span{' '}
                        <span className="font-data tabular-nums font-semibold">
                          {analysis.supportedScoreRange.min.toFixed(1)}–
                          {analysis.supportedScoreRange.max.toFixed(1)}
                        </span>
                        .
                      </p>
                    )}
                  </div>

                  {/* Expandable Raw Cosine Similarity Technical Details */}
                  <details className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
                    <summary className="px-3.5 py-2.5 font-medium text-[var(--edx-ink)] cursor-pointer flex items-center justify-between list-none">
                      <span>Technical similarity details (raw cosine &amp; contrastive margins)</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--edx-ink-muted)]" />
                    </summary>
                    <div className="px-3.5 pb-3 pt-1 border-t border-[var(--edx-border)] space-y-2 text-[11px]">
                      <p className="text-[var(--edx-ink-muted)]">
                        Normalized scores transform raw positive vs. negative prototype cosine
                        similarities via contrastive calibration (not raw cosine alone).
                      </p>
                      <div className="space-y-1.5">
                        {analysis.dimensions.map((dim) => (
                          <div
                            key={dim.key}
                            className="p-2 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--edx-ink)]">{dim.label}</span>
                              <span className="font-data tabular-nums text-[var(--edx-ink-secondary)]">
                                pos:{' '}
                                {dim.rawPositiveSimilarity !== null
                                  ? dim.rawPositiveSimilarity.toFixed(3)
                                  : '—'}{' '}
                                · neg:{' '}
                                {dim.rawNegativeSimilarity !== null
                                  ? dim.rawNegativeSimilarity.toFixed(3)
                                  : '—'}{' '}
                                · margin:{' '}
                                {dim.contrastiveMargin !== null
                                  ? `${dim.contrastiveMargin >= 0 ? '+' : ''}${dim.contrastiveMargin.toFixed(3)}`
                                  : '—'}
                              </span>
                            </div>
                            <p className="text-[var(--edx-ink-muted)]">{dim.note}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                </>
              )}
            </section>

            {/* SECTION E: Separate Evidence Confidence Inspector */}
            <section aria-labelledby="dossier-confidence-heading" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--edx-border)] pb-1.5">
                <h3
                  id="dossier-confidence-heading"
                  className="font-display text-xs font-bold text-[var(--edx-ink)]"
                >
                  4. Evidence Confidence Inspector (Separate from Relevance)
                </h3>
                <span
                  className={`font-data text-[11px] font-semibold ${confidenceToneClass(
                    analysis.evidenceConfidence.band
                  )}`}
                >
                  {analysis.evidenceConfidence.index}/100 ({analysis.evidenceConfidence.band})
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <p className="text-[10px] text-[var(--edx-ink-muted)]">Profile fields</p>
                  <p className="font-data text-sm font-bold text-[var(--edx-ink)] tabular-nums">
                    {analysis.evidenceConfidence.availableFieldCount}/
                    {analysis.evidenceConfidence.totalExpectedFields}
                  </p>
                </div>
                <div className="p-2 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <p className="text-[10px] text-[var(--edx-ink-muted)]">Assessed dims</p>
                  <p className="font-data text-sm font-bold text-[var(--edx-ink)] tabular-nums">
                    {analysis.evidenceConfidence.assessedDimensionCount}/5
                  </p>
                </div>
                <div className="p-2 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <p className="text-[10px] text-[var(--edx-ink-muted)]">Field conflicts</p>
                  <p className="font-data text-sm font-bold text-[var(--edx-ink)] tabular-nums">
                    {profile.fieldConflicts.length}
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-[var(--edx-ink-secondary)] leading-relaxed flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[var(--edx-accent)] shrink-0 mt-0.5" />
                <span>{analysis.evidenceConfidence.methodologyNote}</span>
              </p>

              {analysis.evidenceConfidence.missingEvidence.length > 0 && (
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <p className="text-[11px] font-semibold text-[var(--edx-ink)] mb-1">
                    Missing evidence factors
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--edx-ink-secondary)]">
                    {analysis.evidenceConfidence.missingEvidence.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {analysis.evidenceConfidence.manualReviewRecommended && (
                <div className="p-2.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-sm)] text-[#92400e]">
                  <p className="text-[11px] font-semibold mb-1">Manual review recommended</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {analysis.evidenceConfidence.manualReviewReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </>
        ) : (
          <section className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink-secondary)]">
            Semantic AI analysis has not been executed for this discovery run yet. Run analysis from
            Discovery or People Explorer to generate 5-dimension scores and explanations.
          </section>
        )}

        {/* SECTION F: Session-Scoped Manual Review & Notes */}
        <section aria-labelledby="dossier-review-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--edx-border)] pb-1.5">
            <h3
              id="dossier-review-heading"
              className="font-display text-xs font-bold text-[var(--edx-ink)]"
            >
              5. Session Review Decision &amp; Notes
            </h3>
            <span className="text-[11px] text-[var(--edx-ink-muted)]">
              Does not alter AI score
            </span>
          </div>

          <div className="space-y-2.5 p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
            <div>
              <label
                htmlFor={`review-status-${profile.id}`}
                className="block text-[11px] font-medium text-[var(--edx-ink-secondary)] mb-1"
              >
                Analyst review status
              </label>
              <select
                id={`review-status-${profile.id}`}
                value={reviewStatusDraft}
                onChange={(e) => {
                  setReviewStatusDraft(e.target.value as ReviewDecisionStatus);
                  setReviewFeedback(null);
                }}
                className="w-full min-h-9 px-2.5 py-1.5 text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                {(Object.keys(REVIEW_STATUS_META) as ReviewDecisionStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {REVIEW_STATUS_META[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`review-note-${profile.id}`}
                  className="text-[11px] font-medium text-[var(--edx-ink-secondary)]"
                >
                  Session review note (optional, plain text)
                </label>
                <span className="font-data text-[10px] text-[var(--edx-ink-muted)] tabular-nums">
                  {reviewNoteDraft.length}/{MAX_REVIEW_NOTE_LENGTH}
                </span>
              </div>
              <textarea
                id={`review-note-${profile.id}`}
                rows={2}
                maxLength={MAX_REVIEW_NOTE_LENGTH}
                value={reviewNoteDraft}
                onChange={(e) => {
                  setReviewNoteDraft(e.target.value);
                  setReviewFeedback(null);
                }}
                placeholder="Record a verification note or follow-up check for this session..."
                className="w-full px-2.5 py-2 text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)] resize-y"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={!reviewDirty || savingReview}
                onClick={() => void handleSaveReview()}
                className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[var(--edx-radius-sm)] bg-[var(--edx-accent)] text-[var(--edx-accent-ink)] hover:bg-[var(--edx-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {savingReview ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{savingReview ? 'Saving…' : 'Save Review Decision'}</span>
              </button>

              {reviewDecision?.updatedAt && (
                <span className="font-data text-[10px] text-[var(--edx-ink-muted)]">
                  Saved {new Date(reviewDecision.updatedAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            {reviewFeedback && (
              <p
                role="status"
                className={`text-[11px] flex items-center gap-1.5 ${
                  reviewFeedback.tone === 'ok' ? 'text-[var(--edx-accent)]' : 'text-[#b91c1c]'
                }`}
              >
                {reviewFeedback.tone === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{reviewFeedback.text}</span>
              </p>
            )}
          </div>
        </section>

        {/* SECTION G: Verifiable Source Traceability & Associated Posts/Comments */}
        <section aria-labelledby="dossier-traceability-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--edx-border)] pb-1.5">
            <h3
              id="dossier-traceability-heading"
              className="font-display text-xs font-bold text-[var(--edx-ink)]"
            >
              6. Source Traceability &amp; Supporting Evidence
            </h3>
            <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
              {analysis?.evidenceReferences.length ?? 0} citations
            </span>
          </div>

          {analysis && analysis.evidenceReferences.length > 0 && (
            <ul className="space-y-2">
              {analysis.evidenceReferences.map((ref) => {
                const check = traceabilityByRefId.get(ref.id);
                const isBroken = check ? !check.resolved : false;
                return (
                  <li
                    key={ref.id}
                    className={`p-2.5 rounded-[var(--edx-radius-sm)] border ${
                      isBroken
                        ? 'bg-[#fef2f2] border-[#fecaca]'
                        : 'bg-[var(--edx-canvas)] border-[var(--edx-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-data text-[10px] text-[var(--edx-ink-muted)]">
                        {ref.sourceRecordType} · {ref.sourceField} · {ref.sourceRecordId}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleJumpToEvidence(
                            ref.sourceRecordType,
                            ref.sourceRecordId,
                            ref.sourceField,
                            ref.postId
                          )
                        }
                        className="text-[11px] font-semibold text-[var(--edx-accent)] hover:underline cursor-pointer shrink-0"
                      >
                        Locate source
                      </button>
                    </div>
                    <p className="text-[var(--edx-ink)] leading-relaxed">“{ref.excerpt}”</p>
                    {isBroken && check?.resolutionError && (
                      <p className="text-[11px] text-[#b91c1c] mt-1">{check.resolutionError}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Associated Posts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-[var(--edx-ink)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                <span>Associated discovered posts ({associatedPosts.length})</span>
              </h4>
            </div>
            <ul className="space-y-2">
              {associatedPosts.map((post) => {
                const highlighted =
                  highlightedTarget?.type === 'post' && highlightedTarget.id === post.id;
                return (
                  <li
                    key={post.id}
                    id={`dossier-post-${post.id}`}
                    className={`p-3 rounded-[var(--edx-radius-sm)] border transition-colors ${
                      highlighted
                        ? 'bg-[var(--edx-accent-surface)]/75 border-[var(--edx-accent)]'
                        : 'bg-[var(--edx-canvas)] border-[var(--edx-border)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-[var(--edx-ink)]">
                        {post.authorName}
                        <span className="font-normal text-[var(--edx-ink-muted)]">
                          {' '}
                          · {post.publishedAt.slice(0, 10)}
                        </span>
                      </p>
                      <Link
                        to={`/app/posts?postId=${encodeURIComponent(post.id)}`}
                        className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--edx-accent)] hover:underline shrink-0"
                      >
                        <span>Inspect post</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </Link>
                    </div>
                    <p className="text-[var(--edx-ink-secondary)] mt-1 leading-relaxed">
                      {post.contentSnippet}
                    </p>
                    <p className="font-data text-[10px] text-[var(--edx-ink-muted)] mt-1">
                      {post.id} · Comment coverage: {post.commentCompleteness}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Associated Comments */}
          <div className="space-y-2">
            <h4 className="font-semibold text-[var(--edx-ink)] flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
              <span>Extracted comments ({associatedComments.length})</span>
            </h4>
            <p className="text-[11px] text-[var(--edx-ink-muted)]">
              Commenting on a topic post indicates engagement only — never verified institutional
              affiliation or decision-making authority.
            </p>
            <ul className="space-y-2">
              {associatedComments.map((comment) => {
                const highlighted =
                  highlightedTarget?.type === 'comment' && highlightedTarget.id === comment.id;
                const parentPost = postMap.get(comment.postId);
                return (
                  <li
                    key={comment.id}
                    id={`dossier-comment-${comment.id}`}
                    className={`p-3 rounded-[var(--edx-radius-sm)] border transition-colors ${
                      highlighted
                        ? 'bg-[var(--edx-accent-surface)]/80 border-[var(--edx-accent)]'
                        : 'bg-[var(--edx-canvas)] border-[var(--edx-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-data text-[var(--edx-ink-muted)] mb-1">
                      <span>
                        {comment.id} · on {parentPost ? parentPost.authorName : comment.postId}
                      </span>
                      <Link
                        to={`/app/posts?postId=${encodeURIComponent(comment.postId)}`}
                        className="font-sans text-[11px] font-semibold text-[var(--edx-accent)] hover:underline"
                      >
                        View post
                      </Link>
                    </div>
                    <p className="text-[var(--edx-ink)] leading-relaxed">“{comment.content}”</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* SECTION H: Expandable Identity Resolution & Model Technical Metadata */}
        <section className="space-y-2 pt-1">
          <details className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
            <summary className="px-3.5 py-2.5 font-medium text-[var(--edx-ink)] cursor-pointer flex items-center justify-between list-none">
              <span className="inline-flex items-center gap-1.5">
                <GitMerge className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                <span>Identity resolution transparency</span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--edx-ink-muted)]" />
            </summary>
            <div className="px-3.5 pb-3 pt-2 border-t border-[var(--edx-border)] space-y-1.5 text-[11px] text-[var(--edx-ink-secondary)]">
              <p>
                <strong className="text-[var(--edx-ink)]">Match basis:</strong>{' '}
                {profile.identityEvidence.matchBasis} ({profile.identityEvidence.mergedRecordCount}{' '}
                source record{profile.identityEvidence.mergedRecordCount === 1 ? '' : 's'})
              </p>
              <p>{profile.identityEvidence.note}</p>
              <p className="font-data text-[10px] text-[var(--edx-ink-muted)]">
                Source record IDs: {profile.sourceRecordIds.join(', ')}
                {profile.sourceProfileIds.length > 0
                  ? ` · Platform IDs: ${profile.sourceProfileIds.join(', ')}`
                  : ''}
              </p>
              {profile.fieldConflicts.length > 0 && (
                <div className="pt-1 text-[#92400e]">
                  <p className="font-semibold">Preserved field conflicts:</p>
                  <ul className="list-disc pl-4">
                    {profile.fieldConflicts.map((c, idx) => (
                      <li key={idx}>
                        {c.field}: {c.chosenValue} vs.{' '}
                        {c.conflictingValues.map((v) => v.value).join(', ')} ({c.note})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>

          {analysis && (
            <details className="border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-canvas)]">
              <summary className="px-3.5 py-2.5 font-medium text-[var(--edx-ink)] cursor-pointer flex items-center justify-between list-none">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                  <span>Model &amp; analysis provenance</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--edx-ink-muted)]" />
              </summary>
              <dl className="px-3.5 pb-3 pt-2 border-t border-[var(--edx-border)] grid grid-cols-1 gap-1.5 text-[11px]">
                <div>
                  <dt className="text-[var(--edx-ink-muted)]">Embedding model</dt>
                  <dd className="font-data text-[var(--edx-ink)]">{analysis.modelId}</dd>
                </div>
                <div>
                  <dt className="text-[var(--edx-ink-muted)]">Pinned revision</dt>
                  <dd className="font-data text-[var(--edx-ink)] break-all">
                    {analysis.modelRevision}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edx-ink-muted)]">Config &amp; taxonomy versions</dt>
                  <dd className="font-data text-[var(--edx-ink)]">
                    {analysis.rankingConfigVersion} · {analysis.prototypeLibraryVersion}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edx-ink-muted)]">Analysed timestamp &amp; duration</dt>
                  <dd className="font-data text-[var(--edx-ink)]">
                    {new Date(analysis.analysedAt).toLocaleString()} ({analysis.processingDurationMs.toFixed(1)} ms)
                  </dd>
                </div>
              </dl>
            </details>
          )}
        </section>
      </div>
    </aside>
  );
}
