import { z } from 'zod';
import {
  ActiveDatasetSummarySchema,
  AuthorisationStatusSchema,
  CommentCompletenessSchema,
  CompletenessBasisSchema,
  CompletenessBreakdownSchema,
  DataSourceTypeSchema,
  ProviderPreferenceSchema,
  type ActiveDatasetSummary,
  type AuthorisationStatus,
  type CompletenessBasis,
  type CompletenessBreakdown,
} from './schemas.ts';

export {
  ActiveDatasetSummarySchema,
  AuthorisationStatusSchema,
  CompletenessBasisSchema,
  CompletenessBreakdownSchema,
  type ActiveDatasetSummary,
  type AuthorisationStatus,
  type CompletenessBasis,
  type CompletenessBreakdown,
};

export const DATASET_SCHEMA_VERSION = '1.0.0' as const;
export const SUPPORTED_DATASET_SCHEMA_VERSIONS = [DATASET_SCHEMA_VERSION] as const;

export const STORAGE_LIMITS = {
  maxUploadBytes: 5 * 1024 * 1024, // 5 MiB raw upload cap
  maxPostsPerDataset: 500,
  maxCommentsPerDataset: 10_000,
  maxProfilesPerDataset: 5_000,
  maxTextFieldLength: 2_000,
  maxSnippetLength: 1_500,
  maxShortFieldLength: 240,
  maxUrlLength: 2_048,
  maxDiagnosticsReturned: 200,
  maxGlobalBytes: 64 * 1024 * 1024, // 64 MiB estimated serialized budget across sessions
  maxSessionDatasetBytes: 12 * 1024 * 1024, // 12 MiB per session (active + pending candidate)
  validationTokenTtlMs: 10 * 60 * 1000, // 10 minutes
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export const RetrievalCompletenessSchema = CommentCompletenessSchema;
export type RetrievalCompleteness = z.infer<typeof RetrievalCompletenessSchema>;

export const CanonicalSourceProvenanceSchema = z.object({
  sourceType: DataSourceTypeSchema,
  providerId: ProviderPreferenceSchema,
  providerLabel: z.string().min(1),
  sourceName: z.string().min(1),
  isSynthetic: z.boolean(),
  authorisationStatus: AuthorisationStatusSchema,
  authorisationNote: z.string().min(1),
  completenessBasis: CompletenessBasisSchema,
  ingestedAt: z.string().min(1),
  sourceRetrievedAt: z.string().nullable(),
});

export type CanonicalSourceProvenance = z.infer<typeof CanonicalSourceProvenanceSchema>;

export const CanonicalPostRecordSchema = z.object({
  id: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  sourcePostId: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  originalUrl: z.string().min(1).max(STORAGE_LIMITS.maxUrlLength),
  canonicalUrl: z.string().max(STORAGE_LIMITS.maxUrlLength).nullable(),
  authorName: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  authorProfileUrl: z.string().max(STORAGE_LIMITS.maxUrlLength).nullable(),
  publishedAt: z.string().min(1),
  contentSnippet: z.string().min(1).max(STORAGE_LIMITS.maxSnippetLength),
  topicTags: z.array(z.string().max(80)).max(12).default([]),
  knownCommentTotal: z.number().int().nonnegative().nullable(),
  retrievedCommentCount: z.number().int().nonnegative(),
  commentCompleteness: RetrievalCompletenessSchema,
  completenessNote: z.string().max(400).nullable(),
  provenance: CanonicalSourceProvenanceSchema,
});

export type CanonicalPostRecord = z.infer<typeof CanonicalPostRecordSchema>;

export const CanonicalCommentRecordSchema = z.object({
  id: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  sourceCommentId: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  postId: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  commenterProfileId: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  commenterSourceId: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  publishedAt: z.string().nullable(),
  content: z.string().min(1).max(STORAGE_LIMITS.maxTextFieldLength),
  parentCommentId: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  provenance: CanonicalSourceProvenanceSchema,
});

export type CanonicalCommentRecord = z.infer<typeof CanonicalCommentRecordSchema>;

export const ProfileDataCompletenessSchema = z.object({
  hasRole: z.boolean(),
  hasOrganisation: z.boolean(),
  hasLocation: z.boolean(),
  hasSummary: z.boolean(),
  missingFields: z.array(z.string()),
});

export type ProfileDataCompleteness = z.infer<typeof ProfileDataCompletenessSchema>;

export const CanonicalProfileRecordSchema = z.object({
  id: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  sourceProfileId: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  originalProfileUrl: z.string().min(1).max(STORAGE_LIMITS.maxUrlLength),
  canonicalProfileUrl: z.string().max(STORAGE_LIMITS.maxUrlLength).nullable(),
  name: z.string().min(1).max(STORAGE_LIMITS.maxShortFieldLength),
  currentRole: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  organisation: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  location: z.string().max(STORAGE_LIMITS.maxShortFieldLength).nullable(),
  headlineOrSummary: z.string().max(STORAGE_LIMITS.maxTextFieldLength).nullable(),
  professionalEvidence: z.string().max(STORAGE_LIMITS.maxTextFieldLength).nullable(),
  dataCompleteness: ProfileDataCompletenessSchema,
  provenance: CanonicalSourceProvenanceSchema,
});

export type CanonicalProfileRecord = z.infer<typeof CanonicalProfileRecordSchema>;

export const CanonicalPostCommenterRelationSchema = z.object({
  postId: z.string().min(1),
  profileId: z.string().min(1),
  commentIds: z.array(z.string().min(1)),
  commentCount: z.number().int().positive(),
});

export type CanonicalPostCommenterRelation = z.infer<
  typeof CanonicalPostCommenterRelationSchema
>;

export const DiagnosticSeveritySchema = z.enum(['error', 'warning', 'info']);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

export const ImportDiagnosticSchema = z.object({
  location: z.string().min(1),
  field: z.string().nullable(),
  code: z.string().min(1),
  message: z.string().min(1),
  severity: DiagnosticSeveritySchema,
  suggestion: z.string().nullable(),
});

export type ImportDiagnostic = z.infer<typeof ImportDiagnosticSchema>;

export const MissingFieldStatsSchema = z.object({
  missingRole: z.number().int().nonnegative(),
  missingOrganisation: z.number().int().nonnegative(),
  missingLocation: z.number().int().nonnegative(),
  missingSummary: z.number().int().nonnegative(),
  missingCommentTimestamp: z.number().int().nonnegative(),
  missingKnownCommentTotal: z.number().int().nonnegative(),
});

export type MissingFieldStats = z.infer<typeof MissingFieldStatsSchema>;

export const ImportValidationReportSchema = z.object({
  valid: z.boolean(),
  format: z.enum(['json', 'csv', 'fixture']),
  datasetName: z.string().min(1),
  schemaVersion: z.string().nullable(),
  fileSizeBytes: z.number().int().nonnegative(),
  totalInputRecords: z.number().int().nonnegative(),
  validRecords: z.number().int().nonnegative(),
  invalidRecords: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  duplicateSourceRecordCount: z.number().int().nonnegative(),
  acceptedPostCount: z.number().int().nonnegative(),
  acceptedCommentCount: z.number().int().nonnegative(),
  acceptedProfileCount: z.number().int().nonnegative(),
  missingFieldStats: MissingFieldStatsSchema,
  completenessBreakdown: CompletenessBreakdownSchema,
  referentialIntegrityErrors: z.number().int().nonnegative(),
  metadataConflicts: z.number().int().nonnegative(),
  completenessWarnings: z.number().int().nonnegative(),
  diagnostics: z.array(ImportDiagnosticSchema),
  diagnosticsTruncated: z.boolean(),
  policy: z.literal('atomic_strict'),
});

export type ImportValidationReport = z.infer<typeof ImportValidationReportSchema>;

export const CanonicalDatasetMetadataSchema = z.object({
  schemaVersion: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  providerId: ProviderPreferenceSchema,
  providerLabel: z.string().min(1),
  isSynthetic: z.boolean(),
  authorisationStatus: AuthorisationStatusSchema,
  authorisationDeclaration: z.string().min(1),
  completenessBasis: CompletenessBasisSchema,
  importedAt: z.string().min(1),
  sourceRetrievedAt: z.string().nullable(),
  sourceDescription: z.string().min(1),
  referenceTimestamp: z.string().nullable(),
  dateStrategyNote: z.string().nullable(),
  postCount: z.number().int().nonnegative(),
  commentCount: z.number().int().nonnegative(),
  profileCount: z.number().int().nonnegative(),
  relationshipCount: z.number().int().nonnegative(),
  supportedTopics: z.array(z.string()),
  completenessBreakdown: CompletenessBreakdownSchema,
  validationStatus: z.enum(['valid', 'valid_with_warnings']),
  warningCount: z.number().int().nonnegative(),
  warnings: z.array(z.string()).max(20),
  estimatedMemoryBytes: z.number().int().nonnegative(),
  retentionNote: z.string().min(1),
});

export type CanonicalDatasetMetadata = z.infer<typeof CanonicalDatasetMetadataSchema>;

export const ProviderCapabilitiesSchema = z.object({
  listPosts: z.boolean(),
  listComments: z.boolean(),
  listProfiles: z.boolean(),
  pagination: z.boolean(),
  completenessReporting: z.boolean(),
  liveTopicSearch: z.boolean(),
  datasetImport: z.boolean(),
  fixtureInspection: z.boolean(),
});

export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const ProviderDescriptorSchema = z.object({
  id: ProviderPreferenceSchema,
  name: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  readiness: z.enum(['available', 'requires_import', 'not_configured']),
  readinessLabel: z.string().min(1),
  isActive: z.boolean(),
  isSynthetic: z.boolean(),
  requiresExternalCredentials: z.boolean(),
  description: z.string().min(1),
  limitations: z.string().min(1),
  integrationRequirements: z.string().min(1),
  capabilities: ProviderCapabilitiesSchema,
});

export type ProviderDescriptor = z.infer<typeof ProviderDescriptorSchema>;

export const PaginationMetaSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  totalItems: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});

