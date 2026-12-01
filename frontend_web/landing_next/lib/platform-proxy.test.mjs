import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Exercise the proxy without a Next server; NextRequest is only a type here.
const source = readFileSync(new URL('./platform-proxy.ts', import.meta.url), 'utf8')
  .replace("import 'server-only';", '')
  .replace("'./api-root.mjs'", JSON.stringify(new URL('./api-root.mjs', import.meta.url).href));
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { platformProxy } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('pitch create preserves the UUID header and exact payload through the Next proxy', async () => {
  const key = '165416cf-c485-4aad-8914-d7580f831843';
  const payload = '{"headline":"Frozen pitch","availability_days":["2026-11-07"]}';
  const request = new Request('http://localhost/api/platform/explorer-posts/', { method: 'POST', body: payload,
    headers: { origin: 'http://localhost', host: 'localhost', 'content-type': 'application/json', 'Idempotency-Key': key } });
  request.nextUrl = new URL(request.url);
  const originalFetch = globalThis.fetch;
  const originalSite = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost';
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    assert.equal(options.headers.get('Idempotency-Key'), key);
    assert.equal(Buffer.from(options.body).toString(), payload);
    return Response.json({ id: 7 }, { status: 201 });
  };
  try {
    const response = await platformProxy(request, 'explorer-posts/', 'POST', 'http://backend.test/api/v1');
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { id: 7 });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSite;
  }
});

const refereeId = '826ec7d7-c83f-4d48-a048-ac820087e226';
const signedReferee = `${refereeId}:1vTest:synthetic_signature`;
function proxyRequest(path, { method = 'GET', headers = {}, body } = {}) {
  const request = new Request(`http://localhost/api/platform/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method, headers: { host: 'localhost', ...(method === 'GET' ? {} : { origin: 'http://localhost' }), ...headers }, body,
  });
  request.nextUrl = new URL(request.url);
  return request;
}
async function withUpstream(fetch, inspect) {
  const originalFetch = globalThis.fetch, originalSite = process.env.NEXT_PUBLIC_SITE_URL;
  globalThis.fetch = fetch; process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost';
  try { await inspect(); } finally {
    globalThis.fetch = originalFetch;
    if (originalSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSite;
  }
}

test('canonical signed referee paths reach Django without adding account or CSRF credentials', async () => {
  for (const [action, method, status] of [['submit-reference', 'GET', 200], ['submit-reference', 'POST', 201], ['referee-reject', 'POST', 200]]) {
    const path = `onboarding/${action}/${signedReferee}/`, payload = method === 'GET' ? undefined : '{"would_rehire":"yes"}';
    let calls = 0;
    await withUpstream(async (url, options) => {
      calls++;
      assert.equal(url, `http://backend.test/api/v1/${path}`);
      assert.equal(options.method, method);
      assert.equal(options.headers.has('cookie'), false);
      assert.equal(options.headers.has('authorization'), false);
      assert.equal(options.headers.has('x-csrftoken'), false);
      assert.equal(options.body === undefined ? undefined : Buffer.from(options.body).toString(), payload);
      assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'manual');
      return Response.json({ state: method === 'GET' ? 'OPEN' : 'SUBMITTED' }, { status });
    }, async () => {
      const response = await platformProxy(proxyRequest(path, { method, body: payload }), path, method, 'http://backend.test/api/v1');
      assert.equal(response.status, status);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('vary'), 'Cookie, Authorization');
      assert.equal(calls, 1);
    });
  }
});

test('referee token transport does not allow traversal, encoding, arbitrary colon routes or unbounded tokens', async () => {
  const paths = [
    `users/${signedReferee}/`, `marketplace/${signedReferee}/`, `onboarding/other/${signedReferee}/`,
    `onboarding/submit-reference/${signedReferee}/extra/`, 'onboarding/submit-reference/../',
    'onboarding/submit-reference/a:..:b/', 'onboarding/submit-reference/a%3Ab/',
    'onboarding/submit-reference/a%2Fb/', 'onboarding/submit-reference/a:b?admin=1/',
    'onboarding/submit-reference/a:b#fragment/', 'onboarding/submit-reference/a\\b/',
    `onboarding/submit-reference/${'a'.repeat(255)}:b/`,
  ];
  let calls = 0;
  await withUpstream(async () => { calls++; throw new Error('An invalid path reached the upstream.'); }, async () => {
    for (const path of paths) {
      const response = await platformProxy(proxyRequest(path), path, 'GET', 'http://backend.test/api/v1');
      assert.equal(response.status, 400, path);
      assert.deepEqual(await response.json(), { detail: 'Invalid API path.' });
    }
    assert.equal(calls, 0);
  });
});

test('a signed referee POST still requires the expected request origin', async () => {
  const path = `onboarding/submit-reference/${signedReferee}/`;
  let calls = 0;
  await withUpstream(async () => { calls++; throw new Error('An untrusted origin reached the upstream.'); }, async () => {
    const response = await platformProxy(proxyRequest(path, { method: 'POST', headers: { origin: 'https://unrelated.example.test' } }), path, 'POST', 'http://backend.test/api/v1');
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { detail: 'Request origin could not be verified.' });
    assert.equal(calls, 0);
  });
});

test('Django remains authoritative for invalid or expired signed referee capabilities', async () => {
  const path = `onboarding/submit-reference/${signedReferee}/`;
  for (const status of [400, 403, 410]) {
    const refusal = { detail: `Synthetic upstream refusal ${status}.` };
    await withUpstream(async () => Response.json(refusal, { status }), async () => {
      const response = await platformProxy(proxyRequest(path), path, 'GET', 'http://backend.test/api/v1');
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), refusal);
    });
  }
});

test('an account-bound referee UUID keeps the existing cookie and CSRF contract', async () => {
  const path = `onboarding/submit-reference/${refereeId}/`;
  let calls = 0;
  await withUpstream(async (_url, options) => {
    calls++;
    assert.equal(options.headers.get('cookie'), 'ct_refresh=synthetic-session');
    assert.equal(options.headers.get('x-csrftoken'), 'synthetic-csrf');
    return Response.json({ state: 'SUBMITTED' }, { status: 201 });
  }, async () => {
    const response = await platformProxy(proxyRequest(path, { method: 'POST', headers: {
      cookie: 'ct_refresh=synthetic-session', 'x-csrftoken': 'synthetic-csrf',
    }, body: '{}' }), path, 'POST', 'http://backend.test/api/v1');
    assert.equal(response.status, 201); assert.equal(calls, 1);
  });
});
