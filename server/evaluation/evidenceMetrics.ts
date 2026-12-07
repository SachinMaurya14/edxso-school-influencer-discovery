import { RANKING_DIMENSION_WEIGHTS } from '../../shared/aiSchemas.ts';
import type {
  EvaluationRecord,
  EvidenceIntegrityEvaluation,
  ExtractionAndIdentityEvaluation,
} from '../../shared/evaluationSchemas.ts';
import type {
  CanonicalCommentRecord,
  CanonicalPostRecord,
  CanonicalProfileRecord,
} from '../../shared/providerSchemas.ts';
import { BoundedAnalysisStore } from '../ai/analysisStore.ts';
import { AiModelRegistry } from '../ai/modelRegistry.ts';
import { SemanticRankingService } from '../ai/rankingService.ts';
import type { EmbeddingProvider } from '../ai/types.ts';
import { BoundedDatasetStore } from '../data/datasetStore.ts';
import { buildSyntheticProvenance } from '../data/provenance.ts';
import type { ValidatedDatasetBundle } from '../data/validation.ts';
import { DiscoveryService } from '../discovery/discoveryService.ts';
import { BoundedRunStore } from '../discovery/runStore.ts';
import { ProviderRegistry } from '../providers/providerRegistry.ts';
import type { EvaluationConvertedProfile } from './hybridEvaluator.ts';
import type { ModelCandidatePrediction } from './types.ts';

