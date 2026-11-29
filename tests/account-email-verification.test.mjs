import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAccountEmailVerification } from '../worker/lib/account-email-verification.js';
import { json } from '../worker/lib/http.js';

const PEPPER = 'test-only-email-verification-pepper-0123456789abcdef';

function makeHarness(options = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL); ' +
    'CREATE TABLE mao_accounts (' +
    'id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE, ' +
    'qq_email TEXT, qq_email_verified_at INTEGER, status TEXT NOT NULL DEFAULT \'pending_invite\', ' +
    'created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, revoked_at INTEGER); ' +
    'CREATE UNIQUE INDEX idx_mao_verified_qq_email ON mao_accounts(qq_email) ' +
    'WHERE qq_email IS NOT NULL AND qq_email_verified_at IS NOT NULL;'
  );
  const exec = (sql, ...params) => {
    const statement = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
      return statement.all(...params);
    }
    statement.run(...params);
    return [];
  };
  const transaction = callback => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  let timestamp = 1_800_000_000_000;
  const sent = [];
  const fetchImpl = options.fetchImpl || (async (url, init) => {
    sent.push({ url, init, payload: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 'mail_test_001' }), { status: 200 });
  });
  const handler = createAccountEmailVerification({
    exec,
    transaction,
    env: {
      DEVICE_SECRET_PEPPER: PEPPER,
      RESEND_API_KEY: 're_test_only',
      ...(options.env || {})
    },
    now: () => timestamp,
    fetchImpl
  });
  handler.migrate();
  return {
    db, exec, handler, sent,
    now: () => timestamp,
    advance: ms => { timestamp += ms; },
    close: () => db.close()
  };
}

function request(path, body, ip = '203.0.113.7') {
  return new Request('https://mao520.com' + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://mao520.com',
      'sec-fetch-site': 'same-origin',
      'cf-connecting-ip': ip
    },
    body: JSON.stringify(body)
  });
}

async function sendCode(h, identity = {}) {
  return h.handler.handle(
    request('/api/accounts/email-verification/send', {
      qqNumber: '12345678',
      username: 'alice',
      ...identity
    }),
    async () => null
  );
}

async function verifyCode(h, code, identity = {}, ip = '203.0.113.7') {
  return h.handler.handle(
    request('/api/accounts/email-verification/verify', {
      qqNumber: '12345678',
      username: 'alice',
      code,
      ...identity
    }, ip),
    async () => null
  );
}

function registrationNext(h, id = 'MAO-ABCDEFGHIJKL') {
  return async forwardedRequest => {
    const body = await forwardedRequest.json();
    h.exec(
      'INSERT INTO mao_accounts (id, username, username_key, qq_email, qq_email_verified_at, status, created_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
      id, body.username, body.username.toLocaleLowerCase('en-US'), body.qqEmail,
      'pending_invite', h.now(), h.now()
    );
    return json({
      ok: true,
      account: {
        id,
        username: body.username,
        qqEmail: body.qqEmail,
        qqEmailVerified: false,
        status: 'pending_invite'
      },
      nextStep: 'invite_required'
    }, 201);
  };
}

async function prepareProof(h, identity = {}) {
  const sent = await sendCode(h, identity);
  assert.equal(sent.status, 200);
  const mail = h.sent.at(-1);
  assert.equal(mail.payload.from, 'Mao <verify@mao520.com>');
  assert.deepEqual(mail.payload.to, ['12345678@qq.com']);
  assert.match(mail.payload.html, /私人信函/);
  assert.match(mail.payload.html, /Mao\./);
  const code = mail.payload.text.match(/验证码：(\d{6})/)[1];
  const verified = await verifyCode(h, code, identity);
  assert.equal(verified.status, 200);
  const proof = (await verified.json()).emailVerificationProof;
  assert.match(proof, /^[A-Za-z0-9_-]{40,64}$/);
  return proof;
}

