import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Request, Response } from 'express';
import {
  createSecurityHeadersMiddleware,
  getAllowedOrigins,
  getDevAllowedHosts,
  getOperatingMode,
  isUserImportsAllowed,
  requireUserImportsAllowed,
  validateCanonicalHostMiddleware,
} from '../server/security/securityMiddleware.ts';
import { HealthStatusSchema } from '../shared/schemas.ts';

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void
): void {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    const nextValue = overrides[key];
    if (nextValue === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = nextValue;
    }
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
  }
}

test('Phase 10 — Operating mode defaults safely to Mode A in production and Mode B in development', () => {
  withEnv({ NODE_ENV: 'production', EDXSO_ALLOW_USER_IMPORTS: undefined }, () => {
    assert.equal(isUserImportsAllowed(), false);
    assert.equal(getOperatingMode(), 'public_synthetic_demo');
  });

  withEnv({ NODE_ENV: 'development', EDXSO_ALLOW_USER_IMPORTS: undefined }, () => {
    assert.equal(isUserImportsAllowed(), true);
    assert.equal(getOperatingMode(), 'local_authorised_research');
  });

  withEnv({ NODE_ENV: 'development', EDXSO_ALLOW_USER_IMPORTS: 'false' }, () => {
    assert.equal(isUserImportsAllowed(), false);
    assert.equal(getOperatingMode(), 'public_synthetic_demo');
  });

  withEnv({ NODE_ENV: 'development', EDXSO_ALLOW_USER_IMPORTS: '0' }, () => {
    assert.equal(isUserImportsAllowed(), false);
    assert.equal(getOperatingMode(), 'public_synthetic_demo');
  });

  withEnv({ NODE_ENV: 'production', EDXSO_ALLOW_USER_IMPORTS: 'true' }, () => {
    assert.equal(isUserImportsAllowed(), true);
    assert.equal(getOperatingMode(), 'local_authorised_research');
  });

  withEnv({ NODE_ENV: 'production', EDXSO_ALLOW_USER_IMPORTS: '1' }, () => {
    assert.equal(isUserImportsAllowed(), true);
    assert.equal(getOperatingMode(), 'local_authorised_research');
  });
});

test('Phase 10 — requireUserImportsAllowed rejects Mode A with 403 and permits Mode B', () => {
  withEnv({ NODE_ENV: 'production', EDXSO_ALLOW_USER_IMPORTS: 'false' }, () => {
    let statusCode = 0;
    let payload: unknown = null;
    let nextCalled = false;

    const req = {} as Request;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: unknown) {
        payload = body;
        return this;
      },
    } as unknown as Response;

    requireUserImportsAllowed(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.equal((payload as { code?: string }).code, 'USER_IMPORTS_DISABLED_IN_DEMO_MODE');
    assert.equal((payload as { valid?: boolean }).valid, false);
  });

  withEnv({ NODE_ENV: 'development', EDXSO_ALLOW_USER_IMPORTS: 'true' }, () => {
    let nextCalled = false;
    const req = {} as Request;
    const res = {} as Response;

    requireUserImportsAllowed(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
  });
});

test('Phase 10 — getAllowedOrigins parses EDXSO_ALLOWED_ORIGINS + APP_URL and strips wildcards/invalid schemes', () => {
  withEnv(
    {
      EDXSO_ALLOWED_ORIGINS: '*, https://demo.edxso.example/path, javascript:alert(1), ftp://bad.example',
      APP_URL: 'https://cloud-run.edxso.example/app',
    },
    () => {
      const origins = getAllowedOrigins();
      assert.equal(origins.has('*'), false);
      assert.equal(origins.has('https://demo.edxso.example'), true);
      assert.equal(origins.has('https://cloud-run.edxso.example'), true);
      assert.equal(origins.size, 2);
    }
  );
});

test('Phase 10 — Production security headers enforce strict CSP, nosniff, HSTS on HTTPS, and no-store on /api/*', () => {
  const middleware = createSecurityHeadersMiddleware({ isProduction: true });
  const headers = new Map<string, string>();
  let nextCalled = false;

  const req = {
    path: '/api/health',
    secure: false,
    headers: {
      'x-forwarded-proto': 'https',
    },
  } as unknown as Request;

  const res = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
  } as unknown as Response;

  middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-permitted-cross-domain-policies'), 'none');
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok(headers.get('permissions-policy')?.includes('camera=()'));
  assert.ok(headers.get('strict-transport-security')?.includes('max-age=31536000'));
  assert.ok(headers.get('cache-control')?.includes('no-store'));

  const csp = headers.get('content-security-policy') ?? '';
  assert.ok(csp.includes("script-src 'self'"));
  assert.equal(csp.includes('unsafe-eval'), false);
});

test('Phase 10 — HealthStatusSchema validates phase-10 payload with operatingMode and userImportsAllowed', () => {
  const parsed = HealthStatusSchema.parse({
    status: 'ok',
    application: 'EDXSO',
    phase: 'phase-10',
    operatingMode: 'public_synthetic_demo',
    userImportsAllowed: false,
    authEnabled: false,
    activeSessions: 0,
    timestamp: new Date().toISOString(),
  });

  assert.equal(parsed.phase, 'phase-10');
  assert.equal(parsed.operatingMode, 'public_synthetic_demo');
  assert.equal(parsed.userImportsAllowed, false);
});

