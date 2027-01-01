/**
 * ACCOUNT-REVOKE-STRICT-1230 remediation: open-page gate.
 * An already-open page must pause protected content, interaction and
 * reads/writes when authorization becomes unconfirmed (offline, 5xx,
 * stale return, BFCache), and only the latest probe generation confirming
 * the same account+role active may unlock it. Disabled/switch keep their
 * dedicated entry pages and both accounts' local data stays intact.
 *
 * Synthetic accounts only. Runs the same scenarios on Chromium and
 * WebKit; results are reported per kernel. Simulation is not a
 * real-device verification.
 *
 * Run: node tests/account-scope-gate.browser.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

const SHARED = readFileSync(new URL('../shared/js/mao-account-scope.js', import.meta.url), 'utf8');
const LEGACY = readFileSync(new URL('../account/account-scope.js', import.meta.url), 'utf8');
const ACCOUNT_A = 'MAO-SYNTHSCOPEA001';
const ACCOUNT_B = 'MAO-SYNTHSCOPEB001';

function appHtml(accountId, { legacyFirst = false } = {}) {
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="mao-account-id" content="' + accountId + '">' +
    '<meta name="mao-account-role" content="user">' +
    (legacyFirst ? '<script src="/account/account-scope.js"></script>' : '') +
    '<script src="/shared/js/mao-account-scope.js"></script>' +
    '</head><body><div id="app">protected-content</div>' +
    '<button id="underlying" type="button">underlying</button>' +
    '<script>window.__clicks=0;document.getElementById("underlying")' +
    '.addEventListener("click",()=>{window.__clicks+=1;});</script>' +
    '</body></html>';
}

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/app.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(appHtml(url.searchParams.get('account') || ACCOUNT_A, {
      legacyFirst: url.searchParams.get('legacy') === '1'
    }));
    return;
  }
  if (url.pathname === '/shared/js/mao-account-scope.js') {
    response.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    response.end(SHARED);
    return;
  }
  if (url.pathname === '/account/account-scope.js') {
    response.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    response.end(LEGACY);
    return;
  }
  if (url.pathname === '/account/index.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><html><body>synthetic-account-entry</body></html>');
    return;
  }
  response.writeHead(404);
  response.end('not found');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

function okBody(accountId = ACCOUNT_A) {
  return JSON.stringify({ ok: true, account: { id: accountId, role: 'user', status: 'active' } });
}
async function fulfillOk(route, accountId = ACCOUNT_A) {
  await route.fulfill({ status: 200, contentType: 'application/json', body: okBody(accountId) });
}
async function fulfillFail(route, status, code) {
  await route.fulfill({
    status, contentType: 'application/json',
    body: JSON.stringify({ ok: false, error: { code, message: code } })
  });
}

async function newContext(browser) {
  const context = await browser.newContext();
  const state = {
    handler: route => fulfillOk(route),
    meCount: 0,
    writeCount: 0,
    writeHandler: route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
  };
  await context.route('**/api/accounts/me', route => {
    state.meCount += 1;
    return state.handler(route);
  });
  await context.route('**/api/synthetic-write', route => {
    state.writeCount += 1;
    return state.writeHandler(route);
  });
  return { context, state };
}

const scopeState = page => page.evaluate(() => ({
  ready: Boolean(window.__MAO_ACCOUNT_SCOPE__?.ready),
  state: window.__MAO_ACCOUNT_SCOPE__?.state || null,
  overlay: Boolean(document.getElementById('mao-account-gate')),
  retry: Boolean(document.getElementById('mao-account-gate-retry')),
  serialized: JSON.stringify(window.__MAO_ACCOUNT_SCOPE__ || null),
  directState: window.__MAO_ACCOUNT_SCOPE__?.state || null,
  directVerifiedAt: typeof window.__MAO_ACCOUNT_SCOPE__?.lastVerifiedAt
}));

async function waitState(page, wanted, timeout = 5000) {
  await page.waitForFunction(
    expected => window.__MAO_ACCOUNT_SCOPE__?.state === expected,
    wanted, { timeout }
  );
}

