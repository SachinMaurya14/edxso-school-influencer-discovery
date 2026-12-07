import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DATASET_SCHEMA_VERSION,
  toActiveDatasetSummary,
  type CanonicalCommentRecord,
  type CanonicalDatasetMetadata,
  type CanonicalPostRecord,
  type CanonicalProfileRecord,
  type ProviderCapabilities,
  type ProviderDescriptor,
} from '../shared/providerSchemas.ts';
import { BoundedDatasetStore } from '../server/data/datasetStore.ts';
import { validateCsvImport, validateJsonImport } from '../server/data/importService.ts';
import { buildSyntheticProvenance } from '../server/data/provenance.ts';
import { DiscoveryService, toActiveRunSummary } from '../server/discovery/discoveryService.ts';
import { extractCommentsForPosts } from '../server/discovery/commentExtraction.ts';
import { resolveCommenterIdentities } from '../server/discovery/identityResolution.ts';
import { matchPostAgainstPhrase } from '../server/discovery/phraseMatching.ts';
import { selectEligiblePosts } from '../server/discovery/postSelection.ts';
import { buildPostCommenterRelationships } from '../server/discovery/relationshipBuilder.ts';
import { BoundedRunStore } from '../server/discovery/runStore.ts';
import { DiscoveryEngineError } from '../server/discovery/types.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';
import {
  paginateArray,
  ProviderUnsupportedError,
  type DataProvider,
  type PaginatedSlice,
  type PaginationOptions,
} from '../server/providers/types.ts';
import { BoundedSessionStore } from '../server/sessionStore.ts';
import {
  createInitialWorkspaceState,
  deriveOverviewMetrics,
  evaluateDiscoveryReadiness,
  toggleShortlistInState,
  workspaceReducer,
} from '../src/features/session/sessionLogic.ts';

function makeProvenance() {
  return buildSyntheticProvenance({
    sourceName: 'Phase 05 Unit Test Fixture',
    ingestedAt: '2026-12-01T12:00:00.000Z',
    sourceRetrievedAt: '2026-12-01T12:00:00.000Z',
  });
}

function makePost(overrides: Partial<CanonicalPostRecord> & { id: string }): CanonicalPostRecord {
  return {
    id: overrides.id,
    sourcePostId: overrides.sourcePostId ?? overrides.id,
    originalUrl:
      overrides.originalUrl ?? `https://www.linkedin.invalid/feed/update/${overrides.id}`,
    canonicalUrl:
      overrides.canonicalUrl ?? `https://www.linkedin.invalid/feed/update/${overrides.id}`,
    authorName: overrides.authorName ?? 'Test Author',
    authorProfileUrl: overrides.authorProfileUrl ?? null,
    publishedAt: overrides.publishedAt ?? '2026-11-25T10:00:00.000Z',
    contentSnippet:
      overrides.contentSnippet ?? 'Discussion on K12 B2B Sales across school districts.',
    topicTags: overrides.topicTags ?? [],
    knownCommentTotal: overrides.knownCommentTotal ?? null,
    retrievedCommentCount: overrides.retrievedCommentCount ?? 0,
    commentCompleteness: overrides.commentCompleteness ?? 'complete',
    completenessNote: overrides.completenessNote ?? null,
    provenance: overrides.provenance ?? makeProvenance(),
  };
}

function makeProfile(
  overrides: Partial<CanonicalProfileRecord> & { id: string }
): CanonicalProfileRecord {
  const originalUrl =
    overrides.originalProfileUrl !== undefined
      ? overrides.originalProfileUrl
      : `https://www.linkedin.invalid/in/${overrides.id}`;
  return {
    id: overrides.id,
    sourceProfileId: overrides.sourceProfileId !== undefined ? overrides.sourceProfileId : overrides.id,
    originalProfileUrl: originalUrl,
    canonicalProfileUrl:
      overrides.canonicalProfileUrl !== undefined ? overrides.canonicalProfileUrl : originalUrl,
    name: overrides.name ?? `Person ${overrides.id}`,
    currentRole: overrides.currentRole !== undefined ? overrides.currentRole : 'School Advisor',
    organisation: overrides.organisation !== undefined ? overrides.organisation : 'District Partners',
    location: overrides.location !== undefined ? overrides.location : 'Chicago, US',
    headlineOrSummary:
      overrides.headlineOrSummary !== undefined
        ? overrides.headlineOrSummary
        : 'Advises K-12 schools.',
    professionalEvidence: overrides.professionalEvidence ?? null,
    dataCompleteness: overrides.dataCompleteness ?? {
      hasRole: Boolean(overrides.currentRole ?? 'School Advisor'),
      hasOrganisation: Boolean(overrides.organisation ?? 'District Partners'),
      hasLocation: Boolean(overrides.location ?? 'Chicago, US'),
      hasSummary: Boolean(overrides.headlineOrSummary ?? 'Advises K-12 schools.'),
      missingFields: [],
    },
    provenance: overrides.provenance ?? makeProvenance(),
  };
}

function makeComment(
  overrides: Partial<CanonicalCommentRecord> & { id: string; postId: string; commenterProfileId: string }
): CanonicalCommentRecord {
  return {
    id: overrides.id,
    sourceCommentId: overrides.sourceCommentId !== undefined ? overrides.sourceCommentId : overrides.id,
    postId: overrides.postId,
    commenterProfileId: overrides.commenterProfileId,
    commenterSourceId: overrides.commenterSourceId ?? overrides.commenterProfileId,
    publishedAt: overrides.publishedAt !== undefined ? overrides.publishedAt : '2026-11-26T12:00:00.000Z',
    content: overrides.content ?? 'Insightful discussion on school leadership.',
    parentCommentId: overrides.parentCommentId ?? null,
    provenance: overrides.provenance ?? makeProvenance(),
  };
}

