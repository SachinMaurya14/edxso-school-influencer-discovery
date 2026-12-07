import type { CanonicalSourceProvenance } from '../../shared/providerSchemas.ts';

export const DEFAULT_RETENTION_NOTE =
  'Stored in temporary session-scoped server memory only. Automatically cleared on session reset, inactivity timeout (30 minutes), or server restart.';

export function buildSyntheticProvenance(params: {
  sourceName: string;
  ingestedAt: string;
  sourceRetrievedAt?: string | null;
}): CanonicalSourceProvenance {
  return {
    sourceType: 'synthetic_test',
    providerId: 'labelled_test_dataset',
    providerLabel: 'Labelled Test Dataset (Synthetic)',
    sourceName: params.sourceName,
    isSynthetic: true,
    authorisationStatus: 'synthetic_test',
    authorisationNote:
      'Synthetic evaluation fixture created for EDXSO testing. Does not represent real LinkedIn members.',
    completenessBasis: 'synthetic_fixture_declared',
    ingestedAt: params.ingestedAt,
    sourceRetrievedAt: params.sourceRetrievedAt ?? null,
  };
}

export function buildUserImportProvenance(params: {
  sourceName: string;
  authorisationNote: string;
  ingestedAt: string;
  sourceRetrievedAt?: string | null;
}): CanonicalSourceProvenance {
  return {
    sourceType: 'authorised_import',
    providerId: 'authorised_import',
    providerLabel: 'Authorised JSON / CSV Import (User-Supplied)',
    sourceName: params.sourceName,
    isSynthetic: false,
    authorisationStatus: 'user_asserted',
    authorisationNote:
      params.authorisationNote.trim() ||
      'User-asserted authorisation for uploaded dataset (not independently verified by EDXSO).',
    completenessBasis: 'user_asserted',
    ingestedAt: params.ingestedAt,
    sourceRetrievedAt: params.sourceRetrievedAt ?? null,
  };
}