export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export const ImportValidateRequestSchema = z.object({
  format: z.enum(['json', 'csv']),
  fileName: z.string().min(1).max(200),
  datasetName: z.string().min(1).max(160).optional(),
  content: z.string(),
  authorisationConfirmed: z.boolean(),
  authorisationNote: z.string().max(400).optional(),
});

export type ImportValidateRequest = z.infer<typeof ImportValidateRequestSchema>;

export const ImportCommitRequestSchema = z.object({
  validationToken: z.string().min(16).max(128),
  confirmReplacement: z.boolean().optional().default(false),
});

export type ImportCommitRequest = z.infer<typeof ImportCommitRequestSchema>;

export function toActiveDatasetSummary(
  meta: CanonicalDatasetMetadata
): ActiveDatasetSummary {
  return {
    datasetId: meta.datasetId,
    datasetName: meta.datasetName,
    schemaVersion: meta.schemaVersion,
    sourceType: meta.sourceType,
    providerId: meta.providerId,
    providerLabel: meta.providerLabel,
    isSynthetic: meta.isSynthetic,
    authorisationStatus: meta.authorisationStatus,
    completenessBasis: meta.completenessBasis,
    importedAt: meta.importedAt,
    postCount: meta.postCount,
    commentCount: meta.commentCount,
    profileCount: meta.profileCount,
    completenessBreakdown: meta.completenessBreakdown,
    validationStatus: meta.validationStatus,
    warningCount: meta.warningCount,
  };
}
