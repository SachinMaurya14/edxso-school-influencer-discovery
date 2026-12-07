import {
  STORAGE_LIMITS,
  type ProfileDataCompleteness,
} from '../../shared/providerSchemas.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const TRACKING_QUERY_PARAMS = new Set([
  'trk',
  'trkinfo',
  'lipi',
  'licu',
  'originalsubdomain',
  'refid',
  'trackingid',
  'fbclid',
  'gclid',
]);

export function stripUtf8Bom(input: string): string {
  return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
}

export interface TextNormalizationResult {
  value: string | null;
  exceededMaxLength: boolean;
}

export function normalizeTextField(
  raw: unknown,
  maxLength: number = STORAGE_LIMITS.maxTextFieldLength
): TextNormalizationResult {
  if (raw === null || raw === undefined) {
    return { value: null, exceededMaxLength: false };
  }
  if (typeof raw !== 'string') {
    return { value: null, exceededMaxLength: false };
  }
  // Remove NUL bytes and normalize Unicode NFC cleanly
  const cleaned = raw.replace(/\0/g, '').normalize('NFC').trim();
  if (cleaned.length === 0) {
    return { value: null, exceededMaxLength: false };
  }
  if (Array.from(cleaned).length > maxLength) {
    return { value: cleaned, exceededMaxLength: true };
  }
  return { value: cleaned, exceededMaxLength: false };
}

export interface IsoDateNormalizationResult {
  iso: string | null;
  error: string | null;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/;

export function normalizeIsoDate(raw: unknown): IsoDateNormalizationResult {
  if (raw === null || raw === undefined) {
    return { iso: null, error: null };
  }
  if (typeof raw !== 'string') {
    return { iso: null, error: 'Date value must be an ISO 8601 string.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { iso: null, error: null };
  }

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      Number.isNaN(utcDate.getTime()) ||
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      return {
        iso: null,
        error: `Calendar date "${trimmed}" does not exist.`,
      };
    }
    return { iso: utcDate.toISOString(), error: null };
  }

  if (!ISO_DATETIME_REGEX.test(trimmed)) {
    return {
      iso: null,
      error: `Date "${trimmed}" must use ISO 8601 format (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ssZ).`,
    };
  }

  // Validate calendar parts before trusting Date.parse (prevents JS rollover like 2026-02-31 -> Mar 3)
  const datePart = trimmed.slice(0, 10);
  const parts = DATE_ONLY_REGEX.exec(datePart);
  if (!parts) {
    return { iso: null, error: `Invalid ISO 8601 date "${trimmed}".` };
  }
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return { iso: null, error: `Calendar date "${datePart}" does not exist.` };
  }

  const normalizedInput =
    trimmed.includes(' ') ? trimmed.replace(' ', 'T') : trimmed;
  const withZone =
    /(Z|[+-]\d{2}:?\d{2})$/i.test(normalizedInput)
      ? normalizedInput
      : `${normalizedInput}Z`;

  const parsed = new Date(withZone);
  if (Number.isNaN(parsed.getTime())) {
    return { iso: null, error: `Unable to parse ISO 8601 timestamp "${trimmed}".` };
  }
  return { iso: parsed.toISOString(), error: null };
}

export interface UrlNormalizationResult {
  originalUrl: string | null;
  canonicalUrl: string | null;
  isLinkedInHost: boolean;
  isSyntheticInvalidHost: boolean;
  errorCode: string | null;
  error: string | null;
}

function isLinkedInDomain(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'linkedin.com' ||
    lower.endsWith('.linkedin.com') ||
    lower === 'linkedin.invalid' ||
    lower.endsWith('.linkedin.invalid')
  );
}

/**
 * Pure offline URL parser and LinkedIn canonicaliser.
 * Never issues network requests (prevents SSRF).
 */