async function runKernel(name, launcher) {
  const results = [];
  const browser = await launcher.launch();
  try {
    // 1) Offline pause: content/interaction/reads/writes all stop, retry recovers.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.evaluate(() => localStorage.setItem('chat', 'A-data'));
      await page.waitForTimeout(1100);
      state.handler = route => route.abort('internetdisconnected');
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await waitState(page, 'paused');
      const paused = await scopeState(page);
      assert.equal(paused.ready, false);
      assert.equal(paused.overlay, true, 'retryable pause overlay must show');
      assert.equal(paused.retry, true);
      // Persisted identity token must stay stable: dynamic gate fields are
      // directly readable but never serialized into the stored token.
      assert.equal(paused.directState, 'paused');
      assert.equal(paused.directVerifiedAt, 'number');
      assert.deepEqual(Object.keys(JSON.parse(paused.serialized)), ['accountId','role','notifierEvents','ready']);
      const blocked = await page.evaluate(async () => {
        const out = { read: localStorage.getItem('chat'), writeError: '', fetchError: '' };
        try { localStorage.setItem('chat', 'overwritten'); } catch (e) { out.writeError = e.message; }
        try {
          await fetch('/api/synthetic-write', { method: 'POST', body: '{}' });
        } catch (e) { out.fetchError = e.code || e.message; }
        document.getElementById('underlying').click();
        out.clicks = window.__clicks;
        return out;
      });
      assert.equal(blocked.read, null, 'paused page must not read protected data');
      assert.match(blocked.writeError, /会话已失效|存储访问被拒绝/);
      assert.equal(blocked.fetchError, 'ACCOUNT_SCOPE_PAUSED');
      assert.equal(state.writeCount, 0, 'paused write must never reach the network');
      assert.equal(blocked.clicks, 0, 'underlying interaction must be blocked');
      // Recovery: online + retry unlocks, data intact.
      state.handler = route => fulfillOk(route);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await waitState(page, 'ready');
      assert.equal(await page.evaluate(() => localStorage.getItem('chat')), 'A-data');
      assert.equal((await scopeState(page)).overlay, false);
      results.push('offline pause blocks content/interaction/reads/writes, retry recovers');
      await context.close();
    }

    // 2) 5xx probe pauses (no redirect, no data loss); retry button recovers.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.evaluate(() => localStorage.setItem('keep', 'still-here'));
      await page.waitForTimeout(1100);
      state.handler = route => fulfillFail(route, 503, 'IDENTITY_AUTHORITY_UNAVAILABLE');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await waitState(page, 'paused');
      assert.equal(page.url(), origin + '/app.html?account=' + ACCOUNT_A);
      state.handler = route => fulfillOk(route);
      await page.click('#mao-account-gate-retry');
      await waitState(page, 'ready');
      assert.equal(await page.evaluate(() => localStorage.getItem('keep')), 'still-here');
      results.push('5xx probe pauses with retry, no redirect, data kept');
      await context.close();
    }

    // A transient online failure recovers by itself, without allowing
    // protected access or requiring the user to touch the page.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.evaluate(() => localStorage.setItem('keep', 'untouched'));
      await page.waitForTimeout(1100);
      const countBefore = state.meCount;
      state.handler = route => fulfillFail(route, 503, 'IDENTITY_AUTHORITY_UNAVAILABLE');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await waitState(page, 'paused');
      assert.equal(await page.evaluate(() => localStorage.getItem('keep')), null);
      assert.equal(await page.evaluate(async () => {try{await fetch('/api/synthetic-write',{method:'POST',body:'{}'});return 'allowed';}catch(e){return e.code;}}), 'ACCOUNT_SCOPE_PAUSED');
      state.handler = route => fulfillOk(route);
      await waitState(page, 'ready', 8000);
      assert.equal(state.meCount, countBefore + 2, 'one automatic retry after the failed foreground check');
      assert.equal(state.writeCount, 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('keep')), 'untouched');
      assert.equal((await scopeState(page)).overlay, false);
      results.push('transient online failure auto-recovers without a click or relaxed gate');
      await context.close();
    }
    // Persistent failure cannot cause a tight retry loop; a disabled
    // response on a retry keeps the strict existing redirect.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.waitForTimeout(1100);
      const countBefore = state.meCount;
      state.handler = route => fulfillFail(route, 503, 'IDENTITY_AUTHORITY_UNAVAILABLE');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await waitState(page, 'paused');
      await page.waitForTimeout(5400);
      assert.equal(state.meCount, countBefore + 3, 'initial failure plus only two recovery probes');
      assert.equal((await scopeState(page)).ready, false);
      await context.close();
    }
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.waitForTimeout(1100);
      state.handler = route => fulfillFail(route, 503, 'IDENTITY_AUTHORITY_UNAVAILABLE');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await waitState(page, 'paused');
      state.handler = route => fulfillFail(route, 403, 'ACCOUNT_DISABLED');
      await page.waitForURL('**/account/index.html?disabled=1');
      results.push('bounded recovery cannot bypass disabled-account redirect');
      await context.close();
    }

    // 3) BFCache return (persisted pageshow) pauses first, then unlocks.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.waitForTimeout(1100);
      let release;
      state.handler = route => new Promise(resolve => {
        release = () => resolve(fulfillOk(route));
      });
      await page.evaluate(() => {
        const event = new Event('pageshow');
        Object.defineProperty(event, 'persisted', { value: true });
        window.dispatchEvent(event);
      });
      await waitState(page, 'paused');
      release();
      await waitState(page, 'ready');
      results.push('BFCache return pauses until fresh probe confirms active');
      await context.close();
    }

    // 4) Concurrent burst merges into one probe.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.waitForTimeout(1100);
      state.meCount = 0;
      let release;
      state.handler = route => new Promise(resolve => {
        release = () => resolve(fulfillOk(route));
      });
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
      });
      await page.waitForTimeout(300);
      assert.equal(state.meCount, 1, 'burst must merge into a single probe');
      release();
      await waitState(page, 'ready');
      results.push('concurrent probe burst merges to one request');
      await context.close();
    }

    // 5) Disabled and switched keep dedicated entry pages; data intact.
    for (const [label, handler, suffix] of [
      ['disabled', route => fulfillFail(route, 403, 'ACCOUNT_DISABLED'), '?disabled=1'],
      ['switched', route => fulfillOk(route, ACCOUNT_B), '?switched=1']
    ]) {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.evaluate(() => localStorage.setItem('chat', 'A-data'));
      await page.waitForTimeout(1100);
      state.handler = handler;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForURL('**/account/index.html' + suffix, { timeout: 5000 });
      state.handler = route => fulfillOk(route);
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      assert.equal(await page.evaluate(() => localStorage.getItem('chat')), 'A-data',
        label + ' must not erase local data');
      results.push(label + ' routes to dedicated entry, local data intact');
      await context.close();
    }

    // 6) In-flight write racing a pause: server verdict decides, local
    //    data is not overwritten by the stale response.
    {
      const { context, state } = await newContext(browser);
      const page = await context.newPage();
      await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
      await waitState(page, 'ready');
      await page.evaluate(() => localStorage.setItem('chat', 'before'));
      let releaseWrite;
      state.writeHandler = route => new Promise(resolve => {
        releaseWrite = () => resolve(fulfillFail(route, 401, 'LOGIN_REQUIRED'));
      });
      await page.evaluate(() => {
        window.__writeResult = fetch('/api/synthetic-write', { method: 'POST', body: '{}' })
          .then(async response => {
            if (response.ok) localStorage.setItem('chat', 'stale-overwrite');
            return response.status;
          })
          .catch(error => 'error:' + (error.code || error.message));
      });
      await page.waitForTimeout(200);
      assert.equal(state.writeCount, 1);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await waitState(page, 'paused');
      releaseWrite();
      assert.equal(await page.evaluate(() => window.__writeResult), 401);
      state.handler = route => fulfillOk(route);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await waitState(page, 'ready');
      assert.equal(await page.evaluate(() => localStorage.getItem('chat')), 'before');
      results.push('in-flight write rejected by server does not overwrite local data');
      await context.close();
    }

    // 7) Legacy script first (actual injection order / old cache upgrade):
    //    the outer gate still pauses and recovers; dual tabs never cross.
    {
      const { context, state } = await newContext(browser);
      state.handler = route => {
        const header = String(route.request().headers()['x-mao-account-context'] || '');
        return fulfillOk(route, header === ACCOUNT_B ? ACCOUNT_B : ACCOUNT_A);
      };
      const pageA = await context.newPage();
      const pageB = await context.newPage();
      await pageA.goto(origin + '/app.html?account=' + ACCOUNT_A + '&legacy=1');
      await pageB.goto(origin + '/app.html?account=' + ACCOUNT_B + '&legacy=1');
      await waitState(pageA, 'ready');
      await waitState(pageB, 'ready');
      await pageA.evaluate(() => localStorage.setItem('chat', 'A'));
      await pageB.evaluate(() => localStorage.setItem('chat', 'B'));
      await pageA.evaluate(() => window.dispatchEvent(new Event('offline')));
      await waitState(pageA, 'paused');
      assert.equal((await scopeState(pageB)).state, 'ready', 'pausing A must not pause B');
      assert.equal(await pageB.evaluate(() => localStorage.getItem('chat')), 'B');
      await pageA.evaluate(() => window.dispatchEvent(new Event('online')));
      await waitState(pageA, 'ready');
      assert.equal(await pageA.evaluate(() => localStorage.getItem('chat')), 'A');
      results.push('legacy-first injection gate works, dual accounts never cross');
      await context.close();
    }
  } finally {
    await browser.close().catch(() => {});
  }
  console.log('ACCOUNT_SCOPE_GATE_' + name.toUpperCase() + '_PASS ' + results.length + '/' + results.length);
  for (const line of results) console.log('PASS[' + name + '] ' + line);
  return results.length;
}

try {
  await runKernel('chromium', chromium);
  await runKernel('webkit', webkit);
} catch (error) {
  console.error('ACCOUNT_SCOPE_GATE_FAIL', String(error?.stack || error).slice(0, 2000));
  process.exitCode = 1;
} finally {
  await new Promise(resolve => server.close(resolve));
}
