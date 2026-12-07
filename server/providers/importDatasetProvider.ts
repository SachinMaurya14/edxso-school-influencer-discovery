import type {
  CanonicalCommentRecord,
  CanonicalDatasetMetadata,
  CanonicalPostRecord,
  CanonicalProfileRecord,
  ProviderCapabilities,
  ProviderDescriptor,
} from '../../shared/providerSchemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import {
  paginateArray,
  ProviderUnsupportedError,
  type DataProvider,
  type PaginatedSlice,
  type PaginationOptions,
} from './types.ts';

export class ImportDatasetProvider implements DataProvider {
  readonly id = 'authorised_import' as const;
  readonly sourceType = 'authorised_import' as const;

  private readonly datasetStore: BoundedDatasetStore;

  constructor(datasetStore: BoundedDatasetStore) {
    this.datasetStore = datasetStore;
  }

  getCapabilities(): ProviderCapabilities {
    return {
      listPosts: true,
      listComments: true,
      listProfiles: true,
      pagination: true,
      completenessReporting: true,
      liveTopicSearch: false,
      datasetImport: true,
      fixtureInspection: false,
    };
  }

  private getSessionImportedDataset(sessionId: string) {
    const active = this.datasetStore.getActiveDataset(sessionId);
    if (!active || active.metadata.providerId !== this.id) {
      return null;
    }
    return active;
  }

  async getDescriptor(sessionId: string): Promise<ProviderDescriptor> {
    const imported = this.getSessionImportedDataset(sessionId);
    const isActive = imported !== null;

    return {
      id: this.id,
      name: 'Authorised JSON / CSV Import',
      sourceType: this.sourceType,
      readiness: isActive ? 'available' : 'requires_import',
      readinessLabel: isActive
        ? `Active in session (${imported.metadata.postCount} posts imported)`
        : 'Ready for JSON / CSV upload',
      isActive,
      isSynthetic: false,
      requiresExternalCredentials: false,
      description:
        'Ingests user-supplied authorised JSON or RFC-4180 CSV datasets with strict schema validation, normalisation, referential integrity checks, and session-isolated storage.',
      limitations:
        'Authorisation and completeness declarations are user-asserted and not independently verified by EDXSO. Imported URLs are stored as references only and never fetched.',
      integrationRequirements:
        'Upload a valid UTF-8 JSON or CSV file (up to 5 MiB) conforming to the EDXSO import schema and confirm authorised possession.',
      capabilities: this.getCapabilities(),
    };
  }

  async getDatasetMetadata(
    sessionId: string
  ): Promise<CanonicalDatasetMetadata | null> {
    return this.getSessionImportedDataset(sessionId)?.metadata ?? null;
  }

  async listPosts(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalPostRecord>> {
    const dataset = this.getSessionImportedDataset(sessionId);
    if (!dataset) {
      throw new ProviderUnsupportedError({
        code: 'NO_ACTIVE_IMPORTED_DATASET',
        providerId: this.id,
        operation: 'listPosts',
        message: 'No validated imported dataset is currently active in this session.',
        statusCode: 404,
      });
    }
    return paginateArray(dataset.posts, pagination);
  }

  async listComments(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalCommentRecord>> {
    const dataset = this.getSessionImportedDataset(sessionId);
    if (!dataset) {
      throw new ProviderUnsupportedError({
        code: 'NO_ACTIVE_IMPORTED_DATASET',
        providerId: this.id,
        operation: 'listComments',
        message: 'No validated imported dataset is currently active in this session.',
        statusCode: 404,
      });
    }
    return paginateArray(dataset.comments, pagination);
  }

  async listProfiles(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalProfileRecord>> {
    const dataset = this.getSessionImportedDataset(sessionId);
    if (!dataset) {
      throw new ProviderUnsupportedError({
        code: 'NO_ACTIVE_IMPORTED_DATASET',
        providerId: this.id,
        operation: 'listProfiles',
        message: 'No validated imported dataset is currently active in this session.',
        statusCode: 404,
      });
    }
    return paginateArray(dataset.profiles, pagination);
  }
}
