import type {
  CanonicalCommentRecord,
  CanonicalPostRecord,
  CanonicalProfileRecord,
} from '../../shared/providerSchemas.ts';
import type {
  DiscoveredPostRecord,
  DiscoveryRelationshipRecord,
  ExtractedCommentEvent,
  IdentityConflictRecord,
  PostMatchEvidence,
  ResolvedProfessionalProfile,
  UnresolvedCommenterRecord,
} from '../../shared/discoverySchemas.ts';
import type { PaginatedSlice, PaginationOptions } from '../providers/types.ts';

export const DISCOVERY_ENGINE_LIMITS = {
  maxProviderPages: 200,
  providerPageSize: 100,
  maxRunsPerSession: 5,
  maxBytesPerRun: 4 * 1024 * 1024, // 4 MiB per run
  maxSessionCombinedBytes: 16 * 1024 * 1024, // 16 MiB datasets + runs per session
  maxGlobalCombinedBytes: 64 * 1024 * 1024, // 64 MiB combined across all sessions
  runTtlMs: 30 * 60 * 1000, // 30 minutes aligned with session TTL
} as const;

export class DiscoveryEngineError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: string[];

  constructor(code: string, message: string, statusCode: number = 400, details?: string[]) {
    super(message);
    this.name = 'DiscoveryEngineError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface PaginationTraversalResult<T> {
  items: T[];
  pagesFetched: number;
  paginationComplete: boolean;
  stopReason: 'end_of_pages' | 'repeated_page' | 'max_pages_reached' | 'provider_error';
  warnings: string[];
  errorMessage: string | null;
}

/**
 * Bounded pagination traversal over any DataProvider list* method.
 * Protects against infinite loops, repeated page indices, max-page runaway, and mid-traversal failures.
 */
export async function traverseProviderPages<T>(
  fetchPage: (options: PaginationOptions) => Promise<PaginatedSlice<T>>,
  options: {
    resourceLabel: string;
    pageSize?: number;
    maxPages?: number;
    keyExtractor?: (item: T) => string;
  }
): Promise<PaginationTraversalResult<T>> {
  const pageSize = options.pageSize ?? DISCOVERY_ENGINE_LIMITS.providerPageSize;
  const maxPages = options.maxPages ?? DISCOVERY_ENGINE_LIMITS.maxProviderPages;

  const items: T[] = [];
  const warnings: string[] = [];
  const seenPageNumbers = new Set<number>();
  let requestedPage = 1;
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    let slice: PaginatedSlice<T>;
    try {
      slice = await fetchPage({ page: requestedPage, pageSize });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Provider failed while fetching ${options.resourceLabel}.`;
      warnings.push(
        `Pagination for ${options.resourceLabel} stopped at page ${requestedPage} due to a provider error: ${msg}`
      );
      return {
        items,
        pagesFetched,
        paginationComplete: false,
        stopReason: 'provider_error',
        warnings,
        errorMessage: msg,
      };
    }

    const reportedPage = slice.pagination.page;
    // Detect stagnant/repeated page loop when provider ignores requested page advancement
    if (pagesFetched > 0 && seenPageNumbers.has(reportedPage)) {
      warnings.push(
        `Pagination loop detected while traversing ${options.resourceLabel} (repeated page ${reportedPage}). Coverage marked incomplete.`
      );
      return {
        items,
        pagesFetched,
        paginationComplete: false,
        stopReason: 'repeated_page',
        warnings,
        errorMessage: null,
      };
    }

    seenPageNumbers.add(reportedPage);
    pagesFetched += 1;

    if (slice.items.length > 0) {
      items.push(...slice.items);
    }

    if (!slice.pagination.hasNextPage || slice.items.length === 0) {
      return {
        items,
        pagesFetched,
        paginationComplete: true,
        stopReason: 'end_of_pages',
        warnings,
        errorMessage: null,
      };
    }

    requestedPage += 1;
  }

  warnings.push(
    `Pagination for ${options.resourceLabel} reached the safety limit of ${maxPages} pages. Coverage marked partial.`
  );
  return {
    items,
    pagesFetched,
    paginationComplete: false,
    stopReason: 'max_pages_reached',
    warnings,
    errorMessage: null,
  };
}

export interface SelectedPostCandidate {
  post: CanonicalPostRecord;
  publishedAtMs: number;
  matchEvidence: PostMatchEvidence;
}

export interface PostSelectionOutput {
  sourceDatasetPosts: number;
  deduplicatedSourcePosts: number;
  duplicateSourcePostsSkipped: number;
  invalidDatePostsSkipped: number;
  futureDatePostsSkipped: number;
  recencyEligiblePosts: number;
  eligibleMatchingPosts: number;
  selectedCandidates: SelectedPostCandidate[];
  referenceTimestamp: string;
  referenceClockLabel: string;
  pagesFetched: number;
  paginationComplete: boolean;
  warnings: string[];
}

export interface CommentExtractionOutput {
  commentsByPost: Map<string, CanonicalCommentRecord[]>;
  allUniqueComments: CanonicalCommentRecord[];
  profilesById: Map<string, CanonicalProfileRecord>;
  duplicateCommentCountByPost: Map<string, number>;
  totalDuplicateCommentEvents: number;
  commentsPagesFetched: number;
  profilesPagesFetched: number;
  commentsPaginationComplete: boolean;
  profilesPaginationComplete: boolean;
  warnings: string[];
}

export interface IdentityResolutionOutput {
  resolvedProfiles: ResolvedProfessionalProfile[];
  extractedComments: ExtractedCommentEvent[];
  unresolvedCommenters: UnresolvedCommenterRecord[];
  identityConflicts: IdentityConflictRecord[];
  identityMergeCount: number;
  warnings: string[];
}

export interface RelationshipBuildOutput {
  relationships: DiscoveryRelationshipRecord[];
  discoveredPosts: DiscoveredPostRecord[];
  warnings: string[];
}
