import { z } from 'zod';
import {
  DataSourceTypeSchema,
  ReviewDecisionStatusSchema,
} from './schemas.ts';

export const EXPORT_SCHEMA_VERSION = '1.0.0' as const;
export const MAX_EXPORT_BYTES = 10 * 1024 * 1024; // 10 MiB hard ceiling per generated export

export const ExportFormatSchema = z.enum(['csv', 'json']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const ExportScopeSchema = z.enum(['complete', 'shortlist', 'filtered']);
export type ExportScope = z.infer<typeof ExportScopeSchema>;

export const ExportRecordTypeSchema = z.enum([
  'professionals',
  'posts',
  'comments',
  'relationships',
  'bundle',
]);
export type ExportRecordType = z.infer<typeof ExportRecordTypeSchema>;

export const ExportFiltersSchema = z
  .object({
    q: z.string().max(160).optional(),
    category: z.string().max(80).optional(),
    includeSecondary: z.boolean().optional(),
    band: z.string().max(40).optional(),
    minScore: z.number().min(0).max(100).nullable().optional(),
    maxScore: z.number().min(0).max(100).nullable().optional(),
    confidence: z.string().max(40).optional(),
    minConfidence: z.number().min(0).max(100).nullable().optional(),
    maxConfidence: z.number().min(0).max(100).nullable().optional(),
    postId: z.string().max(120).optional(),
    hasProfileUrl: z.enum(['all', 'yes', 'no']).optional(),
    missingContext: z.enum(['all', 'missing', 'complete']).optional(),
    hasConflicts: z.boolean().optional(),
    manualReviewOnly: z.boolean().optional(),
    insufficientOnly: z.boolean().optional(),
    shortlistedOnly: z.boolean().optional(),
    rankedState: z.enum(['all', 'ranked', 'unranked']).optional(),
    reviewStatus: z.union([z.literal('all'), ReviewDecisionStatusSchema]).optional(),
    sort: z.string().max(40).optional(),
  })
  .optional();

export type ExportFilters = z.infer<typeof ExportFiltersSchema>;

export const ExportRequestSchema = z
  .object({
    format: ExportFormatSchema,
    scope: ExportScopeSchema.default('complete'),
    recordType: ExportRecordTypeSchema.default('professionals'),
    includeBom: z.boolean().optional().default(true),
    includeReviewNotes: z.boolean().optional().default(false),
    filters: ExportFiltersSchema,
    expectedDatasetId: z.string().min(1).max(160).nullable().optional(),
    expectedAnalysisRunId: z.string().min(1).max(160).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.format === 'json' && val.recordType !== 'bundle') {
      ctx.addIssue({
        code: 'custom',
        path: ['recordType'],
        message: 'JSON exports use recordType "bundle" to preserve full relational traceability.',
      });
    }
    if (val.format === 'csv' && val.recordType === 'bundle') {
      ctx.addIssue({
        code: 'custom',
        path: ['recordType'],
        message:
          'CSV exports require a tabular recordType ("professionals", "posts", "comments", or "relationships").',
      });
    }
  });

export type ExportRequest = z.infer<typeof ExportRequestSchema>;

export const ExportPreviewResponseSchema = z.object({
  schemaVersion: z.literal(EXPORT_SCHEMA_VERSION),
  runId: z.string().min(1),
  datasetId: z.string().min(1),
  datasetName: z.string().min(1),
  analysisRunId: z.string().nullable(),
  searchPhrase: z.string().min(1),
  sourceType: DataSourceTypeSchema,
  isSynthetic: z.boolean(),
  format: ExportFormatSchema,
  scope: ExportScopeSchema,
  recordType: ExportRecordTypeSchema,
  isSubset: z.boolean(),
  suggestedFilename: z.string().min(1),
  includeBom: z.boolean(),
  includeReviewNotes: z.boolean(),
  analysisAvailable: z.boolean(),
  emptyExportWarning: z.string().nullable(),
  counts: z.object({
    exportedRows: z.number().int().nonnegative(),
    exportedPosts: z.number().int().nonnegative(),
    exportedProfessionals: z.number().int().nonnegative(),
    exportedComments: z.number().int().nonnegative(),
    exportedRelationships: z.number().int().nonnegative(),
    exportedUnresolvedCommenters: z.number().int().nonnegative(),
    exportedRankedProfessionals: z.number().int().nonnegative(),
    exportedUnrankedProfessionals: z.number().int().nonnegative(),
    wholeRunPosts: z.number().int().nonnegative(),
    wholeRunProfessionals: z.number().int().nonnegative(),
    wholeRunComments: z.number().int().nonnegative(),
    wholeRunRelationships: z.number().int().nonnegative(),
    shortlistSize: z.number().int().nonnegative(),
  }),
  estimatedBytes: z.number().int().nonnegative(),
  maxExportBytes: z.number().int().positive(),
  exceedsSizeLimit: z.boolean(),
  columns: z.array(z.string()),
  sampleRows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))),
  provenanceNotice: z.string().min(1),
  coverageNotice: z.string().min(1),
  securityNotice: z.string().min(1),
});

export type ExportPreviewResponse = z.infer<typeof ExportPreviewResponseSchema>;