export function normalizeAndValidateUrl(raw: unknown): UrlNormalizationResult {
  if (raw === null || raw === undefined) {
    return {
      originalUrl: null,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: null,
      error: null,
    };
  }
  if (typeof raw !== 'string') {
    return {
      originalUrl: null,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'INVALID_URL',
      error: 'URL must be a string.',
    };
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      originalUrl: null,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: null,
      error: null,
    };
  }

  if (trimmed.length > STORAGE_LIMITS.maxUrlLength) {
    return {
      originalUrl: trimmed,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'URL_TOO_LONG',
      error: `URL exceeds maximum length of ${STORAGE_LIMITS.maxUrlLength} characters.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      originalUrl: trimmed,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'INVALID_URL',
      error: `Malformed URL "${trimmed}". Include an explicit https:// scheme.`,
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      originalUrl: trimmed,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'UNSAFE_URL_SCHEME',
      error: `Unsafe URL scheme "${parsed.protocol}". Only http:// and https:// URLs are permitted.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      originalUrl: trimmed,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'UNSAFE_URL_CREDENTIALS',
      error: 'URLs must not embed username or password credentials.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !hostname.includes('.')) {
    return {
      originalUrl: trimmed,
      canonicalUrl: null,
      isLinkedInHost: false,
      isSyntheticInvalidHost: false,
      errorCode: 'INVALID_URL_HOST',
      error: `URL hostname "${hostname}" is not a valid domain.`,
    };
  }

  const isSyntheticInvalidHost =
    hostname === 'invalid' || hostname.endsWith('.invalid');
  const linkedIn = isLinkedInDomain(hostname);

  // Build canonical URL while preserving case-sensitive identity segments & identity query params
  const canonical = new URL(parsed.toString());
  canonical.hash = '';
  canonical.protocol = 'https:';

  if (linkedIn) {
    if (hostname === 'linkedin.com' || hostname === 'm.linkedin.com') {
      canonical.hostname = 'www.linkedin.com';
    } else if (
      hostname === 'linkedin.invalid' ||
      hostname === 'm.linkedin.invalid'
    ) {
      canonical.hostname = 'www.linkedin.invalid';
    } else {
      canonical.hostname = hostname;
    }
  } else {
    canonical.hostname = hostname;
  }

  // Strip known tracking query parameters only; preserve identity parameters
  const keptEntries: [string, string][] = [];
  canonical.searchParams.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
      return;
    }
    keptEntries.push([key, value]);
  });
  keptEntries.sort(([a], [b]) => a.localeCompare(b));
  canonical.search = '';
  for (const [k, v] of keptEntries) {
    canonical.searchParams.append(k, v);
  }

  // Trim trailing slash on non-root paths without altering case of identity segments
  if (canonical.pathname.length > 1 && canonical.pathname.endsWith('/')) {
    canonical.pathname = canonical.pathname.replace(/\/+$/, '');
  }

  return {
    originalUrl: trimmed,
    canonicalUrl: canonical.toString(),
    isLinkedInHost: linkedIn,
    isSyntheticInvalidHost,
    errorCode: null,
    error: null,
  };
}

/**
 * Recursively checks parsed JSON objects for prototype-pollution keys.
 */
export function containsForbiddenKeys(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (containsForbiddenKeys(item, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    const child = (value as Record<string, unknown>)[key];
    if (containsForbiddenKeys(child, depth + 1)) {
      return true;
    }
  }
  return false;
}

export function safeParseJsonText(
  rawText: string
): { ok: true; value: unknown } | { ok: false; error: string; code: string } {
  const cleaned = stripUtf8Bom(rawText).trim();
  if (cleaned.length === 0) {
    return {
      ok: false,
      code: 'EMPTY_FILE',
      error: 'The uploaded JSON file is empty.',
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const msg =
      err instanceof SyntaxError ? err.message : 'Invalid JSON syntax.';
    return {
      ok: false,
      code: 'JSON_SYNTAX_ERROR',
      error: `Invalid JSON syntax: ${msg}`,
    };
  }
  if (containsForbiddenKeys(parsed)) {
    return {
      ok: false,
      code: 'FORBIDDEN_OBJECT_KEY',
      error:
        'JSON input contains disallowed property keys (__proto__, constructor, or prototype).',
    };
  }
  return { ok: true, value: parsed };
}

export function computeProfileDataCompleteness(fields: {
  currentRole: string | null;
  organisation: string | null;
  location: string | null;
  headlineOrSummary: string | null;
}): ProfileDataCompleteness {
  const missingFields: string[] = [];
  const hasRole = Boolean(fields.currentRole);
  const hasOrganisation = Boolean(fields.organisation);
  const hasLocation = Boolean(fields.location);
  const hasSummary = Boolean(fields.headlineOrSummary);

  if (!hasRole) missingFields.push('currentRole');
  if (!hasOrganisation) missingFields.push('organisation');
  if (!hasLocation) missingFields.push('location');
  if (!hasSummary) missingFields.push('headlineOrSummary');

  return {
    hasRole,
    hasOrganisation,
    hasLocation,
    hasSummary,
    missingFields,
  };
}