function makeMockProvider(params: {
  id?: 'labelled_test_dataset' | 'authorised_import';
  posts: CanonicalPostRecord[];
  comments: CanonicalCommentRecord[];
  profiles: CanonicalProfileRecord[];
  metadata?: Partial<CanonicalDatasetMetadata>;
  failCommentsOnPage?: number;
  repeatCommentsPage?: boolean;
}): DataProvider {
  const id = params.id ?? 'labelled_test_dataset';
  const sourceType = id === 'labelled_test_dataset' ? 'synthetic_test' : 'authorised_import';
  const metadata: CanonicalDatasetMetadata = {
    schemaVersion: DATASET_SCHEMA_VERSION,
    datasetId: 'mock-ds-v1',
    datasetName: 'Mock Test Dataset',
    sourceType,
    providerId: id,
    providerLabel: id === 'labelled_test_dataset' ? 'Labelled Test Dataset' : 'Authorised Import',
    isSynthetic: id === 'labelled_test_dataset',
    authorisationStatus: id === 'labelled_test_dataset' ? 'synthetic_test' : 'user_asserted',
    authorisationDeclaration: 'Unit test mock provider.',
    completenessBasis:
      id === 'labelled_test_dataset' ? 'synthetic_fixture_declared' : 'user_asserted',
    importedAt: '2026-12-01T12:00:00.000Z',
    sourceRetrievedAt: '2026-12-01T12:00:00.000Z',
    sourceDescription: 'Unit test dataset',
    referenceTimestamp: id === 'labelled_test_dataset' ? '2026-12-01T12:00:00.000Z' : null,
    dateStrategyNote: null,
    postCount: params.posts.length,
    commentCount: params.comments.length,
    profileCount: params.profiles.length,
    relationshipCount: 0,
    supportedTopics: [],
    completenessBreakdown: { complete: params.posts.length, partial: 0, unknown: 0, unavailable: 0 },
    validationStatus: 'valid',
    warningCount: 0,
    warnings: [],
    estimatedMemoryBytes: 8_192,
    retentionNote: 'Ephemeral test data.',
    ...params.metadata,
  };

  return {
    id,
    sourceType,
    getCapabilities(): ProviderCapabilities {
      return {
        listPosts: true,
        listComments: true,
        listProfiles: true,
        pagination: true,
        completenessReporting: true,
        liveTopicSearch: false,
        datasetImport: false,
        fixtureInspection: false,
      };
    },
    async getDescriptor(): Promise<ProviderDescriptor> {
      return {
        id,
        name: metadata.providerLabel,
        sourceType,
        readiness: 'available',
        readinessLabel: 'Available',
        isActive: true,
        isSynthetic: metadata.isSynthetic,
        requiresExternalCredentials: false,
        description: 'Mock provider',
        limitations: 'Mock only',
        integrationRequirements: 'None',
        capabilities: this.getCapabilities(),
      };
    },
    async getDatasetMetadata() {
      return metadata;
    },
    async listPosts(_sid: string, pagination?: PaginationOptions): Promise<PaginatedSlice<CanonicalPostRecord>> {
      return paginateArray(params.posts, pagination);
    },
    async listComments(_sid: string, pagination?: PaginationOptions): Promise<PaginatedSlice<CanonicalCommentRecord>> {
      const page = pagination?.page ?? 1;
      if (params.failCommentsOnPage && page === params.failCommentsOnPage) {
        throw new Error(`Simulated provider failure on comments page ${page}`);
      }
      if (params.repeatCommentsPage && page > 1) {
        // Simulate buggy provider that keeps returning page 1 with hasNextPage: true
        const slice = paginateArray(params.comments, { page: 1, pageSize: pagination?.pageSize ?? 2 });
        return { ...slice, pagination: { ...slice.pagination, page: 1, hasNextPage: true } };
      }
      return paginateArray(params.comments, pagination);
    },
    async listProfiles(_sid: string, pagination?: PaginationOptions): Promise<PaginatedSlice<CanonicalProfileRecord>> {
      return paginateArray(params.profiles, pagination);
    },
  };
}

// ============================================================================
// 1. Phrase Matching Tests
// ============================================================================

test('Phrase matching: exact, case-insensitive, Unicode NFC/NFD, whitespace, punctuation, strict isolation from topicTags, ReDoS safety, and related terms', () => {
  const post = makePost({
    id: 'p1',
    contentSnippet: 'Our Q4 (K12   B2B   Sales!) playbook for École superintendents.',
    topicTags: ['Hidden Secret Tag'],
  });

  // Exact + case-insensitive + whitespace + punctuation
  const m1 = matchPostAgainstPhrase(post, '  k12 b2b sales  ', 'strict_phrase');
  assert.ok(m1);
  assert.equal(m1.matchStatus, 'exact_phrase');
  assert.equal(m1.matchedText, 'K12   B2B   Sales');
  assert.ok(m1.supportingSnippet.includes('K12'));

  // Unicode NFC vs decomposed NFD ("E\u0301cole" vs "École")
  const nfdQuery = 'E\u0301cole superintendents';
  const mUnicode = matchPostAgainstPhrase(post, nfdQuery, 'strict_phrase');
  assert.ok(mUnicode);
  assert.equal(mUnicode.matchStatus, 'exact_phrase');

  // MUST NOT match hidden topicTags absent from contentSnippet
  assert.equal(matchPostAgainstPhrase(post, 'Hidden Secret Tag', 'strict_phrase'), null);

  // Empty/whitespace phrase rejected cleanly
  assert.equal(matchPostAgainstPhrase(post, '   ', 'strict_phrase'), null);

  // Unrelated post rejected cleanly
  assert.equal(matchPostAgainstPhrase(post, 'Enterprise Cloud ERP', 'strict_phrase'), null);

  // Special regex characters must NEVER crash or cause catastrophic backtracking
  const hostileQuery = '(a+)+$ [.*+?^${}()|[\\]\\]';
  const start = Date.now();
  assert.equal(matchPostAgainstPhrase(post, hostileQuery, 'strict_phrase'), null);
  assert.ok(Date.now() - start < 50, 'Special-character phrase matching must complete safely in <50ms');

  // Related-term mode matches multi-term overlap while strict mode rejects non-contiguous terms
  const splitPost = makePost({
    id: 'p2',
    contentSnippet: 'Scaling sales teams across K-12 independent schools for B2B education software.',
  });
  assert.equal(matchPostAgainstPhrase(splitPost, 'K12 B2B Sales', 'strict_phrase'), null);
  const related = matchPostAgainstPhrase(splitPost, 'K12 B2B Sales', 'related_terms');
  assert.ok(related);
  assert.equal(related.matchStatus, 'related_terms');
  assert.ok(related.lexicalScore !== null && related.lexicalScore > 0);
  assert.match(related.qualificationReason, /not semantic AI/i);
});

// ============================================================================
// 2. Recency & Five-Post Selection Tests
// ============================================================================

