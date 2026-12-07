import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATASET_SCHEMA_VERSION,
  STORAGE_LIMITS,
  toActiveDatasetSummary,
} from '../shared/providerSchemas.ts';
import { BoundedDatasetStore, DatasetStoreError } from '../server/data/datasetStore.ts';
import {
  getCsvImportTemplate,
  getJsonImportTemplate,
  validateCsvImport,
  validateJsonImport,
} from '../server/data/importService.ts';
import {
  normalizeAndValidateUrl,
  normalizeIsoDate,
  safeParseJsonText,
} from '../server/data/normalisation.ts';
import { ProviderRegistry } from '../server/providers/providerRegistry.ts';
import { ProviderUnsupportedError } from '../server/providers/types.ts';
import { BoundedSessionStore } from '../server/sessionStore.ts';
import {
  createInitialWorkspaceState,
  deriveDataReadiness,
  deriveOverviewMetrics,
  evaluateDiscoveryReadiness,
  workspaceReducer,
} from '../src/features/session/sessionLogic.ts';

// ============================================================================
// 1. Provider Tests
// ============================================================================

test('TestDatasetProvider loads validated synthetic fixture with accurate counts, topics, pagination, and synthetic provenance', async () => {
  const datasetStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(datasetStore);

  const fixture = registry.testProvider.loadValidatedFixture();
  assert.equal(fixture.metadata.isSynthetic, true);
  assert.equal(fixture.metadata.authorisationStatus, 'synthetic_test');
  assert.equal(fixture.metadata.completenessBasis, 'synthetic_fixture_declared');
  assert.equal(fixture.metadata.schemaVersion, DATASET_SCHEMA_VERSION);
  assert.ok(fixture.metadata.referenceTimestamp);

  // Fixture counts match actual arrays and required evaluation ranges
  assert.equal(fixture.metadata.postCount, fixture.posts.length);
  assert.equal(fixture.metadata.commentCount, fixture.comments.length);
  assert.equal(fixture.metadata.profileCount, fixture.profiles.length);
  assert.ok(fixture.posts.length >= 18 && fixture.posts.length <= 24);
  assert.ok(fixture.comments.length >= 80 && fixture.comments.length <= 120);
  assert.ok(fixture.profiles.length >= 45 && fixture.profiles.length <= 70);

  // At least 5 recent eligible posts for K12 B2B Sales relative to referenceTimestamp
  const refMs = Date.parse(fixture.metadata.referenceTimestamp!);
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const recentK12Posts = fixture.posts.filter(
    (p) =>
      p.topicTags.includes('K12 B2B Sales') &&
      refMs - Date.parse(p.publishedAt) <= thirtyDaysMs
  );
  assert.ok(recentK12Posts.length >= 5, `Expected >=5 recent K12 B2B Sales posts, got ${recentK12Posts.length}`);

  // All synthetic URLs use reserved .invalid domain and no AI scores exist on fixture profiles
  for (const post of fixture.posts) {
    assert.match(post.originalUrl, /\.invalid/i);
    assert.equal(post.provenance.isSynthetic, true);
  }
  for (const prof of fixture.profiles) {
    assert.match(prof.originalProfileUrl, /\.invalid/i);
    assert.equal(prof.provenance.isSynthetic, true);
    assert.equal('semanticRelevanceScore' in prof, false);
  }

  // Pagination across fixture posts works accurately
  const page1 = await registry.testProvider.listPosts('any-session', { page: 1, pageSize: 10 });
  const page2 = await registry.testProvider.listPosts('any-session', { page: 2, pageSize: 10 });
  const page3 = await registry.testProvider.listPosts('any-session', { page: 3, pageSize: 10 });
  assert.equal(page1.items.length, 10);
  assert.equal(page1.pagination.hasNextPage, true);
  assert.equal(page1.pagination.hasPreviousPage, false);
  assert.equal(page2.items.length, 10);
  assert.equal(page3.items.length, fixture.posts.length - 20);
  assert.equal(page3.pagination.hasNextPage, false);
});

