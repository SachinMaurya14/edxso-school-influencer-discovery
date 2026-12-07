import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EVALUATION_PHRASE,
  DiscoverySessionSnapshotSchema,
  MAX_SEARCH_PHRASE_LENGTH,
  type CommenterProfile,
  type DiscoveryPost,
} from '../shared/schemas.ts';
import { BoundedSessionStore, generateSessionId } from '../server/sessionStore.ts';
import {
  createInitialWorkspaceState,
  deriveOverviewMetrics,
  evaluateDiscoveryReadiness,
  toggleShortlistInState,
  validateSearchPhraseInput,
  workspaceReducer,
} from '../src/features/session/sessionLogic.ts';
import { ILLUSTRATIVE_K12_SAMPLE } from '../src/data/illustrativeSample.ts';
import { isSafeExternalUrl } from '../src/lib/urlSafety.ts';

const TEST_FIXTURE_POST: DiscoveryPost = {
  id: 'fixture-post-1',
  postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:test',
  author: 'Fixture Education Author',
  publicationDate: '2026-11-20',
  contentSnippet: 'Fixture snippet discussing multi-school procurement.',
  sourceInfo: {
    sourceType: 'synthetic_test',
    providerLabel: 'Unit Test Fixture',
    isIllustrativeSample: true,
    retrievedAt: '2026-12-01T10:00:00Z',
  },
  commentCompleteness: 'partial',
  extractedCommentCount: 6,
};

const TEST_FIXTURE_PROFILE: CommenterProfile = {
  id: 'fixture-profile-1',
  name: 'Fixture School Advisor',
  profileUrl: 'https://www.linkedin.com/in/fixture-advisor',
  currentRole: 'Independent District Advisor',
  organisation: 'Fixture School Advisory',
  location: null,
  targetCategory: 'consultant_advisor',
  categoryLabel: 'School Advisor',
  ecosystemIndicators: [
    {
      label: 'Multi-district advisory',
      evidenceType: 'role_context',
      sourcePostId: 'fixture-post-1',
    },
  ],
  semanticRelevanceScore: 82,
  evidenceConfidence: 'moderate',
  rankingExplanation: 'Fixture rationale for automated unit testing.',
  supportingEvidence: [
    {
      excerpt: 'Fixture comment excerpt.',
      sourcePostId: 'fixture-post-1',
      signalNote: 'Fixture signal.',
    },
  ],
  associatedPostIds: ['fixture-post-1'],
  isIllustrative: true,
};

test('Phrase validation: accepts valid default phrase and normalises whitespace', () => {
  const valid = validateSearchPhraseInput(`   ${DEFAULT_EVALUATION_PHRASE}   `);
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, 'K12 B2B Sales');
  assert.equal(valid.error, null);

  const collapsed = validateSearchPhraseInput('  K12   School\tProcurement   ');
  assert.equal(collapsed.valid, true);
  assert.equal(collapsed.normalized, 'K12 School Procurement');
});

test('Phrase validation: rejects empty and whitespace-only phrases', () => {
  const empty = validateSearchPhraseInput('');
  assert.equal(empty.valid, false);
  assert.ok(empty.error);

  const spaces = validateSearchPhraseInput('    \t\n  ');
  assert.equal(spaces.valid, false);
  assert.ok(spaces.error);
});

test('Phrase validation: accepts Unicode text and enforces maximum length', () => {
  const unicodePhrase = 'Éducation K-12 · 私立学校 B2B パートナーシップ';
  const unicodeResult = validateSearchPhraseInput(unicodePhrase);
  assert.equal(unicodeResult.valid, true);
  assert.equal(unicodeResult.normalized, unicodePhrase);

  const exactMax = 'a'.repeat(MAX_SEARCH_PHRASE_LENGTH);
  assert.equal(validateSearchPhraseInput(exactMax).valid, true);

  const tooLong = 'a'.repeat(MAX_SEARCH_PHRASE_LENGTH + 1);
  const tooLongResult = validateSearchPhraseInput(tooLong);
  assert.equal(tooLongResult.valid, false);
  assert.match(tooLongResult.error ?? '', new RegExp(String(MAX_SEARCH_PHRASE_LENGTH)));
});

test('Workspace initial state and derived metrics show em-dash before any run exists', () => {
  const initial = createInitialWorkspaceState('test-session-1');
  assert.equal(initial.posts.length, 0);
  assert.equal(initial.profiles.length, 0);
  assert.equal(initial.activeRunId, null);
  assert.equal(initial.stages.length, 6);
  assert.equal(initial.stages[0].status, 'idle');
  assert.equal(initial.stages[1].status, 'unavailable');

  const metrics = deriveOverviewMetrics(initial);
  assert.equal(metrics.hasCompletedRun, false);
  assert.equal(metrics.postsDiscovered, '—');
  assert.equal(metrics.uniqueProfiles, '—');
  assert.equal(metrics.highRelevanceProfiles, '—');
  assert.equal(metrics.coverageValue, '—');
});

