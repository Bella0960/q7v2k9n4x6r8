import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, fullEnv, SENTINELS } from './fixtures/admin-cloud-harness.mjs';

const PASSWORD = 'account-email-verification-test-password';

async function sendCode(h, email) {
  const response = await h.call('/api/accounts/email-verification/send', {
    method: 'POST', body: { qqEmail: email }
  });
  const code = h.sentEmails.at(-1)?.text?.match(/你的邮箱验证码是：(\d{6})/)?.[1] || null;
  return { response, code, message: h.sentEmails.at(-1) || null };
}

async function register(h, { username, email, code }) {
  return h.call('/api/accounts/register', {
    method: 'POST',
    body: {
      username,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      qqEmail: email,
      ...(code ? { emailCode: code } : {})
    }
  });
}

test('QQ email verification sends the approved Mao private-letter design and keeps code out of API response', async () => {
  const h = createHarness();
  const email = 'new.member@qq.com';
  const { response, code, message } = await sendCode(h, email);
  assert.equal(response.status, 200);
  assert.equal(response.json?.sent, true);
  assert.equal(response.json?.expiresIn, 300);
  assert.match(code || '', /^\d{6}$/);
  assert.equal(message.to, email);
  assert.deepEqual(message.from, { email: 'no-reply@mail.mao520.com', name: 'Mao' });
  assert.match(message.subject, /MAO/);
  assert.match(message.html, /一封给你的私人信函/);
  assert.match(message.html, /data-mao-component="wax-seal" aria-label="猫爪火漆印章"/);
  assert.match(message.html, /data-mao-component="verification-ticket" aria-label="验证码票券"/);
  assert.match(message.html, /Mao\./);
  assert.match(message.text, /Mao\./);
  assert.match(message.html, /邮箱验证/);
  assert.doesNotMatch(message.html, /邮件投递测试|不可用于注册|No\. 001|A PRIVATE SPACE/);
  assert.ok(!/https?:\/\//i.test(message.html), 'email contains no remote assets');
  assert.ok(!response.text.includes(code), 'verification code is never returned to the browser');
  const challenge = h.exec('SELECT email_hash, code_hash, ip_hash, attempts FROM mao_email_verification_challenges')[0];
  assert.ok(challenge);
  assert.notEqual(challenge.email_hash, email);
  assert.notEqual(challenge.code_hash, code);
  assert.equal(challenge.code_hash.length, 64);
  assert.equal(challenge.attempts, 0);
});

test('new account requires a verified QQ mailbox and remains invite-gated after registration', async () => {
  const h = createHarness();
  const email = 'first.account@qq.com';
  const missing = await register(h, { username: 'FirstAccount', email, code: '' });
  assert.equal(missing.status, 400);
  assert.equal(missing.json?.error?.code, 'EMAIL_VERIFICATION_REQUIRED');

  const sent = await sendCode(h, email);
  assert.equal(sent.response.status, 200);
  const created = await register(h, { username: 'FirstAccount', email, code: sent.code });
  assert.equal(created.status, 201);
  assert.equal(created.json?.account?.status, 'pending_invite');
  assert.equal(created.json?.account?.qqEmail, email);
  assert.equal(created.json?.account?.qqEmailVerified, true);
  assert.equal(created.json?.nextStep, 'invite_required');

  const login = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier: 'FirstAccount', password: PASSWORD }
  });
  assert.equal(login.status, 200);
  assert.equal(login.json?.account?.status, 'pending_invite');

  const founder = await h.bootstrapAdmin();
  const invite = await h.admin('/api/admin/invites', founder, {
    method: 'POST', body: { targetEmail: email, maxUses: 1 }
  });
  assert.equal(invite.status, 201);
  const cookie = h.cookieFrom(login);
  const redeemed = await h.call('/api/accounts/invites/redeem', {
    method: 'POST',
    cookie,
    accountId: created.json.account.id,
    body: { inviteCode: invite.json.invite.code }
  });
  assert.equal(redeemed.status, 200);
  assert.equal(redeemed.json?.account?.status, 'active');
});

test('wrong code attempts are bounded and never create an account', async () => {
  const h = createHarness();
  const email = 'wrong.code@qq.com';
  const sent = await sendCode(h, email);
  assert.equal(sent.response.status, 200);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await register(h, { username: 'WrongCodeUser', email, code: '000000' });
    assert.ok([400, 429].includes(result.status));
  }
  const accounts = h.exec('SELECT id FROM mao_accounts WHERE username_key = ?', 'wrongcodeuser');
  assert.equal(accounts.length, 0);
  const challenge = h.exec('SELECT attempts, consumed_at FROM mao_email_verification_challenges WHERE email_hash = (SELECT email_hash FROM mao_email_verification_challenges LIMIT 1)')[0];
  assert.ok(challenge);
  assert.equal(Number(challenge.attempts), 5);
  assert.notEqual(challenge.consumed_at, null);
});

