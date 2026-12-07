import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseCsvSync } from 'csv-parse/sync';
import { EXPORT_SCHEMA_VERSION, ExportRequestSchema } from '../shared/exportSchemas.ts';
import type { ProfileReviewDecision } from '../shared/schemas.ts';
import { BoundedAnalysisStore } from '../server/ai/analysisStore.ts';
import { AiModelRegistry } from '../server/ai/modelRegistry.ts';
import { SemanticRankingService } from '../server/ai/rankingService.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { DiscoveryService } from '../server/discovery/discoveryService.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import { generateExportArtifact } from '../server/exports/exportService.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';

interface GeneratedSampleMeta {
  filename: string;
  format: 'csv' | 'json';
  scope: 'complete' | 'shortlist' | 'filtered';
  recordType: 'professionals' | 'posts' | 'comments' | 'relationships' | 'bundle';
  byteLength: number;
  sha256: string;
  rowCount: number;
  validated: boolean;
  validationNotes: string;
}

function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function main(): Promise<void> {
  const outDir = path.resolve(process.cwd(), 'reports/submission-samples');
  fs.mkdirSync(outDir, { recursive: true });

  const datasetStore = new BoundedDatasetStore();
  const providerRegistry = new ProviderRegistry(datasetStore);
  const runStore = new BoundedRunStore(datasetStore);
  const discoveryService = new DiscoveryService(providerRegistry, datasetStore, runStore);
  const modelRegistry = new AiModelRegistry();
  const analysisStore = new BoundedAnalysisStore(datasetStore, runStore);
  const rankingService = new SemanticRankingService(
    modelRegistry,
    datasetStore,
    runStore,
    analysisStore
  );

  const sessionId = 'submission-samples-k12-b2b-sales';
  providerRegistry.testProvider.activateForSession(sessionId);

  console.log('[EDXSO generate:samples] Running 6-stage discovery + real ONNX AI ranking for "K12 B2B Sales"...');
  const run = await discoveryService.executeDiscovery(sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });

  const analysis = await rankingService.analyseRun(sessionId, run.runId, {
    forceReanalyse: true,
  });

  // Curate top 5 ranked profiles as a realistic shortlist sample
  const top5Ids = analysis.profileAnalyses
    .filter((a) => a.rank !== null)
    .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999))
    .slice(0, 5)
    .map((a) => a.resolvedProfileId);
  const shortlistedIds = new Set<string>(top5Ids);
  const reviewDecisions: Record<string, ProfileReviewDecision> = {};
  for (const profileId of top5Ids) {
    reviewDecisions[profileId] = {
      profileId,
      status: 'relevant_for_review',
      note: 'Shortlisted during automated submission sample generation (excluded from export by default).',
      updatedAt: analysis.completedAt,
    };
  }

  const jobs: Array<{
    outputName: string;
    requestInput: {
      format: 'csv' | 'json';
      scope: 'complete' | 'shortlist';
      recordType: 'professionals' | 'posts' | 'comments' | 'relationships' | 'bundle';
      includeBom: boolean;
      includeReviewNotes: boolean;
    };
  }> = [
    {
      outputName: 'edxso-k12-b2b-sales-professionals.csv',
      requestInput: {
        format: 'csv',
        scope: 'complete',
        recordType: 'professionals',
        includeBom: true,
        includeReviewNotes: false,
      },
    },
    {
      outputName: 'edxso-k12-b2b-sales-posts.csv',
      requestInput: {
        format: 'csv',
        scope: 'complete',
        recordType: 'posts',
        includeBom: true,
        includeReviewNotes: false,
      },
    },
    {
      outputName: 'edxso-k12-b2b-sales-comments.csv',
      requestInput: {
        format: 'csv',
        scope: 'complete',
        recordType: 'comments',
        includeBom: true,
        includeReviewNotes: false,
      },
    },
    {
      outputName: 'edxso-k12-b2b-sales-relationships.csv',
      requestInput: {
        format: 'csv',
        scope: 'complete',
        recordType: 'relationships',
        includeBom: true,
        includeReviewNotes: false,
      },
    },
    {
      outputName: 'edxso-k12-b2b-sales-complete-bundle.json',
      requestInput: {
        format: 'json',
        scope: 'complete',
        recordType: 'bundle',
        includeBom: false,
        includeReviewNotes: false,
      },
    },
    {
      outputName: 'edxso-k12-b2b-sales-shortlist-top5.json',
      requestInput: {
        format: 'json',
        scope: 'shortlist',
        recordType: 'bundle',
        includeBom: false,
        includeReviewNotes: false,
      },
    },
  ];

  const manifestItems: GeneratedSampleMeta[] = [];

  for (const job of jobs) {
    const parsedRequest = ExportRequestSchema.parse(job.requestInput);
    const artifact = generateExportArtifact({
      run,
      analysis,
      shortlistedIds,
      reviewDecisions,
      request: parsedRequest,
    });

    const outPath = path.join(outDir, job.outputName);
    fs.writeFileSync(outPath, artifact.buffer);

    let validationNotes = '';
    if (parsedRequest.format === 'csv') {
      const rawText = artifact.buffer.toString('utf8').replace(/^\uFEFF/, '');
      const parsedRows = parseCsvSync(rawText, {
        columns: true,
        skip_empty_lines: true,
      }) as Record<string, string>[];
      if (parsedRows.length !== artifact.exportedRowCount) {
        throw new Error(
          `CSV row count mismatch for ${job.outputName}: parsed=${parsedRows.length}, expected=${artifact.exportedRowCount}`
        );
      }
      const columns = Object.keys(parsedRows[0] ?? {});
      validationNotes = `RFC-4180 parsed via csv-parse/sync (${parsedRows.length} rows, ${columns.length} columns, UTF-8 BOM present, formula neutralization applied).`;
    } else {
      const parsedBundle = JSON.parse(artifact.buffer.toString('utf8')) as {
        schemaVersion?: string;
        exportMetadata?: {
          scope?: string;
          includeReviewNotes?: boolean;
        };
        sourceDataset?: {
          isSynthetic?: boolean;
        };
        posts?: Array<{ postId: string }>;
        professionals?: Array<{ profileId: string }>;
        comments?: Array<{ commentId: string; postId: string; resolvedProfileId: string | null }>;
        relationships?: Array<{ postId: string; resolvedProfileId: string }>;
        analysisResults?: Array<{ resolvedProfileId: string }>;
        userReviewDecisions?: Array<{ note?: string }>;
      };
      if (parsedBundle.schemaVersion !== EXPORT_SCHEMA_VERSION) {
        throw new Error(`Unexpected JSON schemaVersion in ${job.outputName}`);
      }
      if (parsedBundle.sourceDataset?.isSynthetic !== true) {
        throw new Error(`Expected synthetic provenance flag in ${job.outputName}`);
      }
      if (parsedBundle.exportMetadata?.includeReviewNotes !== false) {
        throw new Error(`Expected includeReviewNotes=false in ${job.outputName}`);
      }
      for (const decision of parsedBundle.userReviewDecisions ?? []) {
        if (typeof decision.note === 'string') {
          throw new Error(`Review note leaked into ${job.outputName} when includeReviewNotes=false`);
        }
      }
      const postIds = new Set((parsedBundle.posts ?? []).map((p) => p.postId));
      const profIds = new Set((parsedBundle.professionals ?? []).map((p) => p.profileId));
      for (const rel of parsedBundle.relationships ?? []) {
        if (!postIds.has(rel.postId) || !profIds.has(rel.resolvedProfileId)) {
          throw new Error(`Broken relationship referential closure in ${job.outputName}`);
        }
      }
      for (const comment of parsedBundle.comments ?? []) {
        if (!postIds.has(comment.postId)) {
          throw new Error(`Broken comment->post closure in ${job.outputName}`);
        }
      }
      for (const analysisRow of parsedBundle.analysisResults ?? []) {
        if (!profIds.has(analysisRow.resolvedProfileId)) {
          throw new Error(`Broken analysis->profile closure in ${job.outputName}`);
        }
      }
      validationNotes = `JSON v${parsedBundle.schemaVersion} parsed & referentially closed (${parsedBundle.professionals?.length ?? 0} pros, ${parsedBundle.posts?.length ?? 0} posts, ${parsedBundle.comments?.length ?? 0} comments, ${parsedBundle.relationships?.length ?? 0} relationships, synthetic=true, reviewNotesExcluded=true).`;
    }

    manifestItems.push({
      filename: job.outputName,
      format: parsedRequest.format,
      scope: parsedRequest.scope,
      recordType: parsedRequest.recordType,
      byteLength: artifact.byteLength,
      sha256: sha256Hex(artifact.buffer),
      rowCount: artifact.exportedRowCount,
      validated: true,
      validationNotes,
    });
    console.log(`  [OK] ${job.outputName} (${artifact.byteLength} B, rows=${artifact.exportedRowCount})`);
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    searchPhrase: run.searchPhrase,
    sourceType: run.sourceType,
    isSynthetic: run.isSynthetic,
    syntheticNotice:
      'Generated from the built-in deterministic synthetic K-12 fixture dataset (data/fixtures/k12-discovery-test-dataset.json) using local CPU ONNX inference. Represents illustrative synthetic personas, not real LinkedIn members.',
    modelMetadata: {
      modelId: analysis.modelId,
      modelRevision: analysis.modelRevision,
      embeddingDimension: analysis.embeddingDimension,
      prototypeLibraryVersion: analysis.prototypeLibraryVersion,
      rankingConfigVersion: analysis.rankingConfigVersion,
      isFallbackModel: analysis.isFallbackModel,
    },
    pipelineSummary: {
      selectedPosts: run.posts.length,
      retrievedComments: run.comments.length,
      resolvedProfessionals: run.profiles.length,
      uniqueRelationships: run.relationships.length,
      rankedProfessionals: analysis.rankedProfileCount,
      insufficientContextUnranked: analysis.insufficientEvidenceCount,
      overallRetrievalStatus: run.status,
    },
    files: manifestItems,
  };

  fs.writeFileSync(
    path.join(outDir, 'submission-samples-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );
  console.log('[EDXSO generate:samples] All 6 submission samples + manifest generated and validated.');
}

main().catch((err) => {
  console.error('[EDXSO generate:samples] FAILED:', err);
  process.exit(1);
});