function normalizeExcerptForMatch(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function stripTrailingEllipsis(excerpt: string): string {
  return excerpt.endsWith('…') || excerpt.endsWith('...')
    ? excerpt.replace(/(?:…|\.\.\.)$/, '').trim()
    : excerpt.trim();
}

/**
 * Audits every M3 ProfileAiAnalysis for strict source grounding, excerpt resolution,
 * missing-field non-fabrication, comment-only relationship non-inflation, and exact
 * weighted-score reconciliation (tolerance <= 1e-4).
 */
export function evaluateEvidenceIntegrity(params: {
  records: readonly EvaluationRecord[];
  m3Predictions: readonly ModelCandidatePrediction[];
  convertedByRecordId: ReadonlyMap<string, EvaluationConvertedProfile>;
}): EvidenceIntegrityEvaluation {
  const { records, m3Predictions, convertedByRecordId } = params;
  const recordById = new Map(records.map((r) => [r.recordId, r]));

  let totalEvidenceReferences = 0;
  let resolvedReferences = 0;
  let unresolvedReferences = 0;
  let invalidSourceExcerpts = 0;
  let scoreReconciliationDiscrepancies = 0;
  let maxScoreReconciliationError = 0;
  let unsupportedStructuredClaimsDetected = 0;
  let missingFieldFabricationsDetected = 0;
  let commentOnlyRelationshipClaimsDetected = 0;
  let recordsRequiringManualExplanationReview = 0;

  const reviewCandidates: Array<{
    bucket: 'high' | 'moderate' | 'low' | 'unranked';
    item: EvidenceIntegrityEvaluation['sampleReview'][number];
  }> = [];

  for (const pred of m3Predictions) {
    const analysis = pred.analysis;
    const rec = recordById.get(pred.recordId);
    const converted = convertedByRecordId.get(pred.recordId);
    if (!analysis || !rec || !converted) continue;

    let allRefsResolved = true;
    const validRefIds = new Set<string>();
    for (const ref of analysis.evidenceReferences) {
      totalEvidenceReferences += 1;
      validRefIds.add(ref.id);

      let sourceValue: string | null = null;
      if (ref.sourceRecordType === 'profile') {
        if (ref.sourceField === 'currentRole') sourceValue = converted.profile.currentRole;
        else if (ref.sourceField === 'organisation') sourceValue = converted.profile.organisation;
        else if (ref.sourceField === 'headlineOrSummary')
          sourceValue = converted.profile.headlineOrSummary;
        else if (ref.sourceField === 'professionalEvidence')
          sourceValue = converted.profile.professionalEvidence;
      } else if (ref.sourceRecordType === 'comment') {
        const matchedComment = converted.comments.find((c) => c.id === ref.sourceRecordId);
        sourceValue = matchedComment?.content ?? null;
      }

      if (!sourceValue) {
        unresolvedReferences += 1;
        allRefsResolved = false;
      } else {
        resolvedReferences += 1;
        const normSource = normalizeExcerptForMatch(sourceValue);
        const normExcerpt = stripTrailingEllipsis(normalizeExcerptForMatch(ref.excerpt));
        if (normExcerpt.length > 0 && !normSource.includes(normExcerpt)) {
          invalidSourceExcerpts += 1;
          allRefsResolved = false;
        }
      }
    }

    for (const dim of analysis.dimensions) {
      for (const id of dim.evidenceRefIds) {
        if (!validRefIds.has(id)) {
          unsupportedStructuredClaimsDetected += 1;
          allRefsResolved = false;
        }
      }
    }

    let scoreReconciled = true;
    if (analysis.status === 'completed' && analysis.unroundedRelevanceScore !== null) {
      const recomputed = analysis.dimensions.reduce((sum, dim) => {
        const w = RANKING_DIMENSION_WEIGHTS[dim.key];
        const expectedContribution =
          dim.normalizedValue !== null ? dim.normalizedValue * w * 100 : 0;
        return sum + expectedContribution;
      }, 0);
      const diff = Math.abs(recomputed - analysis.unroundedRelevanceScore);
      if (diff > maxScoreReconciliationError) {
        maxScoreReconciliationError = diff;
      }
      if (diff > 1e-4) {
        scoreReconciliationDiscrepancies += 1;
        scoreReconciled = false;
      }
    } else if (analysis.unroundedRelevanceScore !== null || analysis.relevanceScore !== null) {
      scoreReconciliationDiscrepancies += 1;
      scoreReconciled = false;
    }

    if (!rec.currentRole && /role\s+listed\s+as\s+"/i.test(analysis.explanation)) {
      missingFieldFabricationsDetected += 1;
    }
    if (
      !rec.organisation &&
      analysis.evidenceReferences.every((r) => r.sourceField !== 'organisation')
    ) {
      const combinedSource = `${rec.currentRole ?? ''} ${rec.headlineOrSummary ?? ''} ${rec.professionalEvidence ?? ''}`;
      if (combinedSource.trim().length < 12 && analysis.status === 'completed') {
        missingFieldFabricationsDetected += 1;
      }
    }

    if (
      rec.sliceTags.includes('insufficient_context') &&
      analysis.status === 'completed' &&
      analysis.relevanceBand === 'high'
    ) {
      commentOnlyRelationshipClaimsDetected += 1;
    }

    if (analysis.manualReviewRecommended || !allRefsResolved || !scoreReconciled) {
      recordsRequiringManualExplanationReview += 1;
    }

    const bucket: 'high' | 'moderate' | 'low' | 'unranked' =
      analysis.status !== 'completed'
        ? 'unranked'
        : analysis.relevanceBand === 'high'
        ? 'high'
        : analysis.relevanceBand === 'moderate'
        ? 'moderate'
        : 'low';

    reviewCandidates.push({
      bucket,
      item: {
        recordId: rec.recordId,
        scenarioId: rec.scenarioId,
        expectedGrade: rec.expectedRelevanceGrade,
        predictedBand: analysis.relevanceBand,
        predictedScore: analysis.relevanceScore,
        predictedCategory: analysis.primaryCategoryLabel,
        evidenceConfidenceIndex: analysis.evidenceConfidence.index,
        explanation: analysis.explanation,
        referenceCount: analysis.evidenceReferences.length,
        allReferencesResolved: allRefsResolved,
        scoreReconciled,
        automatedObservation:
          allRefsResolved && scoreReconciled
            ? 'All evidence references resolved to verbatim source text and weighted score reconciled within 1e-4.'
            : 'Reference resolution or score reconciliation issue detected; inspect source fields.',
      },
    });
  }

  const sampleReview: EvidenceIntegrityEvaluation['sampleReview'] = [];
  for (const bucket of ['high', 'moderate', 'low', 'unranked'] as const) {
    const matches = reviewCandidates.filter((c) => c.bucket === bucket).slice(0, 3);
    for (const m of matches) sampleReview.push(m.item);
  }

  return {
    evaluatedAnalysesCount: m3Predictions.length,
    totalEvidenceReferences,
    resolvedReferences,
    unresolvedReferences,
    invalidSourceExcerpts,
    scoreReconciliationDiscrepancies,
    maxScoreReconciliationError: Number(maxScoreReconciliationError.toFixed(6)),
    unsupportedStructuredClaimsDetected,
    missingFieldFabricationsDetected,
    commentOnlyRelationshipClaimsDetected,
    recordsRequiringManualExplanationReview,
    sampleReview,
    methodologyNote:
      'Automated programmatic verification across 100% of held-out M3 analyses checking verbatim source-excerpt grounding, evidence reference resolution, dimension-weight score reconciliation (tolerance 1e-4), non-fabrication of missing fields, and comment-only abstention discipline. Automated checks complement rather than replace human domain inspection.',
  };
}

function makePairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function getAllPairsFromGroups(groups: readonly (readonly string[])[]): Set<string> {
  const pairs = new Set<string>();
  for (const group of groups) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        pairs.add(makePairKey(group[i], group[j]));
      }
    }
  }
  return pairs;
}

