import fs from 'node:fs';
import path from 'node:path';
import {
  type CanonicalCommentRecord,
  type CanonicalDatasetMetadata,
  type CanonicalPostRecord,
  type CanonicalProfileRecord,
  type ProviderCapabilities,
  type ProviderDescriptor,
} from '../../shared/providerSchemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import { safeParseJsonText } from '../data/normalisation.ts';
import { buildSyntheticProvenance } from '../data/provenance.ts';
import {
  validateAndNormalizeDataset,
  type RawCommentInput,
  type RawPostInput,
  type RawProfileInput,
  type ValidatedDatasetBundle,
} from '../data/validation.ts';
import {
  paginateArray,
  type DataProvider,
  type PaginatedSlice,
  type PaginationOptions,
} from './types.ts';

const DEFAULT_FIXTURE_PATH = path.resolve(
  process.cwd(),
  'data/fixtures/k12-discovery-test-dataset.json'
);

export interface TestFixtureInspection {
  metadata: CanonicalDatasetMetadata;
  samplePosts: CanonicalPostRecord[];
  sampleProfiles: CanonicalProfileRecord[];
  validationStatus: 'valid' | 'valid_with_warnings';
}

export class TestDatasetProvider implements DataProvider {
  readonly id = 'labelled_test_dataset' as const;
  readonly sourceType = 'synthetic_test' as const;

  private readonly fixturePath: string;
  private readonly datasetStore: BoundedDatasetStore;
  private cachedFixture: ValidatedDatasetBundle | null = null;

  constructor(datasetStore: BoundedDatasetStore, fixturePath: string = DEFAULT_FIXTURE_PATH) {
    this.datasetStore = datasetStore;
    this.fixturePath = fixturePath;
  }

  getCapabilities(): ProviderCapabilities {
    return {
      listPosts: true,
      listComments: true,
      listProfiles: true,
      pagination: true,
      completenessReporting: true,
      liveTopicSearch: false,
      datasetImport: false,
      fixtureInspection: true,
    };
  }

  loadValidatedFixture(): ValidatedDatasetBundle {
    if (this.cachedFixture) {
      return this.cachedFixture;
    }

    const rawText = fs.readFileSync(this.fixturePath, 'utf8');
    const fileSizeBytes = Buffer.byteLength(rawText, 'utf8');
    const parsed = safeParseJsonText(rawText);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
      throw new Error(`Invalid synthetic test fixture JSON at ${this.fixturePath}`);
    }

    const doc = parsed.value as Record<string, unknown>;
    const rawPosts = Array.isArray(doc.posts) ? doc.posts : [];
    const rawProfiles = Array.isArray(doc.profiles) ? doc.profiles : [];
    const rawComments = Array.isArray(doc.comments) ? doc.comments : [];

    const referenceTimestamp =
      typeof doc.referenceTimestamp === 'string' ? doc.referenceTimestamp : null;
    const baseProvenance = buildSyntheticProvenance({
      sourceName:
        typeof doc.sourceName === 'string'
          ? doc.sourceName
          : 'EDXSO Labelled Synthetic Fixture',
      ingestedAt: referenceTimestamp ?? new Date().toISOString(),
      sourceRetrievedAt: referenceTimestamp,
    });

    const posts: RawPostInput[] = rawPosts.map((p, idx) => {
      const obj = p as Record<string, unknown>;
      return {
        location: `posts[${idx}]`,
        id: obj.id,
        sourcePostId: obj.sourcePostId,
        postUrl: obj.postUrl,
        authorName: obj.authorName,
        authorProfileUrl: obj.authorProfileUrl,
        publishedAt: obj.publishedAt,
        contentSnippet: obj.contentSnippet,
        topicTags: obj.topicTags,
        knownCommentTotal: obj.knownCommentTotal,
        commentCompleteness: obj.commentCompleteness,
        completenessNote: obj.completenessNote,
      };
    });

    const profiles: RawProfileInput[] = rawProfiles.map((p, idx) => {
      const obj = p as Record<string, unknown>;
      return {
        location: `profiles[${idx}]`,
        id: obj.id,
        sourceProfileId: obj.sourceProfileId,
        profileUrl: obj.profileUrl,
        name: obj.name,
        currentRole: obj.currentRole,
        organisation: obj.organisation,
        locationText: obj.location,
        headlineOrSummary: obj.headlineOrSummary,
        professionalEvidence: obj.professionalEvidence,
      };
    });

    const comments: RawCommentInput[] = rawComments.map((c, idx) => {
      const obj = c as Record<string, unknown>;
      return {
        location: `comments[${idx}]`,
        id: obj.id,
        sourceCommentId: obj.sourceCommentId,
        postId: obj.postId,
        commenterProfileId: obj.commenterProfileId,
        publishedAt: obj.publishedAt,
        content: obj.content,
        parentCommentId: obj.parentCommentId,
      };
    });

