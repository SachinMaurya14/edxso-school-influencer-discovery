import type {
  CanonicalDatasetMetadata,
  CanonicalPostRecord,
} from '../../shared/providerSchemas.ts';
import type { MatchingMode } from '../../shared/discoverySchemas.ts';
import type { CustomDateRange, RecencyWindow } from '../../shared/schemas.ts';
import type { DataProvider } from '../providers/types.ts';
import { matchPostAgainstPhrase } from './phraseMatching.ts';
import {
  traverseProviderPages,
  type PostSelectionOutput,
  type SelectedPostCandidate,
} from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

function computePostDeduplicationKey(
  providerId: string,
  post: CanonicalPostRecord
): string {
  if (post.sourcePostId && post.sourcePostId.trim().length > 0) {
    return `${providerId}::src::${post.sourcePostId.trim()}`;
  }
  if (post.canonicalUrl && post.canonicalUrl.trim().length > 0) {
    return `url::${post.canonicalUrl.trim()}`;
  }
  return `id::${post.id}`;
}

export interface PostSelectionParams {
  provider: DataProvider;
  sessionId: string;
  metadata: CanonicalDatasetMetadata;
  searchPhrase: string;
  matchingMode: MatchingMode;
  recencyWindow: RecencyWindow;
  customDateRange: CustomDateRange | null;
  targetPostCount: number;
  nowMs?: number;
  pageSize?: number;
  maxPages?: number;
}

/**
 * Resolves the explicit reference clock for recency filtering:
 * - Synthetic fixture datasets use their documented referenceTimestamp for reproducible evaluation.
 * - Authorised imported datasets always use the actual server clock (never rewriting publication dates).
 */
export function resolveReferenceClock(
  metadata: CanonicalDatasetMetadata,
  nowMs: number = Date.now()
): { referenceMs: number; referenceTimestamp: string; referenceClockLabel: string } {
  if (metadata.isSynthetic && metadata.referenceTimestamp) {
    const parsed = Date.parse(metadata.referenceTimestamp);
    if (!Number.isNaN(parsed)) {
      const iso = new Date(parsed).toISOString();
      return {
        referenceMs: parsed,
        referenceTimestamp: iso,
        referenceClockLabel: `Synthetic fixture reference clock (${iso.slice(0, 10)})`,
      };
    }
  }

  const liveIso = new Date(nowMs).toISOString();
  return {
    referenceMs: nowMs,
    referenceTimestamp: liveIso,
    referenceClockLabel: `Live server clock (${liveIso.slice(0, 10)})`,
  };
}

/**
 * Computes inclusive UTC timestamp boundaries for the requested recency setting.
 */
export function computeRecencyBounds(
  recencyWindow: RecencyWindow,
  customDateRange: CustomDateRange | null,
  referenceMs: number
): { minMs: number; maxMs: number; label: string } {
  if (recencyWindow === 'custom' && customDateRange) {
    const fromMs = Date.parse(`${customDateRange.from}T00:00:00.000Z`);
    const toMs = Date.parse(`${customDateRange.to}T23:59:59.999Z`);
    return {
      minMs: fromMs,
      maxMs: Math.min(toMs, referenceMs),
      label: `${customDateRange.from} to ${customDateRange.to}`,
    };
  }

  const days = recencyWindow === '7d' ? 7 : recencyWindow === '90d' ? 90 : 30;
  return {
    minMs: referenceMs - days * DAY_MS,
    maxMs: referenceMs,
    label: `Last ${days} days`,
  };
}

/**
 * Executes Stage 02 (Post Discovery):
 * 1. Traverses all provider post pages via bounded pagination.
 * 2. Eliminates duplicate source posts deterministically.
 * 3. Applies strict recency & future-date exclusion using the explicit reference clock.
 * 4. Applies deterministic phrase matching strictly against authorised post contentSnippet.
 * 5. Sorts eligible matches by publication recency DESC with deterministic tie-breakers.
 * 6. Selects up to targetPostCount (max 5) without ever fabricating posts.
 */
