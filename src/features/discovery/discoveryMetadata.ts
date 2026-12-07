import type { ProviderPreference, RecencyWindow } from '../../../shared/schemas.ts';

export interface ProviderOptionSpec {
  id: ProviderPreference;
  name: string;
  accessApproach: string;
  intendedCapabilities: string;
  availability: 'available' | 'requires_import' | 'not_configured';
  availabilityLabel: string;
  limitations: string;
  requiredConfiguration: string;
}

export const PROVIDER_SPECS: ProviderOptionSpec[] = [
  {
    id: 'labelled_test_dataset',
    name: 'Labelled Test Dataset',
    accessApproach:
      'Offline deterministic synthetic K-12 fixture explicitly flagged as non-real evaluation records.',
    intendedCapabilities:
      'Repeatable evaluation of dataset inspection, phrase-based post discovery, commenter extraction, and cross-post identity resolution.',
    availability: 'available',
    availabilityLabel: 'Available offline · Activate in Data Sources',
    limitations:
      'Contains synthetic archetypes and reserved .invalid URLs only; never represents real LinkedIn members.',
    requiredConfiguration:
      'No external credentials required. Activate directly for your current session in Data Sources.',
  },
  {
    id: 'authorised_import',
    name: 'Authorised JSON / CSV Import',
    accessApproach:
      'User-supplied structured JSON or RFC-4180 CSV datasets obtained through authorised workflows.',
    intendedCapabilities:
      'Schema-validated ingestion, Unicode/date/URL normalisation, referential integrity checks, and session-isolated storage.',
    availability: 'requires_import',
    availabilityLabel: 'Ready for upload · Validate & commit in Data Sources',
    limitations:
      'Authorisation and completeness are user-asserted rather than independently verified. Imported URLs are never fetched automatically.',
    requiredConfiguration:
      'Valid UTF-8 JSON or CSV file (up to 5 MiB) matching the EDXSO import format plus user-asserted authorisation.',
  },
  {
    id: 'authorised_api',
    name: 'Licensed or Official API Integration',
    accessApproach:
      'Integration-ready server-side contract for official APIs or licensed third-party intelligence providers.',
    intendedCapabilities:
      'Live topic-post search and compliant commenter retrieval once an authorised provider is configured.',
    availability: 'not_configured',
    availabilityLabel: 'Not configured · Live retrieval unavailable',
    limitations:
      'Unauthorised LinkedIn scraping is prohibited. Does not issue external requests and never silently falls back to synthetic test data.',
    requiredConfiguration:
      'Verified commercial or official API agreement, documented endpoint permissions, and server-side environment secrets.',
  },
];

export const RECENCY_OPTIONS: { value: RecencyWindow; label: string; helper: string }[] = [
  { value: '7d', label: 'Last 7 days', helper: 'Most recent discussions only' },
  { value: '30d', label: 'Last 30 days', helper: 'Default balanced window' },
  { value: '90d', label: 'Last 90 days', helper: 'Broader quarterly coverage' },
  { value: 'custom', label: 'Custom range', helper: 'Explicit YYYY-MM-DD start and end dates' },
];

export function getProviderSpec(pref: ProviderPreference): ProviderOptionSpec {
  return PROVIDER_SPECS.find((p) => p.id === pref) ?? PROVIDER_SPECS[0];
}

export function getRecencyLabel(
  recencyWindow: RecencyWindow,
  customRange: { from: string; to: string } | null
): string {
  if (recencyWindow === 'custom' && customRange) {
    return `${customRange.from} to ${customRange.to}`;
  }
  const found = RECENCY_OPTIONS.find((r) => r.value === recencyWindow);
  return found ? found.label : 'Last 30 days';
}
