import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './fixtures/admin-cloud-harness.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

async function registerDevice(h, account, deviceId, secret, label) {
  return h.call('/api/devices/register', {
    method: 'POST',
    cookie: account.cookie,
    accountId: account.accountId,
    body: { deviceId, secret, label, platform: 'Android' }
  });
}

test('security settings identify the current device only after server-side credential and session verification', async () => {
  const h = createHarness();
  const account = await h.createActiveUser('DeviceCurrentOwner');
  const deviceId = 'CURRENT_DEVICE_0123456789';
  const secret = 'S'.repeat(43);
  const registered = await registerDevice(h, account, deviceId, secret, '当前手机');
  assert.equal(registered.status, 200);

  const verified = await h.call('/api/accounts/security', {
    cookie: account.cookie,
    accountId: account.accountId,
    headers: { 'x-device-auth': deviceId + '.' + secret }
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.json.currentDeviceId, deviceId);
  assert.equal(verified.json.devices.find(item => item.id === deviceId)?.current, true);
  assert.ok(!verified.text.includes(secret), 'device secret is never returned');

  const forged = await h.call('/api/accounts/security', {
    cookie: account.cookie,
    accountId: account.accountId,
    headers: { 'x-device-auth': deviceId + '.' + 'X'.repeat(43) }
  });
  assert.equal(forged.status, 200);
  assert.equal(forged.json.currentDeviceId, null);
  assert.equal(forged.json.devices.find(item => item.id === deviceId)?.current, false);
});

test('device revocation remains a real account-owned operation and removes the device from active state', async () => {
  const h = createHarness();
  const account = await h.createActiveUser('DeviceRevokeOwner');
  const currentId = 'CURRENT_DEVICE_112233445566';
  const otherId = 'OTHER_DEVICE_11223344556677';
  const currentSecret = 'C'.repeat(43);
  const otherSecret = 'O'.repeat(43);
  assert.equal((await registerDevice(h, account, currentId, currentSecret, '当前手机')).status, 200);
  assert.equal((await registerDevice(h, account, otherId, otherSecret, '另一台设备')).status, 200);

  const revoke = await h.admin('/api/accounts/devices/' + otherId + '/revoke', account, {
    method: 'POST', body: {}
  });
  assert.equal(revoke.status, 200);
  assert.equal(revoke.json.revoked, true);

  const security = await h.call('/api/accounts/security', {
    cookie: account.cookie,
    accountId: account.accountId,
    headers: { 'x-device-auth': currentId + '.' + currentSecret }
  });
  assert.equal(security.json.devices.find(item => item.id === currentId)?.current, true);
  assert.ok(security.json.devices.find(item => item.id === otherId)?.revokedAt);
  const repeated = await h.admin('/api/accounts/devices/' + otherId + '/revoke', account, {
    method: 'POST', body: {}
  });
  assert.equal(repeated.status, 404);
});

test('email binding is changed only after a valid one-time mailbox challenge is consumed', async () => {
  const h = createHarness();
  const account = await h.createActiveUser('EmailChangeOwner');
  const nextEmail = 'new.binding@qq.com';
  const sent = await h.admin('/api/accounts/email/change/send', account, {
    method: 'POST', body: { qqEmail: nextEmail }
  });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.sent, true);
  assert.equal(sent.json.expiresIn, 300);
  const code = h.sentEmails.at(-1)?.text?.match(/你的邮箱验证码是：(\d{6})/)?.[1] || '';
  assert.match(code, /^\d{6}$/);
  assert.ok(!sent.text.includes(code), 'verification code must never be returned to the browser');

  const before = await h.admin('/api/accounts/me', account);
  assert.equal(before.json.account.qqEmail, account.email);
  assert.equal(before.json.account.qqEmailVerified, true);

  const changed = await h.admin('/api/accounts/email/change/confirm', account, {
    method: 'POST', body: { qqEmail: nextEmail, emailCode: code }
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.json.changed, true);
  assert.equal(changed.json.account.qqEmail, nextEmail);
  assert.equal(changed.json.account.qqEmailVerified, true);

  const after = await h.admin('/api/accounts/me', account);
  assert.equal(after.json.account.qqEmail, nextEmail);
  assert.equal(after.json.capabilities.emailChange, true);
  assert.equal(h.exec('SELECT consumed_at FROM mao_email_verification_challenges ORDER BY created_at DESC LIMIT 1')[0].consumed_at, h.clock.t);
});

test('email binding rejects an already verified mailbox and does not send a new challenge', async () => {
  const h = createHarness();
  const owner = await h.createActiveUser('ExistingEmailOwner');
  const requester = await h.createActiveUser('EmailChangeRequester');
  const countBefore = h.sentEmails.length;
  const response = await h.admin('/api/accounts/email/change/send', requester, {
    method: 'POST', body: { qqEmail: owner.email }
  });
  assert.equal(response.status, 409);
  assert.equal(response.json.error.code, 'EMAIL_ALREADY_BOUND');
  assert.equal(h.sentEmails.length, countBefore);
});

test('email binding rejects incorrect verification codes without changing the existing address', async () => {
  const h = createHarness();
  const account = await h.createActiveUser('EmailWrongCodeOwner');
  const nextEmail = 'wrong.code.target@qq.com';
  const sent = await h.admin('/api/accounts/email/change/send', account, {
    method: 'POST', body: { qqEmail: nextEmail }
  });
  assert.equal(sent.status, 200);
  const actualCode = h.sentEmails.at(-1)?.text?.match(/你的邮箱验证码是：(\d{6})/)?.[1] || '';
  assert.match(actualCode, /^\d{6}$/);
  const wrong = await h.admin('/api/accounts/email/change/confirm', account, {
    method: 'POST', body: { qqEmail: nextEmail, emailCode: actualCode === '000000' ? '000001' : '000000' }
  });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json.error.code, 'EMAIL_CODE_INVALID');
  const unchanged = await h.admin('/api/accounts/me', account);
  assert.equal(unchanged.json.account.qqEmail, account.email);
});

test('account settings use a central frosted modal and in-place device/session accordions', () => {
  const html = readFileSync(resolve(root, 'account/manage.html'), 'utf8');
  const js = readFileSync(resolve(root, 'account/manage.js'), 'utf8');
  const css = readFileSync(resolve(root, 'account/manage.css'), 'utf8');

  assert.match(html, /id="emailBindingButton"/);
  assert.match(html, /id="emailBindingDialog"/);
  assert.match(html, /id="sendEmailCode"/);
  assert.match(html, /id="confirmEmailBinding"/);
  assert.match(html, /id="devicesToggle"[^>]*aria-expanded="false"/);
  assert.match(html, /id="sessionsToggle"[^>]*aria-expanded="false"/);
  assert.match(js, /function openEmailBindingDialog\(/);
  assert.match(js, /function setupAccordion\(/);
  assert.match(js, /window\.location\.hash/);
  assert.match(js, /panel\.scrollIntoView/);
  assert.match(js, /x-device-auth/);
  assert.match(js, /\/api\/accounts\/devices\/.*\/revoke/);
  assert.match(js, /\/api\/accounts\/email\/change\/send/);
  assert.match(js, /\/api\/accounts\/email\/change\/confirm/);
  assert.match(css, /backdrop-filter:blur\(32px\) saturate\(120%\)/);
  assert.match(css, /\.accordion-panel\s*\{/);
  assert.match(css, /\.current-label\s*\{/);
});
