import { performance } from 'node:perf_hooks';
import {
  CATEGORY_LABELS,
  RANKING_DIMENSION_WEIGHTS,
  isPositiveCategory,
  type DimensionKey,
  type ProfessionalCategoryId,
  type ProfileAiAnalysis,
  type RunAnalysisResult,
} from '../../shared/aiSchemas.ts';
import type { DiscoveryRunResult } from '../../shared/discoverySchemas.ts';
import type {
  AnalyticsResponse,
  AnalyticsScope,
  CategoryDistributionItem,
  DimensionAggregate,
  PostCoverageAnalyticsItem,
  ScatterProfilePoint,
  ScoreBin,
} from '../../shared/intelligenceSchemas.ts';
import type { ProfileReviewDecision } from '../../shared/schemas.ts';
import {
  computePostAiSummaries,
  filterAndSortRankedItems,
  hasConflictingEvidence,
  hasMissingContext,
  type RankedProfileEntry,
} from '../ai/resultsIntelligence.ts';
import { computeNetworkMetrics } from './networkService.ts';

export interface AnalyticsQueryFilters {
  scope?: AnalyticsScope;
  category?: string;
  band?: string;
  postId?: string;
}

const SCORE_BINS_TEMPLATE: Array<{ id: string; label: string; min: number; max: number }> = [
  { id: 'bin_0_19', label: '0–19', min: 0, max: 19 },
  { id: 'bin_20_39', label: '20–39', min: 20, max: 39 },
  { id: 'bin_40_59', label: '40–59', min: 40, max: 59 },
  { id: 'bin_60_79', label: '60–79', min: 60, max: 79 },
  { id: 'bin_80_100', label: '80–100', min: 80, max: 100 },
];

const DIMENSION_METADATA: Array<{ key: DimensionKey; label: string; weight: number }> = [
  {
    key: 'school_ecosystem_relevance',
    label: 'School Ecosystem Relevance',
    weight: RANKING_DIMENSION_WEIGHTS.school_ecosystem_relevance,
  },
  {
    key: 'decision_maker_access',
    label: 'Decision-Maker Access',
    weight: RANKING_DIMENSION_WEIGHTS.decision_maker_access,
  },
  {
    key: 'multi_school_involvement',
    label: 'Multi-School Involvement',
    weight: RANKING_DIMENSION_WEIGHTS.multi_school_involvement,
  },
  {
    key: 'target_role_alignment',
    label: 'Target Role Alignment',
    weight: RANKING_DIMENSION_WEIGHTS.target_role_alignment,
  },
  {
    key: 'topic_engagement_relevance',
    label: 'Topic Engagement Relevance',
    weight: RANKING_DIMENSION_WEIGHTS.topic_engagement_relevance,
  },
];

function computeMean(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return Number((total / values.length).toFixed(2));
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Number(raw.toFixed(2));
}

/**
 * Computes genuine discovery & semantic-ranking analytics from stored run records.
 * Never hardcodes counts, never invents synthetic values, never triggers model inference.
 */
