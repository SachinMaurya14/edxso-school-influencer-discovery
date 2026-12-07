import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  PROTOTYPE_LIBRARY_VERSION,
  RANKING_CONFIG_VERSION,
  RELEVANCE_BAND_THRESHOLDS,
  type ProfileAiAnalysis,
} from '../../shared/aiSchemas.ts';
import type {
  DiscoveredPostRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';
import type { EvaluationRecord, EvaluationScenario } from '../../shared/evaluationSchemas.ts';
import { buildProfessionalContext } from '../ai/contextBuilder.ts';
import { computeEvidenceConfidence } from '../ai/evidenceConfidence.ts';
import { buildEvidenceReferences, buildGroundedExplanation } from '../ai/explanationBuilder.ts';
import { getEmbeddedPrototypeBank } from '../ai/prototypes.ts';
import { compareProfileAnalysesForRanking } from '../ai/rankingService.ts';
import { computeMultidimensionalRelevance } from '../ai/relevanceScoring.ts';
import { classifyProfessionalEmbedding } from '../ai/semanticClassifier.ts';
import type { EmbeddingProvider } from '../ai/types.ts';
import { buildSyntheticProvenance } from '../data/provenance.ts';
import type { ModelCandidatePrediction } from './types.ts';

export interface EvaluationConvertedProfile {
  record: EvaluationRecord;
  profile: ResolvedProfessionalProfile;
  comments: ExtractedCommentEvent[];
  postsById: Map<string, DiscoveredPostRecord>;
}

/**
 * Converts a frozen EvaluationRecord into standard Phase 05 ResolvedProfessionalProfile
 * + ExtractedCommentEvent structures so M3 executes the EXACT production pipeline code
 * without any evaluation-only shortcuts, overrides, or parameter edits.
 */
export function toProductionDiscoveryEntities(
  scenario: EvaluationScenario,
  record: EvaluationRecord
): EvaluationConvertedProfile {
  const postId = `eval-post-${scenario.scenarioId}`;
  const commentId = `eval-cmt-${record.recordId}`;
  const sourceProfileId = `eval-src-${record.recordId}`;
  const nowIso = '2026-04-01T12:00:00.000Z';

  const provenance = buildSyntheticProvenance({
    sourceName: `Evaluation Benchmark (${scenario.scenarioId})`,
    ingestedAt: nowIso,
    sourceRetrievedAt: nowIso,
  });

  const post: DiscoveredPostRecord = {
    id: postId,
    sourcePostId: postId,
    originalUrl: `https://synthetic-eval.invalid/posts/${scenario.scenarioId}`,
    canonicalUrl: `https://synthetic-eval.invalid/posts/${scenario.scenarioId}`,
    authorName: 'Synthetic Scenario Host',
    authorProfileUrl: null,
    publishedAt: nowIso,
    contentSnippet: `${scenario.searchPhrase}: ${scenario.targetDescription}`,
    retrievalOrder: 1,
    matchEvidence: {
      strategy: 'strict_phrase',
      normalizedQuery: scenario.searchPhrase.toLowerCase(),
      matchedText: scenario.searchPhrase,
      matchedTerms: scenario.searchPhrase.split(/\s+/).filter(Boolean),
      supportingSnippet: `${scenario.searchPhrase}: ${scenario.targetDescription}`,
      matchStatus: 'exact_phrase',
      lexicalScore: 1,
      qualificationReason: 'Synthetic evaluation scenario context post.',
    },
    retrievedCommentCount: record.commentText ? 1 : 0,
    duplicateCommentCount: 0,
    uniqueResolvedCommenterCount: 1,
    unresolvedCommentCount: 0,
    knownCommentTotal: record.commentText ? 1 : 0,
    commentCompleteness: 'complete',
    completenessNote: null,
    coverageWarning: null,
    provenance,
  };

  const comments: ExtractedCommentEvent[] = record.commentText
    ? [
        {
          id: commentId,
          sourceCommentId: commentId,
          postId,
          commenterProfileId: sourceProfileId,
          commenterSourceId: sourceProfileId,
          resolvedProfileId: record.recordId,
          identityStatus: 'resolved',
          publishedAt: nowIso,
          content: record.commentText,
          parentCommentId: null,
          provenance,
        },
      ]
    : [];

  const missingFields: string[] = [];
  if (!record.currentRole) missingFields.push('currentRole');
  if (!record.organisation) missingFields.push('organisation');
  if (!record.location) missingFields.push('location');
  if (!record.headlineOrSummary) missingFields.push('headlineOrSummary');

  const profile: ResolvedProfessionalProfile = {
    id: record.recordId,
    extractionOrder: 1,
    sourceRecordIds: [sourceProfileId],
    sourceProfileIds: [sourceProfileId],
    name: record.displayName,
    canonicalProfileUrl: record.profileUrl,
    originalProfileUrls: record.profileUrl ? [record.profileUrl] : [],
    currentRole: record.currentRole,
    organisation: record.organisation,
    location: record.location,
    headlineOrSummary: record.headlineOrSummary,
    professionalEvidence: record.professionalEvidence,
    dataCompleteness: {
      hasRole: Boolean(record.currentRole),
      hasOrganisation: Boolean(record.organisation),
      hasLocation: Boolean(record.location),
      hasSummary: Boolean(record.headlineOrSummary),
      missingFields,
    },
    fieldConflicts: record.fieldConflicts.map((c) => ({
      field: c.field,
      chosenValue: c.chosenValue,
      conflictingValues: [
        { value: c.chosenValue, sourceRecordId: sourceProfileId, sourceProfileId },
        {
          value: c.alternateValue,
          sourceRecordId: `${sourceProfileId}-alt`,
          sourceProfileId: `${sourceProfileId}-alt`,
        },
      ],
      note: c.note,
    })),
    associatedPostIds: [postId],
    associatedCommentIds: comments.length > 0 ? [commentId] : ['eval-cmt-none'],
    commentCount: Math.max(1, comments.length),
    distinctPostCount: 1,
    identityEvidence: {
      matchBasis: record.profileUrl ? 'canonical_url' : 'source_profile_id',
      mergedRecordCount: 1,
      sourceRecordIds: [sourceProfileId],
      sourceProfileIds: [sourceProfileId],
      canonicalProfileUrl: record.profileUrl,
      originalProfileUrls: record.profileUrl ? [record.profileUrl] : [],
      note: 'Synthetic evaluation record entity.',
    },
    provenance,
    aiAnalysisStatus: 'pending_phase_06',
    semanticRelevanceScore: null,
    evidenceConfidence: null,
    rankingExplanation: null,
    targetCategory: null,
  };

  return {
    record,
    profile,
    comments,
    postsById: new Map([[postId, post]]),
  };
}

/**
 * M3 — Actual Production EDXSO Hybrid Semantic Engine
 *
 * Runs the EXACT frozen production modules (`buildProfessionalContext`,
 * `buildEvidenceReferences`, `classifyProfessionalEmbedding`,
 * `computeMultidimensionalRelevance`, `computeEvidenceConfidence`,
 * `buildGroundedExplanation`, `compareProfileAnalysesForRanking`)
 * with zero evaluation-only overrides.
 */
export async function evaluateProductionHybridForScenario(params: {
  scenario: EvaluationScenario;
  records: readonly EvaluationRecord[];
  provider: EmbeddingProvider;
  benchmarkEmbeddingCache: Map<string, Float32Array>;
}): Promise<{
  predictions: ModelCandidatePrediction[];
  convertedByRecordId: Map<string, EvaluationConvertedProfile>;
  runtimeMs: number;
}> {
  const { scenario, records, provider, benchmarkEmbeddingCache } = params;
  const start = performance.now();

  await provider.initialize();
  const prototypeBank = await getEmbeddedPrototypeBank(provider);

  async function embedCached(text: string): Promise<Float32Array> {
    const key = `${provider.modelId}::${text}`;
    const cached = benchmarkEmbeddingCache.get(key);
    if (cached) return cached;
    const vec = await provider.embedText(text);
    benchmarkEmbeddingCache.set(key, vec);
    return vec;
  }

  const searchPhraseVector = await embedCached(scenario.searchPhrase);

  const analyses: ProfileAiAnalysis[] = [];
  const runtimeByRecordId = new Map<string, number>();
  const convertedByRecordId = new Map<string, EvaluationConvertedProfile>();

  for (const record of records) {
    const recStart = performance.now();
    const converted = toProductionDiscoveryEntities(scenario, record);
    convertedByRecordId.set(record.recordId, converted);

    const context = buildProfessionalContext({
      profile: converted.profile,
      comments: converted.comments,
      postsById: converted.postsById,
    });

    const occupationalVector = context.hasSubstantiveProfessionalContext
      ? await embedCached(context.occupationalText)
      : null;

    const engagementVector =
      context.engagementText.length > 0 ? await embedCached(context.engagementText) : null;

    const { evidenceReferences, professionalEvidenceRefIds, engagementEvidenceRefIds } =
      buildEvidenceReferences({ profile: converted.profile, context });

    const classification = classifyProfessionalEmbedding({
      context,
      occupationalVector,
      prototypeBank,
    });

    const scoring = computeMultidimensionalRelevance({
      context,
      occupationalVector,
      engagementVector,
      searchPhraseVector,
      classification,
      prototypeBank,
      professionalEvidenceRefIds,
      engagementEvidenceRefIds,
      highRelevanceThreshold: RELEVANCE_BAND_THRESHOLDS.highMin,
      moderateRelevanceThreshold: RELEVANCE_BAND_THRESHOLDS.moderateMin,
    });

    const confidence = computeEvidenceConfidence({
      context,
      classification,
      dimensions: scoring.dimensions,
    });

    const status = !context.hasSubstantiveProfessionalContext ? 'insufficient_evidence' : 'completed';

    const explanation = buildGroundedExplanation({
      profile: converted.profile,
      context,
      classification,
      dimensions: scoring.dimensions,
      relevanceScore: scoring.relevanceScore,
      relevanceBand: scoring.relevanceBand,
      evidenceConfidence: confidence,
      searchPhrase: scenario.searchPhrase,
    });

    const processingDurationMs = Number(Math.max(0, performance.now() - recStart).toFixed(3));
    runtimeByRecordId.set(record.recordId, processingDurationMs);

    analyses.push({
      analysisId: `eval-an-${crypto.createHash('sha1').update(`${scenario.scenarioId}:${record.recordId}`).digest('hex').slice(0, 12)}`,
      runId: `eval-run-${scenario.scenarioId}`,
      datasetId: 'eval-corpus-v1',
      resolvedProfileId: converted.profile.id,
      modelId: provider.modelId,
      modelRevision: provider.modelRevision,
      embeddingAlgorithm: provider.algorithm,
      prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
      rankingConfigVersion: RANKING_CONFIG_VERSION,
      status,
      primaryCategory: classification.primaryCategory,
      primaryCategoryLabel: classification.primaryCategoryLabel,
      secondaryCategories: classification.secondaryCategories,
      competingNegativeCategory: classification.competingNegativeCategory,
      classificationAmbiguous: classification.classificationAmbiguous,
      topCategoryDiagnostics: classification.topCategoryDiagnostics,
      dimensions: scoring.dimensions,
      unroundedRelevanceScore: scoring.unroundedRelevanceScore,
      relevanceScore: scoring.relevanceScore,
      supportedScoreRange: scoring.supportedScoreRange,
      relevanceBand: scoring.relevanceBand,
      evidenceConfidence: confidence,
      explanation,
      evidenceReferences,
      missingInformationWarnings: confidence.missingEvidence,
      conflictWarnings: confidence.conflictWarnings,
      manualReviewRecommended: confidence.manualReviewRecommended,
      rank: null,
      analysedAt: new Date().toISOString(),
      processingDurationMs,
      error: null,
    });
  }

  // Exact production deterministic ranking
  analyses.sort(compareProfileAnalysesForRanking);

  let nextRank = 1;
  const predictions: ModelCandidatePrediction[] = analyses.map((analysis, idx) => {
    const abstained = analysis.status !== 'completed' || analysis.unroundedRelevanceScore === null;
    const rank = !abstained ? nextRank++ : null;
    analysis.rank = rank;

    return {
      modelKey: 'M3',
      scenarioId: scenario.scenarioId,
      recordId: analysis.resolvedProfileId,
      score: analysis.unroundedRelevanceScore,
      abstained,
      failed: analysis.status === 'failed',
      rank,
      fullPopulationPosition: idx + 1,
      predictedCategory: analysis.primaryCategory,
      predictedSecondaryCategories: analysis.secondaryCategories.map((c) => c.categoryId),
      predictedBand: analysis.relevanceBand,
      evidenceConfidenceIndex: analysis.evidenceConfidence.index,
      evidenceConfidenceBand: analysis.evidenceConfidence.band,
      manualReviewRecommended: analysis.manualReviewRecommended,
      runtimeMs: runtimeByRecordId.get(analysis.resolvedProfileId) ?? 0,
      analysis,
    };
  });

  return {
    predictions,
    convertedByRecordId,
    runtimeMs: Number(Math.max(0, performance.now() - start).toFixed(2)),
  };
}
