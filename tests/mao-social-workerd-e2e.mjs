import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { accounts } from './mao-social-workerd-fixture.mjs';

const { Miniflare } = await import(process.env.MAO_SOCIAL_MINIFLARE || 'miniflare');
const root = fileURLToPath(new URL('..', import.meta.url));
const assetTypes = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript' };
const mf = new Miniflare({
  modules: true,
  modulesRules: [{ type: "ESModule", include: ["**/*.js", "**/*.mjs"] }],
  modulesRoot: root,
  scriptPath: path.join(root, 'tests/mao-social-workerd-fixture.mjs'),
  compatibilityDate: '2026-01-01',
  compatibilityFlags: ['nodejs_compat'],
  durableObjects: { SOCIAL: { className: 'SocialFixture', useSQLite: true } },
  bindings: { MAO_SOCIAL_ENABLED: 'true', MAO_SOCIAL_E2EE_ENABLED: 'true' },
  serviceBindings: {
    async ASSETS(request) {
      const pathname = new URL(request.url).pathname;
      if (!/^\/(chat\/contacts|shared\/js\/phone)\/[\w.-]+$/.test(pathname)) return new Response(null, { status: 404 });
      const file = await readFile(path.join(root, pathname)).catch(() => null);
      return file ? new Response(file, { headers: { 'content-type': assetTypes[path.extname(pathname)] } })
        : new Response(null, { status: 404 });
    }
  }
});

let browser;
try {
  const base = await mf.ready;
  const [alice, bob, founder] = accounts;
  const call = (actor, endpoint, method = 'GET', body, context = actor.id) =>
    fetch(new URL(endpoint, base), {
      method,
      headers: { origin: base.origin, authorization: 'Bearer ' + actor.token, 'x-mao-account-context': context, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  const data = async response => {
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const requestPath = '/api/social/friend-requests';
  const adminPath = '/api/admin/social/friend-approvals';
  const apply = async requestId => {
    const { code } = await data(await call(bob, '/api/social/friend-codes', 'POST'));
    return data(await call(alice, requestPath, 'POST', { code, requestId }));
  };
  assert.equal((await call(alice, '/api/social/friends', 'GET', null, bob.id)).status, 409);
  for (const [id, action, actor] of [['request_declined', 'decline', bob], ['request_revoked', 'cancel', alice]]) {
    await apply(id);
    await data(await call(actor, requestPath + '/' + id + '/' + action, 'POST'));
  }
  const id = 'request_approval';
  await apply(id);
  assert.equal((await call(founder, adminPath + '/' + id + '/approve', 'POST')).status, 409);
  await data(await call(bob, requestPath + '/' + id + '/accept', 'POST'));
  assert.equal((await call(bob, adminPath + '/' + id + '/approve', 'POST')).status, 403);
  await data(await call(founder, adminPath + '/' + id + '/approve', 'POST'));

  browser = await chromium.launch({
    executablePath: process.env.MAO_SOCIAL_CHROMIUM || undefined,
    args: ['--no-sandbox']
  });
  async function open(account) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addCookies([{ name: 'MAO_SESSION', value: account.token, url: base.origin }]);
    return { context, page: await context.newPage() };
  }
  const a = await open(alice);
  const b = await open(bob);
  const friends = new URL('/chat/contacts/real-friends.html', base).href;
  await a.page.goto(friends);
  await a.page.locator('#rotate').click();
  await a.page.locator('#qrWrap svg').waitFor();
  const qrCode = await a.page.locator('#codeLabel').textContent();
  const initialPermission = await a.page.evaluate(() => Notification.permission);
  const labels = { default: '浏览器尚未授权通知', denied: '浏览器已屏蔽通知', granted: '浏览器已允许通知' };
  await a.page.getByText(labels[initialPermission], { exact: true }).waitFor({ timeout: 5000 });
  // Exercise every UI label independently of the headless OS notification policy.
  for (const permission of Object.keys(labels)) {
    const statusContext = await browser.newContext();
    try {
      await statusContext.addCookies([{ name: 'MAO_SESSION', value: alice.token, url: base.origin }]);
      await statusContext.addInitScript(value => {
        Object.defineProperty(Notification, 'permission', { get: () => value });
      }, permission);
      const statusPage = await statusContext.newPage();
      await statusPage.goto(friends);
      await statusPage.getByText(labels[permission], { exact: true }).waitFor({ timeout: 5000 });
    } finally {
      await statusContext.close();
    }
  }
  await a.page.getByRole('link', { name: '扫描好友二维码' }).click();
  await a.page.waitForURL('**/scan-friend.html');
  await a.page.locator('#code').fill(qrCode);
  await a.page.locator('#codeForm button').click();
  await a.page.waitForURL('**/real-friends.html');
  await a.page.waitForFunction(value => document.querySelector('#friendCode').value === value, qrCode);
  await b.page.goto(friends);
  await Promise.all([a, b].map(({ page }) => page.locator('#friends').getByRole('button', { name: '聊天' }).click()));
  await Promise.all([a, b].map(({ page }) => page.waitForFunction(() => !document.querySelector('#input')?.disabled && document.querySelector('#input'))));
  await b.context.setOffline(true);
  await a.page.locator('#input').fill('隔离浏览器的离线消息');
  const sent = a.page.waitForResponse(res => res.url().endsWith('/messages') && res.request().method() === 'POST');
  await a.page.locator('#send').click();
  const response = await sent;
  assert.equal(response.status(), 200);
  const { message } = await response.json();
  assert.equal(JSON.stringify(message).includes('隔离浏览器的离线消息'), false);
  assert.equal(await b.page.getByText('隔离浏览器的离线消息', { exact: true }).count(), 0);
  await b.context.setOffline(false);
  await b.page.getByText('隔离浏览器的离线消息', { exact: true }).waitFor();
  const route = '/api/social/e2ee/chats/' + bob.id;
  const notification = '/api/social/e2ee/notifications/' + message.id;
  assert.equal((await call(founder, notification)).status, 404);
  assert.equal((await data(await call(bob, notification))).peerId, alice.id);
  const bobRoute = '/api/social/e2ee/chats/' + alice.id;
  assert.equal((await call(founder, bobRoute + '/messages')).status, 403);
  await data(await call(bob, bobRoute + '/receipts', 'POST', {
    friendshipId: id, ids: [message.id], state: 'read'
  }));
  assert.ok((await data(await call(alice, route + '/messages'))).messages[0].readAt);
  await b.page.locator('#input').fill('浏览器回复');
  await b.page.locator('#send').click();
  await a.page.getByText('浏览器回复', { exact: true }).waitFor();
  await data(await call(alice, '/api/social/friends/' + bob.id + '/report', 'POST'));
  await data(await call(alice, '/api/social/friends/' + bob.id + '/block', 'POST'));
  assert.equal((await call(alice, route + '/messages')).status, 403);
  assert.equal((await call(bob, notification)).status, 403);
  await fetch(new URL('/__test/disable', base));
  assert.equal((await call(bob, '/api/social/friends')).status, 403);
  await fetch(new URL('/__test/expire', base));
  assert.equal((await call(alice, '/api/social/friends')).status, 401);
  console.log('Workerd SQLite and Chromium: consent, approval, revoke, deny, QR entry, encrypted two-way chat, offline recovery, receipts, report, block, disable, session expiry passed.');
} finally {
  await browser?.close();
  await mf.dispose();
}
