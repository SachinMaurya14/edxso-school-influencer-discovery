import { performance } from 'node:perf_hooks';
import type { ProfileAiAnalysis, RunAnalysisResult } from '../../shared/aiSchemas.ts';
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
  MAX_EXPORT_BYTES,
  type ExportPreviewResponse,
  type ExportRequest,
} from '../../shared/exportSchemas.ts';
import type { ProfileReviewDecision } from '../../shared/schemas.ts';
import {
  filterAndSortRankedItems,
  getEffectiveReviewStatus,
  type RankedProfileEntry,
  type RankingsSortKey,
} from '../ai/resultsIntelligence.ts';
import { buildRelationshipId } from '../intelligence/networkService.ts';
import { serializeCsvTable, type CsvCellValue } from './csvSerializer.ts';
import {
  ExportServiceError,
  assertExportWithinSizeLimit,
  buildSafeExportFilename,
  generateExportId,
} from './exportValidation.ts';
import { buildCompleteJsonExportObject } from './jsonSerializer.ts';

interface ResolvedExportPopulation {
  isSubset: boolean;
  posts: DiscoveredPostRecord[];
  professionals: ResolvedProfessionalProfile[];
  comments: ExtractedCommentEvent[];
  relationships: DiscoveryRelationshipRecord[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
  identityConflicts: IdentityConflictRecord[];
  analysisResults: ProfileAiAnalysis[];
  rankedEntries: RankedProfileEntry[];
}

export interface GeneratedExportArtifact {
  exportId: string;
  filename: string;
  contentType: string;
  buffer: Buffer;
  byteLength: number;
  durationMs: number;
  exportedRowCount: number;
}

const VALID_SORT_KEYS = new Set<RankingsSortKey>([
  'rank_asc',
  'score_desc',
  'score_asc',
  'confidence_desc',
  'confidence_asc',
  'name_asc',
  'name_desc',
  'org_asc',
  'org_desc',
  'posts_desc',
  'posts_asc',
  'comments_desc',
  'comments_asc',
]);

function resolveExportPopulation(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  request: ExportRequest;
}): ResolvedExportPopulation {
  const { run, analysis, shortlistedIds, reviewDecisions, request } = params;

  const analysisByProfileId = new Map<string, ProfileAiAnalysis>(
    (analysis?.profileAnalyses ?? []).map((a) => [a.resolvedProfileId, a])
  );
  const allEntries: RankedProfileEntry[] = run.profiles.map((profile) => ({
    profile,
    analysis: analysisByProfileId.get(profile.id) ?? null,
  }));

  if (request.scope === 'complete') {
    const ordered = filterAndSortRankedItems(
      allEntries,
      { sort: 'rank_asc' },
      shortlistedIds,
      reviewDecisions
    );
    const orderedIds = ordered.map((e) => e.profile.id);
    const orderedAnalyses = orderedIds
      .map((id) => analysisByProfileId.get(id))
      .filter((a): a is ProfileAiAnalysis => Boolean(a));

    return {
      isSubset: false,
      posts: run.posts,
      professionals: ordered.map((e) => e.profile),
      comments: run.comments,
      relationships: run.relationships,
      unresolvedCommenters: run.unresolvedCommenters,
      identityConflicts: run.identityConflicts,
      analysisResults: orderedAnalyses,
      rankedEntries: ordered,
    };
  }

  // Subset scope: shortlist or filtered
  let subsetEntries: RankedProfileEntry[];
  if (request.scope === 'shortlist') {
    subsetEntries = filterAndSortRankedItems(
      allEntries,
      { shortlistedOnly: true, sort: 'rank_asc' },
      shortlistedIds,
      reviewDecisions
    );
  } else {
    const f = request.filters ?? {};
    const sortKey: RankingsSortKey =
      f.sort && VALID_SORT_KEYS.has(f.sort as RankingsSortKey)
        ? (f.sort as RankingsSortKey)
        : 'rank_asc';
    subsetEntries = filterAndSortRankedItems(
      allEntries,
      {
        q: f.q,
        category: f.category,
        includeSecondary: f.includeSecondary,
        band: f.band,
        minScore: f.minScore,
        maxScore: f.maxScore,
        confidence: f.confidence,
        minConfidence: f.minConfidence,
        maxConfidence: f.maxConfidence,
        postId: f.postId,
        hasProfileUrl: f.hasProfileUrl,
        missingContext: f.missingContext,
        hasConflicts: f.hasConflicts,
        manualReviewOnly: f.manualReviewOnly,
        insufficientOnly: f.insufficientOnly,
        shortlistedOnly: f.shortlistedOnly,
        rankedState: f.rankedState,
        reviewStatus: f.reviewStatus,
        sort: sortKey,
      },
      shortlistedIds,
      reviewDecisions
    );
  }

  const subsetProfileIds = new Set(subsetEntries.map((e) => e.profile.id));
  const subsetRelationships = run.relationships.filter((rel) =>
    subsetProfileIds.has(rel.resolvedProfileId)
  );
  const subsetPostIds = new Set<string>();
  for (const e of subsetEntries) {
    for (const pid of e.profile.associatedPostIds) subsetPostIds.add(pid);
  }
  for (const rel of subsetRelationships) {
    subsetPostIds.add(rel.postId);
  }

  const subsetPosts = run.posts.filter((p) => subsetPostIds.has(p.id));
  const subsetComments = run.comments.filter(
    (c) => c.resolvedProfileId !== null && subsetProfileIds.has(c.resolvedProfileId)
  );
  const subsetSourceRecordIds = new Set<string>();
  for (const e of subsetEntries) {
    for (const sid of e.profile.sourceRecordIds) subsetSourceRecordIds.add(sid);
  }
  const subsetIdentityConflicts = run.identityConflicts.filter((c) =>
    c.involvedSourceRecordIds.some((id) => subsetSourceRecordIds.has(id))
  );
  const subsetAnalyses = subsetEntries
    .map((e) => e.analysis)
    .filter((a): a is ProfileAiAnalysis => Boolean(a));

  return {
    isSubset: true,
    posts: subsetPosts,
    professionals: subsetEntries.map((e) => e.profile),
    comments: subsetComments,
    relationships: subsetRelationships,
    unresolvedCommenters: [], // Subset exports include only selected resolved profiles & their source records
    identityConflicts: subsetIdentityConflicts,
    analysisResults: subsetAnalyses,
    rankedEntries: subsetEntries,
  };
}

