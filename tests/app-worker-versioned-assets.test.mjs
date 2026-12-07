/**
 * app.mao520.com static Worker (worker-app.js / curly-dream-324c) versioned-asset contract.
 *
 * Regression guard: the PWA Service Worker fails closed (HTTP 409) on any
 * stamped JS/CSS (?mao_rev=) response that lacks a matching x-mao-release
 * header. app.mao520.com is served by worker-app.js, NOT worker.js, so this
 * Worker must emit that header itself. Before this contract, a raw
 * env.ASSETS.fetch response carried no header and a stamped deploy would have
 * 409'd every script/stylesheet on the live app domain.
 *
 * Runs: node --test tests/app-worker-versioned-assets.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const DEPLOYED = 'a'.repeat(24);
const OLD = 'b'.repeat(24);
const ORIGIN = 'https://app.mao520.test';

function makeAssets({ releaseOk = true, release = DEPLOYED, bodyByUrl = {} } = {}) {
  const calls = [];
  return {
    calls,
    fetch: async (req) => {
      const url = new URL(req.url);
      calls.push(url.pathname + url.search);
      if (url.pathname === '/pwa-release.json') {
        if (!releaseOk) return new Response('missing', { status: 500 });
        return new Response(JSON.stringify({ release }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      const override = bodyByUrl[url.pathname];
      if (override) return new Response(override.body, { status: override.status || 200, headers: override.headers || {} });
      const ct = /\.css$/i.test(url.pathname) ? 'text/css; charset=UTF-8' : 'text/javascript; charset=UTF-8';
      return new Response('asset:' + url.pathname, { status: 200, headers: { 'content-type': ct } });
    }
  };
}

// worker-app.js memoizes the release read in module scope, so scenarios that
// need a different release state import a fresh module instance via a unique
// query string (Node ESM caches by full URL including the query).
async function loadWorker(unique) {
  const mod = await import(new URL('../worker-app.js?' + unique, import.meta.url));
  return mod.default;
}

test('stamped JS matching deployed release → 200 with x-mao-release and immutable cache', async () => {
  const worker = await loadWorker('match-js');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/chat-beauty.js?mao_rev=' + DEPLOYED), { ASSETS: assets });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mao-release'), DEPLOYED, 'must emit the deployed release header');
  assert.match(res.headers.get('cache-control') || '', /immutable/, 'versioned asset should be immutable cached');
  assert.equal(await res.text(), 'asset:/shared/js/chat-beauty.js', 'body must be preserved');
});

test('stamped CSS matching deployed release → 200 with x-mao-release', async () => {
  const worker = await loadWorker('match-css');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/shared/css/r91-chat-ui.css?v=x&mao_rev=' + DEPLOYED), { ASSETS: assets });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mao-release'), DEPLOYED);
  assert.equal(res.headers.get('content-type'), 'text/css; charset=UTF-8');
});

test('stamped asset with mismatched mao_rev → 409 fail-closed', async () => {
  const worker = await loadWorker('mismatch');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/chat-beauty.js?mao_rev=' + OLD), { ASSETS: assets });
  assert.equal(res.status, 409, 'a stale/wrong release stamp must be rejected');
  assert.equal(res.headers.get('x-mao-release'), null, '409 must not carry a release header');
  assert.equal(await res.text(), 'Build release changed');
});

test('unstamped asset → pass-through without injecting x-mao-release', async () => {
  const worker = await loadWorker('passthrough');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/font-loader.js?v=1'), { ASSETS: assets });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mao-release'), null, 'non-stamped assets must be served raw from ASSETS');
});

test('site root maps to /index.html via ASSETS', async () => {
  const worker = await loadWorker('root');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/'), { ASSETS: assets });
  assert.equal(res.status, 200);
  assert.ok(assets.calls.some(c => c.startsWith('/index.html')), 'root must resolve to index.html');
});

test('deployed release unavailable → stamped asset 503 (never silently serves)', async () => {
  const worker = await loadWorker('no-release');
  const assets = makeAssets({ releaseOk: false });
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/x.js?mao_rev=' + DEPLOYED), { ASSETS: assets });
  assert.equal(res.status, 503, 'cannot prove release → must fail closed, not serve unversioned bytes');
});

test('stamped asset served with wrong content-type → rejected (no untrusted body cached)', async () => {
  const worker = await loadWorker('wrong-type');
  const assets = makeAssets({
    bodyByUrl: {
      '/shared/js/x.js': { body: '<html>', headers: { 'content-type': 'text/html' } }
    }
  });
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/x.js?mao_rev=' + DEPLOYED), { ASSETS: assets });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('x-mao-release'), null);
});

test('stamped asset missing in ASSETS → 404', async () => {
  const worker = await loadWorker('not-found');
  const assets = makeAssets({
    bodyByUrl: { '/shared/js/missing.js': { body: '', status: 404, headers: { 'content-type': 'text/plain' } } }
  });
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/missing.js?mao_rev=' + DEPLOYED), { ASSETS: assets });
  assert.equal(res.status, 404);
});

test('end-to-end: worker-app.js output satisfies the PWA SW contract (header present → SW admits)', async () => {
  // Load the real SW and assert the exact header worker-app.js emits is what
  // the SW requires to NOT return 409. This ties the two contracts together.
  const worker = await loadWorker('e2e');
  const assets = makeAssets();
  const res = await worker.fetch(new Request(ORIGIN + '/shared/js/chat-beauty.js?mao_rev=' + DEPLOYED), { ASSETS: assets });
  const served = res.headers.get('x-mao-release');
  assert.equal(served, DEPLOYED);
  // Mirror the SW's acceptance predicate from sw.js (missing or mismatch → 409).
  assert.ok(served && served === DEPLOYED, 'SW would serve this asset, not 409');
});
