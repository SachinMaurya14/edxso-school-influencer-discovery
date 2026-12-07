import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  CATEGORY_LABELS,
  PROTOTYPE_LIBRARY_VERSION,
  RANKING_CONFIG_VERSION,
  RANKING_DIMENSION_WEIGHTS,
  RELEVANCE_BAND_THRESHOLDS,
  RunAnalysisResultSchema,
  type DimensionAssessment,
  type ProfileAiAnalysis,
  type RunAnalysisResult,
  type RunAnalysisStatus,
} from '../../shared/aiSchemas.ts';
import type {
  DiscoveryRunResult,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';
import type {
  ActiveAnalysisSummary,
  StageExecutionState,
} from '../../shared/schemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import type { BoundedRunStore } from '../discovery/runStore.ts';
import type { BoundedAnalysisStore } from './analysisStore.ts';
import { buildProfessionalContext } from './contextBuilder.ts';
import { computeEvidenceConfidence } from './evidenceConfidence.ts';
import { buildEvidenceReferences, buildGroundedExplanation } from './explanationBuilder.ts';
import type { AiModelRegistry } from './modelRegistry.ts';
import { getEmbeddedPrototypeBank } from './prototypes.ts';
import {
  DIMENSION_LABELS,
  computeMultidimensionalRelevance,
} from './relevanceScoring.ts';
import { classifyProfessionalEmbedding } from './semanticClassifier.ts';
import { AI_ENGINE_LIMITS, AiEngineError, type EmbeddingProvider } from './types.ts';

export function toActiveAnalysisSummary(
  analysis: RunAnalysisResult
): ActiveAnalysisSummary {
  return {
    analysisRunId: analysis.analysisRunId,
    runId: analysis.runId,
    datasetId: analysis.datasetId,
    status: analysis.status,
    modelId: analysis.modelId,
    modelRevision: analysis.modelRevision,
    embeddingAlgorithm: analysis.embeddingAlgorithm,
    embeddingDimension: analysis.embeddingDimension,
    isFallbackModel: analysis.isFallbackModel,
    rankingConfigVersion: analysis.rankingConfigVersion,
    prototypeLibraryVersion: analysis.prototypeLibraryVersion,
    totalExtractedProfiles: analysis.totalExtractedProfiles,
    analysedSuccessCount: analysis.analysedSuccessCount,
    insufficientEvidenceCount: analysis.insufficientEvidenceCount,
    failedAnalysisCount: analysis.failedAnalysisCount,
    rankedProfileCount: analysis.rankedProfileCount,
    highRelevanceCount: analysis.highRelevanceCount,
    moderateRelevanceCount: analysis.moderateRelevanceCount,
    lowRelevanceCount: analysis.lowRelevanceCount,
    manualReviewCount: analysis.manualReviewCount,
    highRelevanceThreshold: analysis.highRelevanceThreshold,
    inferenceDurationMs: analysis.inferenceDurationMs,
    totalAnalysisDurationMs: analysis.totalAnalysisDurationMs,
    completedAt: analysis.completedAt,
    error: analysis.error,
  };
}

/**
 * Deterministic comparator for Phase 06 ranking (Section 17):
 * 1. Ranked assessable profiles strictly before unranked (insufficient_evidence / failed) profiles.
 * 2. Descending unrounded relevance score.
 * 3. Descending evidence-confidence index for tied scores.
 * 4. Stable resolved profile identifier ascending for remaining ties.
 */
export function compareProfileAnalysesForRanking(
  a: ProfileAiAnalysis,
  b: ProfileAiAnalysis
): number {
  const aAssessable = a.status === 'completed' && a.unroundedRelevanceScore !== null;
  const bAssessable = b.status === 'completed' && b.unroundedRelevanceScore !== null;

  if (aAssessable && !bAssessable) return -1;
  if (!aAssessable && bAssessable) return 1;

  if (aAssessable && bAssessable) {
    const scoreDiff =
      (b.unroundedRelevanceScore as number) - (a.unroundedRelevanceScore as number);
    if (Math.abs(scoreDiff) > 1e-9) {
      return scoreDiff;
    }
    const confDiff = b.evidenceConfidence.index - a.evidenceConfidence.index;
    if (confDiff !== 0) {
      return confDiff;
    }
    return a.resolvedProfileId.localeCompare(b.resolvedProfileId);
  }

  // Both unranked: insufficient_evidence before failed, then stable ID
  if (a.status !== b.status) {
    return a.status === 'insufficient_evidence' ? -1 : 1;
  }
  return a.resolvedProfileId.localeCompare(b.resolvedProfileId);
}

function buildFailedProfileAnalysis(params: {
  run: DiscoveryRunResult;
  profile: ResolvedProfessionalProfile;
  provider: EmbeddingProvider;
  errorMessage: string;
  analysedAt: string;
  processingDurationMs: number;
  postsById: ReadonlyMap<string, DiscoveryRunResult['posts'][number]>;
}): ProfileAiAnalysis {
  const { run, profile, provider, errorMessage, analysedAt, processingDurationMs, postsById } =
    params;

  const context = buildProfessionalContext({
    profile,
    comments: run.comments,
    postsById,
  });

  const failedDimensions: DimensionAssessment[] = (
    Object.keys(RANKING_DIMENSION_WEIGHTS) as Array<keyof typeof RANKING_DIMENSION_WEIGHTS>
  ).map((key) => ({
    key,
    label: DIMENSION_LABELS[key],
    weight: RANKING_DIMENSION_WEIGHTS[key],
    status: 'unknown',
    rawPositiveSimilarity: null,
    rawNegativeSimilarity: null,
    contrastiveMargin: null,
    normalizedValue: null,
    contribution: 0,
    evidenceRefIds: [],
    note: 'Dimension could not be evaluated because model inference failed for this profile.',
  }));

  const confidence = computeEvidenceConfidence({
    context,
    classification: {
      abstained: true,
      primaryCategory: 'insufficient_professional_context',
      primaryCategoryLabel: CATEGORY_LABELS.insufficient_professional_context,
      secondaryCategories: [],
      competingNegativeCategory: null,
      bestPositiveScore: null,
      bestNegativeScore: null,
      positiveVsNegativeMargin: 0,
      classificationAmbiguous: true,
      topCategoryDiagnostics: [],
    },
    dimensions: failedDimensions,
    analysisFailed: true,
  });

  return {
    analysisId: `an-${crypto.randomBytes(6).toString('hex')}`,
    runId: run.runId,
    datasetId: run.datasetId,
    resolvedProfileId: profile.id,
    modelId: provider.modelId,
    modelRevision: provider.modelRevision,
    embeddingAlgorithm: provider.algorithm,
    prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
    rankingConfigVersion: RANKING_CONFIG_VERSION,
    status: 'failed',
    primaryCategory: 'insufficient_professional_context',
    primaryCategoryLabel: CATEGORY_LABELS.insufficient_professional_context,
    secondaryCategories: [],
    competingNegativeCategory: null,
    classificationAmbiguous: true,
    topCategoryDiagnostics: [],
    dimensions: failedDimensions,
    unroundedRelevanceScore: null,
    relevanceScore: null,
    supportedScoreRange: null,
    relevanceBand: 'analysis_failed',
    evidenceConfidence: confidence,
    explanation: `AI semantic analysis failed for this profile (${errorMessage}). The extracted source record remains intact for manual review.`,
    evidenceReferences: [],
    missingInformationWarnings: confidence.missingEvidence,
    conflictWarnings: confidence.conflictWarnings,
    manualReviewRecommended: true,
    rank: null,
    analysedAt,
    processingDurationMs,
    error: errorMessage,
  };
}

export interface AnalyseRunOptions {
  forceReanalyse?: boolean;
  highRelevanceThreshold?: number;
  moderateRelevanceThreshold?: number;
  providerOverride?: EmbeddingProvider;
  nowMs?: number;
}

/**
 * Executes Stages 04–06 (Semantic AI Analysis, Explainable Scoring & Ranking, Final Results)
 * over an existing Phase 05 DiscoveryRunResult without altering extraction records.
 */
export class SemanticRankingService {
  private readonly modelRegistry: AiModelRegistry;
  private readonly datasetStore: BoundedDatasetStore;
  private readonly runStore: BoundedRunStore;
  private readonly analysisStore: BoundedAnalysisStore;

  constructor(
    modelRegistry: AiModelRegistry,
    datasetStore: BoundedDatasetStore,
    runStore: BoundedRunStore,
    analysisStore: BoundedAnalysisStore
  ) {
    this.modelRegistry = modelRegistry;
    this.datasetStore = datasetStore;
    this.runStore = runStore;
    this.analysisStore = analysisStore;
  }

  async analyseRun(
    sessionId: string,
    runId: string,
    options: AnalyseRunOptions = {}
  ): Promise<RunAnalysisResult> {
    const nowMs = options.nowMs ?? Date.now();
    const run = this.runStore.getRun(sessionId, runId, nowMs);
    if (!run) {
      throw new AiEngineError(
        'RUN_NOT_FOUND',
        'Discovery run not found in the current session or invalidated by a dataset change.',
        404
      );
    }

    const activeDataset = this.datasetStore.getActiveDataset(sessionId, nowMs);
    if (!activeDataset || activeDataset.metadata.datasetId !== run.datasetId) {
      throw new AiEngineError(
        'DATASET_VERSION_MISMATCH',
        'The active session dataset no longer matches this discovery run. Re-run discovery first.',
        409
      );
    }

    if (!options.forceReanalyse) {
      const cached = this.analysisStore.getAnalysisForRun(sessionId, runId, nowMs);
      if (cached) {
        return cached;
      }
    }

    if (run.profiles.length > AI_ENGINE_LIMITS.maxProfilesPerAnalysis) {
      throw new AiEngineError(
        'ANALYSIS_PROFILE_LIMIT_EXCEEDED',
        `This run contains ${run.profiles.length} profiles, exceeding the single-job AI analysis limit (${AI_ENGINE_LIMITS.maxProfilesPerAnalysis}). Narrow your search or dataset size.`,
        413
      );
    }

    const provider = options.providerOverride ?? this.modelRegistry.getPrimaryProvider();
    const highThreshold = options.highRelevanceThreshold ?? RELEVANCE_BAND_THRESHOLDS.highMin;
    const moderateThreshold =
      options.moderateRelevanceThreshold ?? RELEVANCE_BAND_THRESHOLDS.moderateMin;

    this.analysisStore.acquireAnalysisLock(sessionId);
    const totalStartPerf = performance.now();
    const startedAt = new Date(nowMs).toISOString();
    const analysisRunId = `anrun-${crypto.randomBytes(8).toString('hex')}`;
    const lockedDatasetId = run.datasetId;

    try {
      // Zero-profile / zero-match runs complete cleanly without unnecessary model inference
      if (run.profiles.length === 0) {
        const completedAt = new Date(Date.now()).toISOString();
        const totalDurationMs = Number(
          Math.max(0, performance.now() - totalStartPerf).toFixed(2)
        );
        const stages = this.buildUpdatedStages({
          baseStages: run.stages,
          startedAt,
          completedAt,
          analysedSuccessCount: 0,
          insufficientEvidenceCount: 0,
          failedAnalysisCount: 0,
          rankedProfileCount: 0,
          totalProfiles: 0,
          highRelevanceCount: 0,
          modelId: provider.modelId,
          extractionPartial: run.status === 'partial',
          analysisStatus: 'completed',
          zeroProfiles: true,
        });

        const zeroResult = RunAnalysisResultSchema.parse({
          analysisRunId,
          runId: run.runId,
          datasetId: run.datasetId,
          datasetName: run.datasetName,
          searchPhrase: run.searchPhrase,
          sourceType: run.sourceType,
          isSynthetic: run.isSynthetic,
          completenessBasis: run.coverage.completenessBasis,
          extractionCoverageDisclosure: run.coverage.coverageDisclosure,
          extractionStatus: run.status,
          status: 'completed',
          modelId: provider.modelId,
          modelRevision: provider.modelRevision,
          embeddingAlgorithm: provider.algorithm,
          embeddingDimension: provider.embeddingDimension,
          modelReadiness: provider.getReadiness(),
          isFallbackModel: provider.isFallback,
          prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
          rankingConfigVersion: RANKING_CONFIG_VERSION,
          totalExtractedProfiles: 0,
          submittedProfileCount: 0,
          analysedSuccessCount: 0,
          insufficientEvidenceCount: 0,
          failedAnalysisCount: 0,
          rankedProfileCount: 0,
          highRelevanceCount: 0,
          moderateRelevanceCount: 0,
          lowRelevanceCount: 0,
          manualReviewCount: 0,
          highRelevanceThreshold: highThreshold,
          moderateRelevanceThreshold: moderateThreshold,
          modelInitDurationMs: 0,
          inferenceDurationMs: 0,
          totalAnalysisDurationMs: totalDurationMs,
          startedAt,
          completedAt,
          warnings: [
            'No extracted profiles were present in this run; semantic model inference was skipped.',
          ],
          error: null,
          profileAnalyses: [],
          stages,
        });

        return this.analysisStore.saveAnalysis(sessionId, zeroResult, Date.now());
      }

      // Initialize model and load non-personal prototype bank
      const initStartPerf = performance.now();
      await provider.initialize();
      const prototypeBank = await getEmbeddedPrototypeBank(provider);
      const modelInitDurationMs = Number(
        Math.max(0, performance.now() - initStartPerf).toFixed(2)
      );

      const inferStartPerf = performance.now();
      const searchPhraseVector = await provider.embedText(run.searchPhrase);

      const postsById = new Map(run.posts.map((p) => [p.id, p]));
      const profileAnalyses: ProfileAiAnalysis[] = [];
      const warnings: string[] = [];

      // Process profiles in bounded batches, yielding between batches and isolating individual errors
      const batchSize = AI_ENGINE_LIMITS.defaultBatchSize;
      for (let start = 0; start < run.profiles.length; start += batchSize) {
        const batch = run.profiles.slice(start, start + batchSize);
        for (const profile of batch) {
          const profStartPerf = performance.now();
          try {
            const context = buildProfessionalContext({
              profile,
              comments: run.comments,
              postsById,
            });

            const occupationalVector = context.hasSubstantiveProfessionalContext
              ? await provider.embedText(context.occupationalText)
              : null;

            const engagementVector =
              context.engagementText.length > 0
                ? await provider.embedText(context.engagementText)
                : null;

            const {
              evidenceReferences,
              professionalEvidenceRefIds,
              engagementEvidenceRefIds,
            } = buildEvidenceReferences({ profile, context });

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
              highRelevanceThreshold: highThreshold,
              moderateRelevanceThreshold: moderateThreshold,
            });

            const confidence = computeEvidenceConfidence({
              context,
              classification,
              dimensions: scoring.dimensions,
            });

            const status = !context.hasSubstantiveProfessionalContext
              ? 'insufficient_evidence'
              : 'completed';

            const explanation = buildGroundedExplanation({
              profile,
              context,
              classification,
              dimensions: scoring.dimensions,
              relevanceScore: scoring.relevanceScore,
              relevanceBand: scoring.relevanceBand,
              evidenceConfidence: confidence,
              searchPhrase: run.searchPhrase,
            });

            const processingDurationMs = Number(
              Math.max(0, performance.now() - profStartPerf).toFixed(2)
            );

            profileAnalyses.push({
              analysisId: `an-${crypto.randomBytes(6).toString('hex')}`,
              runId: run.runId,
              datasetId: run.datasetId,
              resolvedProfileId: profile.id,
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
              rank: null, // assigned deterministically below
              analysedAt: new Date(Date.now()).toISOString(),
              processingDurationMs,
              error: null,
            });
          } catch (profErr) {
            const msg =
              profErr instanceof Error ? profErr.message : 'Unexpected inference error.';
            profileAnalyses.push(
              buildFailedProfileAnalysis({
                run,
                profile,
                provider,
                errorMessage: msg,
                analysedAt: new Date(Date.now()).toISOString(),
                processingDurationMs: Number(
                  Math.max(0, performance.now() - profStartPerf).toFixed(2)
                ),
                postsById,
              })
            );
          }
        }
        if (start + batchSize < run.profiles.length) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      const inferenceDurationMs = Number(
        Math.max(0, performance.now() - inferStartPerf).toFixed(2)
      );

      // Deterministic ranking over all analysed profiles (preserving every extracted record!)
      profileAnalyses.sort(compareProfileAnalysesForRanking);

      let nextRank = 1;
      for (const item of profileAnalyses) {
        if (item.status === 'completed' && item.unroundedRelevanceScore !== null) {
          item.rank = nextRank++;
        } else {
          item.rank = null;
        }
      }

      const analysedSuccessCount = profileAnalyses.filter(
        (p) => p.status === 'completed'
      ).length;
      const insufficientEvidenceCount = profileAnalyses.filter(
        (p) => p.status === 'insufficient_evidence'
      ).length;
      const failedAnalysisCount = profileAnalyses.filter(
        (p) => p.status === 'failed'
      ).length;
      const rankedProfileCount = analysedSuccessCount;
      const highRelevanceCount = profileAnalyses.filter(
        (p) => p.relevanceBand === 'high'
      ).length;
      const moderateRelevanceCount = profileAnalyses.filter(
        (p) => p.relevanceBand === 'moderate'
      ).length;
      const lowRelevanceCount = profileAnalyses.filter(
        (p) => p.relevanceBand === 'low'
      ).length;
      const manualReviewCount = profileAnalyses.filter(
        (p) => p.manualReviewRecommended
      ).length;

      if (run.status === 'partial') {
        warnings.push(
          'Source comment coverage is partial; rankings reflect only the available extracted commenters.'
        );
      }
      if (insufficientEvidenceCount > 0) {
        warnings.push(
          `${insufficientEvidenceCount} profile${insufficientEvidenceCount === 1 ? '' : 's'} lacked sufficient professional context and were kept unranked for manual review.`
        );
      }
      if (failedAnalysisCount > 0) {
        warnings.push(
          `${failedAnalysisCount} profile${failedAnalysisCount === 1 ? '' : 's'} encountered inference errors and remain unranked.`
        );
      }

      let analysisStatus: RunAnalysisStatus = 'completed';
      if (failedAnalysisCount === profileAnalyses.length && profileAnalyses.length > 0) {
        analysisStatus = 'failed';
      } else if (failedAnalysisCount > 0) {
        analysisStatus = 'partial';
      }

      const completedAt = new Date(Date.now()).toISOString();
      const totalAnalysisDurationMs = Number(
        Math.max(0, performance.now() - totalStartPerf).toFixed(2)
      );

      const stages = this.buildUpdatedStages({
        baseStages: run.stages,
        startedAt,
        completedAt,
        analysedSuccessCount,
        insufficientEvidenceCount,
        failedAnalysisCount,
        rankedProfileCount,
        totalProfiles: profileAnalyses.length,
        highRelevanceCount,
        modelId: provider.modelId,
        extractionPartial: run.status === 'partial',
        analysisStatus,
        zeroProfiles: false,
      });

      // Race condition guard: ensure dataset was not swapped mid-analysis
      const postDataset = this.datasetStore.getActiveDataset(sessionId, Date.now());
      if (!postDataset || postDataset.metadata.datasetId !== lockedDatasetId) {
        throw new AiEngineError(
          'DATASET_CHANGED_DURING_ANALYSIS',
          'The session dataset changed while AI analysis was running. Results were discarded to prevent stale mismatches.',
          409
        );
      }

      const validatedResult = RunAnalysisResultSchema.parse({
        analysisRunId,
        runId: run.runId,
        datasetId: run.datasetId,
        datasetName: run.datasetName,
        searchPhrase: run.searchPhrase,
        sourceType: run.sourceType,
        isSynthetic: run.isSynthetic,
        completenessBasis: run.coverage.completenessBasis,
        extractionCoverageDisclosure: run.coverage.coverageDisclosure,
        extractionStatus: run.status,
        status: analysisStatus,
        modelId: provider.modelId,
        modelRevision: provider.modelRevision,
        embeddingAlgorithm: provider.algorithm,
        embeddingDimension: provider.embeddingDimension,
        modelReadiness: provider.getReadiness(),
        isFallbackModel: provider.isFallback,
        prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
        rankingConfigVersion: RANKING_CONFIG_VERSION,
        totalExtractedProfiles: run.profiles.length,
        submittedProfileCount: run.profiles.length,
        analysedSuccessCount,
        insufficientEvidenceCount,
        failedAnalysisCount,
        rankedProfileCount,
        highRelevanceCount,
        moderateRelevanceCount,
        lowRelevanceCount,
        manualReviewCount,
        highRelevanceThreshold: highThreshold,
        moderateRelevanceThreshold: moderateThreshold,
        modelInitDurationMs,
        inferenceDurationMs,
        totalAnalysisDurationMs,
        startedAt,
        completedAt,
        warnings,
        error:
          analysisStatus === 'failed'
            ? 'All profile semantic inference attempts failed.'
            : null,
        profileAnalyses,
        stages,
      });

      return this.analysisStore.saveAnalysis(sessionId, validatedResult, Date.now());
    } finally {
      this.analysisStore.releaseAnalysisLock(sessionId);
    }
  }

  private buildUpdatedStages(params: {
    baseStages: readonly StageExecutionState[];
    startedAt: string;
    completedAt: string;
    analysedSuccessCount: number;
    insufficientEvidenceCount: number;
    failedAnalysisCount: number;
    rankedProfileCount: number;
    totalProfiles: number;
    highRelevanceCount: number;
    modelId: string;
    extractionPartial: boolean;
    analysisStatus: RunAnalysisStatus;
    zeroProfiles: boolean;
  }): StageExecutionState[] {
    const {
      baseStages,
      startedAt,
      completedAt,
      analysedSuccessCount,
      insufficientEvidenceCount,
      failedAnalysisCount,
      rankedProfileCount,
      totalProfiles,
      highRelevanceCount,
      modelId,
      extractionPartial,
      analysisStatus,
      zeroProfiles,
    } = params;

    // Preserve Stages 01–03 untouched from Phase 05 extraction truth!
    const stage1 = baseStages[0];
    const stage2 = baseStages[1];
    const stage3 = baseStages[2];

    const stage4Status =
      analysisStatus === 'failed'
        ? 'failed'
        : analysisStatus === 'partial'
        ? 'partial'
        : 'completed';

    const stage4: StageExecutionState = {
      stageId: 'ai_analysis',
      status: stage4Status,
      startedAt,
      finishedAt: completedAt,
      recordCount: analysedSuccessCount,
      sourceMetadata: zeroProfiles
        ? 'No profiles to analyse'
        : `${modelId} · ${analysedSuccessCount}/${totalProfiles} scored`,
      completenessNote: zeroProfiles
        ? 'Completed cleanly with 0 extracted profiles'
        : `${analysedSuccessCount} scored · ${insufficientEvidenceCount} insufficient context · ${failedAnalysisCount} failed`,
      warning:
        failedAnalysisCount > 0
          ? `${failedAnalysisCount} profile analyses failed`
          : insufficientEvidenceCount > 0
          ? `${insufficientEvidenceCount} profile(s) routed to manual review due to insufficient context`
          : null,
      error: analysisStatus === 'failed' ? 'AI semantic inference failed.' : null,
      retryEligible: analysisStatus === 'failed' || analysisStatus === 'partial',
    };

    const stage5Status =
      analysisStatus === 'failed'
        ? 'failed'
        : analysisStatus === 'partial'
        ? 'partial'
        : 'completed';

    const stage5: StageExecutionState = {
      stageId: 'ranking',
      status: stage5Status,
      startedAt: completedAt,
      finishedAt: completedAt,
      recordCount: rankedProfileCount,
      sourceMetadata: zeroProfiles
        ? '0 ranked profiles'
        : `${rankedProfileCount} ranked · ${highRelevanceCount} high relevance`,
      completenessNote: zeroProfiles
        ? 'No candidates available to rank'
        : `Deterministic ordering by unrounded score, confidence, and stable ID (${RANKING_CONFIG_VERSION})`,
      warning:
        extractionPartial
          ? 'Rankings cover available extracted commenters only (source coverage partial).'
          : null,
      error: analysisStatus === 'failed' ? 'Ranking skipped after analysis failure.' : null,
      retryEligible: analysisStatus === 'failed',
    };

    const stage6Status =
      analysisStatus === 'failed'
        ? 'partial'
        : extractionPartial || analysisStatus === 'partial'
        ? 'partial'
        : 'completed';

    const stage6: StageExecutionState = {
      stageId: 'results',
      status: stage6Status,
      startedAt: completedAt,
      finishedAt: completedAt,
      recordCount: totalProfiles,
      sourceMetadata: zeroProfiles
        ? '0 profiles · Empty completed run'
        : `${rankedProfileCount} ranked · ${insufficientEvidenceCount + failedAnalysisCount} unranked`,
      completenessNote:
        extractionPartial
          ? 'Ranked results available for extracted commenters (source coverage remains partial)'
          : 'Ranked results and source-grounded evidence available in People Explorer',
      warning: null,
      error: null,
      retryEligible: false,
    };

    return [stage1, stage2, stage3, stage4, stage5, stage6];
  }
}
