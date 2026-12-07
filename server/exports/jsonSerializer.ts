import {
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
  type ProfileAiAnalysis,
  type RunAnalysisResult,
} from '../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  DiscoveryRelationshipRecord,
  DiscoveryRunResult,
  ExtractedCommentEvent,
  IdentityConflictRecord,
  ResolvedProfessionalProfile,
  UnresolvedCommenterRecord,
} from '../../shared/discoverySchemas.ts';
import {
  EXPORT_SCHEMA_VERSION,
  type ExportFilters,
  type ExportScope,
} from '../../shared/exportSchemas.ts';
import type { ProfileReviewDecision } from '../../shared/schemas.ts';
import { buildRelationshipId } from '../intelligence/networkService.ts';

export interface JsonExportScopeSlice {
  exportId: string;
  exportedAt: string;
  scope: ExportScope;
  isSubset: boolean;
  appliedFilters: ExportFilters | null;
  includeReviewNotes: boolean;
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  posts: DiscoveredPostRecord[];
  professionals: ResolvedProfessionalProfile[];
  comments: ExtractedCommentEvent[];
  relationships: DiscoveryRelationshipRecord[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
  identityConflicts: IdentityConflictRecord[];
  analysisResults: ProfileAiAnalysis[];
  shortlistedIds: string[];
  reviewDecisions: Record<string, ProfileReviewDecision>;
}

/**
 * Serializes a versioned, referentially verified, privacy-minimised JSON discovery bundle.
 * Preserves exact original source text (no spreadsheet formula prefixing in JSON),
 * separates whole-run counts from subset counts, and never leaks session secrets or raw embeddings.
 */
export function buildCompleteJsonExportObject(slice: JsonExportScopeSlice) {
  const {
    exportId,
    exportedAt,
    scope,
    isSubset,
    appliedFilters,
    includeReviewNotes,
    run,
    analysis,
    posts,
    professionals,
    comments,
    relationships,
    unresolvedCommenters,
    identityConflicts,
    analysisResults,
    shortlistedIds,
    reviewDecisions,
  } = slice;

  const shortlistedSet = new Set(shortlistedIds);
  const exportedProfileIds = new Set(professionals.map((p) => p.id));

  // Separate user-supplied manual review judgments from AI model outputs;
  // omit free-text review notes unless explicitly opted in.
  const userReviewDecisions = professionals
    .map((p) => reviewDecisions[p.id])
    .filter((d): d is ProfileReviewDecision => Boolean(d))
    .map((d) => ({
      profileId: d.profileId,
      status: d.status,
      ...(includeReviewNotes ? { note: d.note } : { noteExcludedByDefault: d.note.length > 0 }),
      updatedAt: d.updatedAt,
      judgmentSource: 'user_session_manual_review' as const,
    }));

  const rankedExportedCount = analysisResults.filter(
    (a) => a.relevanceScore !== null && a.rank !== null
  ).length;
  const unrankedExportedCount = professionals.length - rankedExportedCount;

  const warnings: string[] = [...run.warnings, ...(analysis?.warnings ?? [])];
  if (isSubset) {
    warnings.push(
      `This export contains a ${scope} subset (${professionals.length} of ${run.profiles.length} extracted professionals). Whole-run extraction totals are preserved separately under extractionSummary.`
    );
  }
  if (!analysis) {
    warnings.push(
      'Semantic AI analysis was not completed for this discovery run; relevance scores and classifications are null.'
    );
  }
  if (professionals.length === 0) {
    warnings.push('No resolved professionals match this export scope.');
  }

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportMetadata: {
      application: 'EDXSO — School Influencer Discovery & Intelligence Platform',
      exportId,
      exportedAt,
      format: 'json' as const,
      scope,
      isSubset,
      appliedFilters: appliedFilters ?? null,
      includeReviewNotes,
      recordCounts: {
        exportedPosts: posts.length,
        exportedProfessionals: professionals.length,
        exportedRankedProfessionals: rankedExportedCount,
        exportedUnrankedProfessionals: unrankedExportedCount,
        exportedComments: comments.length,
        exportedRelationships: relationships.length,
        exportedUnresolvedCommenters: unresolvedCommenters.length,
        exportedAnalysisResults: analysisResults.length,
        exportedShortlistedCount: professionals.filter((p) => shortlistedSet.has(p.id)).length,
      },
      privacyDisclosure:
        'Contains only discovery run records and explicitly opted-in session review metadata. Excludes session cookies, credentials, server environment variables, raw embedding vectors, and unselected source-dataset records.',
    },
    discoveryRun: {
      runId: run.runId,
      searchPhrase: run.searchPhrase,
      matchingMode: run.matchingMode,
      recencyWindow: run.recencyWindow,
      customDateRange: run.customDateRange,
      targetPostCount: run.targetPostCount,
      referenceTimestamp: run.referenceTimestamp,
      referenceClockLabel: run.referenceClockLabel,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      durationMs: run.durationMs,
      extractionStatus: run.status,
      extractionAlgorithmVersion: run.extractionAlgorithmVersion,
    },
    sourceDataset: {
      datasetId: run.datasetId,
      datasetName: run.datasetName,
      providerId: run.providerId,
      providerLabel: run.providerLabel,
      sourceType: run.sourceType,
      isSynthetic: run.isSynthetic,
      authorisationStatus: posts[0]?.provenance.authorisationStatus ?? (run.isSynthetic ? 'synthetic_test' : 'user_asserted'),
      provenanceDisclosure: run.isSynthetic
        ? 'Synthetic evaluation fixture (non-real professionals and posts).'
        : 'User-supplied authorised import (user-asserted provenance).',
    },
    extractionSummary: {
      wholeRunCounts: run.counts,
      note: 'Whole-run extraction counts reflect the complete discovery run before any shortlist or filter subsetting.',
    },
    analysisSummary: analysis
      ? {
          analysisRunId: analysis.analysisRunId,
          status: analysis.status,
          completedAt: analysis.completedAt,
          totalExtractedProfiles: analysis.totalExtractedProfiles,
          analysedSuccessCount: analysis.analysedSuccessCount,
          rankedProfileCount: analysis.rankedProfileCount,
          insufficientEvidenceCount: analysis.insufficientEvidenceCount,
          failedAnalysisCount: analysis.failedAnalysisCount,
          highRelevanceCount: analysis.highRelevanceCount,
          moderateRelevanceCount: analysis.moderateRelevanceCount,
          lowRelevanceCount: analysis.lowRelevanceCount,
          manualReviewCount: analysis.manualReviewCount,
        }
      : {
          analysisRunId: null,
          status: 'unavailable' as const,
          completedAt: null,
          totalExtractedProfiles: run.profiles.length,
          analysedSuccessCount: 0,
          rankedProfileCount: 0,
          insufficientEvidenceCount: 0,
          failedAnalysisCount: 0,
          highRelevanceCount: 0,
          moderateRelevanceCount: 0,
          lowRelevanceCount: 0,
          manualReviewCount: 0,
        },
    modelMetadata: analysis
      ? {
          modelId: analysis.modelId,
          modelRevision: analysis.modelRevision,
          embeddingAlgorithm: analysis.embeddingAlgorithm,
          embeddingDimension: analysis.embeddingDimension,
          prototypeLibraryVersion: analysis.prototypeLibraryVersion,
          rankingConfigVersion: analysis.rankingConfigVersion,
          isFallbackModel: analysis.isFallbackModel,
        }
      : null,
    rankingConfiguration: {
      rankingConfigVersion: analysis?.rankingConfigVersion ?? null,
      dimensionWeights: RANKING_DIMENSION_WEIGHTS,
      relevanceBandThresholds: RELEVANCE_BAND_THRESHOLDS,
      confidenceNote:
        'Evidence confidence (0–100) is a separate heuristic evidence-quality index, not a calibrated probability.',
    },
    coverage: run.coverage,
    posts: posts.map((post) => ({
      postId: post.id,
      sourcePostId: post.sourcePostId,
      postUrl: post.canonicalUrl ?? post.originalUrl,
      originalUrl: post.originalUrl,
      author: post.authorName,
      publishedAt: post.publishedAt,
      contentSnippet: post.contentSnippet,
      retrievalOrder: post.retrievalOrder,
      matchEvidence: post.matchEvidence,
      retrievedCommentCount: post.retrievedCommentCount,
      duplicateCommentCount: post.duplicateCommentCount,
      uniqueResolvedProfessionalCount: post.uniqueResolvedCommenterCount,
      unresolvedCommenterCount: post.unresolvedCommentCount,
      knownCommentTotal: post.knownCommentTotal,
      commentCompleteness: post.commentCompleteness,
      coverageWarning: post.coverageWarning,
      sourceType: post.provenance.sourceType,
      sourceName: post.provenance.sourceName,
      isSynthetic: post.provenance.isSynthetic,
    })),
    professionals: professionals.map((profile) => ({
      profileId: profile.id,
      extractionOrder: profile.extractionOrder,
      sourceRecordIds: profile.sourceRecordIds,
      sourceProfileIds: profile.sourceProfileIds,
      name: profile.name,
      profileUrl: profile.canonicalProfileUrl,
      originalProfileUrls: profile.originalProfileUrls,
      currentRole: profile.currentRole,
      organisation: profile.organisation,
      location: profile.location,
      headlineOrSummary: profile.headlineOrSummary,
      professionalEvidence: profile.professionalEvidence,
      dataCompleteness: profile.dataCompleteness,
      fieldConflicts: profile.fieldConflicts,
      associatedPostIds: profile.associatedPostIds,
      associatedCommentIds: profile.associatedCommentIds,
      distinctPostCount: profile.distinctPostCount,
      commentCount: profile.commentCount,
      identityEvidence: profile.identityEvidence,
      shortlisted: shortlistedSet.has(profile.id),
      sourceType: profile.provenance.sourceType,
      isSynthetic: profile.provenance.isSynthetic,
    })),
    comments: comments.map((comment) => ({
      commentId: comment.id,
      sourceCommentId: comment.sourceCommentId,
      postId: comment.postId,
      resolvedProfileId: comment.resolvedProfileId,
      sourceProfileId: comment.commenterSourceId,
      commenterProfileId: comment.commenterProfileId,
      identityResolutionStatus: comment.identityStatus,
      publishedAt: comment.publishedAt,
      permittedCommentText: comment.content,
      parentCommentId: comment.parentCommentId,
      sourceType: comment.provenance.sourceType,
      isSynthetic: comment.provenance.isSynthetic,
    })),
    relationships: relationships.map((rel) => ({
      relationshipId: buildRelationshipId(rel.postId, rel.resolvedProfileId),
      postId: rel.postId,
      resolvedProfileId: rel.resolvedProfileId,
      associatedCommentCount: rel.commentCount,
      associatedCommentIds: rel.commentIds,
    })),
    unresolvedCommenters: unresolvedCommenters.map((u) => ({
      commentId: u.commentId,
      sourceCommentId: u.sourceCommentId,
      postId: u.postId,
      commenterProfileId: u.commenterProfileId,
      commenterSourceId: u.commenterSourceId,
      publishedAt: u.publishedAt,
      permittedCommentText: u.content,
      reason: u.reason,
      sourceType: u.provenance.sourceType,
      isSynthetic: u.provenance.isSynthetic,
    })),
    identityConflicts,
    analysisResults: analysisResults.map((a) => ({
      analysisId: a.analysisId,
      resolvedProfileId: a.resolvedProfileId,
      rank: a.rank,
      status: a.status,
      primaryCategory: a.primaryCategory,
      primaryCategoryLabel: a.primaryCategoryLabel,
      secondaryCategories: a.secondaryCategories,
      competingNegativeCategory: a.competingNegativeCategory,
      classificationAmbiguous: a.classificationAmbiguous,
      relevanceScore: a.relevanceScore,
      unroundedRelevanceScore: a.unroundedRelevanceScore,
      supportedScoreRange: a.supportedScoreRange,
      relevanceBand: a.relevanceBand,
      dimensions: a.dimensions,
      evidenceConfidence: a.evidenceConfidence,
      explanation: a.explanation,
      evidenceReferences: a.evidenceReferences,
      missingInformationWarnings: a.missingInformationWarnings,
      conflictWarnings: a.conflictWarnings,
      manualReviewRecommended: a.manualReviewRecommended,
      modelId: a.modelId,
      modelRevision: a.modelRevision,
      rankingConfigVersion: a.rankingConfigVersion,
      analysedAt: a.analysedAt,
      error: a.error,
    })),
    shortlist: shortlistedIds.filter((id) => exportedProfileIds.has(id)),
    userReviewDecisions,
    warnings: Array.from(new Set(warnings)),
  };
}