test('migration is versioned and idempotent', () => {
  const h = makeHarness();
  try {
    assert.equal(h.exec("SELECT version FROM schema_migrations WHERE version = '0017_mao_email_verification'").length, 1);
    assert.equal(h.handler.migrate(), false);
    assert.equal(h.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'mao_email_verification_challenges'").length, 1);
  } finally {
    h.close();
  }
});

test('QQ number receives an original Mao private-letter email and stores only a code hash', async () => {
  const h = makeHarness();
  try {
    const response = await sendCode(h);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: true, expiresInSeconds: 300 });
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].url, 'https://api.resend.com/emails');
    assert.equal(h.sent[0].init.headers.authorization, 'Bearer re_test_only');
    assert.match(h.sent[0].payload.subject, /Mao/);
    const code = h.sent[0].payload.text.match(/验证码：(\d{6})/)[1];
    const row = h.exec('SELECT * FROM mao_email_verification_challenges')[0];
    assert.equal(row.email, '12345678@qq.com');
    assert.notEqual(row.code_hash, code);
    assert.equal(row.attempt_count, 0);
    assert.equal(row.expires_at - row.created_at, 300000);
  } finally {
    h.close();
  }
});

test('registration is blocked until the email proof is verified and then bound once', async () => {
  const h = makeHarness();
  try {
    let nextCalls = 0;
    const blocked = await h.handler.handle(
      request('/api/accounts/register', {
        qqNumber: '12345678',
        username: 'alice',
        password: 'correct horse battery',
        confirmPassword: 'correct horse battery'
      }),
      async () => { nextCalls += 1; return json({ ok: true }, 201); }
    );
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error.code, 'EMAIL_VERIFICATION_REQUIRED');
    assert.equal(nextCalls, 0);

    const proof = await prepareProof(h);
    const registered = await h.handler.handle(
      request('/api/accounts/register', {
        qqNumber: '12345678',
        username: 'alice',
        password: 'correct horse battery',
        confirmPassword: 'correct horse battery',
        emailVerificationProof: proof
      }),
      async forwardedRequest => {
        nextCalls += 1;
        return registrationNext(h)(forwardedRequest);
      }
    );
    assert.equal(registered.status, 201);
    const payload = await registered.json();
    assert.equal(payload.account.qqEmail, '12345678@qq.com');
    assert.equal(payload.account.qqEmailVerified, true);
    assert.equal(payload.nextStep, 'invite_required');
    const account = h.exec('SELECT * FROM mao_accounts WHERE id = ?', 'MAO-ABCDEFGHIJKL')[0];
    assert.equal(account.qq_email_verified_at, h.now());
    assert.equal(account.status, 'pending_invite');
    assert.equal(nextCalls, 1);
    const challenge = h.exec('SELECT * FROM mao_email_verification_challenges')[0];
    assert.ok(challenge.consumed_at);
  } finally {
    h.close();
  }
});

test('verification proof is bound to email, username and source IP', async () => {
  const h = makeHarness();
  try {
    const proof = await prepareProof(h);
    let nextCalls = 0;
    const wrongUsername = await h.handler.handle(
      request('/api/accounts/register', {
        qqNumber: '12345678',
        username: 'bob',
        password: 'correct horse battery',
        confirmPassword: 'correct horse battery',
        emailVerificationProof: proof
      }),
      async () => { nextCalls += 1; return json({ ok: true }, 201); }
    );
    assert.equal(wrongUsername.status, 403);

    const wrongIp = await h.handler.handle(
      request('/api/accounts/register', {
        qqNumber: '12345678',
        username: 'alice',
        password: 'correct horse battery',
        confirmPassword: 'correct horse battery',
        emailVerificationProof: proof
      }, '203.0.113.99'),
      async () => { nextCalls += 1; return json({ ok: true }, 201); }
    );
    assert.equal(wrongIp.status, 403);
    assert.equal(nextCalls, 0);
  } finally {
    h.close();
  }
});