test('Recency and selection: fixed clock, 7d/30d/90d/custom bounds, historical & future exclusion, recency priority over term frequency, tie-breaking, duplicate elimination, >5 / <5 / 0 matches, multi-page traversal', async () => {
  const posts: CanonicalPostRecord[] = [
    // Future-dated relative to 2026-12-01 -> MUST be excluded
    makePost({ id: 'p-future', publishedAt: '2026-12-05T10:00:00Z', contentSnippet: 'K12 B2B Sales future post' }),
    // 6 eligible posts within 30d (including tie timestamp and older post with repeated phrase)
    makePost({ id: 'p-d1', publishedAt: '2026-11-30T10:00:00Z', contentSnippet: 'K12 B2B Sales day 1' }),
    makePost({
      id: 'p-d2-b',
      publishedAt: '2026-11-28T10:00:00Z',
      originalUrl: 'https://www.linkedin.invalid/feed/update/b-tie',
      canonicalUrl: 'https://www.linkedin.invalid/feed/update/b-tie',
      contentSnippet: 'K12 B2B Sales tie B',
    }),
    makePost({
      id: 'p-d2-a',
      publishedAt: '2026-11-28T10:00:00Z',
      originalUrl: 'https://www.linkedin.invalid/feed/update/a-tie',
      canonicalUrl: 'https://www.linkedin.invalid/feed/update/a-tie',
      contentSnippet: 'K12 B2B Sales tie A',
    }),
    // Duplicate sourcePostId of p-d1 -> MUST be skipped
    makePost({
      id: 'p-d1-dup',
      sourcePostId: 'p-d1',
      publishedAt: '2026-11-30T10:00:00Z',
      contentSnippet: 'K12 B2B Sales duplicate copy',
    }),
    makePost({ id: 'p-d10', publishedAt: '2026-11-20T10:00:00Z', contentSnippet: 'K12 B2B Sales day 10' }),
    makePost({ id: 'p-d15', publishedAt: '2026-11-15T10:00:00Z', contentSnippet: 'K12 B2B Sales day 15' }),
    // 6th eligible match (older, even though phrase appears 3x — MUST NOT beat newer posts!)
    makePost({
      id: 'p-d25-freq',
      publishedAt: '2026-11-05T10:00:00Z',
      contentSnippet: 'K12 B2B Sales K12 B2B Sales K12 B2B Sales repeated',
    }),
    // Historical (60 days old -> excluded in 30d, included in 90d)
    makePost({ id: 'p-d60', publishedAt: '2026-10-02T10:00:00Z', contentSnippet: 'K12 B2B Sales 60 days old' }),
    // Invalid date -> excluded with warning
    makePost({ id: 'p-bad-date', publishedAt: 'not-a-date', contentSnippet: 'K12 B2B Sales invalid date' }),
  ];

  const provider = makeMockProvider({ posts, comments: [], profiles: [] });
  const meta = (await provider.getDatasetMetadata('s1'))!;

  // Multi-page selection (pageSize: 3 forces 4 pages) for 30d window
  const res30 = await selectEligiblePosts({
    provider,
    sessionId: 's1',
    metadata: meta,
    searchPhrase: 'K12 B2B Sales',
    matchingMode: 'strict_phrase',
    recencyWindow: '30d',
    customDateRange: null,
    targetPostCount: 5,
    pageSize: 3,
  });

  assert.ok(res30.pagesFetched >= 4);
  assert.equal(res30.paginationComplete, true);
  assert.equal(res30.duplicateSourcePostsSkipped, 1);
  assert.equal(res30.futureDatePostsSkipped, 1);
  assert.equal(res30.invalidDatePostsSkipped, 1);
  assert.equal(res30.eligibleMatchingPosts, 6);
  assert.deepEqual(
    res30.selectedCandidates.map((c) => c.post.id),
    ['p-d1', 'p-d2-a', 'p-d2-b', 'p-d10', 'p-d15'] // deterministic tie-break a-tie before b-tie; older high-frequency excluded
  );

  // 7d window yields shortfall (<5) without fabricating extra posts
  const res7 = await selectEligiblePosts({
    provider,
    sessionId: 's1',
    metadata: meta,
    searchPhrase: 'K12 B2B Sales',
    matchingMode: 'strict_phrase',
    recencyWindow: '7d',
    customDateRange: null,
    targetPostCount: 5,
    pageSize: 3,
  });
  assert.equal(res7.selectedCandidates.length, 3);
  assert.ok(res7.warnings.some((w) => /Only 3 of the target 5/.test(w)));

  // 90d window includes historical post in eligible count (7 eligible, top 5 selected)
  const res90 = await selectEligiblePosts({
    provider,
    sessionId: 's1',
    metadata: meta,
    searchPhrase: 'K12 B2B Sales',
    matchingMode: 'strict_phrase',
    recencyWindow: '90d',
    customDateRange: null,
    targetPostCount: 5,
  });
  assert.equal(res90.eligibleMatchingPosts, 7);

  // Custom date range bounds
  const resCustom = await selectEligiblePosts({
    provider,
    sessionId: 's1',
    metadata: meta,
    searchPhrase: 'K12 B2B Sales',
    matchingMode: 'strict_phrase',
    recencyWindow: 'custom',
    customDateRange: { from: '2026-10-01', to: '2026-11-16' },
    targetPostCount: 5,
  });
  assert.deepEqual(
    resCustom.selectedCandidates.map((c) => c.post.id),
    ['p-d15', 'p-d25-freq', 'p-d60']
  );

  // Zero-match completed empty result
  const resZero = await selectEligiblePosts({
    provider,
    sessionId: 's1',
    metadata: meta,
    searchPhrase: 'Nonexistent Phrase XYZ',
    matchingMode: 'strict_phrase',
    recencyWindow: '30d',
    customDateRange: null,
    targetPostCount: 5,
  });
  assert.equal(resZero.selectedCandidates.length, 0);
  assert.equal(resZero.eligibleMatchingPosts, 0);
});

// ============================================================================
// 3. Comment Extraction Tests
// ============================================================================