test('expired verification code cannot be used to create an account', async () => {
  const h = createHarness();
  const email = 'expired.code@qq.com';
  const sent = await sendCode(h, email);
  h.clock.t += 5 * 60 * 1000 + 1;
  const result = await register(h, { username: 'ExpiredCodeUser', email, code: sent.code });
  assert.equal(result.status, 400);
  assert.equal(result.json?.error?.code, 'EMAIL_VERIFICATION_EXPIRED');
  assert.equal(h.exec('SELECT id FROM mao_accounts WHERE username_key = ?', 'expiredcodeuser').length, 0);
});

test('verified QQ mailbox can be bound to only one account', async () => {
  const h = createHarness();
  const email = 'unique.mailbox@qq.com';
  const first = await sendCode(h, email);
  const created = await register(h, { username: 'MailboxOwner', email, code: first.code });
  assert.equal(created.status, 201);

  const second = await sendCode(h, email);
  assert.equal(second.response.status, 200);
  const duplicate = await register(h, { username: 'MailboxCopy', email, code: second.code });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.json?.error?.code, 'ACCOUNT_ALREADY_EXISTS');
  assert.equal(h.exec('SELECT id FROM mao_accounts WHERE qq_email = ? AND qq_email_verified_at IS NOT NULL', email).length, 1);
  assert.equal(h.exec('SELECT id FROM mao_accounts WHERE username_key = ?', 'mailboxcopy').length, 0);
});

test('one verification challenge cannot create two accounts under concurrent registration', async () => {
  const h = createHarness();
  const email = 'race.registration@qq.com';
  const sent = await sendCode(h, email);
  const outcomes = await Promise.all([
    register(h, { username: 'RaceUserA', email, code: sent.code }),
    register(h, { username: 'RaceUserB', email, code: sent.code })
  ]);
  assert.equal(outcomes.filter(item => item.status === 201).length, 1);
  assert.equal(h.exec('SELECT id FROM mao_accounts WHERE qq_email = ?', email).length, 1);
});

test('mailbox verification send is rate limited per address and IP', async () => {
  const h = createHarness();
  const email = 'rate.limit@qq.com';
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await sendCode(h, email)).response.status, 200);
    h.clock.t += 60 * 1000;
  }
  assert.equal((await sendCode(h, email)).response.status, 429);
});

test('email verification rejects unsupported domains and malformed addresses', async () => {
  const h = createHarness();
  for (const email of ['bad@example.com', 'not-an-email', 'a b@qq.com', '']) {
    const result = await h.call('/api/accounts/email-verification/send', {
      method: 'POST', body: { qqEmail: email }
    });
    assert.equal(result.status, 400);
  }
});

test('email verification rejects delegated account registration', async () => {
  const env = fullEnv();
  env.ACCOUNT_IDENTITY_MODE = 'delegated';
  const h = createHarness({ env });
  const result = await h.call('/api/accounts/email-verification/send', {
    method: 'POST', body: { qqEmail: 'delegated@qq.com' }
  });
  assert.equal(result.status, 403);
  assert.equal(result.json?.error?.code, 'DELEGATED_REGISTRATION_DISABLED');
});

test('email verification does not reveal whether an address already has an account', async () => {
  const h = createHarness();
  const email = 'existing.account@qq.com';
  const first = await sendCode(h, email);
  assert.equal(first.response.status, 200);
  const created = await register(h, { username: 'ExistingAccount', email, code: first.code });
  assert.equal(created.status, 201);
  const second = await sendCode(h, email);
  assert.equal(second.response.status, 200);
});

test('email delivery failures do not leave a usable challenge behind', async () => {
  const h = createHarness();
  h.env.EMAIL = { send: async () => { throw Object.assign(new Error('not allowed'), { code: 'E_RECIPIENT_NOT_ALLOWED' }); } };
  const result = await h.call('/api/accounts/email-verification/send', {
    method: 'POST', body: { qqEmail: 'restricted@qq.com' }
  });
  assert.equal(result.status, 503);
  assert.equal(result.json?.error?.code, 'EMAIL_RECIPIENT_NOT_ALLOWED');
  assert.equal(h.exec('SELECT id FROM mao_email_verification_challenges').length, 0);
});