test('LicensedApiProviderContract reports honest unconfigured state and throws typed errors without synthetic fallback', async () => {
  const datasetStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(datasetStore);

  const descriptor = await registry.licensedProvider.getDescriptor('session-a');
  assert.equal(descriptor.readiness, 'not_configured');
  assert.equal(descriptor.isActive, false);
  assert.equal(descriptor.capabilities.listPosts, false);
  assert.equal(descriptor.capabilities.liveTopicSearch, false);

  await assert.rejects(
    () => registry.licensedProvider.listPosts('session-a'),
    (err: unknown) =>
      err instanceof ProviderUnsupportedError &&
      err.code === 'PROVIDER_NOT_CONFIGURED' &&
      err.statusCode === 501
  );

  // Import provider also throws typed error when no imported dataset is active (never falls back to test data)
  await assert.rejects(
    () => registry.importProvider.listPosts('session-a'),
    (err: unknown) =>
      err instanceof ProviderUnsupportedError &&
      err.code === 'NO_ACTIVE_IMPORTED_DATASET'
  );
});

// ============================================================================
// 2. JSON Import & Normalisation Tests
// ============================================================================

test('JSON import accepts valid downloadable template and preserves user-asserted provenance', () => {
  const templateJson = getJsonImportTemplate();
  const result = validateJsonImport({
    format: 'json',
    fileName: 'edxso-import-template-v1.json',
    content: templateJson,
    authorisationConfirmed: true,
    authorisationNote: 'Authorised unit-test import',
  });

  assert.equal(result.report.valid, true);
  assert.ok(result.dataset);
  assert.equal(result.report.acceptedPostCount, 2);
  assert.equal(result.report.acceptedCommentCount, 2);
  assert.equal(result.report.acceptedProfileCount, 2);
  assert.equal(result.dataset!.metadata.isSynthetic, false);
  assert.equal(result.dataset!.metadata.authorisationStatus, 'user_asserted');
  // Missing optional fields on example-profile-02 produce warnings without rejecting dataset
  assert.ok(result.report.missingFieldStats.missingOrganisation >= 1);
  assert.ok(result.report.missingFieldStats.missingLocation >= 1);
  assert.ok(result.report.warningCount >= 1);
});

test('JSON import rejects syntax errors, prototype pollution, unsupported schemaVersion, duplicates, bad dates, unsafe URLs, and referential integrity violations', () => {
  // Invalid syntax
  const badSyntax = validateJsonImport({
    format: 'json',
    fileName: 'broken.json',
    content: '{ not valid json',
    authorisationConfirmed: true,
  });
  assert.equal(badSyntax.report.valid, false);
  assert.equal(badSyntax.report.diagnostics[0].code, 'JSON_SYNTAX_ERROR');

  // Prototype pollution key
  const protoCheck = safeParseJsonText('{"__proto__": {"polluted": true}}');
  assert.equal(protoCheck.ok, false);

  // Unsupported schemaVersion
  const badVersion = validateJsonImport({
    format: 'json',
    fileName: 'bad-ver.json',
    content: JSON.stringify({
      schemaVersion: '9.9.9',
      posts: [
        {
          id: 'p1',
          postUrl: 'https://www.linkedin.invalid/feed/update/1',
          authorName: 'Author',
          publishedAt: '2026-11-20T00:00:00Z',
          contentSnippet: 'Snippet',
          commentCompleteness: 'unknown',
        },
      ],
      profiles: [],
      comments: [],
    }),
    authorisationConfirmed: true,
  });
  assert.equal(badVersion.report.valid, false);
  assert.ok(
    badVersion.report.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION')
  );

  // Duplicate IDs + bad calendar date + unsafe javascript: URL + referential integrity error
  const multiError = validateJsonImport({
    format: 'json',
    fileName: 'errors.json',
    content: JSON.stringify({
      schemaVersion: DATASET_SCHEMA_VERSION,
      posts: [
        {
          id: 'p1',
          postUrl: 'javascript:alert(1)',
          authorName: 'Author',
          publishedAt: '2026-02-31',
          contentSnippet: 'Snippet',
          commentCompleteness: 'unknown',
        },
        {
          id: 'p1',
          postUrl: 'https://www.linkedin.invalid/feed/update/2',
          authorName: 'Author 2',
          publishedAt: '2026-11-20',
          contentSnippet: 'Duplicate post ID',
          commentCompleteness: 'unknown',
        },
      ],
      profiles: [
        {
          id: 'prof1',
          profileUrl: 'data:text/html,xss',
          name: 'Unsafe Profile',
        },
      ],
      comments: [
        {
          id: 'c1',
          postId: 'nonexistent-post',
          commenterProfileId: 'nonexistent-prof',
          content: 'Orphaned comment',
        },
      ],
    }),
    authorisationConfirmed: true,
  });

  assert.equal(multiError.report.valid, false);
  const codes = new Set(multiError.report.diagnostics.map((d) => d.code));
  assert.ok(codes.has('UNSAFE_URL_SCHEME'));
  assert.ok(codes.has('INVALID_DATE'));
  assert.ok(codes.has('DUPLICATE_ID'));
  assert.ok(codes.has('REFERENTIAL_INTEGRITY'));
  assert.ok(multiError.report.referentialIntegrityErrors >= 2);

  // Oversized JSON rejection
  const oversizedContent = ' '.repeat(STORAGE_LIMITS.maxUploadBytes + 10);
  const oversized = validateJsonImport({
    format: 'json',
    fileName: 'huge.json',
    content: oversizedContent,
    authorisationConfirmed: true,
  });
  assert.equal(oversized.report.valid, false);
  assert.equal(oversized.report.diagnostics[0].code, 'PAYLOAD_TOO_LARGE');
});