test('Comment extraction: retrieves all pages, preserves nested replies, detects duplicates, handles repeated cursor loop & mid-traversal provider error honestly', async () => {
  const posts = [
    makePost({ id: 'p1', knownCommentTotal: 4, commentCompleteness: 'complete' }),
    makePost({ id: 'p2', knownCommentTotal: 0, commentCompleteness: 'unavailable' }),
  ];
  const profiles = [makeProfile({ id: 'pr1' }), makeProfile({ id: 'pr2' })];
  const comments: CanonicalCommentRecord[] = [
    makeComment({ id: 'c1', postId: 'p1', commenterProfileId: 'pr1', content: 'Root comment' }),
    // Duplicate sourceCommentId of c1
    makeComment({ id: 'c1-dup', sourceCommentId: 'c1', postId: 'p1', commenterProfileId: 'pr1', content: 'Root comment duplicate' }),
    // Nested reply pointing to c1
    makeComment({ id: 'c2', postId: 'p1', commenterProfileId: 'pr2', parentCommentId: 'c1', content: 'Reply to c1' }),
    // Missing profile reference -> preserved & later marked unresolved
    makeComment({ id: 'c3', postId: 'p1', commenterProfileId: 'pr-missing', content: 'Unresolved author' }),
    // Comment on an unselected post -> ignored
    makeComment({ id: 'c-other', postId: 'p-unselected', commenterProfileId: 'pr1', content: 'Other post' }),
  ];

  // Normal multi-page retrieval (pageSize: 2)
  const provider = makeMockProvider({ posts, comments, profiles });
  const extracted = await extractCommentsForPosts({
    provider,
    sessionId: 's1',
    selectedPostIds: ['p1', 'p2'],
    pageSize: 2,
  });
  assert.equal(extracted.commentsPaginationComplete, true);
  assert.equal(extracted.commentsPagesFetched, 3);
  assert.equal(extracted.allUniqueComments.length, 3); // c1, c2, c3 (c1-dup excluded, c-other ignored)
  assert.equal(extracted.totalDuplicateCommentEvents, 1);
  assert.equal(extracted.commentsByPost.get('p2')?.length, 0);
  assert.equal(
    extracted.allUniqueComments.find((c) => c.id === 'c2')?.parentCommentId,
    'c1'
  );

  // Repeated cursor/page loop detection stops safely & marks incomplete
  const loopingProvider = makeMockProvider({
    posts,
    comments,
    profiles,
    repeatCommentsPage: true,
  });
  const loopRes = await extractCommentsForPosts({
    provider: loopingProvider,
    sessionId: 's1',
    selectedPostIds: ['p1'],
    pageSize: 2,
  });
  assert.equal(loopRes.commentsPaginationComplete, false);
  assert.ok(loopRes.warnings.some((w) => /loop detected/i.test(w)));

  // Provider error on page 2 stops safely & downgrades post completeness to partial
  const failingProvider = makeMockProvider({
    posts,
    comments,
    profiles,
    failCommentsOnPage: 2,
  });
  const failRes = await extractCommentsForPosts({
    provider: failingProvider,
    sessionId: 's1',
    selectedPostIds: ['p1'],
    pageSize: 2,
  });
  assert.equal(failRes.commentsPaginationComplete, false);
  assert.ok(failRes.warnings.some((w) => /provider error/i.test(w)));

  const idOut = resolveCommenterIdentities({
    comments: failRes.allUniqueComments,
    profilesById: failRes.profilesById,
    providerId: 'labelled_test_dataset',
  });
  const relOut = buildPostCommenterRelationships({
    selectedCandidates: [
      {
        post: posts[0],
        publishedAtMs: Date.parse(posts[0].publishedAt),
        matchEvidence: {
          strategy: 'strict_phrase',
          normalizedQuery: 'K12 B2B Sales',
          matchedText: 'K12 B2B Sales',
          matchedTerms: ['k12', 'b2b', 'sales'],
          supportingSnippet: posts[0].contentSnippet,
          matchStatus: 'exact_phrase',
          lexicalScore: null,
          qualificationReason: 'Exact match',
        },
      },
    ],
    extractedComments: idOut.extractedComments,
    resolvedProfiles: idOut.resolvedProfiles,
    duplicateCommentCountByPost: failRes.duplicateCommentCountByPost,
    commentsPaginationComplete: failRes.commentsPaginationComplete,
    profilesPaginationComplete: failRes.profilesPaginationComplete,
  });
  assert.equal(relOut.discoveredPosts[0].commentCompleteness, 'partial');
});

// ============================================================================
// 4. Identity Resolution & Field Reconciliation Tests
// ============================================================================