function getDimensionContribution(
  analysis: ProfileAiAnalysis | null,
  key: ProfileAiAnalysis['dimensions'][number]['key']
): number | null {
  if (!analysis || analysis.relevanceScore === null) return null;
  const dim = analysis.dimensions.find((d) => d.key === key);
  if (!dim) return null;
  return dim.contribution;
}

function buildCsvDataForRequest(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  population: ResolvedExportPopulation;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  request: ExportRequest;
}): {
  headers: string[];
  rows: CsvCellValue[][];
  sampleRows: Array<Record<string, string | number | boolean | null>>;
} {
  const { run, analysis, population, shortlistedIds, reviewDecisions, request } = params;
  const postById = new Map(run.posts.map((p) => [p.id, p]));
  const profileById = new Map(run.profiles.map((p) => [p.id, p]));
  const analysisByProfileId = new Map(
    (analysis?.profileAnalyses ?? []).map((a) => [a.resolvedProfileId, a])
  );

  if (request.recordType === 'posts') {
    const headers = [
      'post_id',
      'source_post_id',
      'post_url',
      'author',
      'published_at',
      'content_snippet',
      'matched_phrase',
      'matching_strategy',
      'retrieval_order',
      'retrieved_comment_count',
      'unique_resolved_professional_count',
      'unresolved_commenter_count',
      'known_comment_total',
      'comment_completeness',
      'source_type',
      'is_synthetic',
      'discovery_run_id',
    ];

    const rows: CsvCellValue[][] = population.posts.map((post) => [
      { kind: 'text', value: post.id },
      { kind: 'text', value: post.sourcePostId },
      { kind: 'text', value: post.canonicalUrl ?? post.originalUrl },
      { kind: 'text', value: post.authorName },
      { kind: 'text', value: post.publishedAt },
      { kind: 'text', value: post.contentSnippet },
      { kind: 'text', value: post.matchEvidence.matchedText ?? post.matchEvidence.normalizedQuery },
      { kind: 'text', value: post.matchEvidence.strategy },
      { kind: 'number', value: post.retrievalOrder },
      { kind: 'number', value: post.retrievedCommentCount },
      { kind: 'number', value: post.uniqueResolvedCommenterCount },
      { kind: 'number', value: post.unresolvedCommentCount },
      { kind: 'number', value: post.knownCommentTotal },
      { kind: 'text', value: post.commentCompleteness },
      { kind: 'text', value: post.provenance.sourceType },
      { kind: 'boolean', value: post.provenance.isSynthetic },
      { kind: 'text', value: run.runId },
    ]);

    const sampleRows = population.posts.slice(0, 3).map((post) => ({
      post_id: post.id,
      author: post.authorName,
      published_at: post.publishedAt.slice(0, 10),
      retrieved_comment_count: post.retrievedCommentCount,
      known_comment_total: post.knownCommentTotal,
      comment_completeness: post.commentCompleteness,
    }));

    return { headers, rows, sampleRows };
  }

  if (request.recordType === 'comments') {
    const headers = [
      'comment_id',
      'source_comment_id',
      'post_id',
      'post_url',
      'resolved_profile_id',
      'source_profile_id',
      'profile_url',
      'comment_timestamp',
      'permitted_comment_text',
      'parent_comment_id',
      'identity_resolution_status',
      'source_type',
      'is_synthetic',
      'discovery_run_id',
    ];

    const rows: CsvCellValue[][] = population.comments.map((comment) => {
      const post = postById.get(comment.postId);
      const prof = comment.resolvedProfileId ? profileById.get(comment.resolvedProfileId) : null;
      return [
        { kind: 'text', value: comment.id },
        { kind: 'text', value: comment.sourceCommentId },
        { kind: 'text', value: comment.postId },
        { kind: 'text', value: post ? (post.canonicalUrl ?? post.originalUrl) : null },
        { kind: 'text', value: comment.resolvedProfileId },
        { kind: 'text', value: comment.commenterSourceId },
        { kind: 'text', value: prof?.canonicalProfileUrl ?? null },
        { kind: 'text', value: comment.publishedAt },
        { kind: 'text', value: comment.content },
        { kind: 'text', value: comment.parentCommentId },
        { kind: 'text', value: comment.identityStatus },
        { kind: 'text', value: comment.provenance.sourceType },
        { kind: 'boolean', value: comment.provenance.isSynthetic },
        { kind: 'text', value: run.runId },
      ];
    });

    const sampleRows = population.comments.slice(0, 3).map((comment) => ({
      comment_id: comment.id,
      post_id: comment.postId,
      resolved_profile_id: comment.resolvedProfileId,
      identity_resolution_status: comment.identityStatus,
      permitted_comment_text:
        comment.content.length > 72 ? `${comment.content.slice(0, 72)}…` : comment.content,
    }));

    return { headers, rows, sampleRows };
  }

  if (request.recordType === 'relationships') {
    const headers = [
      'relationship_id',
      'post_id',
      'post_url',
      'resolved_profile_id',
      'professional_name',
      'profile_url',
      'associated_comment_count',
      'associated_comment_ids',
      'relevance_score',
      'evidence_confidence',
      'source_type',
      'is_synthetic',
      'discovery_run_id',
    ];

    const rows: CsvCellValue[][] = population.relationships.map((rel) => {
      const post = postById.get(rel.postId);
      const prof = profileById.get(rel.resolvedProfileId);
      const profAnalysis = analysisByProfileId.get(rel.resolvedProfileId) ?? null;
      return [
        { kind: 'text', value: buildRelationshipId(rel.postId, rel.resolvedProfileId) },
        { kind: 'text', value: rel.postId },
        { kind: 'text', value: post ? (post.canonicalUrl ?? post.originalUrl) : null },
        { kind: 'text', value: rel.resolvedProfileId },
        { kind: 'text', value: prof?.name ?? null },
        { kind: 'text', value: prof?.canonicalProfileUrl ?? null },
        { kind: 'number', value: rel.commentCount },
        { kind: 'json', value: rel.commentIds },
        { kind: 'number', value: profAnalysis?.relevanceScore ?? null },
        { kind: 'number', value: profAnalysis?.evidenceConfidence.index ?? null },
        { kind: 'text', value: run.sourceType },
        { kind: 'boolean', value: run.isSynthetic },
        { kind: 'text', value: run.runId },
      ];
    });

    const sampleRows = population.relationships.slice(0, 3).map((rel) => {
      const prof = profileById.get(rel.resolvedProfileId);
      const profAnalysis = analysisByProfileId.get(rel.resolvedProfileId) ?? null;
      return {
        relationship_id: buildRelationshipId(rel.postId, rel.resolvedProfileId),
        post_id: rel.postId,
        resolved_profile_id: rel.resolvedProfileId,
        professional_name: prof?.name ?? null,
        associated_comment_count: rel.commentCount,
        relevance_score: profAnalysis?.relevanceScore ?? null,
      };
    });

    return { headers, rows, sampleRows };
  }

  // Default: professionals CSV (Section 26)
  const headers = [
    'profile_id',
    'rank',
    'professional_name',
    'profile_url',
    'current_role',
    'organisation',
    'location',
    'primary_category',
    'primary_category_label',
    'secondary_categories',
    'relevance_score',
    'unrounded_relevance_score',
    'relevance_band',
    'evidence_confidence',
    'evidence_confidence_band',
    'analysis_status',
    'ranking_explanation',
    'school_ecosystem_contribution',
    'decision_maker_access_contribution',
    'multi_school_contribution',
    'role_alignment_contribution',
    'topic_engagement_contribution',
    'associated_post_count',
    'associated_post_ids',
    'associated_post_urls',
    'comment_event_count',
    'comment_event_ids',
    'missing_information',
    'conflicting_information',
    'manual_review_recommended',
    'shortlisted',
    'user_review_decision',
    ...(request.includeReviewNotes ? ['user_review_note'] : []),
    'source_type',
    'is_synthetic',
    'discovery_run_id',
    'search_phrase',
    'model_identifier',
    'ranking_config_version',
  ];

  const rows: CsvCellValue[][] = population.rankedEntries.map(({ profile, analysis: a }) => {
    const postUrls = profile.associatedPostIds
      .map((pid) => {
        const post = postById.get(pid);
        return post ? (post.canonicalUrl ?? post.originalUrl) : null;
      })
      .filter((u): u is string => Boolean(u));

    const secondaryCats = a ? a.secondaryCategories.map((s) => s.categoryId) : [];
    const missingInfo = Array.from(
      new Set([
        ...profile.dataCompleteness.missingFields,
        ...(a?.missingInformationWarnings ?? []),
      ])
    );
    const conflictInfo = Array.from(
      new Set([
        ...profile.fieldConflicts.map((c) => `${c.field}: ${c.note}`),
        ...(a?.conflictWarnings ?? []),
      ])
    );
    const reviewStatus = getEffectiveReviewStatus(profile.id, reviewDecisions);
    const reviewNote = reviewDecisions[profile.id]?.note ?? '';

    const cells: CsvCellValue[] = [
      { kind: 'text', value: profile.id },
      { kind: 'number', value: a?.rank ?? null },
      { kind: 'text', value: profile.name },
      { kind: 'text', value: profile.canonicalProfileUrl },
      { kind: 'text', value: profile.currentRole },
      { kind: 'text', value: profile.organisation },
      { kind: 'text', value: profile.location },
      { kind: 'text', value: a?.primaryCategory ?? null },
      { kind: 'text', value: a?.primaryCategoryLabel ?? null },
      { kind: 'json', value: secondaryCats },
      { kind: 'number', value: a?.relevanceScore ?? null },
      { kind: 'number', value: a?.unroundedRelevanceScore ?? null, decimals: 2 },
      { kind: 'text', value: a?.relevanceBand ?? null },
      { kind: 'number', value: a?.evidenceConfidence.index ?? null },
      { kind: 'text', value: a?.evidenceConfidence.band ?? null },
      { kind: 'text', value: a ? a.status : 'analysis_unavailable' },
      { kind: 'text', value: a?.explanation ?? null },
      { kind: 'number', value: getDimensionContribution(a, 'school_ecosystem_relevance'), decimals: 2 },
      { kind: 'number', value: getDimensionContribution(a, 'decision_maker_access'), decimals: 2 },
      { kind: 'number', value: getDimensionContribution(a, 'multi_school_involvement'), decimals: 2 },
      { kind: 'number', value: getDimensionContribution(a, 'target_role_alignment'), decimals: 2 },
      { kind: 'number', value: getDimensionContribution(a, 'topic_engagement_relevance'), decimals: 2 },
      { kind: 'number', value: profile.distinctPostCount },
      { kind: 'json', value: profile.associatedPostIds },
      { kind: 'json', value: postUrls },
      { kind: 'number', value: profile.commentCount },
      { kind: 'json', value: profile.associatedCommentIds },
      { kind: 'json', value: missingInfo },
      { kind: 'json', value: conflictInfo },
      { kind: 'boolean', value: a?.manualReviewRecommended ?? false },
      { kind: 'boolean', value: shortlistedIds.has(profile.id) },
      { kind: 'text', value: reviewStatus },
    ];

    if (request.includeReviewNotes) {
      cells.push({ kind: 'text', value: reviewNote || null });
    }

    cells.push(
      { kind: 'text', value: profile.provenance.sourceType },
      { kind: 'boolean', value: profile.provenance.isSynthetic },
      { kind: 'text', value: run.runId },
      { kind: 'text', value: run.searchPhrase },
      { kind: 'text', value: a?.modelId ?? analysis?.modelId ?? null },
      { kind: 'text', value: a?.rankingConfigVersion ?? analysis?.rankingConfigVersion ?? null }
    );

    return cells;
  });

  const sampleRows = population.rankedEntries.slice(0, 3).map(({ profile, analysis: a }) => ({
    profile_id: profile.id,
    rank: a?.rank ?? null,
    professional_name: profile.name,
    primary_category: a?.primaryCategory ?? null,
    relevance_score: a?.relevanceScore ?? null,
    evidence_confidence: a?.evidenceConfidence.index ?? null,
    associated_post_count: profile.distinctPostCount,
    shortlisted: shortlistedIds.has(profile.id),
  }));

  return { headers, rows, sampleRows };
}