test('Phase 10 — getDevAllowedHosts builds explicit trusted-host allowlist and rejects wildcards', () => {
  withEnv(
    {
      APP_URL: 'https://ais-dev-example.asia-southeast1.run.app/app',
      EDXSO_ALLOWED_ORIGINS: 'https://staging.edxso.example',
      EDXSO_DEV_ALLOWED_HOSTS: '*, .internal.example, bad host/path, preview.edxso.example',
    },
    () => {
      const hosts = getDevAllowedHosts();
      assert.equal(hosts.includes('*'), false);
      assert.equal(hosts.includes('localhost'), true);
      assert.equal(hosts.includes('127.0.0.1'), true);
      assert.equal(hosts.includes('.run.app'), true);
      assert.equal(hosts.includes('ais-dev-example.asia-southeast1.run.app'), true);
      assert.equal(hosts.includes('staging.edxso.example'), true);
      assert.equal(hosts.includes('.internal.example'), true);
      assert.equal(hosts.includes('preview.edxso.example'), true);
      assert.equal(hosts.some((h) => h.includes('bad host')), false);
    }
  );
});

test('Phase 10 — validateCanonicalHostMiddleware rejects malformed Host before routes/Vite and permits valid Host', () => {
  let badStatus = 0;
  let badBody: unknown = null;
  let badNext = false;
  validateCanonicalHostMiddleware(
    { headers: { host: 'bad host:99999' } } as unknown as Request,
    {
      status(code: number) {
        badStatus = code;
        return this;
      },
      json(body: unknown) {
        badBody = body;
        return this;
      },
    } as unknown as Response,
    () => {
      badNext = true;
    }
  );
  assert.equal(badNext, false);
  assert.equal(badStatus, 400);
  assert.equal((badBody as { code?: string }).code, 'INVALID_HOST_HEADER');

  let goodNext = false;
  validateCanonicalHostMiddleware(
    { headers: { host: 'ais-dev-demo.asia-southeast1.run.app' } } as unknown as Request,
    {} as unknown as Response,
    () => {
      goodNext = true;
    }
  );
  assert.equal(goodNext, true);
});

test('Phase 10 — Release artifacts, documentation, container files, submission samples, and frozen evaluation reports exist', () => {
  const root = process.cwd();
  const requiredFiles = [
    'README.md',
    'LICENSE',
    'Dockerfile',
    '.dockerignore',
    '.gitignore',
    '.env.example',
    'scripts/prepareModel.ts',
    'scripts/generateSubmissionSamples.ts',
    'scripts/smokeTestDeployment.ts',
    'docs/DEPLOYMENT_GUIDE.md',
    'docs/TECHNICAL_REPORT.md',
    'docs/ASSIGNMENT_COMPLIANCE_MATRIX.md',
    'docs/SUBMISSION_GUIDE.md',
    'docs/DEMO_SCRIPT.md',
    'docs/RELEASE_NOTES.md',
    'docs/SUBMISSION_CHECKLIST.md',
    'docs/FINAL_QA_CHECKLIST.md',
    'data/fixtures/k12-discovery-test-dataset.json',
    'reports/submission-samples/edxso-k12-b2b-sales-professionals.csv',
    'reports/submission-samples/edxso-k12-b2b-sales-posts.csv',
    'reports/submission-samples/edxso-k12-b2b-sales-comments.csv',
    'reports/submission-samples/edxso-k12-b2b-sales-relationships.csv',
    'reports/submission-samples/edxso-k12-b2b-sales-complete-bundle.json',
    'reports/submission-samples/edxso-k12-b2b-sales-shortlist-top5.json',
    'reports/submission-samples/submission-samples-manifest.json',
    'reports/evaluation/benchmark-manifest.json',
    'reports/evaluation/classification-results.csv',
    'reports/evaluation/evaluation-results.json',
    'reports/evaluation/evidence-validation.json',
    'reports/evaluation/extraction-validation.json',
    'reports/evaluation/model-comparison.csv',
    'reports/evaluation/per-scenario-metrics.csv',
    'reports/evaluation/predictions.csv',
    'reports/evaluation/performance-benchmarks.json',
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(root, rel);
    assert.equal(fs.existsSync(abs), true, `Missing required release artifact: ${rel}`);
    assert.ok(fs.statSync(abs).size > 0, `Release artifact is empty: ${rel}`);
  }

  // Verify benchmark-manifest.json preserves honest synthetic provenance disclosure
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'reports/evaluation/benchmark-manifest.json'), 'utf8')
  ) as {
    benchmarkSummary?: {
      humanValidated?: boolean;
      heldoutRecordCount?: number;
      leakageCheck?: { passed?: boolean };
    };
  };
  assert.equal(manifest.benchmarkSummary?.humanValidated, false);
  assert.equal(manifest.benchmarkSummary?.heldoutRecordCount, 130);
  assert.equal(manifest.benchmarkSummary?.leakageCheck?.passed, true);

  // Verify submission-samples-manifest.json confirms all 6 validated K12 B2B Sales samples
  const sampleManifest = JSON.parse(
    fs.readFileSync(
      path.join(root, 'reports/submission-samples/submission-samples-manifest.json'),
      'utf8'
    )
  ) as {
    isSynthetic?: boolean;
    pipelineSummary?: {
      selectedPosts?: number;
      resolvedProfessionals?: number;
      rankedProfessionals?: number;
      insufficientContextUnranked?: number;
    };
    files?: Array<{ validated?: boolean }>;
  };
  assert.equal(sampleManifest.isSynthetic, true);
  assert.equal(sampleManifest.pipelineSummary?.selectedPosts, 5);
  assert.equal(sampleManifest.pipelineSummary?.resolvedProfessionals, 34);
  assert.equal(sampleManifest.pipelineSummary?.rankedProfessionals, 33);
  assert.equal(sampleManifest.pipelineSummary?.insufficientContextUnranked, 1);
  assert.equal(sampleManifest.files?.length, 6);
  assert.equal(sampleManifest.files?.every((f) => f.validated === true), true);
});