test('Identity resolution: merges equivalent canonical URLs, keeps namesakes separate, blocks conflicting-URL & transitive merges, reconciles missing vs conflicting fields, preserves unresolved', () => {
  const profilesById = new Map<string, CanonicalProfileRecord>([
    // Equivalent URL pair (with missing location on first, filled on second + conflicting role!)
    [
      'pr-a1',
      makeProfile({
        id: 'pr-a1',
        sourceProfileId: 'src-a1',
        originalProfileUrl: 'https://www.linkedin.invalid/in/shared-advisor/',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/shared-advisor',
        name: 'Elena Vance',
        currentRole: 'School Strategy Consultant',
        organisation: 'Vance Advisory',
        location: null,
      }),
    ],
    [
      'pr-a2',
      makeProfile({
        id: 'pr-a2',
        sourceProfileId: 'src-a2',
        originalProfileUrl: 'https://linkedin.invalid/in/shared-advisor?trk=public_post&utm_source=feed',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/shared-advisor',
        name: 'Elena Vance',
        currentRole: 'Managing Partner, K-12 Advisory',
        organisation: 'Vance Advisory',
        location: 'Boston, US',
      }),
    ],
    // Namesakes with IDENTICAL names, roles, orgs, locations, but DIFFERENT URLs -> MUST stay separate!
    [
      'pr-ns1',
      makeProfile({
        id: 'pr-ns1',
        sourceProfileId: 'src-ns1',
        originalProfileUrl: 'https://www.linkedin.invalid/in/jordan-patel-1',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/jordan-patel-1',
        name: 'Jordan Patel',
        currentRole: 'Education Consultant',
        organisation: 'Independent',
        location: 'London, UK',
      }),
    ],
    [
      'pr-ns2',
      makeProfile({
        id: 'pr-ns2',
        sourceProfileId: 'src-ns2',
        originalProfileUrl: 'https://www.linkedin.invalid/in/jordan-patel-2',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/jordan-patel-2',
        name: 'Jordan Patel',
        currentRole: 'Education Consultant',
        organisation: 'Independent',
        location: 'London, UK',
      }),
    ],
    // Conflicting URLs for the SAME sourceProfileId + third record with no URL (transitive conflict!)
    [
      'pr-c1',
      makeProfile({
        id: 'pr-c1',
        sourceProfileId: 'src-conflict',
        originalProfileUrl: 'https://www.linkedin.invalid/in/conflict-alpha',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/conflict-alpha',
        name: 'Conflict Alpha',
      }),
    ],
    [
      'pr-c2',
      makeProfile({
        id: 'pr-c2',
        sourceProfileId: 'src-conflict',
        originalProfileUrl: 'https://www.linkedin.invalid/in/conflict-beta',
        canonicalProfileUrl: 'https://www.linkedin.invalid/in/conflict-beta',
        name: 'Conflict Beta',
      }),
    ],
    [
      'pr-c3',
      makeProfile({
        id: 'pr-c3',
        sourceProfileId: 'src-conflict',
        originalProfileUrl: '',
        canonicalProfileUrl: null,
        name: 'Conflict No URL',
      }),
    ],
    // Record with NO valid URL and NO sourceProfileId -> unresolved (never invent URL)
    [
      'pr-unres',
      makeProfile({
        id: 'pr-unres',
        sourceProfileId: null,
        originalProfileUrl: '',
        canonicalProfileUrl: null,
        name: 'Anonymous Commenter',
      }),
    ],
  ]);

  const comments: CanonicalCommentRecord[] = [
    makeComment({ id: 'c1', postId: 'p1', commenterProfileId: 'pr-a1', publishedAt: '2026-11-20T10:00:00Z' }),
    makeComment({ id: 'c2', postId: 'p1', commenterProfileId: 'pr-a1', publishedAt: '2026-11-20T11:00:00Z' }),
    makeComment({ id: 'c3', postId: 'p2', commenterProfileId: 'pr-a2', publishedAt: '2026-11-25T10:00:00Z' }),
    makeComment({ id: 'c4', postId: 'p1', commenterProfileId: 'pr-ns1' }),
    makeComment({ id: 'c5', postId: 'p2', commenterProfileId: 'pr-ns2' }),
    makeComment({ id: 'c6', postId: 'p1', commenterProfileId: 'pr-c1' }),
    makeComment({ id: 'c7', postId: 'p2', commenterProfileId: 'pr-c2' }),
    makeComment({ id: 'c8', postId: 'p2', commenterProfileId: 'pr-c3' }),
    makeComment({ id: 'c9', postId: 'p1', commenterProfileId: 'pr-unres' }),
    makeComment({ id: 'c10', postId: 'p2', commenterProfileId: 'missing-id' }),
  ];

  const out = resolveCommenterIdentities({
    comments,
    profilesById,
    providerId: 'labelled_test_dataset',
  });

  // Expected resolved unique identities:
  // 1. Elena Vance (pr-a1 + pr-a2 merged via canonical_url)
  // 2. Jordan Patel #1 (pr-ns1)
  // 3. Jordan Patel #2 (pr-ns2)
  // 4. Conflict Alpha (pr-c1)
  // 5. Conflict Beta (pr-c2)
  // 6. Conflict No URL (pr-c3, isolated due to transitive block)
  assert.equal(out.resolvedProfiles.length, 6);
  assert.equal(out.identityMergeCount, 1);
  assert.equal(out.unresolvedCommenters.length, 2); // pr-unres + missing-id

  // Elena Vance merged cleanly across 2 posts with 3 comments, filled location, and preserved role conflict
  const elena = out.resolvedProfiles.find((p) => p.name === 'Elena Vance');
  assert.ok(elena);
  assert.equal(elena.distinctPostCount, 2);
  assert.equal(elena.commentCount, 3);
  assert.equal(elena.identityEvidence.matchBasis, 'canonical_url');
  assert.equal(elena.identityEvidence.mergedRecordCount, 2);
  assert.equal(elena.location, 'Boston, US');
  assert.equal(elena.currentRole, 'Managing Partner, K-12 Advisory'); // latest comment timestamp wins deterministically
  assert.equal(elena.fieldConflicts.length, 1);
  assert.equal(elena.fieldConflicts[0].field, 'currentRole');
  assert.equal(elena.fieldConflicts[0].conflictingValues.length, 2);
  assert.equal(elena.semanticRelevanceScore, null);
  assert.equal(elena.aiAnalysisStatus, 'pending_phase_06');

  // Namesakes remain strictly separate
  const jordans = out.resolvedProfiles.filter((p) => p.name === 'Jordan Patel');
  assert.equal(jordans.length, 2);
  assert.notEqual(jordans[0].id, jordans[1].id);

  // Conflicting URLs & blocked transitive merge recorded cleanly
  const conflictCodes = new Set(out.identityConflicts.map((c) => c.code));
  assert.ok(conflictCodes.has('CONFLICTING_URLS_FOR_SOURCE_ID'));
  assert.ok(conflictCodes.has('TRANSITIVE_MERGE_BLOCKED'));
  assert.ok(conflictCodes.has('CONFLICTING_FIELD_VALUES'));

  // Deterministic resolved IDs: running again with reversed comment order yields identical ID set
  const out2 = resolveCommenterIdentities({
    comments: [...comments].reverse(),
    profilesById,
    providerId: 'labelled_test_dataset',
  });
  assert.deepEqual(
    out.resolvedProfiles.map((p) => p.id).sort(),
    out2.resolvedProfiles.map((p) => p.id).sort()
  );

  // Relationship integrity check: Elena commented twice on p1 -> ONE (p1, elena) relationship with commentCount 2!
  const rels = buildPostCommenterRelationships({
    selectedCandidates: [
      {
        post: makePost({ id: 'p1' }),
        publishedAtMs: Date.parse('2026-11-25T10:00:00Z'),
        matchEvidence: {
          strategy: 'strict_phrase',
          normalizedQuery: 'K12 B2B Sales',
          matchedText: 'K12 B2B Sales',
          matchedTerms: ['k12', 'b2b', 'sales'],
          supportingSnippet: 'Snippet',
          matchStatus: 'exact_phrase',
          lexicalScore: null,
          qualificationReason: 'Exact match',
        },
      },
      {
        post: makePost({ id: 'p2' }),
        publishedAtMs: Date.parse('2026-11-24T10:00:00Z'),
        matchEvidence: {
          strategy: 'strict_phrase',
          normalizedQuery: 'K12 B2B Sales',
          matchedText: 'K12 B2B Sales',
          matchedTerms: ['k12', 'b2b', 'sales'],
          supportingSnippet: 'Snippet',
          matchStatus: 'exact_phrase',
          lexicalScore: null,
          qualificationReason: 'Exact match',
        },
      },
    ],
    extractedComments: out.extractedComments,
    resolvedProfiles: out.resolvedProfiles,
    duplicateCommentCountByPost: new Map(),
    commentsPaginationComplete: true,
    profilesPaginationComplete: true,
  });

  const elenaP1Rel = rels.relationships.find(
    (r) => r.postId === 'p1' && r.resolvedProfileId === elena.id
  );
  assert.ok(elenaP1Rel);
  assert.equal(elenaP1Rel.commentCount, 2);
  assert.deepEqual(elenaP1Rel.commentIds, ['c1', 'c2']);
});

// ============================================================================
// 5. Session Ownership, Security, Locking & Storage Limits Tests
// ============================================================================