function buildIndependentExtractionBundle(refTimeMs: number, executedAt: string): ValidatedDatasetBundle {
  const provenance = buildSyntheticProvenance({
    sourceName: 'Phase 09 Independent Extraction & Identity Verification Suite',
    ingestedAt: executedAt,
    sourceRetrievedAt: executedAt,
  });
  const importProvenance = {
    ...provenance,
    sourceType: 'authorised_import' as const,
    providerId: 'authorised_import' as const,
    providerLabel: 'Independent Extraction Verification Suite',
    authorisationStatus: 'user_asserted' as const,
    completenessBasis: 'user_asserted' as const,
  };

  const posts: CanonicalPostRecord[] = [
    ...[1, 2, 3, 4, 5, 6].map((idx): CanonicalPostRecord => ({
      id: `ext-post-${idx}`,
      sourcePostId: `ext-src-post-${idx}`,
      originalUrl: `https://synthetic-eval.invalid/posts/ext-${idx}`,
      canonicalUrl: `https://synthetic-eval.invalid/posts/ext-${idx}`,
      authorName: `Synthetic Author ${idx}`,
      authorProfileUrl: null,
      publishedAt: new Date(refTimeMs - idx * 24 * 60 * 60 * 1000).toISOString(),
      contentSnippet: `School curriculum procurement benchmark update #${idx} for K12 school leadership teams.`,
      topicTags: ['school curriculum procurement'],
      knownCommentTotal: idx === 1 ? 8 : idx === 2 ? 4 : 2,
      retrievedCommentCount: idx === 1 ? 4 : idx === 2 ? 4 : 2,
      commentCompleteness: idx === 1 ? 'partial' : 'complete',
      completenessNote: idx === 1 ? 'Only 4 of 8 comments accessible in source snapshot.' : null,
      provenance: importProvenance,
    })),
    {
      id: 'ext-post-boundary-30d',
      sourcePostId: 'ext-src-post-boundary',
      originalUrl: 'https://synthetic-eval.invalid/posts/boundary',
      canonicalUrl: 'https://synthetic-eval.invalid/posts/boundary',
      authorName: 'Boundary Author',
      authorProfileUrl: null,
      publishedAt: new Date(refTimeMs - 30 * 24 * 60 * 60 * 1000).toISOString(),
      contentSnippet: 'School curriculum procurement boundary post exactly at 30d window.',
      topicTags: [],
      knownCommentTotal: 1,
      retrievedCommentCount: 1,
      commentCompleteness: 'complete',
      completenessNote: null,
      provenance: importProvenance,
    },
    {
      id: 'ext-post-stale',
      sourcePostId: 'ext-src-post-stale',
      originalUrl: 'https://synthetic-eval.invalid/posts/stale',
      canonicalUrl: 'https://synthetic-eval.invalid/posts/stale',
      authorName: 'Stale Author',
      authorProfileUrl: null,
      publishedAt: new Date(refTimeMs - 45 * 24 * 60 * 60 * 1000).toISOString(),
      contentSnippet: 'School curriculum procurement archive from 45 days ago.',
      topicTags: [],
      knownCommentTotal: 2,
      retrievedCommentCount: 2,
      commentCompleteness: 'complete',
      completenessNote: null,
      provenance: importProvenance,
    },
    {
      id: 'ext-post-offtopic-1',
      sourcePostId: 'ext-src-off-1',
      originalUrl: 'https://synthetic-eval.invalid/posts/off-1',
      canonicalUrl: 'https://synthetic-eval.invalid/posts/off-1',
      authorName: 'Offtopic Author 1',
      authorProfileUrl: null,
      publishedAt: new Date(refTimeMs - 2 * 60 * 60 * 1000).toISOString(),
      contentSnippet: 'Maritime shipping container fleet telemetry standards.',
      topicTags: [],
      knownCommentTotal: 1,
      retrievedCommentCount: 1,
      commentCompleteness: 'complete',
      completenessNote: null,
      provenance: importProvenance,
    },
    {
      id: 'ext-post-offtopic-2',
      sourcePostId: 'ext-src-off-2',
      originalUrl: 'https://synthetic-eval.invalid/posts/off-2',
      canonicalUrl: 'https://synthetic-eval.invalid/posts/off-2',
      authorName: 'Offtopic Author 2',
      authorProfileUrl: null,
      publishedAt: new Date(refTimeMs - 3 * 60 * 60 * 1000).toISOString(),
      contentSnippet: 'Residential mortgage underwriting automation checklist.',
      topicTags: [],
      knownCommentTotal: 1,
      retrievedCommentCount: 1,
      commentCompleteness: 'complete',
      completenessNote: null,
      provenance: importProvenance,
    },
  ];

  const comments: CanonicalCommentRecord[] = [
    {
      id: 'ec-1',
      sourceCommentId: 'src-ec-1',
      postId: 'ext-post-1',
      commenterProfileId: 'ep-a1',
      commenterSourceId: 'sp-a',
      publishedAt: new Date(refTimeMs - 10_000).toISOString(),
      content: 'District literacy audit starts next month.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    // Exact duplicate of ec-1 (same sourceCommentId)
    {
      id: 'ec-1-dup',
      sourceCommentId: 'src-ec-1',
      postId: 'ext-post-1',
      commenterProfileId: 'ep-a1',
      commenterSourceId: 'sp-a',
      publishedAt: new Date(refTimeMs - 10_000).toISOString(),
      content: 'District literacy audit starts next month.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-2',
      sourceCommentId: 'src-ec-2',
      postId: 'ext-post-1',
      commenterProfileId: 'ep-a2',
      commenterSourceId: 'sp-a',
      publishedAt: new Date(refTimeMs - 9_000).toISOString(),
      content: 'Follow-up note on procurement rubrics.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-3',
      sourceCommentId: 'src-ec-3',
      postId: 'ext-post-1',
      commenterProfileId: 'ep-b1',
      commenterSourceId: 'sp-b',
      publishedAt: new Date(refTimeMs - 8_000).toISOString(),
      content: 'Our academy trust checks accessibility compliance first.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-4',
      sourceCommentId: 'src-ec-4',
      postId: 'ext-post-1',
      commenterProfileId: 'ep-c1',
      commenterSourceId: 'sp-c',
      publishedAt: new Date(refTimeMs - 7_000).toISOString(),
      content: 'Comparing annual renewal terms for high schools.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-5',
      sourceCommentId: 'src-ec-5',
      postId: 'ext-post-2',
      commenterProfileId: 'ep-b2',
      commenterSourceId: 'sp-b-alt',
      publishedAt: new Date(refTimeMs - 6_000).toISOString(),
      content: 'Second comment via mobile URL variant.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-6',
      sourceCommentId: 'src-ec-6',
      postId: 'ext-post-2',
      commenterProfileId: 'ep-c2',
      commenterSourceId: 'sp-c2',
      publishedAt: new Date(refTimeMs - 5_000).toISOString(),
      content: 'Different person sharing the same display name.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-7',
      sourceCommentId: 'src-ec-7',
      postId: 'ext-post-2',
      commenterProfileId: 'ep-conflict-1',
      commenterSourceId: 'sp-shared-conflict',
      publishedAt: new Date(refTimeMs - 4_000).toISOString(),
      content: 'Conflicting source ID record 1.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-8',
      sourceCommentId: 'src-ec-8',
      postId: 'ext-post-2',
      commenterProfileId: 'ep-conflict-2',
      commenterSourceId: 'sp-shared-conflict',
      publishedAt: new Date(refTimeMs - 3_000).toISOString(),
      content: 'Conflicting source ID record 2 with different URL.',
      parentCommentId: null,
      provenance: importProvenance,
    },
    {
      id: 'ec-9-unresolved',
      sourceCommentId: 'src-ec-9',
      postId: 'ext-post-3',
      commenterProfileId: 'ep-missing-profile',
      commenterSourceId: null,
      publishedAt: new Date(refTimeMs - 2_000).toISOString(),
      content: 'Comment whose profile record was omitted by the source.',
      parentCommentId: null,
      provenance: importProvenance,
    },
  ];

  const makeProfile = (
    id: string,
    sourceProfileId: string | null,
    url: string,
    canonicalUrl: string | null,
    name: string,
    role: string
  ): CanonicalProfileRecord => ({
    id,
    sourceProfileId,
    originalProfileUrl: url,
    canonicalProfileUrl: canonicalUrl,
    name,
    currentRole: role,
    organisation: 'Synthetic School District',
    location: 'Austin, TX',
    headlineOrSummary: role,
    professionalEvidence: null,
    dataCompleteness: {
      hasRole: true,
      hasOrganisation: true,
      hasLocation: true,
      hasSummary: true,
      missingFields: [],
    },
    provenance: importProvenance,
  });

  const profiles: CanonicalProfileRecord[] = [
    makeProfile(
      'ep-a1',
      'sp-a',
      'https://www.linkedin.com/in/synthetic-elena-mendez/?utm_source=share',
      'https://www.linkedin.com/in/synthetic-elena-mendez',
      'Elena Mendez',
      'K12 Curriculum Director'
    ),
    makeProfile(
      'ep-a2',
      'sp-a',
      'https://linkedin.com/in/synthetic-elena-mendez/',
      'https://www.linkedin.com/in/synthetic-elena-mendez',
      'Elena Mendez',
      'K12 Curriculum Director'
    ),
    makeProfile(
      'ep-b1',
      'sp-b',
      'https://www.linkedin.com/in/synthetic-tariq-nasser/',
      'https://www.linkedin.com/in/synthetic-tariq-nasser',
      'Tariq Nasser',
      'Trust Operations Director'
    ),
    makeProfile(
      'ep-b2',
      'sp-b-alt',
      'https://m.linkedin.com/in/synthetic-tariq-nasser?trk=public',
      'https://www.linkedin.com/in/synthetic-tariq-nasser',
      'Tariq Nasser',
      'Trust Operations Director'
    ),
    makeProfile(
      'ep-c1',
      'sp-c',
      'https://www.linkedin.com/in/synthetic-jordan-taylor-principal',
      'https://www.linkedin.com/in/synthetic-jordan-taylor-principal',
      'Jordan Taylor',
      'High School Principal'
    ),
    makeProfile(
      'ep-c2',
      'sp-c2',
      'https://www.linkedin.com/in/synthetic-jordan-taylor-architect',
      'https://www.linkedin.com/in/synthetic-jordan-taylor-architect',
      'Jordan Taylor',
      'Commercial Software Architect'
    ),
    makeProfile(
      'ep-conflict-1',
      'sp-shared-conflict',
      'https://www.linkedin.com/in/synthetic-conflict-one',
      'https://www.linkedin.com/in/synthetic-conflict-one',
      'Samira Patel',
      'District Technology Lead'
    ),
    makeProfile(
      'ep-conflict-2',
      'sp-shared-conflict',
      'https://www.linkedin.com/in/synthetic-conflict-two',
      'https://www.linkedin.com/in/synthetic-conflict-two',
      'Samira Patel',
      'Regional Procurement Advisor'
    ),
  ];

  const completenessBreakdown = {
    complete: posts.filter((p) => p.commentCompleteness === 'complete').length,
    partial: posts.filter((p) => p.commentCompleteness === 'partial').length,
    unknown: 0,
    unavailable: 0,
  };
  return {
    metadata: {
      datasetId: 'eval-extraction-suite-v1',
      schemaVersion: '1.0.0',
      datasetName: 'Phase 09 Independent Extraction Suite',
      sourceType: 'authorised_import',
      providerId: 'authorised_import',
      providerLabel: 'Independent Extraction Verification Suite',
      isSynthetic: true,
      authorisationStatus: 'user_asserted',
      authorisationDeclaration: 'Independent synthetic extraction benchmark.',
      completenessBasis: 'user_asserted',
      importedAt: executedAt,
      sourceRetrievedAt: executedAt,
      sourceDescription: 'Independent synthetic dataset verifying post selection, comment extraction, and identity resolution.',
      referenceTimestamp: new Date(refTimeMs).toISOString(),
      dateStrategyNote: 'Anchored to evaluation harness reference timestamp.',
      postCount: posts.length,
      commentCount: comments.length,
      profileCount: profiles.length,
      relationshipCount: 0,
      supportedTopics: ['School governance partnerships'],
      completenessBreakdown,
      validationStatus: 'valid',
      warningCount: 0,
      warnings: [],
      estimatedMemoryBytes: 18_000,
      retentionNote: 'Ephemeral evaluation harness dataset.',
    },
    posts,
    comments,
    profiles,
    relationships: [],
    validationReport: {
      valid: true,
      format: 'json',
      datasetName: 'Phase 09 Independent Extraction Suite',
      schemaVersion: '1.0.0',
      fileSizeBytes: 12_000,
      totalInputRecords: posts.length + comments.length + profiles.length,
      validRecords: posts.length + comments.length + profiles.length,
      invalidRecords: 0,
      errorCount: 0,
      warningCount: 0,
      duplicateSourceRecordCount: 0,
      acceptedPostCount: posts.length,
      acceptedCommentCount: comments.length,
      acceptedProfileCount: profiles.length,
      missingFieldStats: {
        missingRole: 0,
        missingOrganisation: 0,
        missingLocation: 0,
        missingSummary: 0,
        missingCommentTimestamp: 0,
        missingKnownCommentTotal: 0,
      },
      completenessBreakdown,
      referentialIntegrityErrors: 0,
      metadataConflicts: 0,
      completenessWarnings: 0,
      diagnostics: [],
      diagnosticsTruncated: false,
      policy: 'atomic_strict',
    },
  };
}

/**
 * Evaluates EDXSO's extraction, post selection, comment deduplication, pairwise identity
 * resolution, and live K12 B2B Sales baseline regression using an independent synthetic
 * extraction verification suite + the real production discovery/ranking services.
 */
export async function evaluateExtractionAndIdentity(params: {
  provider: EmbeddingProvider;
}): Promise<ExtractionAndIdentityEvaluation> {
  const executedAt = new Date().toISOString();
  const refTimeMs = Date.now();

  // --- 1. Independent Extraction & Identity Verification Suite via real DiscoveryService ---
  const suiteDatasetStore = new BoundedDatasetStore();
  const suiteRunStore = new BoundedRunStore(suiteDatasetStore);
  const suiteRegistry = new ProviderRegistry(suiteDatasetStore);
  const suiteDiscovery = new DiscoveryService(suiteRegistry, suiteDatasetStore, suiteRunStore);
  const suiteSessionId = 'eval-suite-session';

  const suiteBundle = buildIndependentExtractionBundle(refTimeMs, executedAt);
  suiteDatasetStore.setActiveDataset(suiteSessionId, suiteBundle, refTimeMs);

  const mainRun = await suiteDiscovery.executeDiscovery(
    suiteSessionId,
    {
      searchPhrase: 'School curriculum procurement',
      providerPreference: 'authorised_import',
      datasetId: suiteBundle.metadata.datasetId,
      recencyWindow: '30d',
      customDateRange: null,
      targetPostCount: 5,
      matchingMode: 'strict_phrase',
      runAiAnalysis: false,
      requestId: 'eval-suite-main',
    },
    { nowMs: refTimeMs, pageSize: 3 } // force multi-page traversal!
  );

  const expectedTop5 = new Set([
    'ext-post-1',
    'ext-post-2',
    'ext-post-3',
    'ext-post-4',
    'ext-post-5',
  ]);
  const retrievedRelevantPosts = mainRun.posts.filter((p) => expectedTop5.has(p.id)).length;
  const fivePostCapEnforced =
    mainRun.posts.length === 5 && mainRun.counts.eligibleMatchingPosts === 7;

  // 7d recency window check
  const run7d = await suiteDiscovery.executeDiscovery(
    suiteSessionId,
    {
      searchPhrase: 'School curriculum procurement',
      providerPreference: 'authorised_import',
      datasetId: suiteBundle.metadata.datasetId,
      recencyWindow: '7d',
      customDateRange: null,
      targetPostCount: 5,
      matchingMode: 'strict_phrase',
      runAiAnalysis: false,
      requestId: 'eval-suite-7d',
    },
    { nowMs: refTimeMs }
  );
  const recencyBoundaryVerified =
    run7d.counts.eligibleMatchingPosts === 6 &&
    !run7d.posts.some((p) => p.id === 'ext-post-stale' || p.id === 'ext-post-boundary-30d');

  // Zero-match check
  const runZero = await suiteDiscovery.executeDiscovery(
    suiteSessionId,
    {
      searchPhrase: 'nonexistent quantum aquaculture phrase',
      providerPreference: 'authorised_import',
      datasetId: suiteBundle.metadata.datasetId,
      recencyWindow: '30d',
      customDateRange: null,
      targetPostCount: 5,
      matchingMode: 'strict_phrase',
      runAiAnalysis: false,
      requestId: 'eval-suite-zero',
    },
    { nowMs: refTimeMs }
  );
  const zeroMatchHandled =
    runZero.posts.length === 0 &&
    runZero.counts.eligibleMatchingPosts === 0 &&
    runZero.status === 'extraction_complete';

  // Insufficient (<5) matching posts check
  const smallBundle: ValidatedDatasetBundle = {
    ...suiteBundle,
    metadata: {
      ...suiteBundle.metadata,
      datasetId: 'eval-extraction-suite-small',
      postCount: 2,
    },
    posts: suiteBundle.posts.slice(0, 2),
  };
  suiteDatasetStore.setActiveDataset(suiteSessionId, smallBundle, Date.now());
  const runInsufficient = await suiteDiscovery.executeDiscovery(
    suiteSessionId,
    {
      searchPhrase: 'School curriculum procurement',
      providerPreference: 'authorised_import',
      datasetId: smallBundle.metadata.datasetId,
      recencyWindow: '30d',
      customDateRange: null,
      targetPostCount: 5,
      matchingMode: 'strict_phrase',
      runAiAnalysis: false,
      requestId: 'eval-suite-insufficient',
    },
    { nowMs: Date.now() }
  );
  const insufficientPostsHandled =
    runInsufficient.posts.length === 2 &&
    runInsufficient.warnings.some((w) => w.toLowerCase().includes('fewer than') || w.includes('2'));

  // Pairwise identity resolution evaluation on mainRun
  const expectedPairs = getAllPairsFromGroups([
    ['ep-a1', 'ep-a2'],
    ['ep-b1', 'ep-b2'],
  ]);
  const predictedPairs = getAllPairsFromGroups(
    mainRun.profiles.map((p) => p.sourceRecordIds)
  );

  let truePositivePairs = 0;
  let falseMerges = 0;
  for (const pair of predictedPairs) {
    if (expectedPairs.has(pair)) truePositivePairs += 1;
    else falseMerges += 1;
  }
  let missedMerges = 0;
  for (const pair of expectedPairs) {
    if (!predictedPairs.has(pair)) missedMerges += 1;
  }

  const pairwisePrecision =
    predictedPairs.size > 0 ? Number((truePositivePairs / predictedPairs.size).toFixed(4)) : 1;
  const pairwiseRecall =
    expectedPairs.size > 0 ? Number((truePositivePairs / expectedPairs.size).toFixed(4)) : 1;
  const pairwiseF1 =
    pairwisePrecision + pairwiseRecall > 0
      ? Number(((2 * pairwisePrecision * pairwiseRecall) / (pairwisePrecision + pairwiseRecall)).toFixed(4))
      : 0;

  const urlVariantsResolved =
    predictedPairs.has(makePairKey('ep-a1', 'ep-a2')) &&
    predictedPairs.has(makePairKey('ep-b1', 'ep-b2'));
  const distinctNamesakesSeparated = !predictedPairs.has(makePairKey('ep-c1', 'ep-c2'));
  const conflictingIdsIsolated = !predictedPairs.has(makePairKey('ep-conflict-1', 'ep-conflict-2'));
  const unresolvedIdentitiesSeparated = mainRun.unresolvedCommenters.length === 1;

  const resolvedProfileIdSet = new Set(mainRun.profiles.map((p) => p.id));
  const selectedPostIdSet = new Set(mainRun.posts.map((p) => p.id));
  let referentialIntegrityErrors = 0;
  for (const rel of mainRun.relationships) {
    if (!resolvedProfileIdSet.has(rel.resolvedProfileId) || !selectedPostIdSet.has(rel.postId)) {
      referentialIntegrityErrors += 1;
    }
  }
  const post1Record = mainRun.posts.find((p) => p.id === 'ext-post-1');
  const partialCoveragePreserved = post1Record?.commentCompleteness === 'partial';
  const paginationVerified =
    mainRun.coverage.paginationComplete &&
    mainRun.coverage.postsEvaluatedPages >= 3 &&
    mainRun.coverage.commentsEvaluatedPages >= 3;

  // --- 2. Live K12 B2B Sales Baseline Regression Check via ACTUAL Production Services ---
  const tempDatasetStore = new BoundedDatasetStore();
  const tempRunStore = new BoundedRunStore(tempDatasetStore);
  const tempAnalysisStore = new BoundedAnalysisStore(tempDatasetStore, tempRunStore);
  const providerRegistry = new ProviderRegistry(tempDatasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, tempDatasetStore, tempRunStore);
  const aiRegistry = new AiModelRegistry();
  const rankingService = new SemanticRankingService(
    aiRegistry,
    tempDatasetStore,
    tempRunStore,
    tempAnalysisStore
  );

  const evalSessionId = 'eval-regression-session';
  const loadedFixture = providerRegistry.testProvider.activateForSession(evalSessionId, Date.now());

  const k12Run = await discoveryService.executeDiscovery(evalSessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    datasetId: loadedFixture.metadata.datasetId,
    recencyWindow: '30d',
    customDateRange: null,
    targetPostCount: 5,
    matchingMode: 'strict_phrase',
    runAiAnalysis: true,
    requestId: 'eval-k12-regression',
  });

  const k12Analysis = await rankingService.analyseRun(evalSessionId, k12Run.runId, {
    providerOverride: params.provider,
  });

  const matchesExpectedBaseline =
    loadedFixture.posts.length === 21 &&
    loadedFixture.comments.length === 101 &&
    loadedFixture.profiles.length === 54 &&
    k12Run.posts.length === 5 &&
    k12Run.comments.length === 41 &&
    k12Run.profiles.length === 34 &&
    k12Run.relationships.length === 39 &&
    k12Analysis.rankedProfileCount === 33 &&
    k12Analysis.insufficientEvidenceCount === 1 &&
    k12Run.coverage.retrievedWithinKnownDenominator === 34 &&
    k12Run.coverage.knownTotalDenominator === 47 &&
    k12Run.status === 'partial';

  const accessibleSourceComments = 9; // 10 raw events - 1 exact duplicate
  const availableCommentRecall = Number(
    Math.min(1, mainRun.comments.length / accessibleSourceComments).toFixed(4)
  );

  return {
    executedAt,
    suiteName: 'EDXSO Independent Extraction, Identity Resolution & K12 Regression Suite',
    postRetrieval: {
      expectedRelevantPosts: 5,
      retrievedRelevantPosts,
      totalRetrievedPosts: mainRun.posts.length,
      precision:
        mainRun.posts.length > 0
          ? Number((retrievedRelevantPosts / mainRun.posts.length).toFixed(4))
          : 0,
      recall: Number((retrievedRelevantPosts / 5).toFixed(4)),
      fivePostCapEnforced,
      insufficientPostsHandled,
      zeroMatchHandled,
      recencyBoundaryVerified,
      paginationVerified,
    },
    commentExtraction: {
      accessibleSourceComments,
      retrievedUniqueComments: mainRun.comments.length,
      duplicateEventsRemoved: mainRun.counts.duplicateCommentEvents,
      availableCommentRecall,
      partialCoveragePreserved,
    },
    identityResolution: {
      expectedSameEntityPairs: expectedPairs.size,
      predictedSameEntityPairs: predictedPairs.size,
      truePositivePairs,
      falseMerges,
      missedMerges,
      pairwisePrecision,
      pairwiseRecall,
      pairwiseF1,
      urlVariantsResolved,
      distinctNamesakesSeparated,
      conflictingIdsIsolated,
      unresolvedIdentitiesSeparated,
      referentialIntegrityErrors,
    },
    k12BaselineRegression: {
      sourcePosts: loadedFixture.posts.length,
      sourceComments: loadedFixture.comments.length,
      sourceProfiles: loadedFixture.profiles.length,
      selectedPosts: k12Run.posts.length,
      retrievedComments: k12Run.comments.length,
      resolvedProfiles: k12Run.profiles.length,
      relationships: k12Run.relationships.length,
      rankedProfiles: k12Analysis.rankedProfileCount,
      unrankedProfiles:
        k12Analysis.insufficientEvidenceCount + k12Analysis.failedAnalysisCount,
      supportedCoverageNumerator: k12Run.coverage.retrievedWithinKnownDenominator,
      supportedCoverageDenominator: k12Run.coverage.knownTotalDenominator ?? 0,
      supportedCoveragePercent: k12Run.coverage.supportedCoveragePercent,
      status: k12Run.status,
      matchesExpectedBaseline,
    },
    methodologyNote:
      'Executes an independent synthetic extraction/identity verification suite through the real production DiscoveryService (with multi-page traversal pageSize=3, testing 5-post cap, recency boundaries, zero-match, <5 posts, duplicate comment removal, partial coverage, URL normalization, namesake separation, conflicting source IDs, unresolved commenters, and referential integrity) plus a live end-to-end regression run on the Phase 04 K12 B2B Sales synthetic fixture.',
  };
}
