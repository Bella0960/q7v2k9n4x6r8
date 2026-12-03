/**
 * B01-06 视觉巡查辅助：加载真实构建的管理中心总览，抓取多视口截图。
 * 只读不改产品；截图输出到 .screenshots/admin-b0106/ 供人工/AI 审阅。
 * 运行：node tests/admin-visual-audit.browser.mjs
 */
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const dist = join(root, 'dist');
const FOUNDER = 'MAO-SYNTHFOUNDER01';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff'
};

function okJson(payload) { return JSON.stringify({ ok: true, ...payload }); }
function directoryPayload(listKey, rows, summary) {
  return okJson({ [listKey]: rows, page: { totalCount: rows.length, hasMore: false, nextCursor: null }, summary });
}

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const pathname = url.pathname;
  if (pathname === '/api/accounts/me') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(okJson({ account: { id: FOUNDER, username: 'synthetic-founder', role: 'super_admin', status: 'active' } }));
    return;
  }
  if (pathname.startsWith('/api/admin/')) {
    let payload = null;
    const p = pathname;
    if (p === '/api/admin/accounts') payload = directoryPayload('accounts', [
      { id: FOUNDER, username: 'synthetic-founder', status: 'active', created_at: Date.now() - 86_400_000 * 3 },
      { id: 'MAO-SYNTHPENDING01', username: 'synthetic-pending', status: 'pending_invite', created_at: Date.now() - 3_600_000 * 5 },
      { id: 'MAO-SYNTHLIMITED1', username: 'limited-user', status: 'disabled', created_at: Date.now() - 86_400_000 * 9 }
    ], { total: 3, pending: 1, active: 1, restricted: 1 });
    else if (p === '/api/admin/invites') payload = directoryPayload('invites', [], { total: 3, pending: 2, used: 1, expired: 0, revoked: 0 });
    else if (p === '/api/admin/audit') payload = directoryPayload('records', [
      { id: 'audit_a', action: 'account_register', targetUsername: 'synthetic-pending', createdAt: Date.now() - 7_200_000 },
      { id: 'audit_b', action: 'account_action', targetUsername: 'limited-user', createdAt: Date.now() - 86_400_000 }
    ], { total: 2, accountActions: 2, inviteActions: 0 });
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(payload || okJson({ accounts: [], invites: [], records: [], page: { totalCount: 0, hasMore: false, nextCursor: null }, summary: {} }));
    return;
  }
  if (pathname === '/pwa-pages.json') { response.writeHead(404); response.end('x'); return; }
  if (pathname === '/account/index.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><html><body>entry</body></html>');
    return;
  }
  let relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (relative === '') relative = 'index.html';
  const target = join(dist, relative);
  if (!target.startsWith(dist) || !existsSync(target) || statSync(target).isDirectory()) {
    response.writeHead(404); response.end('not found'); return;
  }
  if (pathname === '/admin/admin-center.html') {
    const source = readFileSync(target, 'utf8');
    const release = source.match(/<meta name="mao-build-release" content="([a-f0-9]{24})">/)?.[1];
    const scopeUrl = '/shared/js/mao-account-scope.js?v=4' + (release ? '&mao_rev=' + release : '');
    const tags = '<meta name="mao-account-id" content="' + FOUNDER + '">' +
      '<meta name="mao-account-role" content="super_admin">' +
      '<script src="' + scopeUrl + '" data-mao-account-scope></script>';
    response.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
    response.end(source.replace(/<head\b[^>]*>/i, m => m + tags));
    return;
  }
  response.writeHead(200, { 'content-type': MIME[extname(target).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  response.end(readFileSync(target));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

const outDir = join(root, '.screenshots', 'admin-b0106');
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const viewports = [
  ['mobile-375', { width: 375, height: 740 }],
  ['mobile-390', { width: 390, height: 780 }],
  ['mobile-430', { width: 430, height: 860 }],
  ['tablet-768', { width: 768, height: 1000 }],
  ['desktop-1440', { width: 1440, height: 940 }]
];
try {
  for (const [name, viewport] of viewports) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto(origin + '/admin/admin-center.html');
    await page.waitForFunction(() => document.querySelector('#overviewTotalCount')?.textContent !== '—', null, { timeout: 15000 });
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: join(outDir, name + '-overview.png'), fullPage: true });
    console.log(name + ' overflow=' + overflow + 'px saved');
    await context.close();
  }
  console.log('VISUAL_AUDIT_SAVED ' + outDir);
} finally {
  await browser.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
}