test('Session and run security: ownership isolation, dataset-version check, unconfigured provider 501, concurrent lock, TTL/reset cleanup, budget limits, failed run preserves previous run', async () => {
  const dsStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(dsStore);
  const runStore = new BoundedRunStore(dsStore, {
    maxRunsPerSession: 3,
    runTtlMs: 60_000,
  });
  const service = new DiscoveryService(registry, dsStore, runStore);

  const sStore = new BoundedSessionStore(60_000, 10);
  sStore.setOnSessionRemoved((sid) => {
    dsStore.deleteBySession(sid);
    runStore.deleteBySession(sid);
  });

  const sessionA = sStore.create();
  const sessionB = sStore.create();

  // Rejects discovery when no dataset active
  await assert.rejects(
    () =>
      service.executeDiscovery(sessionA.sessionId, {
        searchPhrase: 'K12 B2B Sales',
        providerPreference: 'labelled_test_dataset',
        recencyWindow: '30d',
      }),
    (err: unknown) => err instanceof DiscoveryEngineError && err.code === 'NO_ACTIVE_DATASET'
  );

  // Activate fixture for Session A
  const bundleA = registry.testProvider.activateForSession(sessionA.sessionId);

  // Rejects unconfigured licensed API with 501 without falling back to synthetic data
  await assert.rejects(
    () =>
      service.executeDiscovery(sessionA.sessionId, {
        searchPhrase: 'K12 B2B Sales',
        providerPreference: 'authorised_api',
        recencyWindow: '30d',
      }),
    (err: unknown) =>
      err instanceof ProviderUnsupportedError &&
      err.code === 'PROVIDER_NOT_CONFIGURED' &&
      err.statusCode === 501
  );

  // Rejects dataset version mismatch
  await assert.rejects(
    () =>
      service.executeDiscovery(sessionA.sessionId, {
        searchPhrase: 'K12 B2B Sales',
        providerPreference: 'labelled_test_dataset',
        datasetId: 'stale-dataset-id-999',
        recencyWindow: '30d',
      }),
    (err: unknown) =>
      err instanceof DiscoveryEngineError && err.code === 'DATASET_VERSION_MISMATCH'
  );

  // Valid run succeeds for Session A
  const runA = await service.executeDiscovery(sessionA.sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    datasetId: bundleA.metadata.datasetId,
    recencyWindow: '30d',
  });
  assert.ok(runStore.getRun(sessionA.sessionId, runA.runId));

  // Cross-session access rejected: Session B cannot access Session A's run
  assert.equal(runStore.getRun(sessionB.sessionId, runA.runId), null);
  assert.equal(runStore.getCurrentRun(sessionB.sessionId), null);

  // Failed subsequent run preserves Session A's last valid completed run
  await assert.rejects(() =>
    service.executeDiscovery(sessionA.sessionId, {
      searchPhrase: '   ',
      providerPreference: 'labelled_test_dataset',
      recencyWindow: '30d',
    })
  );
  assert.equal(runStore.getCurrentRun(sessionA.sessionId)?.runId, runA.runId);

  // Concurrent run lock rejects second simultaneous execution in same session
  runStore.acquireRunLock(sessionA.sessionId);
  await assert.rejects(
    () =>
      service.executeDiscovery(sessionA.sessionId, {
        searchPhrase: 'K12 B2B Sales',
        providerPreference: 'labelled_test_dataset',
        recencyWindow: '30d',
      }),
    (err: unknown) =>
      err instanceof DiscoveryEngineError && err.code === 'DISCOVERY_RUN_IN_PROGRESS'
  );
  runStore.releaseRunLock(sessionA.sessionId);

  // Storage limit enforcement rejects oversized run cleanly
  const tinyRunStore = new BoundedRunStore(dsStore, { maxBytesPerRun: 512 });
  assert.throws(
    () => tinyRunStore.saveRun(sessionA.sessionId, runA),
    (err: unknown) =>
      err instanceof DiscoveryEngineError && err.code === 'RUN_SIZE_LIMIT_EXCEEDED'
  );

  // Dataset removal invalidates run so getRun returns null
  dsStore.deleteActiveDataset(sessionA.sessionId);
  assert.equal(runStore.getRun(sessionA.sessionId, runA.runId), null);

  // Session clear removes associated runs and datasets
  registry.testProvider.activateForSession(sessionA.sessionId);
  const runA2 = await service.executeDiscovery(sessionA.sessionId, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
  });
  assert.ok(runStore.getRun(sessionA.sessionId, runA2.runId));
  sStore.delete(sessionA.sessionId);
  assert.equal(runStore.getRun(sessionA.sessionId, runA2.runId), null);
});

// ============================================================================
// 6. Mandatory End-to-End Assignment Verification (Section 27)
//    Independently computes ground-truth counts from raw fixture JSON!
// ============================================================================

