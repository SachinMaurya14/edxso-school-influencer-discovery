import type { NextFunction, Request, Response } from 'express';

const FORBIDDEN_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively inspects a parsed JSON value for prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`) with bounded depth to prevent stack exhaustion.
 */
export function findForbiddenObjectKey(
  value: unknown,
  maxDepth = 20,
  depth = 0
): string | null {
  if (depth > maxDepth || value === null || typeof value !== 'object') {
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbiddenObjectKey(item, maxDepth, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
      return key;
    }
    const found = findForbiddenObjectKey(
      (value as Record<string, unknown>)[key],
      maxDepth,
      depth + 1
    );
    if (found) return found;
  }
  return null;
}

/**
 * Rejects API JSON payloads containing prototype-pollution keys at any nesting depth.
 */
export function rejectPrototypePollutionBody(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.body && typeof req.body === 'object') {
    const forbidden = findForbiddenObjectKey(req.body);
    if (forbidden) {
      res.status(400).json({
        code: 'FORBIDDEN_OBJECT_KEY',
        error: `Request payload contains forbidden object key "${forbidden}".`,
      });
      return;
    }
  }
  next();
}

/**
 * Environment-aware security headers middleware.
 *
 * Preserves Vite development HMR/inline module scripts and AI Studio preview iframe
 * embedding (omitting `X-Frame-Options: DENY` and `frame-ancestors 'none'`) while
 * enforcing nosniff, strict referrer policy, restricted permissions policy, CSP,
 * production HSTS on HTTPS, and strict `no-store` caching on sensitive `/api/*` endpoints.
 */
export function createSecurityHeadersMiddleware(options: { isProduction: boolean }) {
  const { isProduction } = options;

  const cspDirectives = isProduction
    ? [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        "connect-src 'self' ws: wss:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Content-Security-Policy', cspDirectives);

    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttps =
      (typeof forwardedProto === 'string' &&
        forwardedProto.split(',')[0].trim().toLowerCase() === 'https') ||
      req.secure;

    if (isProduction && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }

    next();
  };
}

/**
 * Parses and validates a single canonical Host header (rejecting malformed or
 * comma-spoofed host headers).
 */
export function parseCanonicalHostHeader(rawHost: string | undefined): string | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || trimmed.includes(',') || /\s/.test(trimmed) || trimmed.includes('/')) {
    return null;
  }
  // Allow hostname[:port] or IPv6 literal [::1][:port]
  if (!/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Resolves whether authorised user JSON/CSV dataset imports are permitted.
 *
 * - Explicit `EDXSO_ALLOW_USER_IMPORTS=false|0` always disables imports (Mode A).
 * - Explicit `EDXSO_ALLOW_USER_IMPORTS=true|1` enables imports (Mode B).
 * - When unset: defaults to `false` in `NODE_ENV=production` (safe Mode A default
 *   for public cloud demonstrations) and `true` in local development/test.
 */
export function isUserImportsAllowed(): boolean {
  const raw = process.env.EDXSO_ALLOW_USER_IMPORTS;
  if (raw !== undefined && raw.trim() !== '') {
    const normalized = raw.trim().toLowerCase();
    return normalized !== 'false' && normalized !== '0';
  }
  return process.env.NODE_ENV !== 'production';
}

export function getOperatingMode(): 'public_synthetic_demo' | 'local_authorised_research' {
  return isUserImportsAllowed() ? 'local_authorised_research' : 'public_synthetic_demo';
}

export function requireUserImportsAllowed(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!isUserImportsAllowed()) {
    res.status(403).json({
      valid: false,
      code: 'USER_IMPORTS_DISABLED_IN_DEMO_MODE',
      error:
        'User dataset imports are disabled in Public Synthetic Demonstration mode (EDXSO_ALLOW_USER_IMPORTS=false). Activate the offline Labelled Test Dataset instead.',
    });
    return;
  }
  next();
}

export function validateCanonicalHostMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const rawForwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : undefined;
  const canonicalHost =
    parseCanonicalHostHeader(rawForwardedHost) ?? parseCanonicalHostHeader(req.headers.host);

  if (!canonicalHost) {
    res.status(400).json({
      code: 'INVALID_HOST_HEADER',
      error: 'Malformed or missing Host header.',
    });
    return;
  }

  next();
}

/**
 * Resolves an explicit trusted-host allowlist strictly for the Vite development
 * middleware. Never uses blanket `true` or `*`; allows localhost/loopback,
 * Cloud Run preview subdomains (`.run.app`), and explicit hostnames parsed from
 * `APP_URL`, `EDXSO_ALLOWED_ORIGINS`, and optional `EDXSO_DEV_ALLOWED_HOSTS`.
 */
export function getDevAllowedHosts(): string[] {
  const hosts = new Set<string>(['localhost', '127.0.0.1', '.run.app']);

  const addHostFromUrl = (raw: string | undefined): void => {
    if (!raw) return;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (parsed.hostname) {
          hosts.add(parsed.hostname.toLowerCase());
        }
      }
    } catch {
      // Ignore malformed URL entries
    }
  };

  addHostFromUrl(process.env.APP_URL);
  for (const origin of (process.env.EDXSO_ALLOWED_ORIGINS ?? '').split(',')) {
    addHostFromUrl(origin);
  }

  for (const rawEntry of (process.env.EDXSO_DEV_ALLOWED_HOSTS ?? '').split(',')) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry || entry === '*' || entry.includes('/') || /\s/.test(entry)) continue;
    // Allow exact hostname or leading-dot subdomain suffix (e.g. .example.com)
    if (/^\.?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(entry)) {
      hosts.add(entry);
    }
  }

  return Array.from(hosts);
}

export function getAllowedOrigins(): Set<string> {
  const raw = process.env.EDXSO_ALLOWED_ORIGINS ?? '';
  const candidates = raw.split(',');
  if (process.env.APP_URL) {
    candidates.push(process.env.APP_URL);
  }
  const set = new Set<string>();
  for (const part of candidates) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed || trimmed === '*') continue; // Never permit wildcard credentialed origins
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        set.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore invalid origin entries
    }
  }
  return set;
}
