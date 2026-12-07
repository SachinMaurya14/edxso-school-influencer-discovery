import {
  STORAGE_LIMITS,
  type CanonicalCommentRecord,
  type CanonicalDatasetMetadata,
  type CanonicalPostRecord,
  type CanonicalProfileRecord,
  type PaginationMeta,
  type ProviderCapabilities,
  type ProviderDescriptor,
} from '../../shared/providerSchemas.ts';
import type { DataSourceType, ProviderPreference } from '../../shared/schemas.ts';

export class ProviderUnsupportedError extends Error {
  readonly code: string;
  readonly providerId: ProviderPreference;
  readonly operation: string;
  readonly statusCode: number;

  constructor(params: {
    code: string;
    providerId: ProviderPreference;
    operation: string;
    message: string;
    statusCode?: number;
  }) {
    super(params.message);
    this.name = 'ProviderUnsupportedError';
    this.code = params.code;
    this.providerId = params.providerId;
    this.operation = params.operation;
    this.statusCode = params.statusCode ?? 501;
  }
}

export interface PaginationOptions {
  page?: number;
  pageSize?: number;
}

export interface PaginatedSlice<T> {
  items: T[];
  pagination: PaginationMeta;
}

export function paginateArray<T>(
  items: readonly T[],
  options: PaginationOptions = {}
): PaginatedSlice<T> {
  const rawPageSize = options.pageSize ?? STORAGE_LIMITS.defaultPageSize;
  const pageSize = Math.min(
    STORAGE_LIMITS.maxPageSize,
    Math.max(1, Number.isFinite(rawPageSize) ? Math.floor(rawPageSize) : STORAGE_LIMITS.defaultPageSize)
  );
  const totalItems = items.length;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize);
  const rawPage = options.page ?? 1;
  const requestedPage = Math.max(1, Number.isFinite(rawPage) ? Math.floor(rawPage) : 1);
  const page = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);

  const startIndex = (page - 1) * pageSize;
  const slice = items.slice(startIndex, startIndex + pageSize);

  return {
    items: slice,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages,
      hasNextPage: totalPages > 0 && page < totalPages,
      hasPreviousPage: totalPages > 0 && page > 1,
    },
  };
}

export interface DataProvider {
  readonly id: ProviderPreference;
  readonly sourceType: DataSourceType;

  getCapabilities(): ProviderCapabilities;
  getDescriptor(sessionId: string): Promise<ProviderDescriptor>;
  getDatasetMetadata(sessionId: string): Promise<CanonicalDatasetMetadata | null>;
  listPosts(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalPostRecord>>;
  listComments(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalCommentRecord>>;
  listProfiles(
    sessionId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedSlice<CanonicalProfileRecord>>;
}