test('Mandatory E2E Assignment Test: K12 B2B Sales (30d, strict, target 5) verified against independently computed raw fixture ground truth', async () => {
  // Independent ground-truth calculation directly from raw JSON (zero production selection/dedup calls)
  const fixturePath = path.resolve(
    process.cwd(),
    'data/fixtures/k12-discovery-test-dataset.json'
  );
  const rawDoc = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
    referenceTimestamp: string;
    posts: Array<{
      id: string;
      postUrl: string;
      publishedAt: string;
      contentSnippet: string;
      commentCompleteness: string;
      knownCommentTotal?: number | null;
    }>;
    profiles: Array<{
      id: string;
      profileUrl: string;
      name: string;
    }>;
    comments: Array<{
      id: string;
      postId: string;
      commenterProfileId: string;
      content: string;
    }>;
  };

  const refMs = Date.parse(rawDoc.referenceTimestamp);
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const expectedEligible = rawDoc.posts
    .filter((p) => {
      const ms = Date.parse(p.publishedAt);
      const inWindow = ms <= refMs && refMs - ms <= thirtyDaysMs;
      const normalizedSnippet = p.contentSnippet.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      return inWindow && normalizedSnippet.includes('k12 b2b sales');
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  const expectedTop5 = expectedEligible.slice(0, 5);
  const expectedPostIds = expectedTop5.map((p) => p.id);
  const expectedPostIdSet = new Set(expectedPostIds);

  const expectedComments = rawDoc.comments.filter((c) => expectedPostIdSet.has(c.postId));
  const rawProfileById = new Map(rawDoc.profiles.map((p) => [p.id, p]));

  // Independent canonical URL computation (strip tracking params & normalize host)
  const independentCanonUrl = (rawUrl: string): string => {
    const u = new URL(rawUrl);
    u.protocol = 'https:';
    u.hash = '';
    if (u.hostname.toLowerCase() === 'linkedin.invalid') u.hostname = 'www.linkedin.invalid';
    for (const key of Array.from(u.searchParams.keys())) {
      const lk = key.toLowerCase();
      if (lk.startsWith('utm_') || ['trk', 'lipi', 'licu', 'trkinfo'].includes(lk)) {
        u.searchParams.delete(key);
      }
    }
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.replace(/\/+$/, '');
    }
    return u.toString();
  };

  const expectedUniqueCanonUrls = new Set<string>();
  const expectedReferencedRawProfileIds = new Set<string>();
  const expectedRelationships = new Set<string>();
  const expectedPerPostCommentCounts = new Map<string, number>();

  for (const c of expectedComments) {
    expectedPerPostCommentCounts.set(
      c.postId,
      (expectedPerPostCommentCounts.get(c.postId) ?? 0) + 1
    );
    const prof = rawProfileById.get(c.commenterProfileId);
    assert.ok(prof, `Fixture comment ${c.id} must reference a profile`);
    expectedReferencedRawProfileIds.add(prof.id);
    const canon = independentCanonUrl(prof.profileUrl);
    expectedUniqueCanonUrls.add(canon);
    expectedRelationships.add(`${c.postId}::${canon}`);
  }

  const expectedMergeCount =
    expectedReferencedRawProfileIds.size - expectedUniqueCanonUrls.size;

  // Execute actual DiscoveryService against active synthetic fixture
  const dsStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(dsStore);
  const runStore = new BoundedRunStore(dsStore);
  const service = new DiscoveryService(registry, dsStore, runStore);

  const sid = 'e2e-assignment-session';
  const bundle = registry.testProvider.activateForSession(sid);

  const result = await service.executeDiscovery(sid, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    datasetId: bundle.metadata.datasetId,
    recencyWindow: '30d',
    targetPostCount: 5,
    matchingMode: 'strict_phrase',
  });

  // Verify every single independently computed ground-truth metric
  assert.equal(result.counts.eligibleMatchingPosts, expectedEligible.length);
  assert.equal(result.counts.selectedDiscoveredPosts, 5);
  assert.deepEqual(
    result.posts.map((p) => p.id),
    expectedPostIds
  );
  assert.equal(result.counts.retrievedCommentEvents, expectedComments.length);
  assert.equal(result.counts.duplicateCommentEvents, 0);
  assert.equal(result.counts.resolvedUniqueProfiles, expectedUniqueCanonUrls.size);
  assert.equal(result.counts.identityMergeCount, expectedMergeCount);
  assert.ok(result.counts.identityMergeCount >= 2, 'Expected at least 2 URL-variant merges in fixture');
  assert.equal(result.counts.unresolvedCommenterRecords, 0);
  assert.equal(result.counts.relationshipCount, expectedRelationships.size);

  // Per-post comment counts match raw fixture exactly
  for (const post of result.posts) {
    assert.equal(
      post.retrievedCommentCount,
      expectedPerPostCommentCounts.get(post.id) ?? 0,
      `Mismatch on post ${post.id}`
    );
  }

  // Distinct namesake profiles ("Jordan Patel (Synthetic)") MUST remain separate!
  const jordans = result.profiles.filter((p) => p.name.includes('Jordan Patel'));
  assert.equal(jordans.length, 2, 'Distinct namesakes must remain separate');
  assert.notEqual(jordans[0].id, jordans[1].id);

  // No AI scores fabricated on any resolved profile
  for (const prof of result.profiles) {
    assert.equal(prof.semanticRelevanceScore, null);
    assert.equal(prof.evidenceConfidence, null);
    assert.equal(prof.rankingExplanation, null);
    assert.equal(prof.aiAnalysisStatus, 'pending_phase_06');
    assert.ok(prof.associatedPostIds.length >= 1);
  }

  // Coverage limitations remain visible and match raw fixture ground truth exactly
  const expectedComplete = expectedTop5.filter((p) => p.commentCompleteness === 'complete').length;
  const expectedPartial = expectedTop5.filter((p) => p.commentCompleteness === 'partial').length;
  const expectedUnknown = expectedTop5.filter((p) => p.commentCompleteness === 'unknown').length;
  const expectedUnavailable = expectedTop5.filter((p) => p.commentCompleteness === 'unavailable').length;

  assert.equal(result.counts.postsCompleteCoverage, expectedComplete);
  assert.equal(result.counts.postsPartialCoverage, expectedPartial);
  assert.equal(result.counts.postsUnknownCoverage, expectedUnknown);
  assert.equal(result.counts.postsUnavailableComments, expectedUnavailable);
  assert.ok(result.counts.postsPartialCoverage >= 1);
  assert.ok(result.counts.postsUnknownCoverage >= 1);
  assert.equal(result.status, 'partial');
});

// ============================================================================
// 7. Provider-Independence: Other Phrases, Shortfall, Zero-Match, JSON & CSV Imports
// ============================================================================