    const result = validateAndNormalizeDataset({
      format: 'fixture',
      datasetId:
        typeof doc.datasetId === 'string' ? doc.datasetId : 'edxso-fixture-k12-v1',
      datasetName:
        typeof doc.datasetName === 'string'
          ? doc.datasetName
          : 'EDXSO K-12 Discovery Evaluation Fixture (Synthetic)',
      schemaVersion: typeof doc.schemaVersion === 'string' ? doc.schemaVersion : '1.0.0',
      fileSizeBytes,
      totalInputRecords: rawPosts.length + rawProfiles.length + rawComments.length,
      isSynthetic: true,
      sourceDescription:
        typeof doc.sourceDescription === 'string'
          ? doc.sourceDescription
          : 'Deterministic synthetic K-12 evaluation fixture.',
      authorisationDeclaration:
        typeof doc.authorisationDeclaration === 'string'
          ? doc.authorisationDeclaration
          : 'Synthetic evaluation dataset created exclusively for EDXSO testing.',
      referenceTimestamp,
      dateStrategyNote:
        typeof doc.dateStrategyNote === 'string' ? doc.dateStrategyNote : null,
      sourceRetrievedAt: referenceTimestamp,
      supportedTopics: Array.isArray(doc.supportedTopics)
        ? doc.supportedTopics.filter((t): t is string => typeof t === 'string')
        : [],
      baseProvenance,
      posts,
      profiles,
      comments,
      nowIso: referenceTimestamp ?? new Date().toISOString(),
    });

    if (!result.report.valid || !result.dataset) {
      const firstErr = result.report.diagnostics.find((d) => d.severity === 'error');
      throw new Error(
        `Synthetic test fixture failed schema validation: ${firstErr?.message ?? 'unknown error'}`
      );
    }

    this.cachedFixture = result.dataset;
    return this.cachedFixture;
  }

  getFixtureInspection(): TestFixtureInspection {
    const fixture = this.loadValidatedFixture();
    return {
      metadata: fixture.metadata,
      samplePosts: fixture.posts.slice(0, 4),
      sampleProfiles: fixture.profiles.slice(0, 5),
      validationStatus: fixture.metadata.validationStatus,
    };
  }

  activateForSession(
    sessionId: string,
    nowMs: number = Date.now()
  ): ValidatedDatasetBundle {
    const fixture = this.loadValidatedFixture();
    const activatedIso = new Date(nowMs).toISOString();
    // Avoid duplicating large record arrays; share immutable fixture records with session activation metadata
    const sessionBundle: ValidatedDatasetBundle = {
      ...fixture,
      metadata: {
        ...fixture.metadata,
        importedAt: activatedIso,
      },
    };
    return this.datasetStore.setActiveDataset(sessionId, sessionBundle, nowMs);
  }

  async getDescriptor(sessionId: string): Promise<ProviderDescriptor> {
    const active = this.datasetStore.getActiveDataset(sessionId);
    const isActive = active?.metadata.providerId === this.id;
    const fixture = this.loadValidatedFixture();

    return {
      id: this.id,
      name: 'Labelled Test Dataset',
      sourceType: this.sourceType,
      readiness: 'available',
      readinessLabel: isActive
        ? 'Active in session (Synthetic fixture)'
        : 'Available offline · Ready to activate',
      isActive,
      isSynthetic: true,
      requiresExternalCredentials: false,
      description: `Offline deterministic synthetic fixture (${fixture.metadata.postCount} posts, ${fixture.metadata.commentCount} comments, ${fixture.metadata.profileCount} profiles) for repeatable evaluation without paid credentials.`,
      limitations:
        'Contains synthetic K-12 archetypes and reserved .invalid URLs only. Never represents real LinkedIn members or live social network data.',
      integrationRequirements:
        'No external API credentials required. Activate directly for your temporary workspace session.',
      capabilities: this.getCapabilities(),
    };
  }

  async getDatasetMetadata(_sessionId: string): Promise<CanonicalDatasetMetadata> {
    return this.loadValidatedFixture().metadata;
  }

  async listPosts(
    _sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalPostRecord>> {
    return paginateArray(this.loadValidatedFixture().posts, pagination);
  }

  async listComments(
    _sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalCommentRecord>> {
    return paginateArray(this.loadValidatedFixture().comments, pagination);
  }

  async listProfiles(
    _sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalProfileRecord>> {
    return paginateArray(this.loadValidatedFixture().profiles, pagination);
  }
}