test('verification code expires after five minutes', async () => {
  const h = makeHarness();
  try {
    const sent = await sendCode(h);
    assert.equal(sent.status, 200);
    const code = h.sent[0].payload.text.match(/验证码：(\d{6})/)[1];
    h.advance(5 * 60 * 1000 + 1);
    const response = await verifyCode(h, code);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'EMAIL_VERIFICATION_EXPIRED');
  } finally {
    h.close();
  }
});

test('five incorrect attempts exhaust a challenge', async () => {
  const h = makeHarness();
  try {
    await sendCode(h);
    const actual = h.sent[0].payload.text.match(/验证码：(\d{6})/)[1];
    const wrong = String((Number(actual) + 1) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < 5; i += 1) {
      const response = await verifyCode(h, wrong);
      assert.equal(response.status, 400);
    }
    const locked = await verifyCode(h, actual);
    assert.equal(locked.status, 429);
    assert.equal((await locked.json()).error.code, 'EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED');
  } finally {
    h.close();
  }
});

test('send cooldown prevents repeated emails', async () => {
  const h = makeHarness();
  try {
    assert.equal((await sendCode(h)).status, 200);
    const limited = await sendCode(h);
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error.code, 'EMAIL_VERIFICATION_RATE_LIMITED');
    assert.equal(h.sent.length, 1);
  } finally {
    h.close();
  }
});

test('resending invalidates the previous code', async () => {
  const h = makeHarness();
  try {
    assert.equal((await sendCode(h)).status, 200);
    const oldCode = h.sent[0].payload.text.match(/验证码：(\d{6})/)[1];
    h.advance(61 * 1000);
    assert.equal((await sendCode(h)).status, 200);
    const oldAttempt = await verifyCode(h, oldCode);
    assert.equal(oldAttempt.status, 400);
    const newCode = h.sent[1].payload.text.match(/验证码：(\d{6})/)[1];
    const newAttempt = await verifyCode(h, newCode);
    assert.equal(newAttempt.status, 200);
  } finally {
    h.close();
  }
});

test('provider failure does not leave a usable verification code', async () => {
  const h = makeHarness({
    fetchImpl: async () => new Response('provider error', { status: 500 })
  });
  try {
    const response = await sendCode(h);
    assert.equal(response.status, 502);
    const challenge = h.exec('SELECT * FROM mao_email_verification_challenges')[0];
    assert.ok(challenge.consumed_at);
  } finally {
    h.close();
  }
});

test('missing sender credentials fail closed without storing a challenge', async () => {
  const h = makeHarness({ env: { RESEND_API_KEY: '' } });
  try {
    const response = await sendCode(h);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'EMAIL_DELIVERY_NOT_CONFIGURED');
    assert.equal(h.exec('SELECT COUNT(*) AS count FROM mao_email_verification_challenges')[0].count, 0);
  } finally {
    h.close();
  }
});

test('a QQ email already bound to another verified account cannot be reused', async () => {
  const h = makeHarness();
  try {
    h.exec(
      'INSERT INTO mao_accounts (id, username, username_key, qq_email, qq_email_verified_at, status, created_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      'MAO-ZYXWVUTSRQPO', 'owner', 'owner', '12345678@qq.com', h.now(), 'active', h.now(), h.now()
    );
    const proof = await prepareProof(h);
    const response = await h.handler.handle(
      request('/api/accounts/register', {
        qqNumber: '12345678',
        username: 'alice',
        password: 'correct horse battery',
        confirmPassword: 'correct horse battery',
        emailVerificationProof: proof
      }),
      registrationNext(h)
    );
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'EMAIL_ALREADY_BOUND');
    const created = h.exec('SELECT status FROM mao_accounts WHERE id = ?', 'MAO-ABCDEFGHIJKL')[0];
    assert.equal(created.status, 'revoked');
  } finally {
    h.close();
  }
});