test('Shared configuration updates and session reset work immutably', () => {
  const initial = createInitialWorkspaceState('test-session-2');
  const updated = workspaceReducer(initial, {
    type: 'UPDATE_CONFIG',
    patch: {
      searchPhrase: 'K12 B2B Sales',
      recencyWindow: '90d',
      providerPreference: 'authorised_import',
    },
  });

  assert.equal(initial.config.searchPhrase, '');
  assert.equal(updated.config.searchPhrase, 'K12 B2B Sales');
  assert.equal(updated.config.recencyWindow, '90d');
  assert.equal(updated.config.providerPreference, 'authorised_import');
  assert.equal(updated.stages[0].status, 'ready');

  const fresh = createInitialWorkspaceState('test-session-3');
  const reset = workspaceReducer(updated, { type: 'RESET_SESSION', freshSession: fresh });
  assert.equal(reset.sessionId, 'test-session-3');
  assert.equal(reset.config.searchPhrase, '');
  assert.equal(reset.shortlistedIds.length, 0);
});

test('Shortlisting accepts valid existing profiles and rejects nonexistent profile IDs', () => {
  const base = createInitialWorkspaceState('test-session-shortlist');
  const rejected = toggleShortlistInState(base, 'nonexistent-id');
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.nextState.shortlistedIds.length, 0);
  assert.ok(rejected.reason);

  const populated = {
    ...base,
    activeRunId: 'run-fixture-1',
    posts: [TEST_FIXTURE_POST],
    profiles: [TEST_FIXTURE_PROFILE],
  };

  const added = toggleShortlistInState(populated, TEST_FIXTURE_PROFILE.id);
  assert.equal(added.accepted, true);
  assert.deepEqual(added.nextState.shortlistedIds, ['fixture-profile-1']);

  const removed = toggleShortlistInState(added.nextState, TEST_FIXTURE_PROFILE.id);
  assert.equal(removed.accepted, true);
  assert.deepEqual(removed.nextState.shortlistedIds, []);
});

test('Derived metrics respect ranking threshold and missing-data fields honestly', () => {
  const populated = {
    ...createInitialWorkspaceState('test-session-metrics'),
    activeRunId: 'run-fixture-2',
    posts: [TEST_FIXTURE_POST],
    profiles: [
      TEST_FIXTURE_PROFILE,
      {
        ...TEST_FIXTURE_PROFILE,
        id: 'fixture-profile-2',
        semanticRelevanceScore: null,
        location: null,
      },
    ],
  };

  const metrics = deriveOverviewMetrics(populated);
  assert.equal(metrics.hasCompletedRun, true);
  assert.equal(metrics.postsDiscovered, '1 / 5');
  assert.equal(metrics.uniqueProfiles, '2');
  assert.equal(metrics.highRelevanceProfiles, '1');
  assert.equal(metrics.coverageValue, '0/1 complete');
  assert.match(metrics.coverageHelper, /1 partial/);
});

test('Readiness gating keeps discovery execution disabled in Phase 03 even for valid config', () => {
  const state = workspaceReducer(createInitialWorkspaceState('test-session-gate'), {
    type: 'UPDATE_CONFIG',
    patch: { searchPhrase: 'K12 B2B Sales', recencyWindow: '30d' },
  });
  const gate = evaluateDiscoveryReadiness(state.config);
  assert.equal(gate.configValid, true);
  assert.equal(gate.canExecuteDiscovery, false);
  assert.match(gate.gateReason, /Data Sources/);

  const badRange = evaluateDiscoveryReadiness({
    ...state.config,
    recencyWindow: 'custom',
    customDateRange: { from: '2026-12-10', to: '2026-12-01' },
  });
  assert.equal(badRange.configValid, false);
  assert.ok(badRange.recencyError);
});

test('BoundedSessionStore enforces isolation, TTL expiration, and max session capacity', () => {
  const store = new BoundedSessionStore(1000, 2);
  const t0 = 1_700_000_000_000;

  const s1 = store.create(t0);
  const s2 = store.create(t0 + 10);
  assert.notEqual(s1.sessionId, s2.sessionId);
  assert.equal(store.size(t0 + 20), 2);

  // Creating a 3rd session evicts oldest (s1)
  const s3 = store.create(t0 + 30);
  assert.equal(store.get(s1.sessionId, t0 + 40), null);
  assert.ok(store.get(s2.sessionId, t0 + 40));
  assert.ok(store.get(s3.sessionId, t0 + 40));

  // TTL expires sessions cleanly
  assert.equal(store.get(s2.sessionId, t0 + 2000), null);
  assert.equal(store.size(t0 + 2000), 0);

  // Rejects malformed session IDs
  assert.equal(store.get('not-a-valid-hex-id'), null);
  assert.throws(() => store.set('bad-id', s3));
  assert.equal(generateSessionId().length, 64);
});

test('Illustrative landing sample conforms to shared Zod schema and URL safety blocks unsafe links', () => {
  const parsed = DiscoverySessionSnapshotSchema.safeParse(ILLUSTRATIVE_K12_SAMPLE);
  assert.equal(parsed.success, true);

  assert.equal(isSafeExternalUrl('https://www.linkedin.com/in/example'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('data:text/html,test'), false);
  assert.equal(isSafeExternalUrl('https://example.invalid/illustrative-post/01'), false);
});