test('Provider-independence: executes cleanly for arbitrary education phrases, shortfall, zero-match, valid JSON import, and valid CSV import', async () => {
  const dsStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(dsStore);
  const runStore = new BoundedRunStore(dsStore);
  const service = new DiscoveryService(registry, dsStore, runStore);

  const sid = 'provider-independence-session';
  registry.testProvider.activateForSession(sid);

  // 1. Different education-related search phrase ("School procurement")
  const altRun = await service.executeDiscovery(sid, {
    searchPhrase: 'School procurement',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  assert.ok(altRun.counts.selectedDiscoveredPosts >= 1);
  assert.ok(altRun.counts.selectedDiscoveredPosts < 5, 'Should report honest shortfall without fabricating');
  assert.ok(altRun.warnings.some((w) => /Only .* of the target 5/.test(w)));

  // 2. Insufficient-match query ("EdTech partnerships")
  const shortfallRun = await service.executeDiscovery(sid, {
    searchPhrase: 'EdTech partnerships',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  assert.ok(shortfallRun.counts.selectedDiscoveredPosts >= 1 && shortfallRun.counts.selectedDiscoveredPosts < 5);

  // 3. Zero-match query
  const zeroRun = await service.executeDiscovery(sid, {
    searchPhrase: 'Quantum Submarine Propulsion',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });
  assert.equal(zeroRun.counts.selectedDiscoveredPosts, 0);
  assert.equal(zeroRun.counts.resolvedUniqueProfiles, 0);
  assert.equal(zeroRun.status, 'extraction_complete');

  // 4. Valid Authorised JSON Import Discovery (live clock relative dates)
  const recentDate1 = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const recentDate2 = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const jsonPayload = JSON.stringify({
    schemaVersion: DATASET_SCHEMA_VERSION,
    datasetName: 'Authorised District Sales JSON Import',
    posts: [
      {
        id: 'imp-p1',
        postUrl: 'https://www.linkedin.invalid/feed/update/imp-p1',
        authorName: 'Imported Author One',
        publishedAt: recentDate1,
        contentSnippet: 'How district procurement leaders evaluate K12 curriculum partnerships.',
        knownCommentTotal: 2,
        commentCompleteness: 'complete',
      },
      {
        id: 'imp-p2',
        postUrl: 'https://www.linkedin.invalid/feed/update/imp-p2',
        authorName: 'Imported Author Two',
        publishedAt: recentDate2,
        contentSnippet: 'Annual K12 curriculum partnerships review for school trustees.',
        knownCommentTotal: 1,
        commentCompleteness: 'complete',
      },
    ],
    profiles: [
      {
        id: 'imp-pr1',
        profileUrl: 'https://www.linkedin.invalid/in/imp-advisor-01',
        name: 'Avery Chen',
        currentRole: 'District Consultant',
        organisation: 'Chen School Advisory',
      },
      {
        id: 'imp-pr1-variant',
        profileUrl: 'https://linkedin.invalid/in/imp-advisor-01/?trk=feed',
        name: 'Avery Chen',
        currentRole: 'District Consultant',
        organisation: 'Chen School Advisory',
        location: 'Toronto, CA',
      },
    ],
    comments: [
      { id: 'imp-c1', postId: 'imp-p1', commenterProfileId: 'imp-pr1', content: 'Strong district insights.' },
      { id: 'imp-c2', postId: 'imp-p1', commenterProfileId: 'imp-pr1', content: 'Adding follow-up comment.' },
      { id: 'imp-c3', postId: 'imp-p2', commenterProfileId: 'imp-pr1-variant', content: 'Echoing for trustees.' },
    ],
  });

  const jsonVal = validateJsonImport({
    format: 'json',
    fileName: 'district-import.json',
    content: jsonPayload,
    authorisationConfirmed: true,
    authorisationNote: 'Unit test authorised JSON import',
  });
  assert.equal(jsonVal.report.valid, true);
  assert.ok(jsonVal.dataset);

  const jsonSid = 'json-import-session';
  const stagedJson = dsStore.storeValidationCandidate(jsonSid, jsonVal.dataset!, jsonVal.report);
  const committedJson = dsStore.commitValidationCandidate(jsonSid, stagedJson.validationToken, false);

  const jsonRun = await service.executeDiscovery(jsonSid, {
    searchPhrase: 'K12 curriculum partnerships',
    providerPreference: 'authorised_import',
    datasetId: committedJson.metadata.datasetId,
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });

  assert.equal(jsonRun.isSynthetic, false);
  assert.equal(jsonRun.counts.selectedDiscoveredPosts, 2);
  assert.equal(jsonRun.counts.retrievedCommentEvents, 3);
  assert.equal(jsonRun.counts.resolvedUniqueProfiles, 1); // imp-pr1 + imp-pr1-variant merged!
  assert.equal(jsonRun.counts.identityMergeCount, 1);
  assert.equal(jsonRun.counts.relationshipCount, 2); // 1 person across 2 posts
  assert.equal(jsonRun.profiles[0].location, 'Toronto, CA');

  // 5. Valid Authorised CSV Import Discovery
  const csvDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const csvContent = [
    'post_id,post_url,post_author,post_published_at,post_snippet,comment_id,comment_text,comment_published_at,profile_id,profile_url,profile_name,current_role,organisation,location,comment_completeness,known_comment_total',
    `csv-p1,https://www.linkedin.invalid/feed/update/csv-p1,CSV Author,${csvDate},"Multi-school trustee networks and independent school finance.",csv-c1,"Great overview of trustee governance.",${csvDate}T14:00:00Z,csv-pr1,https://www.linkedin.invalid/in/csv-trustee-1,Dr. Samira Nair,Former Principal,Nair School Network,London,complete,1`,
  ].join('\n');

  const csvVal = validateCsvImport({
    format: 'csv',
    fileName: 'trustees.csv',
    content: csvContent,
    authorisationConfirmed: true,
    authorisationNote: 'Unit test authorised CSV import',
  });
  assert.equal(csvVal.report.valid, true);
  assert.ok(csvVal.dataset);

  const csvSid = 'csv-import-session';
  const stagedCsv = dsStore.storeValidationCandidate(csvSid, csvVal.dataset!, csvVal.report);
  const committedCsv = dsStore.commitValidationCandidate(csvSid, stagedCsv.validationToken, false);

  const csvRun = await service.executeDiscovery(csvSid, {
    searchPhrase: 'trustee networks',
    providerPreference: 'authorised_import',
    datasetId: committedCsv.metadata.datasetId,
    recencyWindow: '30d',
    matchingMode: 'strict_phrase',
  });

  assert.equal(csvRun.isSynthetic, false);
  assert.equal(csvRun.counts.selectedDiscoveredPosts, 1);
  assert.equal(csvRun.counts.resolvedUniqueProfiles, 1);
  assert.equal(csvRun.profiles[0].name, 'Dr. Samira Nair');
});

// ============================================================================
// 8. Frontend Session State & Integration Tests
// ============================================================================

test('Workspace state integration: readiness unlocks for active datasets, activeRun updates overview metrics while High-Relevance stays pending Phase 06, empty completed run differs from idle', async () => {
  const dsStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(dsStore);
  const runStore = new BoundedRunStore(dsStore);
  const service = new DiscoveryService(registry, dsStore, runStore);

  const sid = 'ui-state-session';
  const bundle = registry.testProvider.activateForSession(sid);
  const dsSummary = toActiveDatasetSummary(bundle.metadata);

  let state = createInitialWorkspaceState(sid);
  state = workspaceReducer(state, {
    type: 'UPDATE_CONFIG',
    patch: { searchPhrase: 'K12 B2B Sales', providerPreference: 'labelled_test_dataset' },
  });
  state = workspaceReducer(state, { type: 'SET_ACTIVE_DATASET', dataset: dsSummary });

  const gate = evaluateDiscoveryReadiness(state.config, state.activeDataset);
  assert.equal(gate.canExecuteDiscovery, true);

  // Concurrent running flag disables Run Discovery
  const gateRunning = evaluateDiscoveryReadiness(state.config, state.activeDataset, {
    isRunning: true,
  });
  assert.equal(gateRunning.canExecuteDiscovery, false);

  // Execute real run and hydrate lightweight ActiveRunSummary into session state
  const run = await service.executeDiscovery(sid, {
    searchPhrase: 'K12 B2B Sales',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
  });
  const activeRun = toActiveRunSummary(run);

  const afterRunState = workspaceReducer(state, {
    type: 'HYDRATE_SESSION',
    session: {
      ...state,
      activeRunId: run.runId,
      activeRun,
      stages: run.stages,
    },
  });

  const metrics = deriveOverviewMetrics(afterRunState);
  assert.equal(metrics.hasCompletedRun, true);
  assert.equal(metrics.postsDiscovered, '5 / 5');
  assert.equal(metrics.uniqueProfiles, String(run.counts.resolvedUniqueProfiles));
  assert.equal(metrics.highRelevanceProfiles, '—'); // Strictly unavailable until Phase 06!

  // Shortlisting accepts valid resolved IDs and rejects bogus IDs
  const validSet = new Set(run.profiles.map((p) => p.id));
  const okShort = toggleShortlistInState(afterRunState, run.profiles[0].id, undefined, validSet);
  assert.equal(okShort.accepted, true);
  const badShort = toggleShortlistInState(afterRunState, 'nonexistent-id', undefined, validSet);
  assert.equal(badShort.accepted, false);

  // Empty completed search differs from initial idle state
  const zeroRun = await service.executeDiscovery(sid, {
    searchPhrase: 'Unmatched Topic Phrase',
    providerPreference: 'labelled_test_dataset',
    recencyWindow: '30d',
  });
  const zeroMetrics = deriveOverviewMetrics({
    ...state,
    activeRunId: zeroRun.runId,
    activeRun: toActiveRunSummary(zeroRun),
  });
  assert.equal(zeroMetrics.hasCompletedRun, true);
  assert.equal(zeroMetrics.postsDiscovered, '0 / 5');
  assert.equal(zeroMetrics.coverageValue, '0 matching posts');
});
