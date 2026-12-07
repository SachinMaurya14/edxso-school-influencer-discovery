/**
 * Independent Production & Cloud Deployment Smoke Test Suite (Phase 10).
 *
 * Usage:
 *   SMOKE_BASE_URL=https://your-deployed-url.run.app npm run smoke:deploy
 *   SMOKE_BASE_URL=http://127.0.0.1:3105 SMOKE_EXPECT_MODE=public_synthetic_demo npm run smoke:deploy
 *
 * Verifies Landing HTML, SPA route fallback, /api/health, production security headers,
 * anonymous session isolation, synthetic dataset activation, K12 B2B Sales discovery
 * with genuine local ONNX inference, evidence retrieval, Network, Analytics, Shortlist,
 * CSV & JSON downloads, Evaluation artifact downloads, Mode A import blocking (403),
 * cross-session isolation (404), cross-origin rejection (403), and session reset.
 */
import { performance } from 'node:perf_hooks';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
  durationMs: number;
}

async function main() {
  const baseUrl = (process.env.SMOKE_BASE_URL ?? '').replace(/\/+$/, '');
  if (!baseUrl) {
    console.error(
      'SMOKE_BASE_URL is required (e.g. SMOKE_BASE_URL=https://your-app.run.app npm run smoke:deploy).'
    );
    process.exit(1);
  }

  const expectMode = process.env.SMOKE_EXPECT_MODE ?? 'public_synthetic_demo';
  const parsedBase = new URL(baseUrl);
  const originHeader = parsedBase.origin;

  const results: CheckResult[] = [];
  async function runCheck(name: string, fn: () => Promise<string | void>) {
    const start = performance.now();
    try {
      const detail = (await fn()) ?? 'OK';
      results.push({
        name,
        passed: true,
        detail,
        durationMs: Number((performance.now() - start).toFixed(1)),
      });
    } catch (err) {
      results.push({
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Number((performance.now() - start).toFixed(1)),
      });
    }
  }

  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(msg);
  };

  let cookieA = '';
  let cookieB = '';
  let runId = '';
  let topProfileId = '';

  await runCheck('Landing page HTML (GET /)', async () => {
    const res = await fetch(`${baseUrl}/`);
    const html = await res.text();
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(html.includes('EDXSO'), 'Landing HTML missing EDXSO title');
    assert(res.headers.get('x-content-type-options') === 'nosniff', 'Missing nosniff header');
    assert(Boolean(res.headers.get('content-security-policy')), 'Missing CSP header');
    return `HTTP 200 (${html.length} chars)`;
  });

  await runCheck('SPA direct route fallback (GET /app/evaluation)', async () => {
    const res = await fetch(`${baseUrl}/app/evaluation`);
    const html = await res.text();
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    assert(html.includes('<div id="root">'), 'SPA fallback did not return index.html');
    return 'HTTP 200 SPA HTML';
  });

  await runCheck('Unknown API route JSON 404 (GET /api/nonexistent-check)', async () => {
    const res = await fetch(`${baseUrl}/api/nonexistent-check`);
    const body = (await res.json()) as { code?: string };
    assert(res.status === 404 && body.code === 'API_NOT_FOUND', `Unexpected ${res.status}`);
    return 'HTTP 404 API_NOT_FOUND';
  });

  await runCheck('Health endpoint & security headers (GET /api/health)', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = (await res.json()) as {
      status?: string;
      phase?: string;
      operatingMode?: string;
      userImportsAllowed?: boolean;
      authEnabled?: boolean;
    };
    assert(res.status === 200 && body.status === 'ok', `Unexpected health ${res.status}`);
    assert(body.authEnabled === false, 'authEnabled must be false');
    assert(
      res.headers.get('cache-control')?.includes('no-store') === true,
      'Missing Cache-Control: no-store on /api/*'
    );
    assert(
      res.headers.get('x-permitted-cross-domain-policies') === 'none',
      'Missing X-Permitted-Cross-Domain-Policies: none'
    );
    assert(!res.headers.get('x-powered-by'), 'x-powered-by must be disabled');
    if (expectMode) {
      assert(
        body.operatingMode === expectMode,
        `Expected operatingMode=${expectMode}, got ${body.operatingMode}`
      );
    }
    return `phase=${body.phase}, mode=${body.operatingMode}`;
  });

  await runCheck('Anonymous session creation (Sessions A & B)', async () => {
    const resA = await fetch(`${baseUrl}/api/session`);
    const setCookieA = resA.headers.get('set-cookie') ?? '';
    assert(setCookieA.includes('edxso_sid=') && setCookieA.includes('HttpOnly'), 'Missing HttpOnly cookie A');
    cookieA = setCookieA.split(';')[0];

    const resB = await fetch(`${baseUrl}/api/session`);
    const setCookieB = resB.headers.get('set-cookie') ?? '';
    assert(setCookieB.includes('edxso_sid='), 'Missing cookie B');
    cookieB = setCookieB.split(';')[0];
    assert(cookieA !== cookieB, 'Session cookies collided');
    return '2 distinct HttpOnly sessions';
  });

  const hdrA = () => ({
    Cookie: cookieA,
    Origin: originHeader,
    'Content-Type': 'application/json',
    'X-Requested-With': 'EDXSO-Workspace',
  });
  const hdrB = () => ({
    Cookie: cookieB,
    Origin: originHeader,
    'Content-Type': 'application/json',
    'X-Requested-With': 'EDXSO-Workspace',
  });

  await runCheck('Cross-origin mutation rejection (403)', async () => {
    const res = await fetch(`${baseUrl}/api/datasets/test/activate`, {
      method: 'POST',
      headers: {
        Cookie: cookieA,
        Origin: 'https://untrusted-origin.invalid',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const body = (await res.json()) as { code?: string };
    assert(res.status === 403 && body.code === 'CROSS_ORIGIN_REJECTED', `Got ${res.status}`);
    return 'HTTP 403 CROSS_ORIGIN_REJECTED';
  });

  if (expectMode === 'public_synthetic_demo') {
    await runCheck('Mode A server-side import rejection (403)', async () => {
      const resVal = await fetch(`${baseUrl}/api/datasets/import/validate`, {
        method: 'POST',
        headers: hdrA(),
        body: JSON.stringify({ format: 'json', datasetName: 'blocked', content: '{}' }),
      });
      const valBody = (await resVal.json()) as { code?: string };
      assert(
        resVal.status === 403 && valBody.code === 'USER_IMPORTS_DISABLED_IN_DEMO_MODE',
        `Validate expected 403, got ${resVal.status}`
      );
      const resCom = await fetch(`${baseUrl}/api/datasets/import/commit`, {
        method: 'POST',
        headers: hdrA(),
        body: JSON.stringify({ validationToken: 'fake', confirmReplacement: true }),
      });
      const comBody = (await resCom.json()) as { code?: string };
      assert(
        resCom.status === 403 && comBody.code === 'USER_IMPORTS_DISABLED_IN_DEMO_MODE',
        `Commit expected 403, got ${resCom.status}`
      );
      return 'Both /import/validate & /import/commit blocked with 403';
    });
  }

  await runCheck('Synthetic test dataset activation (21/101/54)', async () => {
    const res = await fetch(`${baseUrl}/api/datasets/test/activate`, {
      method: 'POST',
      headers: hdrA(),
      body: '{}',
    });
    const body = (await res.json()) as {
      dataset?: { postCount?: number; commentCount?: number; profileCount?: number; isSynthetic?: boolean };
    };
    assert(
      res.status === 200 &&
        body.dataset?.isSynthetic === true &&
        body.dataset?.postCount === 21 &&
        body.dataset?.commentCount === 101 &&
        body.dataset?.profileCount === 54,
      `Unexpected dataset counts: ${JSON.stringify(body.dataset)}`
    );
    return '21 posts / 101 comments / 54 profiles (synthetic)';
  });

  await runCheck('K12 B2B Sales 6-stage discovery + ONNX AI ranking', async () => {
    const res = await fetch(`${baseUrl}/api/discovery/run`, {
      method: 'POST',
      headers: hdrA(),
      body: JSON.stringify({
        providerPreference: 'labelled_test_dataset',
        searchPhrase: 'K12 B2B Sales',
        recencyWindow: '30d',
        targetPostCount: 5,
        runAiAnalysis: true,
      }),
    });
    const body = (await res.json()) as {
      run?: { runId?: string };
      session?: {
        activeAnalysis?: {
          modelId?: string;
          isFallbackModel?: boolean;
          totalExtractedProfiles?: number;
          rankedProfileCount?: number;
          insufficientEvidenceCount?: number;
          failedAnalysisCount?: number;
        };
      };
    };
    const ai = body.session?.activeAnalysis;
    assert(res.status === 200 && Boolean(body.run?.runId), `Run failed: ${res.status}`);
    assert(ai?.isFallbackModel === false, 'Fallback model unexpectedly active');
    assert(
      ai?.totalExtractedProfiles === 34 &&
        ai?.rankedProfileCount === 33 &&
        ai?.insufficientEvidenceCount === 1 &&
        ai?.failedAnalysisCount === 0,
      `Unexpected AI summary: ${JSON.stringify(ai)}`
    );
    runId = body.run!.runId!;
    return `runId=${runId}, 33 ranked + 1 unranked (${ai?.modelId})`;
  });

  await runCheck('Ranked results & individual evidence dossier', async () => {
    const res = await fetch(`${baseUrl}/api/discovery/runs/${runId}/rankings`, {
      headers: { Cookie: cookieA },
    });
    const body = (await res.json()) as {
      totalUnfiltered?: number;
      items?: Array<{ id?: string; profile?: { id?: string } }>;
    };
    topProfileId = body.items?.[0]?.id ?? body.items?.[0]?.profile?.id ?? '';
    assert(res.status === 200 && body.totalUnfiltered === 34 && Boolean(topProfileId), 'Missing rankings');

    const evRes = await fetch(
      `${baseUrl}/api/discovery/runs/${runId}/analysis/${encodeURIComponent(topProfileId)}`,
      { headers: { Cookie: cookieA } }
    );
    const evBody = (await evRes.json()) as {
      analysis?: { evidenceReferences?: unknown[]; dimensions?: unknown[] };
    };
    assert(
      evRes.status === 200 &&
        (evBody.analysis?.evidenceReferences?.length ?? 0) > 0 &&
        evBody.analysis?.dimensions?.length === 5,
      'Evidence dossier incomplete'
    );
    return `topProfile=${topProfileId}, refs=${evBody.analysis!.evidenceReferences!.length}`;
  });

  await runCheck('Network intelligence graph (5/34/39/41)', async () => {
    const res = await fetch(`${baseUrl}/api/discovery/runs/${runId}/network`, {
      headers: { Cookie: cookieA },
    });
    const body = (await res.json()) as {
      metrics?: {
        totalPostNodes?: number;
        totalProfileNodes?: number;
        totalRelationshipEdges?: number;
        totalCommentEvents?: number;
      };
    };
    assert(
      res.status === 200 &&
        body.metrics?.totalPostNodes === 5 &&
        body.metrics?.totalProfileNodes === 34 &&
        body.metrics?.totalRelationshipEdges === 39 &&
        body.metrics?.totalCommentEvents === 41,
      `Unexpected network metrics: ${JSON.stringify(body.metrics)}`
    );
    return '5 posts / 34 profiles / 39 edges / 41 comments';
  });

  await runCheck('Discovery analytics (34/47 = 72.3% coverage)', async () => {
    const res = await fetch(`${baseUrl}/api/discovery/runs/${runId}/analytics`, {
      headers: { Cookie: cookieA },
    });
    const text = await res.text();
    assert(res.status === 200 && text.includes('72.3'), 'Missing 72.3% coverage in analytics');
    return '72.3% supported coverage verified';
  });

  await runCheck('Shortlist add operation', async () => {
    const res = await fetch(`${baseUrl}/api/session/shortlist`, {
      method: 'PUT',
      headers: hdrA(),
      body: JSON.stringify({ profileId: topProfileId, action: 'add' }),
    });
    assert(res.status === 200, `Shortlist add failed: ${res.status}`);
    return 'Shortlisted top profile';
  });

  await runCheck('Complete CSV & JSON bundle downloads', async () => {
    const csvRes = await fetch(`${baseUrl}/api/discovery/runs/${runId}/exports/download`, {
      method: 'POST',
      headers: hdrA(),
      body: JSON.stringify({
        format: 'csv',
        scope: 'complete',
        recordType: 'professionals',
        includeBom: false,
        includeReviewNotes: false,
      }),
    });
    const csvText = await csvRes.text();
    assert(
      csvRes.status === 200 &&
        csvRes.headers.get('x-content-type-options') === 'nosniff' &&
        csvRes.headers.get('content-disposition')?.includes('attachment') === true &&
        csvText.length > 10_000,
      `CSV export check failed (${csvRes.status}, ${csvText.length} bytes)`
    );

    const jsonRes = await fetch(`${baseUrl}/api/discovery/runs/${runId}/exports/download`, {
      method: 'POST',
      headers: hdrA(),
      body: JSON.stringify({
        format: 'json',
        scope: 'complete',
        recordType: 'bundle',
        includeBom: false,
        includeReviewNotes: false,
      }),
    });
    const bundle = (await jsonRes.json()) as { schemaVersion?: string; professionals?: unknown[] };
    assert(
      jsonRes.status === 200 &&
        bundle.schemaVersion === '1.0.0' &&
        bundle.professionals?.length === 34,
      'JSON bundle check failed'
    );
    return `CSV ${csvText.length} B, JSON v1.0.0 (${bundle.professionals!.length} pros)`;
  });

  await runCheck('Evaluation results & artifact download + traversal guard', async () => {
    const res = await fetch(`${baseUrl}/api/evaluation/results`, { headers: { Cookie: cookieA } });
    const body = (await res.json()) as { report?: { evidenceIntegrity?: { resolvedReferences?: number } } };
    assert(res.status === 200 && body.report?.evidenceIntegrity?.resolvedReferences === 611, 'Evaluation report mismatch');

    const artRes = await fetch(`${baseUrl}/api/evaluation/reports/model-comparison.csv`, {
      headers: { Cookie: cookieA },
    });
    const artText = await artRes.text();
    assert(artRes.status === 200 && artText.includes('M3'), 'Artifact download failed');

    const travRes = await fetch(`${baseUrl}/api/evaluation/reports/..%2Fpackage.json`, {
      headers: { Cookie: cookieA },
    });
    assert(travRes.status === 404, `Traversal expected 404, got ${travRes.status}`);
    return '611/611 refs, artifact 200, traversal 404';
  });

  await runCheck('Cross-session isolation (Session B -> Session A = 404)', async () => {
    const urls = [
      `${baseUrl}/api/discovery/runs/${runId}`,
      `${baseUrl}/api/discovery/runs/${runId}/network`,
      `${baseUrl}/api/discovery/runs/${runId}/analytics`,
    ];
    for (const u of urls) {
      const r = await fetch(u, { headers: { Cookie: cookieB } });
      assert(r.status === 404, `Expected 404 for ${u}, got ${r.status}`);
    }
    const expB = await fetch(`${baseUrl}/api/discovery/runs/${runId}/exports/download`, {
      method: 'POST',
      headers: hdrB(),
      body: JSON.stringify({
        format: 'csv',
        scope: 'complete',
        recordType: 'professionals',
        includeBom: false,
        includeReviewNotes: false,
      }),
    });
    assert(expB.status === 404, `Cross-session export expected 404, got ${expB.status}`);
    return '4/4 cross-session probes returned 404';
  });

  await runCheck('Session reset (DELETE /api/session)', async () => {
    const res = await fetch(`${baseUrl}/api/session`, { method: 'DELETE', headers: hdrA() });
    assert(res.status === 200, `Reset failed: ${res.status}`);
    return 'Session cleared cleanly';
  });

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n=== EDXSO Deployment Smoke Test (${baseUrl}) ===`);
  for (const r of results) {
    console.log(`  [${r.passed ? 'PASS' : 'FAIL'}] ${r.name} (${r.durationMs} ms) — ${r.detail}`);
  }
  console.log(`SUMMARY: ${passedCount}/${results.length} PASSED`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