function validateStaleness(
  run: DiscoveryRunResult,
  analysis: RunAnalysisResult | null,
  request: ExportRequest
): void {
  if (request.expectedDatasetId && request.expectedDatasetId !== run.datasetId) {
    throw new ExportServiceError(
      'STALE_EXPORT_CONTEXT',
      'The active dataset changed since this export preview was loaded. Refresh the Export Centre before downloading.',
      409
    );
  }
  if (
    request.expectedAnalysisRunId &&
    analysis &&
    request.expectedAnalysisRunId !== analysis.analysisRunId
  ) {
    throw new ExportServiceError(
      'STALE_EXPORT_CONTEXT',
      'A newer semantic AI analysis exists for this run. Refresh the Export Centre to export the latest analysis snapshot.',
      409
    );
  }
}

export function previewExport(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  request: ExportRequest;
}): ExportPreviewResponse {
  const { run, analysis, shortlistedIds, reviewDecisions, request } = params;
  validateStaleness(run, analysis, request);

  const population = resolveExportPopulation({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    request,
  });

  const nowIso = new Date().toISOString();
  const suggestedFilename = buildSafeExportFilename({
    format: request.format,
    scope: request.scope,
    recordType: request.recordType,
    runId: run.runId,
    timestampIso: nowIso,
  });

  let columns: string[] = [];
  let sampleRows: Array<Record<string, string | number | boolean | null>> = [];
  let exportedRows = 0;
  let estimatedBytes = 0;

  if (request.format === 'json') {
    const bundle = buildCompleteJsonExportObject({
      exportId: 'preview',
      exportedAt: nowIso,
      scope: request.scope,
      isSubset: population.isSubset,
      appliedFilters: request.filters ?? null,
      includeReviewNotes: request.includeReviewNotes,
      run,
      analysis,
      posts: population.posts,
      professionals: population.professionals,
      comments: population.comments,
      relationships: population.relationships,
      unresolvedCommenters: population.unresolvedCommenters,
      identityConflicts: population.identityConflicts,
      analysisResults: population.analysisResults,
      shortlistedIds: Array.from(shortlistedIds),
      reviewDecisions,
    });
    const serialized = JSON.stringify(bundle, null, 2);
    estimatedBytes = Buffer.byteLength(serialized, 'utf8');
    exportedRows = population.professionals.length;
    columns = Object.keys(bundle);
    sampleRows = population.rankedEntries.slice(0, 3).map(({ profile, analysis: a }) => ({
      profileId: profile.id,
      name: profile.name,
      rank: a?.rank ?? null,
      relevanceScore: a?.relevanceScore ?? null,
      evidenceConfidence: a?.evidenceConfidence.index ?? null,
      associatedPostCount: profile.distinctPostCount,
    }));
  } else {
    const csvData = buildCsvDataForRequest({
      run,
      analysis,
      population,
      shortlistedIds,
      reviewDecisions,
      request,
    });
    const serialized = serializeCsvTable({
      headers: csvData.headers,
      rows: csvData.rows,
      includeBom: request.includeBom,
    });
    estimatedBytes = Buffer.byteLength(serialized, 'utf8');
    exportedRows = csvData.rows.length;
    columns = csvData.headers;
    sampleRows = csvData.sampleRows;
  }

  const exportedRankedProfessionals = population.rankedEntries.filter(
    (e) => e.analysis !== null && e.analysis.relevanceScore !== null && e.analysis.rank !== null
  ).length;
  const exportedUnrankedProfessionals =
    population.professionals.length - exportedRankedProfessionals;

  let emptyExportWarning: string | null = null;
  if (request.scope === 'shortlist' && population.professionals.length === 0) {
    emptyExportWarning =
      'Your current shortlist is empty. Add at least one professional before downloading a shortlist export.';
  } else if (request.scope === 'filtered' && population.professionals.length === 0) {
    emptyExportWarning =
      'No professionals match the current filter selection. Relax your filters or export the complete run.';
  } else if (run.posts.length === 0) {
    emptyExportWarning =
      'This discovery run matched 0 posts. Downloading produces a documented metadata-only JSON or header-only CSV (not populated ranked results).';
  } else if (exportedRows === 0) {
    emptyExportWarning =
      'Selected table has 0 rows for the current scope. Downloading produces a header-only CSV.';
  }

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    runId: run.runId,
    datasetId: run.datasetId,
    datasetName: run.datasetName,
    analysisRunId: analysis?.analysisRunId ?? null,
    searchPhrase: run.searchPhrase,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    format: request.format,
    scope: request.scope,
    recordType: request.recordType,
    isSubset: population.isSubset,
    suggestedFilename,
    includeBom: request.includeBom,
    includeReviewNotes: request.includeReviewNotes,
    analysisAvailable: analysis !== null,
    emptyExportWarning,
    counts: {
      exportedRows,
      exportedPosts: population.posts.length,
      exportedProfessionals: population.professionals.length,
      exportedComments: population.comments.length,
      exportedRelationships: population.relationships.length,
      exportedUnresolvedCommenters: population.unresolvedCommenters.length,
      exportedRankedProfessionals,
      exportedUnrankedProfessionals,
      wholeRunPosts: run.posts.length,
      wholeRunProfessionals: run.profiles.length,
      wholeRunComments: run.comments.length,
      wholeRunRelationships: run.relationships.length,
      shortlistSize: run.profiles.filter((p) => shortlistedIds.has(p.id)).length,
    },
    estimatedBytes,
    maxExportBytes: MAX_EXPORT_BYTES,
    exceedsSizeLimit: estimatedBytes > MAX_EXPORT_BYTES,
    columns,
    sampleRows,
    provenanceNotice: run.isSynthetic
      ? `Synthetic evaluation fixture (“${run.datasetName}”). All exported records remain explicitly flagged is_synthetic = true.`
      : `User-supplied authorised import (“${run.datasetName}”). Provenance reflects user-asserted authorisation.`,
    coverageNotice: run.coverage.coverageDisclosure,
    securityNotice:
      'CSV text cells apply formula-injection neutralization (prefixing leading =, +, -, @, tab, or CR with a single apostrophe). Structured JSON preserves exact source text. Session cookies, credentials, raw embeddings, and unselected source posts are never exported.',
  };
}