export function buildAnalyticsResponse(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  filters?: AnalyticsQueryFilters;
}): AnalyticsResponse {
  const startMs = performance.now();
  const { run, analysis, shortlistedIds, reviewDecisions, filters = {} } = params;

  const scope: AnalyticsScope = filters.scope ?? 'all';
  const category = (filters.category ?? 'all').trim();
  const band = (filters.band ?? 'all').trim();
  const postId = (filters.postId ?? '').trim();

  const analysisByProfileId = new Map<string, ProfileAiAnalysis>(
    (analysis?.profileAnalyses ?? []).map((item) => [item.resolvedProfileId, item])
  );

  const allEntries: RankedProfileEntry[] = run.profiles.map((profile) => ({
    profile,
    analysis: analysisByProfileId.get(profile.id) ?? null,
  }));

  // 1. Run-level summary metrics (strictly derived from complete current run)
  const networkMetrics = computeNetworkMetrics(run);

  let runRankedCount = 0;
  let runUnrankedCount = 0;
  let runHighCount = 0;
  let runModerateCount = 0;
  let runLowCount = 0;
  let runManualReviewCount = 0;

  for (const { analysis: a } of allEntries) {
    if (a && a.relevanceScore !== null && a.rank !== null) {
      runRankedCount += 1;
      if (a.relevanceBand === 'high') runHighCount += 1;
      else if (a.relevanceBand === 'moderate') runModerateCount += 1;
      else if (a.relevanceBand === 'low') runLowCount += 1;
    } else {
      runUnrankedCount += 1;
    }
    if (a?.manualReviewRecommended) {
      runManualReviewCount += 1;
    }
  }

  const reviewedCount = run.profiles.filter((p) => {
    const rev = reviewDecisions[p.id];
    return rev && rev.status !== 'not_reviewed';
  }).length;

  // 2. Apply analytics filters using shared full-population logic
  const isFiltered =
    scope !== 'all' || category !== 'all' || band !== 'all' || postId.length > 0;

  const filteredEntries = filterAndSortRankedItems(
    allEntries,
    {
      rankedState: scope === 'ranked' ? 'ranked' : 'all',
      shortlistedOnly: scope === 'shortlisted',
      category: category !== 'all' ? category : undefined,
      band: band !== 'all' ? band : undefined,
      postId: postId || undefined,
      sort: 'rank_asc',
    },
    shortlistedIds,
    reviewDecisions
  );

  // 3. Relevance Score Distribution (mutually exclusive bins; null scores strictly separated)
  const bins: ScoreBin[] = SCORE_BINS_TEMPLATE.map((t) => ({ ...t, count: 0 }));
  const bandCounts = {
    high: 0,
    moderate: 0,
    low: 0,
    insufficient_evidence: 0,
    analysis_failed: 0,
    unanalysed: 0,
  };
  const numericScores: number[] = [];
  let filteredUnrankedCount = 0;

  for (const { analysis: a } of filteredEntries) {
    if (!a) {
      bandCounts.unanalysed += 1;
      filteredUnrankedCount += 1;
      continue;
    }

    bandCounts[a.relevanceBand] += 1;

    if (a.relevanceScore === null || a.unroundedRelevanceScore === null) {
      filteredUnrankedCount += 1;
      continue;
    }

    numericScores.push(a.unroundedRelevanceScore);
    const integerScore = Math.max(0, Math.min(100, Math.round(a.relevanceScore)));
    const matchingBin = bins.find((b) => integerScore >= b.min && integerScore <= b.max);
    if (matchingBin) {
      matchingBin.count += 1;
    }
  }

  // 4. Primary & Secondary Professional Category Distribution
  const primaryCounts = new Map<ProfessionalCategoryId, number>();
  const secondaryCounts = new Map<ProfessionalCategoryId, number>();
  const anyMentionSets = new Map<ProfessionalCategoryId, Set<string>>();

  let analysedInScope = 0;
  let unanalysedInScope = 0;
  let positivePrimaryTotal = 0;
  let negativeOrUncertainPrimaryTotal = 0;
  let totalSecondaryAssignments = 0;

  for (const { profile, analysis: a } of filteredEntries) {
    if (!a) {
      unanalysedInScope += 1;
      continue;
    }
    analysedInScope += 1;
    primaryCounts.set(a.primaryCategory, (primaryCounts.get(a.primaryCategory) ?? 0) + 1);
    if (isPositiveCategory(a.primaryCategory)) positivePrimaryTotal += 1;
    else negativeOrUncertainPrimaryTotal += 1;

    if (!anyMentionSets.has(a.primaryCategory)) {
      anyMentionSets.set(a.primaryCategory, new Set());
    }
    anyMentionSets.get(a.primaryCategory)!.add(profile.id);

    for (const sec of a.secondaryCategories) {
      totalSecondaryAssignments += 1;
      secondaryCounts.set(sec.categoryId, (secondaryCounts.get(sec.categoryId) ?? 0) + 1);
      if (!anyMentionSets.has(sec.categoryId)) {
        anyMentionSets.set(sec.categoryId, new Set());
      }
      anyMentionSets.get(sec.categoryId)!.add(profile.id);
    }
  }

  const seenCategories = new Set<ProfessionalCategoryId>([
    ...primaryCounts.keys(),
    ...secondaryCounts.keys(),
  ]);
  const categoryItems: CategoryDistributionItem[] = Array.from(seenCategories)
    .map((categoryId) => ({
      categoryId,
      label: CATEGORY_LABELS[categoryId] ?? categoryId,
      isPositiveTarget: isPositiveCategory(categoryId),
      primaryCount: primaryCounts.get(categoryId) ?? 0,
      secondaryCount: secondaryCounts.get(categoryId) ?? 0,
      anyMentionCount: anyMentionSets.get(categoryId)?.size ?? 0,
    }))
    .sort((a, b) => {
      if (b.primaryCount !== a.primaryCount) return b.primaryCount - a.primaryCount;
      if (b.anyMentionCount !== a.anyMentionCount) return b.anyMentionCount - a.anyMentionCount;
      return a.label.localeCompare(b.label);
    });

  // 5. Evidence Confidence Analysis & Relevance-vs-Confidence Scatter Points
  const confidenceBands = { high: 0, moderate: 0, limited: 0 };
  let missingContextCount = 0;
  let conflictingFieldsCount = 0;
  let manualReviewRecommendedCount = 0;
  const scatterPoints: ScatterProfilePoint[] = [];
  let unrankedExcludedFromScatter = 0;

  for (const { profile, analysis: a } of filteredEntries) {
    if (hasMissingContext(profile, a)) missingContextCount += 1;
    if (hasConflictingEvidence(profile, a)) conflictingFieldsCount += 1;

    if (!a) {
      unrankedExcludedFromScatter += 1;
      continue;
    }

    confidenceBands[a.evidenceConfidence.band] += 1;
    if (a.manualReviewRecommended) manualReviewRecommendedCount += 1;

    if (a.relevanceScore !== null && a.unroundedRelevanceScore !== null) {
      scatterPoints.push({
        profileId: profile.id,
        name: profile.name,
        currentRole: profile.currentRole,
        primaryCategoryLabel: a.primaryCategoryLabel,
        relevanceScore: a.relevanceScore,
        unroundedRelevanceScore: a.unroundedRelevanceScore,
        relevanceBand: a.relevanceBand,
        confidenceIndex: a.evidenceConfidence.index,
        confidenceBand: a.evidenceConfidence.band,
        rank: a.rank,
        isShortlisted: shortlistedIds.has(profile.id),
        manualReviewRecommended: a.manualReviewRecommended,
      });
    } else {
      unrankedExcludedFromScatter += 1;
    }
  }

  // 6. Scoring Dimension Aggregates (explicitly separates assessable average vs overall average)
  const rankedInScope = filteredEntries.filter(
    (e) => e.analysis !== null && e.analysis.relevanceScore !== null
  );

  const dimensionAggregates: DimensionAggregate[] = DIMENSION_METADATA.map((meta) => {
    const normValues: number[] = [];
    const contribAssessable: number[] = [];
    const contribAllRanked: number[] = [];
    let missingOrUnknownCount = 0;

    for (const { analysis: a } of rankedInScope) {
      const dim = a!.dimensions.find((d) => d.key === meta.key);
      if (!dim || dim.status !== 'assessed' || dim.normalizedValue === null) {
        missingOrUnknownCount += 1;
        contribAllRanked.push(dim?.contribution ?? 0);
      } else {
        normValues.push(dim.normalizedValue);
        contribAssessable.push(dim.contribution);
        contribAllRanked.push(dim.contribution);
      }
    }

    return {
      key: meta.key,
      label: meta.label,
      weight: meta.weight,
      maxPoints: Number((meta.weight * 100).toFixed(0)),
      assessableCount: normValues.length,
      missingOrUnknownCount,
      averageNormalizedValue:
        normValues.length > 0
          ? Number((normValues.reduce((s, v) => s + v, 0) / normValues.length).toFixed(3))
          : null,
      averageContributionAssessable: computeMean(contribAssessable),
      averageContributionAllRanked: computeMean(contribAllRanked),
    };
  });

  // 7. Post Engagement & Source Coverage (always full run; dynamically calculates supported denominator!)
  const postAiSummaries = computePostAiSummaries(run, analysis);

  let knownTotalPostsIncluded = 0;
  let knownTotalPostsExcluded = 0;
  let supportedRetrievedNumerator = 0;
  let supportedKnownDenominatorSum = 0;

  const postCoverageItems: PostCoverageAnalyticsItem[] = run.posts.map((post) => {
    if (post.knownCommentTotal !== null) {
      knownTotalPostsIncluded += 1;
      supportedRetrievedNumerator += post.retrievedCommentCount;
      supportedKnownDenominatorSum += post.knownCommentTotal;
    } else {
      knownTotalPostsExcluded += 1;
    }

    const aiSummary = postAiSummaries[post.id];
    return {
      postId: post.id,
      retrievalOrder: post.retrievalOrder,
      shortLabel: `Post #${post.retrievalOrder}`,
      authorName: post.authorName,
      publishedAt: post.publishedAt,
      retrievedCommentCount: post.retrievedCommentCount,
      uniqueResolvedCommenterCount: post.uniqueResolvedCommenterCount,
      unresolvedCommentCount: post.unresolvedCommentCount,
      knownCommentTotal: post.knownCommentTotal,
      commentCompleteness: post.commentCompleteness,
      highRelevanceCount: aiSummary?.highRelevanceCount ?? 0,
      moderateRelevanceCount: aiSummary?.moderateRelevanceCount ?? 0,
      lowRelevanceCount: aiSummary?.lowRelevanceCount ?? 0,
      unrankedCount: aiSummary?.unrankedCount ?? post.uniqueResolvedCommenterCount,
    };
  });

  const supportedKnownDenominator =
    knownTotalPostsIncluded > 0 ? supportedKnownDenominatorSum : null;
  const supportedCoveragePercent =
    supportedKnownDenominator !== null && supportedKnownDenominator > 0
      ? Number(
          Math.min(100, (supportedRetrievedNumerator / supportedKnownDenominator) * 100).toFixed(1)
        )
      : null;

  // 8. Cross-Post Participation & Post-to-Post Shared Commenter Overlap Matrix (full run)
  let onePostCount = 0;
  let twoPostsCount = 0;
  let threeOrMorePostsCount = 0;

  // Build post -> Set<resolvedProfileId> directly from validated relationships
  const profilesByPost = new Map<string, Set<string>>();
  for (const post of run.posts) {
    profilesByPost.set(post.id, new Set<string>());
  }
  const postsByProfile = new Map<string, Set<string>>();
  for (const profile of run.profiles) {
    postsByProfile.set(profile.id, new Set<string>());
  }
  for (const rel of run.relationships) {
    profilesByPost.get(rel.postId)?.add(rel.resolvedProfileId);
    postsByProfile.get(rel.resolvedProfileId)?.add(rel.postId);
  }

  for (const postSet of postsByProfile.values()) {
    const count = postSet.size;
    if (count === 1) onePostCount += 1;
    else if (count === 2) twoPostsCount += 1;
    else if (count >= 3) threeOrMorePostsCount += 1;
  }

  const overlapMatrixCells: number[][] = run.posts.map((postA) => {
    const setA = profilesByPost.get(postA.id) ?? new Set<string>();
    return run.posts.map((postB) => {
      const setB = profilesByPost.get(postB.id) ?? new Set<string>();
      if (postA.id === postB.id) return setA.size;
      let shared = 0;
      for (const pid of setA) {
        if (setB.has(pid)) shared += 1;
      }
      return shared;
    });
  });

  const computedDurationMs = Number((performance.now() - startMs).toFixed(2));

  return {
    runId: run.runId,
    datasetId: run.datasetId,
    datasetName: run.datasetName,
    searchPhrase: run.searchPhrase,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    completedAt: run.completedAt,
    analysisAvailable: analysis !== null,
    modelId: analysis?.modelId ?? null,
    rankingConfigVersion: analysis?.rankingConfigVersion ?? null,
    computedDurationMs,
    appliedFilters: {
      scope,
      category,
      band,
      postId,
      isFiltered,
      filteredProfileCount: filteredEntries.length,
      totalRunProfileCount: run.profiles.length,
    },
    runSummary: {
      selectedPosts: run.posts.length,
      retrievedCommentEvents: run.comments.length,
      uniqueResolvedProfiles: run.profiles.length,
      unresolvedCommenters: run.unresolvedCommenters.length,
      rankedProfiles: runRankedCount,
      unrankedProfiles: runUnrankedCount,
      highRelevanceProfiles: runHighCount,
      moderateRelevanceProfiles: runModerateCount,
      lowRelevanceProfiles: runLowCount,
      manualReviewProfiles: runManualReviewCount,
      uniqueRelationships: run.relationships.length,
      multiPostProfiles: networkMetrics.multiPostProfileCount,
      shortlistSize: run.profiles.filter((p) => shortlistedIds.has(p.id)).length,
      reviewedProfiles: reviewedCount,
    },
    relevanceDistribution: {
      populationCount: filteredEntries.length,
      rankedCount: numericScores.length,
      unrankedCount: filteredUnrankedCount,
      meanScore: computeMean(numericScores),
      medianScore: computeMedian(numericScores),
      bins,
      bandCounts,
      interpretationNote:
        'Measures the distribution of model-generated semantic prioritisation scores across ranked profiles — not classification accuracy. Profiles with null scores (insufficient context or failed analysis) are reported separately and excluded from the 0–19 bin.',
    },
    categoryDistribution: {
      populationCount: filteredEntries.length,
      analysedCount: analysedInScope,
      unanalysedCount: unanalysedInScope,
      positivePrimaryTotal,
      negativeOrUncertainPrimaryTotal,
      totalSecondaryAssignments,
      items: categoryItems,
      multiLabelNote:
        'Primary category counts are mutually exclusive and reconcile to the analysed profile population. Secondary category assignments are multi-label (one professional may appear in multiple secondary categories) and are never summed as mutually exclusive percentages.',
    },
    evidenceConfidence: {
      populationCount: filteredEntries.length,
      analysedCount: analysedInScope,
      bandCounts: confidenceBands,
      missingContextCount,
      conflictingFieldsCount,
      manualReviewRecommendedCount,
      scatterPoints,
      unrankedExcludedFromScatter,
      methodologyNote:
        'Evidence confidence (0–100) is a transparent heuristic index reflecting supplied-field completeness, semantic margin clarity, and conflict absence. It is not a calibrated probability or statistical correlation measure.',
    },
    dimensionAnalytics: {
      rankedPopulationCount: rankedInScope.length,
      missingPolicyNote:
        'Average normalised values and assessable contributions exclude dimensions marked unknown (missing source text) rather than imputing zero. Weighted contribution across all ranked profiles is reported alongside it for exact reconciliation with mean total relevance.',
      dimensions: dimensionAggregates,
    },
    postCoverage: {
      scopeLabel: 'full_discovery_run',
      totalPosts: run.posts.length,
      postsComplete: run.counts.postsCompleteCoverage,
      postsPartial: run.counts.postsPartialCoverage,
      postsUnknown: run.counts.postsUnknownCoverage,
      postsUnavailable: run.counts.postsUnavailableComments,
      knownTotalPostsIncluded,
      knownTotalPostsExcluded,
      supportedRetrievedNumerator,
      supportedKnownDenominator,
      supportedCoveragePercent,
      coverageDisclosure: run.coverage.coverageDisclosure,
      posts: postCoverageItems,
    },
    crossPostParticipation: {
      scopeLabel: 'full_discovery_run',
      onePostCount,
      twoPostsCount,
      threeOrMorePostsCount,
      maxDistinctPosts: networkMetrics.maxDistinctPostParticipation,
      averageDistinctPosts: networkMetrics.averageDistinctPostParticipation,
      buckets: [
        { label: '1 post', count: onePostCount },
        { label: '2 posts', count: twoPostsCount },
        { label: '3+ posts', count: threeOrMorePostsCount },
      ],
      overlapMatrix: {
        posts: run.posts.map((post) => ({
          postId: post.id,
          shortLabel: `Post #${post.retrievalOrder}`,
          authorName: post.authorName,
          uniqueProfileCount: post.uniqueResolvedCommenterCount,
        })),
        cells: overlapMatrixCells,
        disclaimer:
          'Each off-diagonal cell counts resolved professionals who commented on both selected posts. Shared commenting does not prove that post authors or commenters know one another.',
      },
    },
  };
}
