import type {
  CanonicalCommentRecord,
  CanonicalDatasetMetadata,
  CanonicalPostRecord,
  CanonicalProfileRecord,
  ProviderCapabilities,
  ProviderDescriptor,
} from '../../shared/providerSchemas.ts';
import {
  ProviderUnsupportedError,
  type DataProvider,
  type PaginatedSlice,
  type PaginationOptions,
} from './types.ts';

/**
 * Integration-ready contract for a future official API or licensed third-party intelligence provider.
 * Intentionally issues zero external requests and never falls back to synthetic test data.
 */
export class LicensedApiProviderContract implements DataProvider {
  readonly id = 'authorised_api' as const;
  readonly sourceType = 'licensed_provider' as const;

  getCapabilities(): ProviderCapabilities {
    return {
      listPosts: false,
      listComments: false,
      listProfiles: false,
      pagination: false,
      completenessReporting: false,
      liveTopicSearch: false,
      datasetImport: false,
      fixtureInspection: false,
    };
  }

  async getDescriptor(_sessionId: string): Promise<ProviderDescriptor> {
    return {
      id: this.id,
      name: 'Licensed or Official API Integration',
      sourceType: this.sourceType,
      readiness: 'not_configured',
      readinessLabel: 'Not configured · Live retrieval unavailable',
      isActive: false,
      isSynthetic: false,
      requiresExternalCredentials: true,
      description:
        'Integration-ready server-side contract for an approved official API or licensed B2B data provider. No live provider is currently connected.',
      limitations:
        'Live LinkedIn scraping is explicitly prohibited. Until an authorised provider agreement and server-side credentials are configured, live topic search and record retrieval are unavailable and never silently fall back to synthetic test data.',
      integrationRequirements:
        'Requires a verified commercial or official API agreement, documented endpoint permissions, server-side environment secrets (never exposed to browser code), and rate-limit compliance mapping.',
      capabilities: this.getCapabilities(),
    };
  }

  async getDatasetMetadata(_sessionId: string): Promise<CanonicalDatasetMetadata | null> {
    return null;
  }

  private throwNotConfigured(operation: string): never {
    throw new ProviderUnsupportedError({
      code: 'PROVIDER_NOT_CONFIGURED',
      providerId: this.id,
      operation,
      message:
        'Licensed or official API provider is not configured. Live retrieval is unavailable and does not fall back to synthetic test data.',
      statusCode: 501,
    });
  }

  async listPosts(
    _sessionId: string,
    _pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalPostRecord>> {
    this.throwNotConfigured('listPosts');
  }

  async listComments(
    _sessionId: string,
    _pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalCommentRecord>> {
    this.throwNotConfigured('listComments');
  }

  async listProfiles(
    _sessionId: string,
    _pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalProfileRecord>> {
    this.throwNotConfigured('listProfiles');
  }
}