export function generateExportArtifact(params: {
  run: DiscoveryRunResult;
  analysis: RunAnalysisResult | null;
  shortlistedIds: ReadonlySet<string>;
  reviewDecisions: Record<string, ProfileReviewDecision>;
  request: ExportRequest;
}): GeneratedExportArtifact {
  const startMs = performance.now();
  const { run, analysis, shortlistedIds, reviewDecisions, request } = params;
  validateStaleness(run, analysis, request);

  const population = resolveExportPopulation({
    run,
    analysis,
    shortlistedIds,
    reviewDecisions,
    request,
  });

  if (request.scope === 'shortlist' && population.professionals.length === 0) {
    throw new ExportServiceError(
      'EMPTY_SHORTLIST_EXPORT',
      'Cannot export an empty shortlist. Shortlist at least one resolved professional first.',
      400
    );
  }

  const exportId = generateExportId();
  const exportedAt = new Date().toISOString();
  const filename = buildSafeExportFilename({
    format: request.format,
    scope: request.scope,
    recordType: request.recordType,
    runId: run.runId,
    timestampIso: exportedAt,
  });

  let payloadText: string;
  let contentType: string;
  let exportedRowCount: number;

  if (request.format === 'json') {
    const bundle = buildCompleteJsonExportObject({
      exportId,
      exportedAt,
      scope: request.scope,
      isSubset: population.isSubset,
      appliedFilters: request.filters ?? null,
      includeReviewNotes: request.includeReviewNotes,
      run,
      analysis,
      posts: population.posts,
      professionals: population.professionals,
      comments: population.comments,
      relationships: population.relationships,
      unresolvedCommenters: population.unresolvedCommenters,
      identityConflicts: population.identityConflicts,
      analysisResults: population.analysisResults,
      shortlistedIds: Array.from(shortlistedIds),
      reviewDecisions,
    });
    payloadText = `${JSON.stringify(bundle, null, 2)}\n`;
    contentType = 'application/json; charset=utf-8';
    exportedRowCount = population.professionals.length;
  } else {
    const csvData = buildCsvDataForRequest({
      run,
      analysis,
      population,
      shortlistedIds,
      reviewDecisions,
      request,
    });
    payloadText = serializeCsvTable({
      headers: csvData.headers,
      rows: csvData.rows,
      includeBom: request.includeBom,
    });
    contentType = 'text/csv; charset=utf-8';
    exportedRowCount = csvData.rows.length;
  }

  const buffer = Buffer.from(payloadText, 'utf8');
  assertExportWithinSizeLimit(buffer.byteLength, MAX_EXPORT_BYTES);

  const durationMs = Number((performance.now() - startMs).toFixed(2));
  return {
    exportId,
    filename,
    contentType,
    buffer,
    byteLength: buffer.byteLength,
    durationMs,
    exportedRowCount,
  };
}