export async function selectEligiblePosts(
  params: PostSelectionParams
): Promise<PostSelectionOutput> {
  const nowMs = params.nowMs ?? Date.now();
  const { referenceMs, referenceTimestamp, referenceClockLabel } = resolveReferenceClock(
    params.metadata,
    nowMs
  );
  const bounds = computeRecencyBounds(
    params.recencyWindow,
    params.customDateRange,
    referenceMs
  );

  const traversal = await traverseProviderPages(
    (pagination) => params.provider.listPosts(params.sessionId, pagination),
    {
      resourceLabel: 'posts',
      pageSize: params.pageSize,
      maxPages: params.maxPages,
    }
  );

  const warnings: string[] = [...traversal.warnings];
  const seenKeys = new Set<string>();
  const uniquePosts: CanonicalPostRecord[] = [];
  let duplicateSourcePostsSkipped = 0;

  for (const post of traversal.items) {
    const key = computePostDeduplicationKey(params.provider.id, post);
    if (seenKeys.has(key)) {
      duplicateSourcePostsSkipped += 1;
      continue;
    }
    seenKeys.add(key);
    uniquePosts.push(post);
  }

  if (duplicateSourcePostsSkipped > 0) {
    warnings.push(
      `Skipped ${duplicateSourcePostsSkipped} duplicate source post record${duplicateSourcePostsSkipped === 1 ? '' : 's'} during retrieval.`
    );
  }

  let invalidDatePostsSkipped = 0;
  let futureDatePostsSkipped = 0;
  let recencyEligiblePosts = 0;
  const matchedCandidates: SelectedPostCandidate[] = [];

  for (const post of uniquePosts) {
    const publishedAtMs = Date.parse(post.publishedAt);
    if (Number.isNaN(publishedAtMs)) {
      invalidDatePostsSkipped += 1;
      continue;
    }

    if (publishedAtMs > referenceMs) {
      futureDatePostsSkipped += 1;
      continue;
    }

    if (publishedAtMs < bounds.minMs || publishedAtMs > bounds.maxMs) {
      continue;
    }

    recencyEligiblePosts += 1;

    const matchEvidence = matchPostAgainstPhrase(
      post,
      params.searchPhrase,
      params.matchingMode
    );
    if (!matchEvidence) {
      continue;
    }

    matchedCandidates.push({
      post,
      publishedAtMs,
      matchEvidence,
    });
  }

  if (invalidDatePostsSkipped > 0) {
    warnings.push(
      `Excluded ${invalidDatePostsSkipped} post${invalidDatePostsSkipped === 1 ? '' : 's'} with invalid publication timestamps.`
    );
  }
  if (futureDatePostsSkipped > 0) {
    warnings.push(
      `Excluded ${futureDatePostsSkipped} future-dated post${futureDatePostsSkipped === 1 ? '' : 's'} relative to ${referenceClockLabel}.`
    );
  }

  // Deterministic ordering:
  // - Strict phrase mode: publication recency DESC first (never term frequency), then canonical URL ASC, then ID ASC.
  // - Related terms mode: exact_phrase matches before related_terms matches, then recency DESC, then lexicalScore DESC, then tie-breakers.
  matchedCandidates.sort((a, b) => {
    if (params.matchingMode === 'related_terms') {
      const aExact = a.matchEvidence.matchStatus === 'exact_phrase' ? 1 : 0;
      const bExact = b.matchEvidence.matchStatus === 'exact_phrase' ? 1 : 0;
      if (aExact !== bExact) {
        return bExact - aExact;
      }
    }

    if (a.publishedAtMs !== b.publishedAtMs) {
      return b.publishedAtMs - a.publishedAtMs;
    }

    if (params.matchingMode === 'related_terms') {
      const aScore = a.matchEvidence.lexicalScore ?? 0;
      const bScore = b.matchEvidence.lexicalScore ?? 0;
      if (aScore !== bScore) {
        return bScore - aScore;
      }
    }

    const aUrl = (a.post.canonicalUrl ?? a.post.originalUrl).toLowerCase();
    const bUrl = (b.post.canonicalUrl ?? b.post.originalUrl).toLowerCase();
    const urlCmp = aUrl.localeCompare(bUrl);
    if (urlCmp !== 0) {
      return urlCmp;
    }

    return a.post.id.localeCompare(b.post.id);
  });

  const selectedCandidates = matchedCandidates.slice(0, params.targetPostCount);

  if (matchedCandidates.length === 0) {
    warnings.push(
      `No eligible source posts matched "${params.searchPhrase}" within ${bounds.label} (${params.matchingMode === 'strict_phrase' ? 'strict phrase matching' : 'related-term lexical matching'}).`
    );
  } else if (selectedCandidates.length < params.targetPostCount) {
    warnings.push(
      `Only ${selectedCandidates.length} of the target ${params.targetPostCount} eligible posts matched "${params.searchPhrase}" within ${bounds.label}. No additional posts were fabricated.`
    );
  }

  return {
    sourceDatasetPosts: traversal.items.length,
    deduplicatedSourcePosts: uniquePosts.length,
    duplicateSourcePostsSkipped,
    invalidDatePostsSkipped,
    futureDatePostsSkipped,
    recencyEligiblePosts,
    eligibleMatchingPosts: matchedCandidates.length,
    selectedCandidates,
    referenceTimestamp,
    referenceClockLabel,
    pagesFetched: traversal.pagesFetched,
    paginationComplete: traversal.paginationComplete,
    warnings,
  };
}