test('URL normalisation canonicalises LinkedIn tracking params offline without calling fetch and preserves original URL', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (() => {
    fetchCalled = true;
    throw new Error('fetch must never be called during URL validation');
  }) as typeof fetch;

  try {
    const res = normalizeAndValidateUrl(
      'https://linkedin.invalid/in/Syn-Consultant-01/?trk=public_post&utm_source=share&id=KeepCase'
    );
    assert.equal(res.error, null);
    assert.equal(
      res.originalUrl,
      'https://linkedin.invalid/in/Syn-Consultant-01/?trk=public_post&utm_source=share&id=KeepCase'
    );
    assert.equal(
      res.canonicalUrl,
      'https://www.linkedin.invalid/in/Syn-Consultant-01?id=KeepCase'
    );
    assert.equal(fetchCalled, false);

    // Date validation rejects rollover dates
    assert.ok(normalizeIsoDate('2026-02-30').error);
    assert.equal(normalizeIsoDate('2026-11-25').iso, '2026-11-25T00:00:00.000Z');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ============================================================================
// 3. CSV Import Tests
// ============================================================================

test('CSV import parses RFC-4180 template with UTF-8 BOM, CRLF, quoted commas, escaped quotes, multiline fields, aliases, and post-only rows', () => {
  const csvWithBomAndCrlf =
    '\uFEFF' +
    [
      'post_id,post_url,author,published_at,snippet,comment_id,comment_text,comment_published_at,profile_id,profile_url,profile_name,current_role,organization,location,summary,comment_completeness,known_comment_total',
      'p-csv-1,https://www.linkedin.invalid/posts/1,Author One,2026-11-20,"Snippet with, comma and ""quotes""",c-csv-1,"Line one\nLine two, ""quoted""",2026-11-20T12:00:00Z,pr-1,https://www.linkedin.invalid/in/pr-1,Advisor A,School Consultant,Meridian Org,Chicago,Helps schools,complete,2',
      'p-csv-1,https://www.linkedin.invalid/posts/1,Author One,2026-11-20,"Snippet with, comma and ""quotes""",c-csv-2,"Second comment by same person",2026-11-20T13:00:00Z,pr-1,https://www.linkedin.invalid/in/pr-1,Advisor A,School Consultant,Meridian Org,Chicago,Helps schools,complete,2',
      'p-csv-2,https://www.linkedin.invalid/posts/2,Author Two,2026-11-19,"Post with zero comments",,,,,,,,,,,unknown,',
    ].join('\r\n');

  const result = validateCsvImport({
    format: 'csv',
    fileName: 'bom-crlf.csv',
    content: csvWithBomAndCrlf,
    authorisationConfirmed: true,
  });

  assert.equal(result.report.valid, true);
  assert.ok(result.dataset);
  assert.equal(result.report.acceptedPostCount, 2);
  assert.equal(result.report.acceptedCommentCount, 2);
  assert.equal(result.report.acceptedProfileCount, 1); // reconciled repeated pr-1 without duplicating
  assert.equal(result.report.duplicateSourceRecordCount, 2); // 1 repeated post + 1 repeated profile ref
  assert.equal(result.dataset!.comments[0].content, 'Line one\nLine two, "quoted"');
  assert.equal(result.dataset!.profiles[0].organisation, 'Meridian Org'); // alias organization -> organisation

  // Downloadable CSV template also validates cleanly
  const templateCheck = validateCsvImport({
    format: 'csv',
    fileName: 'edxso-import-template-v1.csv',
    content: getCsvImportTemplate(),
    authorisationConfirmed: true,
  });
  assert.equal(templateCheck.report.valid, true);
  assert.equal(templateCheck.report.acceptedPostCount, 2);
  assert.equal(templateCheck.report.acceptedCommentCount, 2);
  assert.equal(templateCheck.report.acceptedProfileCount, 2);
});

test('CSV import rejects missing required headers, malformed CSV, and conflicting repeated metadata', () => {
  // Missing required header
  const missingHeader = validateCsvImport({
    format: 'csv',
    fileName: 'missing.csv',
    content: 'post_id,post_url\np1,https://www.linkedin.invalid/posts/1\n',
    authorisationConfirmed: true,
  });
  assert.equal(missingHeader.report.valid, false);
  assert.ok(
    missingHeader.report.diagnostics.some((d) => d.code === 'MISSING_REQUIRED_HEADER')
  );

  // Malformed CSV (unclosed quote)
  const malformed = validateCsvImport({
    format: 'csv',
    fileName: 'malformed.csv',
    content: 'post_id,post_url,post_author,post_published_at,post_snippet\np1,https://www.linkedin.invalid/p/1,Auth,2026-11-20,"unterminated quote\n',
    authorisationConfirmed: true,
  });
  assert.equal(malformed.report.valid, false);
  assert.equal(malformed.report.diagnostics[0].code, 'CSV_PARSE_ERROR');

  // Conflicting metadata on repeated post_id across rows
  const conflict = validateCsvImport({
    format: 'csv',
    fileName: 'conflict.csv',
    content: [
      'post_id,post_url,post_author,post_published_at,post_snippet,comment_id,comment_text,profile_id,profile_url,profile_name',
      'p1,https://www.linkedin.invalid/p/1,Author A,2026-11-20,Original snippet,c1,Comment 1,pr1,https://www.linkedin.invalid/in/pr1,Person 1',
      'p1,https://www.linkedin.invalid/p/1,DIFFERENT AUTHOR,2026-11-20,Original snippet,c2,Comment 2,pr1,https://www.linkedin.invalid/in/pr1,Person 1',
    ].join('\n'),
    authorisationConfirmed: true,
  });
  assert.equal(conflict.report.valid, false);
  assert.ok(conflict.report.metadataConflicts >= 1);
  assert.ok(conflict.report.diagnostics.some((d) => d.code === 'METADATA_CONFLICT'));
});

// ============================================================================
// 4. Completeness Contradiction & Separation Tests
// ============================================================================

test('Completeness validation defaults omitted status to unknown and rejects contradictory counts', () => {
  // Omitted completeness defaults to unknown (never complete)
  const omitted = validateJsonImport({
    format: 'json',
    fileName: 'omitted.json',
    content: JSON.stringify({
      schemaVersion: DATASET_SCHEMA_VERSION,
      posts: [
        {
          id: 'p1',
          postUrl: 'https://www.linkedin.invalid/posts/1',
          authorName: 'Auth',
          publishedAt: '2026-11-20',
          contentSnippet: 'Snippet',
        },
      ],
      profiles: [],
      comments: [],
    }),
    authorisationConfirmed: true,
  });
  assert.equal(omitted.report.valid, true);
  assert.equal(omitted.dataset!.posts[0].commentCompleteness, 'unknown');
  assert.ok(omitted.report.completenessWarnings >= 1);

  // Contradictory completeness: complete with 1 of 5, unavailable with 1 comment, retrieved > known
  const contradictory = validateJsonImport({
    format: 'json',
    fileName: 'contradiction.json',
    content: JSON.stringify({
      schemaVersion: DATASET_SCHEMA_VERSION,
      posts: [
        {
          id: 'p-complete-short',
          postUrl: 'https://www.linkedin.invalid/posts/1',
          authorName: 'Auth',
          publishedAt: '2026-11-20',
          contentSnippet: 'Snippet',
          knownCommentTotal: 5,
          commentCompleteness: 'complete',
        },
        {
          id: 'p-unavailable-has-cmt',
          postUrl: 'https://www.linkedin.invalid/posts/2',
          authorName: 'Auth',
          publishedAt: '2026-11-20',
          contentSnippet: 'Snippet',
          knownCommentTotal: 0,
          commentCompleteness: 'unavailable',
        },
      ],
      profiles: [
        {
          id: 'pr1',
          profileUrl: 'https://www.linkedin.invalid/in/pr1',
          name: 'Person 1',
        },
      ],
      comments: [
        { id: 'c1', postId: 'p-complete-short', commenterProfileId: 'pr1', content: 'Hi' },
        { id: 'c2', postId: 'p-unavailable-has-cmt', commenterProfileId: 'pr1', content: 'Should fail' },
      ],
    }),
    authorisationConfirmed: true,
  });

  assert.equal(contradictory.report.valid, false);
  const contradictions = contradictory.report.diagnostics.filter(
    (d) => d.code === 'COMPLETENESS_CONTRADICTION'
  );
  assert.ok(contradictions.length >= 2);
});

// ============================================================================
// 5. Session Ownership, TTL, Budget, Token & Atomic Replacement Tests
// ============================================================================

test('BoundedDatasetStore enforces session isolation, token ownership, TTL expiry, global budget, and atomic replacement', () => {
  const t0 = 1_800_000_000_000;
  const store = new BoundedDatasetStore({
    maxGlobalBytes: 500_000,
    maxSessionBytes: 400_000,
    datasetTtlMs: 60_000,
    validationTokenTtlMs: 10_000,
  });

  const validRes = validateJsonImport({
    format: 'json',
    fileName: 'valid.json',
    content: getJsonImportTemplate(),
    authorisationConfirmed: true,
  });
  assert.ok(validRes.dataset);

  // Stage candidate for session A
  const staged = store.storeValidationCandidate(
    'session-A',
    validRes.dataset!,
    validRes.report,
    t0
  );

  // Session B cannot commit Session A's validation token
  assert.throws(
    () => store.commitValidationCandidate('session-B', staged.validationToken, true, t0 + 100),
    (err: unknown) => err instanceof DatasetStoreError && err.statusCode === 403
  );

  // Expired validation token rejected cleanly
  assert.throws(
    () =>
      store.commitValidationCandidate('session-A', staged.validationToken, true, t0 + 15_000),
    (err: unknown) => err instanceof DatasetStoreError && err.code === 'VALIDATION_TOKEN_EXPIRED'
  );

  // Fresh stage and commit for session A succeeds and remains invisible to session B
  const staged2 = store.storeValidationCandidate(
    'session-A',
    validRes.dataset!,
    validRes.report,
    t0 + 20_000
  );
  const committed = store.commitValidationCandidate(
    'session-A',
    staged2.validationToken,
    false,
    t0 + 21_000
  );
  assert.equal(committed.metadata.postCount, 2);
  assert.ok(store.getActiveDataset('session-A', t0 + 22_000));
  assert.equal(store.getActiveDataset('session-B', t0 + 22_000), null);

  // Replacement without confirmation is rejected AND preserves existing active dataset
  const staged3 = store.storeValidationCandidate(
    'session-A',
    validRes.dataset!,
    validRes.report,
    t0 + 23_000
  );
  assert.throws(
    () =>
      store.commitValidationCandidate('session-A', staged3.validationToken, false, t0 + 24_000),
    (err: unknown) =>
      err instanceof DatasetStoreError && err.code === 'REPLACEMENT_CONFIRMATION_REQUIRED'
  );
  assert.ok(store.getActiveDataset('session-A', t0 + 24_000));

  // Dataset TTL cleanup expires inactive datasets
  assert.equal(store.getActiveDataset('session-A', t0 + 100_000), null);

  // Global budget enforcement rejects oversized storage allocation
  const tinyStore = new BoundedDatasetStore({ maxGlobalBytes: 100, maxSessionBytes: 100 });
  assert.throws(
    () => tinyStore.setActiveDataset('session-A', validRes.dataset!, t0),
    (err: unknown) => err instanceof DatasetStoreError
  );
});

test('BoundedSessionStore automatically deletes owned datasets when session is cleared or expired', () => {
  const t0 = 1_800_000_000_000;
  const dsStore = new BoundedDatasetStore();
  const sStore = new BoundedSessionStore(5_000, 10);
  sStore.setOnSessionRemoved((sid) => dsStore.deleteBySession(sid));

  const registry = new ProviderRegistry(dsStore);
  const session = sStore.create(t0);
  registry.testProvider.activateForSession(session.sessionId, t0);
  assert.ok(dsStore.getActiveDataset(session.sessionId, t0));

  // Clearing session deletes owned dataset
  sStore.delete(session.sessionId);
  assert.equal(dsStore.getActiveDataset(session.sessionId, t0), null);

  // Expiring session deletes owned dataset
  const session2 = sStore.create(t0);
  registry.testProvider.activateForSession(session2.sessionId, t0);
  assert.ok(dsStore.getActiveDataset(session2.sessionId, t0));
  sStore.pruneExpired(t0 + 10_000);
  assert.equal(dsStore.getActiveDataset(session2.sessionId, t0 + 10_000), null);
});

// ============================================================================
// 6. Workspace State Integration Tests
// ============================================================================

test('Dataset activation updates provider readiness while keeping discovery metrics strictly unavailable before a run', () => {
  const dsStore = new BoundedDatasetStore();
  const registry = new ProviderRegistry(dsStore);
  const fixture = registry.testProvider.loadValidatedFixture();
  const summary = toActiveDatasetSummary(fixture.metadata);

  let state = createInitialWorkspaceState('state-integration-session');
  state = workspaceReducer(state, {
    type: 'UPDATE_CONFIG',
    patch: { searchPhrase: 'K12 B2B Sales', providerPreference: 'labelled_test_dataset' },
  });

  // Before activation: datasetAvailable is false
  const gateBefore = evaluateDiscoveryReadiness(state.config, state.activeDataset);
  assert.equal(gateBefore.configValid, true);
  assert.equal(gateBefore.datasetAvailable, false);
  assert.equal(gateBefore.providerReady, false);
  assert.equal(gateBefore.canExecuteDiscovery, false);

  // Activate synthetic dataset
  state = workspaceReducer(state, { type: 'SET_ACTIVE_DATASET', dataset: summary });
  const gateAfter = evaluateDiscoveryReadiness(state.config, state.activeDataset);
  assert.equal(gateAfter.datasetAvailable, true);
  assert.equal(gateAfter.providerReady, true);
  assert.equal(gateAfter.discoveryExecutionAvailable, true);
  assert.equal(gateAfter.canExecuteDiscovery, true);

  // Readiness checklist reflects active source dataset
  const readiness = deriveDataReadiness(state);
  const sourceItem = readiness.find((r) => r.id === 'data_source_config');
  assert.equal(sourceItem?.state, 'ready');
  assert.match(sourceItem?.detail ?? '', /21 source posts/);

  // CRITICAL: Discovery metrics MUST stay em-dash until an actual Phase 05 discovery run completes!
  const metrics = deriveOverviewMetrics(state);
  assert.equal(metrics.hasCompletedRun, false);
  assert.equal(metrics.postsDiscovered, '—');
  assert.equal(metrics.uniqueProfiles, '—');
  assert.equal(metrics.highRelevanceProfiles, '—');
  assert.equal(metrics.coverageValue, '—');

  // Selecting unconfigured licensed API never silently activates synthetic data
  const licensedState = workspaceReducer(state, {
    type: 'UPDATE_CONFIG',
    patch: { providerPreference: 'authorised_api' },
  });
  const licensedGate = evaluateDiscoveryReadiness(
    licensedState.config,
    licensedState.activeDataset
  );
  assert.equal(licensedGate.providerReady, false);
  assert.match(licensedGate.gateReason, /not configured/i);

  // Removing dataset clears active-source readiness
  const cleared = workspaceReducer(state, { type: 'SET_ACTIVE_DATASET', dataset: null });
  const gateCleared = evaluateDiscoveryReadiness(cleared.config, cleared.activeDataset);
  assert.equal(gateCleared.datasetAvailable, false);
  assert.equal(gateCleared.providerReady, false);
});
