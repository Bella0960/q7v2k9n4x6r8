/**
 * QQ email-code registration entry: real Chromium interaction with synthetic API.
 * No email is sent and no account database is touched.
 * Run: node tests/account-email-code.browser.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const html = readFileSync(new URL('../account/index.html', import.meta.url), 'utf8')
  .replace('/account/account.css?v=20261129-verify1', '/account/account.css')
  .replace('/account/account.js?v=20261205-qa-enrollment', '/account/account.js');
const script = readFileSync(new URL('../account/account.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../account/account.css', import.meta.url), 'utf8');

const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  if (path === '/account/' || path === '/account/index.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(html);
  } else if (path === '/account/account.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    response.end(script);
  } else if (path === '/account/account.css') {
    response.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
    response.end(css);
  } else {
    response.writeHead(404); response.end('not found');
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ headless: true });
const requests = [];
let sendMode = 'success';

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/api/accounts/email-verification/send', async route => {
    requests.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    if (sendMode === 'failure') {
      return route.fulfill({ status: 503, contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: { code: 'EMAIL_DELIVERY_FAILED', message: '验证码邮件暂时发送失败，请稍后重试' } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, sent: true, expiresIn: 300, retryAfter: 60 }) });
  });
  await page.route('**/api/accounts/register', route => {
    requests.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, contentType: 'application/json',
      body: JSON.stringify({ ok: true, account: { id: 'MAO-SYNTHETIC001', username: 'synthetic', role: 'user', status: 'pending_invite' }, nextStep: 'invite_required' }) });
  });
  await page.route('**/api/accounts/login', route => route.fulfill({ status: 200,
    contentType: 'application/json', body: JSON.stringify({ ok: true, account: { id: 'MAO-SYNTHETIC001', status: 'pending_invite' } }) }));
  await page.route('**/api/accounts/invites/redeem', route => route.fulfill({ status: 200,
    contentType: 'application/json', body: JSON.stringify({ ok: true, account: { id: 'MAO-SYNTHETIC001', role: 'user', status: 'active' } }) }));

  await page.goto(origin + '/account/');
  await page.getByRole('button', { name: '创建账号', exact: true }).click();
  await page.locator('#registerEmail').fill('synthetic@qq.com');
  await page.locator('#sendEmailCodeButton').click();
  await page.waitForFunction(() => document.querySelector('#sendEmailCodeButton').disabled);
  assert.match(await page.locator('#emailCodeHint').textContent(), /验证码邮件会很快送达/);
  assert.match(await page.locator('#sendEmailCodeButton').textContent(), /秒后重试/);

  await page.locator('#registerUsername').fill('synthetic_user');
  await page.locator('#registerEmailCode').fill('123456');
  await page.locator('#registerPassword').fill('synthetic-password-123');
  await page.locator('#registerConfirmPassword').fill('synthetic-password-123');
  await page.getByRole('button', { name: '创建并继续' }).click();
  await page.waitForSelector('#invitePanel:not([hidden])');
  assert.equal(await page.locator('#pendingAccountId').textContent(), 'MAO-SYNTHETIC001');
  assert.equal(requests[0].body.qqEmail, 'synthetic@qq.com');
  const registration = requests.find(item => item.path === '/api/accounts/register');
  assert.equal(registration.body.emailCode, '123456');
  assert.equal(registration.body.qqEmail, 'synthetic@qq.com');

  await page.locator('#inviteCode').fill('a'.repeat(43));
  await page.getByRole('button', { name: '验证并进入' }).click();
  await page.waitForURL('**/index.html');
  assert.deepEqual(pageErrors, []);

  sendMode = 'failure';
  await page.goto(origin + '/account/');
  await page.getByRole('button', { name: '创建账号', exact: true }).click();
  await page.locator('#registerEmail').fill('failed@qq.com');
  await page.locator('#sendEmailCodeButton').click();
  await page.waitForFunction(() => document.querySelector('#registerError').textContent.includes('发送失败'));
  assert.equal(await page.locator('#sendEmailCodeButton').isEnabled(), true);
  assert.equal(await page.locator('#sendEmailCodeButton').textContent(), '获取验证码');

  console.log('account email-code browser PASS: send/cooldown/register/error recovery at 390px');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
