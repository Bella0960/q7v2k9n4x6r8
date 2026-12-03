/**
 * B01-05 管理中心「真实构建页面」入口验收（真实 Chromium）。
 *
 * 与 tests/admin-account-scope-recovery.test.mjs（行为级 VM）互补：
 * 这里加载 `dist/` 真实 Vite 构建产物（真实 admin-center.html + 打包后的
 * JS/CSS），按 worker.js 的真实注入契约写入账号 meta（mao-account-id /
 * mao-account-role / mao-account-scope 脚本），用真实 fetch 到本地服务器的
 * `/api/*` 场景还原六类失败与成功路径。不使用源码函数提取、不 mock DOM。
 *
 * 覆盖：未登录 401、普通账号、禁用账号、不完整身份载荷、身份变化、
 * 网络失败与真实点击重试恢复、目录统计缺失、375 视口渲染。
 *
 * 运行：npm run build && node tests/admin-center-realpage.browser.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const dist = join(root, 'dist');
const FOUNDER = 'MAO-SYNTHFOUNDER01';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
};

// 场景状态由每个用例设置；服务器只按当前场景回 /api/*。
const scenario = { me: null, meThrows: false, directory: null };

function founderAccount() {
  return { id: FOUNDER, username: 'synthetic-founder', role: 'super_admin', status: 'active' };
}

function okJson(payload) {
  return JSON.stringify({ ok: true, ...payload });
}

function directoryPayload(listKey, rows, summary) {
  return okJson({
    [listKey]: rows,
    page: { totalCount: rows.length, hasMore: false, nextCursor: null },
    summary
  });
}

function successfulScenario() {
  scenario.meThrows = false;
  scenario.me = [200, okJson({ account: founderAccount() })];
  scenario.directory = url => {
    const pathname = new URL(url, 'http://x').pathname;
    if (pathname === '/api/admin/accounts') {
      return directoryPayload('accounts', [
        { id: FOUNDER, username: 'synthetic-founder', status: 'active', created_at: 1_800_000_000_000 },
        { id: 'MAO-SYNTHPENDING01', username: 'synthetic-pending', status: 'pending_invite', created_at: 1_800_000_000_000 }
      ], { total: 2, pending: 1, active: 1, restricted: 0 });
    }
    if (pathname === '/api/admin/invites') {
      return directoryPayload('invites', [], { total: 3, pending: 2, used: 1, expired: 0, revoked: 0 });
    }
    if (pathname === '/api/admin/audit') {
      return directoryPayload('records', [
        { id: 'audit_synthetic_1', action: 'account_register', targetUsername: 'synthetic-pending', createdAt: 1_800_000_000_000 }
      ], { total: 1, accountActions: 1, inviteActions: 0 });
    }
    return null;
  };
}

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const pathname = url.pathname;

  if (pathname === '/api/accounts/me') {
    if (scenario.meThrows) {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{}');
      return;
    }
    const [status, body] = scenario.me || [200, okJson({ account: founderAccount() })];
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(body);
    return;
  }
  if (pathname.startsWith('/api/admin/')) {
    const payload = scenario.directory ? scenario.directory(request.url) : null;
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(payload || okJson({ accounts: [], invites: [], records: [], page: { totalCount: 0, hasMore: false, nextCursor: null }, summary: {} }));
    return;
  }
  if (pathname === '/pwa-pages.json') {
    response.writeHead(404);
    response.end('not part of this test');
    return;
  }
  if (pathname === '/account/index.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><html><body>synthetic-account-entry</body></html>');
    return;
  }

  // 静态资源：全部来自 dist 真实构建产物。
  let relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (relative === '' || relative === 'index.html') relative = 'index.html';
  let target = join(dist, relative);
  if (!target.startsWith(dist) || !existsSync(target) || statSync(target).isDirectory()) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found: ' + pathname);
    return;
  }
  if (pathname === '/admin/admin-center.html') {
    // 按 worker.js 的真实注入契约，把账号 meta 与 account-scope 写进 <head>。
    const source = readFileSync(target, 'utf8');
    const release = source.match(/<meta name="mao-build-release" content="([a-f0-9]{24})">/)?.[1];
    const scopeUrl = '/shared/js/mao-account-scope.js?v=4' + (release ? '&mao_rev=' + release : '');
    const tags = '<meta name="mao-account-id" content="' + FOUNDER + '">' +
      '<meta name="mao-account-role" content="super_admin">' +
      '<script src="' + scopeUrl + '" data-mao-account-scope></script>';
    const injected = source.replace(/<head\b[^>]*>/i, match => match + tags);
    response.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
    response.end(injected);
    return;
  }
  response.writeHead(200, { 'content-type': MIME[extname(target).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  response.end(readFileSync(target));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const PAGE = origin + '/admin/admin-center.html';

let browser = null;
let passed = 0;
try {
  assert.ok(existsSync(join(dist, 'admin', 'admin-center.html')), 'dist build output required; run npm run build first');
  browser = await chromium.launch();

  async function newPage(viewport) {
    const context = await browser.newContext({ viewport: viewport || { width: 1280, height: 900 } });
    const page = await context.newPage();
    return { context, page };
  }

  // 1) 成功路径：真实页面加载工作台、统计为真实数字、总览连接状态读取正常。
  {
    successfulScenario();
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForSelector('#overviewTotalCount', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('#overviewTotalCount')?.textContent === '2', null, { timeout: 15000 });
    assert.equal(await page.textContent('#overviewPendingCount'), '1');
    assert.equal(await page.textContent('#overviewInviteCount'), '2');
    assert.equal(await page.textContent('#overviewRestrictedCount'), '0');
    assert.equal(await page.textContent('#overviewPendingDescription'), '有 1 个账号正在等待授权');
    assert.equal(await page.getAttribute('#overviewAccountsStatus', 'data-state'), 'ok');
    assert.equal(await page.textContent('#overviewAccountsStatus'), '读取正常');
    assert.ok(await page.locator('#overviewPendingList button.overview-entry').count() >= 1,
      'pending queue shows a real clickable entry');
    assert.equal(await page.locator('#adminError').count(), 0, 'success must not show an error panel');
    results1: {
      // 手机视口 375：真实渲染无横向溢出。
      await page.setViewportSize({ width: 375, height: 720 });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, '375px viewport must not overflow horizontally, got ' + overflow + 'px');
    }
    passed += 1;
    console.log('PASS success founder workspace with real stats + 375 viewport');
    await context.close();
  }

  // 2) 未登录 401：真实跳转到账号入口，管理数据零读取。
  // （scope 心跳与 init 各有一条跳转路径，两条都落在账号入口页，查询参数允许其一。）
  {
    successfulScenario();
    scenario.me = [401, JSON.stringify({ ok: false, error: { code: 'LOGIN_REQUIRED', message: '请先登录' } })];
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForURL('**/account/index.html*', { timeout: 15000 });
    assert.equal(await page.textContent('body'), 'synthetic-account-entry');
    passed += 1;
    console.log('PASS anonymous 401 redirects to the real sign-in page');
    await context.close();
  }

  // 3) 普通账号：被权限门禁重定向，管理数据零读取。
  {
    successfulScenario();
    scenario.me = [200, okJson({ account: { id: 'MAO-SYNTHREGULAR01', username: 'regular', role: 'user', status: 'active' } })];
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForURL('**/account/index.html*', { timeout: 15000 });
    passed += 1;
    console.log('PASS plain account is blocked by the real permission gate');
    await context.close();
  }

  // 4) 禁用账号：跳转 disabled=1。
  {
    successfulScenario();
    scenario.me = [403, JSON.stringify({ ok: false, error: { code: 'ACCOUNT_DISABLED', message: '账号已被禁用' } })];
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForURL('**/account/index.html?disabled=1', { timeout: 15000 });
    passed += 1;
    console.log('PASS disabled account lands on the disabled notice');
    await context.close();
  }

  // 5) 不完整身份载荷：init 层给出可重试错误面板，scope 心跳层按「非 active」
  //    直接送到账号入口——两层口径不同但都 fail-closed。真实页面验收接受两种
  //    最终态，唯一不允许的是带不完整身份继续加载管理数据或伪造成功。
  {
    successfulScenario();
    scenario.me = [200, JSON.stringify({ ok: true, account: { id: FOUNDER, role: 'super_admin' } })];
    const { context, page } = await newPage();
    await page.goto(PAGE);
    const outcome = await Promise.race([
      page.waitForSelector('#adminError', { timeout: 15000 }).then(() => 'error-panel'),
      page.waitForURL('**/account/index.html*', { timeout: 15000 }).then(() => 'entry-redirect')
    ]).catch(() => 'none');
    if (outcome === 'error-panel') {
      assert.match(await page.textContent('#adminError'), /未返回可验证的登录状态/);
      assert.ok(await page.locator('#adminError button.error-retry').count() === 1, 'retry button offered');
    } else if (outcome === 'entry-redirect') {
      assert.match(page.url(), /\/account\/index\.html/, 'the stricter scope layer wins and re-enters from the sign-in');
    } else {
      throw new Error('incomplete identity payload produced neither an error panel nor a fail-closed redirect');
    }
    const stats = await page.evaluate(() =>
      document.querySelector('#overviewTotalCount')?.textContent || null).catch(() => null);
    assert.notEqual(stats, '2', 'management data must never load from an incomplete identity');
    passed += 1;
    console.log('PASS incomplete identity payload fails closed (panel=' + (outcome === 'error-panel') + ')');
    await context.close();
  }

  // 6) 身份变化：另一账号登录后打开同一页面 → scope 心跳按 switched 送回入口，
  //    init 层给出上下文不一致错误面板；两层都 fail-closed。管理数据绝不能加载。
  {
    successfulScenario();
    scenario.me = [200, okJson({ account: { id: 'MAO-SYNTHOTHER01', username: 'other', role: 'super_admin', status: 'active' } })];
    const { context, page } = await newPage();
    await page.goto(PAGE);
    const outcome = await Promise.race([
      page.waitForSelector('#adminError', { timeout: 15000 }).then(() => 'error-panel'),
      page.waitForURL('**/account/index.html*', { timeout: 15000 }).then(() => 'entry-redirect')
    ]).catch(() => 'none');
    if (outcome === 'error-panel') {
      assert.match(await page.textContent('#adminError'), /账号上下文与当前登录账号不一致/);
    } else if (outcome === 'entry-redirect') {
      assert.match(page.url(), /\/account\/index\.html/, 'the scope layer re-enters from the sign-in');
    } else {
      throw new Error('identity change produced neither an error panel nor a fail-closed redirect');
    }
    const stats = await page.evaluate(() =>
      document.querySelector('#overviewTotalCount')?.textContent || null).catch(() => null);
    assert.notEqual(stats, '2', 'management data must never load under a changed identity');
    passed += 1;
    console.log('PASS identity change fails closed without loading data');
    await context.close();
  }

  // 7) 网络失败：错误面板 + 重试可用，不误当登出；恢复后真实恢复。
  {
    successfulScenario();
    scenario.meThrows = true;
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForSelector('#adminError', { timeout: 15000 });
    assert.match(await page.textContent('#adminError'), /管理员身份尚未重新验证|重新检查/);
    assert.equal(page.url(), PAGE, 'a transport failure is not a confirmed logout');
    scenario.meThrows = false;
    await page.click('#adminError button.error-retry');
    await page.waitForFunction(() => document.querySelector('#overviewTotalCount')?.textContent === '2', null, { timeout: 15000 });
    passed += 1;
    console.log('PASS network failure keeps retrying and recovers without a login loop');
    await context.close();
  }

  // 8) 统计缺失：HTTP 200 但 summary 不完整 → 总览显示占位符，永不渲染假零，
  //    连接状态也不得伪装成「读取正常」。
  {
    successfulScenario();
    scenario.directory = url => {
      const pathname = new URL(url, 'http://x').pathname;
      if (pathname === '/api/admin/accounts') {
        return okJson({ accounts: [], page: { totalCount: 0, hasMore: false, nextCursor: null }, summary: {} });
      }
      return null;
    };
    const { context, page } = await newPage();
    await page.goto(PAGE);
    await page.waitForFunction(() =>
      document.querySelector('#overviewTotalCount')?.textContent === '—', null, { timeout: 15000 });
    assert.equal(await page.textContent('#overviewInviteCount'), '—', 'placeholder, never fake zeros');
    const accountsState = await page.getAttribute('#overviewAccountsStatus', 'data-state');
    const accountsText = await page.textContent('#overviewAccountsStatus');
    assert.notEqual(accountsState, 'ok', 'an unverified summary must not claim a healthy read');
    assert.notEqual(accountsText, '读取正常');
    assert.ok(['idle', 'error'].includes(accountsState), 'status stays idle(待校验) or error, got ' + accountsState);
    assert.equal(await page.locator('#overviewPendingList button.overview-entry').count(), 0,
      'no fake pending entries from an unverified payload');
    passed += 1;
    console.log('PASS missing directory stats render placeholders without fake health');
    await context.close();
  }

  console.log('ADMIN_REALPAGE_PASS ' + passed + '/8');
} catch (error) {
  console.error('ADMIN_REALPAGE_FAIL', String(error?.stack || error).slice(0, 1600));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
}
