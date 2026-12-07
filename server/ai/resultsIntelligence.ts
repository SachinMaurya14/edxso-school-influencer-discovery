import {
  isPositiveCategory,
  type EvidenceReferenceResolution,
  type EvidenceTraceabilityReport,
  type PostAiSummary,
  type ProfileAiAnalysis,
  type RankingsFacetCounts,
  type RunAnalysisResult,
} from '../../shared/aiSchemas.ts';
import type {
  DiscoveryRunResult,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';
import type { ProfileReviewDecision, ReviewDecisionStatus } from '../../shared/schemas.ts';
import { compareProfileAnalysesForRanking } from './rankingService.ts';

export interface RankedProfileEntry {
  profile: ResolvedProfessionalProfile;
  analysis: ProfileAiAnalysis | null;
}

export type RankingsSortKey =
  | 'rank_asc'
  | 'score_desc'
  | 'score_asc'
  | 'confidence_desc'
  | 'confidence_asc'
  | 'name_asc'
  | 'name_desc'
  | 'org_asc'
  | 'org_desc'
  | 'posts_desc'
  | 'posts_asc'
  | 'comments_desc'
  | 'comments_asc';

export interface RankingsFilterQuery {
  q?: string;
  category?: string;
  includeSecondary?: boolean;
  band?: string;
  minScore?: number | null;
  maxScore?: number | null;
  confidence?: string;
  minConfidence?: number | null;
  maxConfidence?: number | null;
  postId?: string;
  hasProfileUrl?: 'all' | 'yes' | 'no';
  missingContext?: 'all' | 'missing' | 'complete';
  hasConflicts?: boolean;
  manualReviewOnly?: boolean;
  insufficientOnly?: boolean;
  shortlistedOnly?: boolean;
  rankedState?: 'all' | 'ranked' | 'unranked';
  reviewStatus?: 'all' | ReviewDecisionStatus;
  sort?: RankingsSortKey;
}

export function getEffectiveReviewStatus(
  profileId: string,
  reviewDecisions: Record<string, ProfileReviewDecision>
): ReviewDecisionStatus {
  return reviewDecisions[profileId]?.status ?? 'not_reviewed';
}

export function hasMissingContext(
  profile: ResolvedProfessionalProfile,
  analysis: ProfileAiAnalysis | null
): boolean {
  if (profile.dataCompleteness.missingFields.length > 0) {
    return true;
  }
  if (analysis && analysis.evidenceConfidence.missingEvidence.length > 0) {
    return true;
  }
  return false;
}

export function hasConflictingEvidence(
  profile: ResolvedProfessionalProfile,
  analysis: ProfileAiAnalysis | null
): boolean {
  if (profile.fieldConflicts.length > 0) {
    return true;
  }
  if (analysis && analysis.evidenceConfidence.hasFieldConflicts) {
    return true;
  }
  return false;
}

/**
 * Verifies every EvidenceReference in a profile analysis resolves cleanly to an
 * actual record in the stored discovery run. Never silently hides unresolved links.
 */
export function verifyEvidenceTraceability(
  run: DiscoveryRunResult,
  profile: ResolvedProfessionalProfile,
  analysis: ProfileAiAnalysis | null
): EvidenceTraceabilityReport {
  if (!analysis || analysis.evidenceReferences.length === 0) {
    return {
      totalReferences: 0,
      resolvedCount: 0,
      unresolvedCount: 0,
      allResolved: true,
      items: [],
    };
  }

  const postIds = new Set(run.posts.map((p) => p.id));
  const commentById = new Map(run.comments.map((c) => [c.id, c]));
  const validProfileRecordIds = new Set<string>([
    profile.id,
    ...profile.sourceRecordIds,
    ...profile.sourceProfileIds,
  ]);

  const items: EvidenceReferenceResolution[] = analysis.evidenceReferences.map((ref) => {
    if (ref.sourceRecordType === 'comment') {
      const comment = commentById.get(ref.sourceRecordId);
      const postId = ref.postId ?? comment?.postId ?? null;
      const postExists = postId ? postIds.has(postId) : false;
      const ok = Boolean(comment) && (!postId || postExists);
      return {
        referenceId: ref.id,
        sourceRecordType: ref.sourceRecordType,
        sourceRecordId: ref.sourceRecordId,
        resolved: ok,
        targetPostId: postExists ? postId : null,
        targetCommentId: comment ? comment.id : null,
        resolutionError: ok
          ? null
          : !comment
          ? `Referenced comment record "${ref.sourceRecordId}" was not found in discovery run "${run.runId}".`
          : `Referenced post "${postId}" for comment "${ref.sourceRecordId}" was not found in discovery run "${run.runId}".`,
      };
    }

    // sourceRecordType === 'profile'
    const ok = validProfileRecordIds.has(ref.sourceRecordId);
    return {
      referenceId: ref.id,
      sourceRecordType: ref.sourceRecordType,
      sourceRecordId: ref.sourceRecordId,
      resolved: ok,
      targetPostId: null,
      targetCommentId: null,
      resolutionError: ok
        ? null
        : `Referenced source profile record "${ref.sourceRecordId}" is not linked to resolved profile "${profile.id}".`,
    };
  });

  const resolvedCount = items.filter((item) => item.resolved).length;
  const unresolvedCount = items.length - resolvedCount;

  return {
    totalReferences: items.length,
    resolvedCount,
    unresolvedCount,
    allResolved: unresolvedCount === 0,
    items,
  };
}

/**
 * Computes per-post AI analysis counts for associated resolved profiles.
 * Never fabricates a post-level AI score.
 */
export function computePostAiSummaries(
  run: DiscoveryRunResult,
  analysis: RunAnalysisResult | null
): Record<string, PostAiSummary> {
  const analysisByProfileId = new Map<string, ProfileAiAnalysis>(
    (analysis?.profileAnalyses ?? []).map((a) => [a.resolvedProfileId, a])
  );

  const result: Record<string, PostAiSummary> = {};

  for (const post of run.posts) {
    const associatedProfiles = run.profiles.filter((p) => p.associatedPostIds.includes(post.id));
    let rankedCount = 0;
    let highRelevanceCount = 0;
    let moderateRelevanceCount = 0;
    let lowRelevanceCount = 0;
    let unrankedCount = 0;
    let manualReviewCount = 0;

    for (const profile of associatedProfiles) {
      const a = analysisByProfileId.get(profile.id);
      if (!a || a.relevanceScore === null) {
        unrankedCount += 1;
      } else {
        rankedCount += 1;
        if (a.relevanceBand === 'high') highRelevanceCount += 1;
        else if (a.relevanceBand === 'moderate') moderateRelevanceCount += 1;
        else if (a.relevanceBand === 'low') lowRelevanceCount += 1;
      }
      if (a?.manualReviewRecommended) {
        manualReviewCount += 1;
      }
    }

    result[post.id] = {
      postId: post.id,
      associatedProfileCount: associatedProfiles.length,
      rankedCount,
      highRelevanceCount,
      moderateRelevanceCount,
      lowRelevanceCount,
      unrankedCount,
      manualReviewCount,
    };
  }

  return result;
}

/**
 * Computes actual facet counts over the COMPLETE unfiltered population for the run.
 */
export function computeRankingsFacets(
  entries: RankedProfileEntry[],
  shortlistedIds: ReadonlySet<string>,
  reviewDecisions: Record<string, ProfileReviewDecision>
): RankingsFacetCounts {
  const byPrimaryCategory: Record<string, number> = {};
  const bySecondaryCategory: Record<string, number> = {};
  const byRelevanceBand = {
    high: 0,
    moderate: 0,
    low: 0,
    insufficient_evidence: 0,
    analysis_failed: 0,
  };
  const byConfidenceBand = {
    high: 0,
    moderate: 0,
    limited: 0,
  };
  const byReviewStatus = {
    not_reviewed: 0,
    relevant_for_review: 0,
    needs_evidence: 0,
    not_shortlisted: 0,
  };

  let rankedCount = 0;
  let unrankedCount = 0;
  let positiveCategoryCount = 0;
  let negativeOrUncertainCount = 0;
  let withProfileUrlCount = 0;
  let withoutProfileUrlCount = 0;
  let missingContextCount = 0;
  let completeContextCount = 0;
  let hasConflictsCount = 0;
  let manualReviewCount = 0;
  let shortlistedCount = 0;

  for (const { profile, analysis } of entries) {
    if (profile.canonicalProfileUrl) withProfileUrlCount += 1;
    else withoutProfileUrlCount += 1;

    if (hasMissingContext(profile, analysis)) missingContextCount += 1;
    else completeContextCount += 1;

    if (hasConflictingEvidence(profile, analysis)) hasConflictsCount += 1;
    if (shortlistedIds.has(profile.id)) shortlistedCount += 1;

    const revStatus = getEffectiveReviewStatus(profile.id, reviewDecisions);
    byReviewStatus[revStatus] += 1;

    if (analysis) {
      if (analysis.rank !== null && analysis.relevanceScore !== null) rankedCount += 1;
      else unrankedCount += 1;

      if (isPositiveCategory(analysis.primaryCategory)) positiveCategoryCount += 1;
      else negativeOrUncertainCount += 1;

      byPrimaryCategory[analysis.primaryCategory] =
        (byPrimaryCategory[analysis.primaryCategory] ?? 0) + 1;

      for (const sec of analysis.secondaryCategories) {
        bySecondaryCategory[sec.categoryId] =
          (bySecondaryCategory[sec.categoryId] ?? 0) + 1;
      }

      byRelevanceBand[analysis.relevanceBand] += 1;
      byConfidenceBand[analysis.evidenceConfidence.band] += 1;

      if (analysis.manualReviewRecommended) manualReviewCount += 1;
    } else {
      unrankedCount += 1;
    }
  }

  return {
    totalProfiles: entries.length,
    rankedCount,
    unrankedCount,
    positiveCategoryCount,
    negativeOrUncertainCount,
    byPrimaryCategory,
    bySecondaryCategory,
    byRelevanceBand,
    byConfidenceBand,
    withProfileUrlCount,
    withoutProfileUrlCount,
    missingContextCount,
    completeContextCount,
    hasConflictsCount,
    manualReviewCount,
    shortlistedCount,
    byReviewStatus,
  };
}

/**
 * Filters and sorts the COMPLETE result population BEFORE pagination.
 * Never mutates stored `analysis.rank`.
 */
export function filterAndSortRankedItems(
  entries: RankedProfileEntry[],
  query: RankingsFilterQuery,
  shortlistedIds: ReadonlySet<string>,
  reviewDecisions: Record<string, ProfileReviewDecision>
): RankedProfileEntry[] {
  const q = (query.q ?? '').trim().toLowerCase();
  const category = (query.category ?? 'all').trim();
  const includeSecondary = Boolean(query.includeSecondary);
  const band = (query.band ?? 'all').trim();
  const minScore =
    typeof query.minScore === 'number' && Number.isFinite(query.minScore)
      ? query.minScore
      : null;
  const maxScore =
    typeof query.maxScore === 'number' && Number.isFinite(query.maxScore)
      ? query.maxScore
      : null;
  const confidence = (query.confidence ?? 'all').trim();
  const minConfidence =
    typeof query.minConfidence === 'number' && Number.isFinite(query.minConfidence)
      ? query.minConfidence
      : null;
  const maxConfidence =
    typeof query.maxConfidence === 'number' && Number.isFinite(query.maxConfidence)
      ? query.maxConfidence
      : null;
  const postId = (query.postId ?? '').trim();
  const hasProfileUrl = query.hasProfileUrl ?? 'all';
  const missingContext = query.missingContext ?? 'all';
  const hasConflicts = Boolean(query.hasConflicts);
  const manualReviewOnly = Boolean(query.manualReviewOnly);
  const insufficientOnly = Boolean(query.insufficientOnly);
  const shortlistedOnly = Boolean(query.shortlistedOnly);
  const rankedState = query.rankedState ?? 'all';
  const reviewStatus = query.reviewStatus ?? 'all';
  const sort = query.sort ?? 'rank_asc';

  const filtered = entries.filter(({ profile, analysis }) => {
    if (postId && !profile.associatedPostIds.includes(postId)) {
      return false;
    }

    if (hasProfileUrl === 'yes' && !profile.canonicalProfileUrl) {
      return false;
    }
    if (hasProfileUrl === 'no' && profile.canonicalProfileUrl) {
      return false;
    }

    const isMissingCtx = hasMissingContext(profile, analysis);
    if (missingContext === 'missing' && !isMissingCtx) return false;
    if (missingContext === 'complete' && isMissingCtx) return false;

    if (hasConflicts && !hasConflictingEvidence(profile, analysis)) {
      return false;
    }

    if (shortlistedOnly && !shortlistedIds.has(profile.id)) {
      return false;
    }

    if (reviewStatus !== 'all') {
      const actualStatus = getEffectiveReviewStatus(profile.id, reviewDecisions);
      if (actualStatus !== reviewStatus) return false;
    }

    const isRanked = Boolean(analysis && analysis.rank !== null && analysis.relevanceScore !== null);
    if (rankedState === 'ranked' && !isRanked) return false;
    if (rankedState === 'unranked' && isRanked) return false;

    if (band !== 'all') {
      if (!analysis || analysis.relevanceBand !== band) return false;
    }

    if (minScore !== null || maxScore !== null) {
      if (!analysis || analysis.relevanceScore === null) return false;
      if (minScore !== null && analysis.relevanceScore < minScore) return false;
      if (maxScore !== null && analysis.relevanceScore > maxScore) return false;
    }

    if (confidence !== 'all') {
      if (!analysis || analysis.evidenceConfidence.band !== confidence) return false;
    }

    if (minConfidence !== null || maxConfidence !== null) {
      if (!analysis) return false;
      const idx = analysis.evidenceConfidence.index;
      if (minConfidence !== null && idx < minConfidence) return false;
      if (maxConfidence !== null && idx > maxConfidence) return false;
    }

    if (category !== 'all') {
      if (!analysis) return false;
      if (category === 'positive') {
        const primaryPos = isPositiveCategory(analysis.primaryCategory);
        const secondaryPos =
          includeSecondary &&
          analysis.secondaryCategories.some((sec) => isPositiveCategory(sec.categoryId));
        if (!primaryPos && !secondaryPos) return false;
      } else if (category === 'negative_or_uncertain') {
        if (isPositiveCategory(analysis.primaryCategory)) return false;
      } else {
        const matchesPrimary = analysis.primaryCategory === category;
        const matchesSecondary =
          includeSecondary &&
          analysis.secondaryCategories.some((sec) => sec.categoryId === category);
        if (!matchesPrimary && !matchesSecondary) return false;
      }
    }

    if (manualReviewOnly) {
      if (!analysis || !analysis.manualReviewRecommended) return false;
    }

    if (insufficientOnly) {
      if (!analysis || analysis.relevanceBand !== 'insufficient_evidence') return false;
    }

    if (q) {
      const reviewNote = reviewDecisions[profile.id]?.note ?? '';
      const haystack = [
        profile.name,
        profile.currentRole ?? '',
        profile.organisation ?? '',
        profile.location ?? '',
        profile.headlineOrSummary ?? '',
        analysis?.primaryCategoryLabel ?? '',
        ...(analysis?.secondaryCategories.map((s) => s.categoryLabel) ?? []),
        analysis?.explanation ?? '',
        reviewNote,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const baseTieBreak = () =>
      a.profile.name.localeCompare(b.profile.name) ||
      a.profile.extractionOrder - b.profile.extractionOrder;

    switch (sort) {
      case 'score_desc': {
        const sa = a.analysis?.unroundedRelevanceScore ?? null;
        const sb = b.analysis?.unroundedRelevanceScore ?? null;
        if (sa !== null && sb === null) return -1;
        if (sa === null && sb !== null) return 1;
        if (sa !== null && sb !== null && sb !== sa) return sb - sa;
        return baseTieBreak();
      }
      case 'score_asc': {
        // Keep unranked/null profiles after ranked profiles for clear score interpretation
        const sa = a.analysis?.unroundedRelevanceScore ?? null;
        const sb = b.analysis?.unroundedRelevanceScore ?? null;
        if (sa !== null && sb === null) return -1;
        if (sa === null && sb !== null) return 1;
        if (sa !== null && sb !== null && sa !== sb) return sa - sb;
        return baseTieBreak();
      }
      case 'confidence_desc': {
        const ca = a.analysis?.evidenceConfidence.index ?? -1;
        const cb = b.analysis?.evidenceConfidence.index ?? -1;
        if (cb !== ca) return cb - ca;
        const sa = a.analysis?.unroundedRelevanceScore ?? -1;
        const sb = b.analysis?.unroundedRelevanceScore ?? -1;
        if (sb !== sa) return sb - sa;
        return baseTieBreak();
      }
      case 'confidence_asc': {
        const ca = a.analysis?.evidenceConfidence.index ?? 101;
        const cb = b.analysis?.evidenceConfidence.index ?? 101;
        if (ca !== cb) return ca - cb;
        return baseTieBreak();
      }
      case 'name_asc':
        return a.profile.name.localeCompare(b.profile.name) || a.profile.extractionOrder - b.profile.extractionOrder;
      case 'name_desc':
        return b.profile.name.localeCompare(a.profile.name) || a.profile.extractionOrder - b.profile.extractionOrder;
      case 'org_asc': {
        const oa = a.profile.organisation ?? '';
        const ob = b.profile.organisation ?? '';
        if (oa && !ob) return -1;
        if (!oa && ob) return 1;
        const cmp = oa.localeCompare(ob);
        return cmp !== 0 ? cmp : baseTieBreak();
      }
      case 'org_desc': {
        const oa = a.profile.organisation ?? '';
        const ob = b.profile.organisation ?? '';
        if (oa && !ob) return -1;
        if (!oa && ob) return 1;
        const cmp = ob.localeCompare(oa);
        return cmp !== 0 ? cmp : baseTieBreak();
      }
      case 'posts_desc':
        return (
          b.profile.distinctPostCount - a.profile.distinctPostCount ||
          b.profile.commentCount - a.profile.commentCount ||
          baseTieBreak()
        );
      case 'posts_asc':
        return (
          a.profile.distinctPostCount - b.profile.distinctPostCount ||
          a.profile.commentCount - b.profile.commentCount ||
          baseTieBreak()
        );
      case 'comments_desc':
        return (
          b.profile.commentCount - a.profile.commentCount ||
          b.profile.distinctPostCount - a.profile.distinctPostCount ||
          baseTieBreak()
        );
      case 'comments_asc':
        return (
          a.profile.commentCount - b.profile.commentCount ||
          a.profile.distinctPostCount - b.profile.distinctPostCount ||
          baseTieBreak()
        );
      case 'rank_asc':
      default: {
        if (a.analysis && b.analysis) {
          return compareProfileAnalysesForRanking(a.analysis, b.analysis);
        }
        if (a.analysis && !b.analysis) return -1;
        if (!a.analysis && b.analysis) return 1;
        return a.profile.extractionOrder - b.profile.extractionOrder;
      }
    }
  });

  return sorted;
}
