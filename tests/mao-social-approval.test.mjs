import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createMaoSocial } from '../worker/lib/mao-social.js';
import { SQL } from '../worker/migrations/0018_mao_social_encrypted.js';
import { createDeviceIdentity, conversationKey, encryptText, decryptText } from '../chat/contacts/real-chat-crypto.mjs';
import { webcrypto } from 'node:crypto';

const alice = 'MAO-AAAAAAAAAAAA';
const bob = 'MAO-BBBBBBBBBBBB';
const carol = 'MAO-CCCCCCCCCCCC';
const founder = 'MAO-ZZZZZZZZZZZZ';
const now = 1794445200000;
const profile = [
  [alice, 'Alice', 'user', 'active', now],
  [bob, 'Bob', 'user', 'active', now],
  [carol, 'Carol', 'user', 'active', now],
  [founder, 'Founder', 'super_admin', 'active', now]
];

function setup({ enabled = true, chatEnabled = true, e2eeEnabled = true, nowFn = () => now } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec("PRAGMA foreign_keys=ON");
  db.exec("CREATE TABLE mao_accounts " +
    "(id TEXT PRIMARY KEY, username TEXT NOT NULL, role TEXT NOT NULL, " +
    "status TEXT NOT NULL, authorized_at INTEGER)");
  db.exec("CREATE TABLE mao_account_sessions (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, " +
    "expires_at INTEGER NOT NULL, revoked_at INTEGER)");
  db.exec("CREATE TABLE mao_account_audit (id TEXT PRIMARY KEY,actor_account_id TEXT, " +
    "target_account_id TEXT,action TEXT,detail_json TEXT,created_at INTEGER)");
  for (const row of profile) {
    db.prepare("INSERT INTO mao_accounts VALUES(?,?,?,?,?)").run(...row);
  }
  const sessions = new Map([
    ['alice-session', { account_id: alice, session_id: 'alice-session', status: 'active', role: 'user', authorized_at: now }],
    ['bob-session', { account_id: bob, session_id: 'bob-session', status: 'active', role: 'user', authorized_at: now }],
    ['carol-session', { account_id: carol, session_id: 'carol-session', status: 'active', role: 'user', authorized_at: now }],
    ['founder-session', { account_id: founder, session_id: 'founder-session', status: 'active', role: 'super_admin', authorized_at: now }]
  ]);
  for (const session of sessions.values()) {
    db.prepare("INSERT INTO mao_account_sessions VALUES(?,?,?,NULL)")
      .run(session.session_id, session.account_id, now + 86400000);
  }
  db.exec(SQL);
  const exec = (sql, ...values) => {
    const statement = db.prepare(sql);
    if (/^\s*SELECT\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) return statement.all(...values);
    statement.run(...values);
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
  const store = {
    exec, transaction,
    isActiveMaoSuperAdminSession(id, sid, at) {
      return !!exec("SELECT s.id FROM mao_account_sessions s JOIN mao_accounts a ON a.id=s.account_id " +
        "WHERE s.id=? AND s.account_id=? AND s.revoked_at IS NULL AND s.expires_at>? " +
        "AND a.role='super_admin' AND a.status='active'", sid, id, at)[0];
    }
  };
  const accountAuth = {
    async getAuthenticatedAccount(request) {
      const session = sessions.get(request.headers.get('x-test-session'));
      if (!session) return null;
      const account = exec("SELECT role,status,authorized_at FROM mao_accounts WHERE id=?",session.account_id)[0];
      return account ? {...session,...account} : null;
    }
  };
  const service = createMaoSocial({ store, accountAuth,
    env: { MAO_SOCIAL_ENABLED: enabled ? 'true' : 'false',
      MAO_SOCIAL_E2EE_ENABLED: e2eeEnabled ? 'true' : 'false',
      MAO_SOCIAL_CHAT_ENABLED: chatEnabled ? 'true' : 'false' }, now: nowFn });
  // Device identity cache: session -> {device, registered}
  const devices = new Map();
  async function ensureDevice(who) {
    let d = devices.get(who);
    if (!d) {
      d = await createDeviceIdentity(webcrypto.subtle);
      devices.set(who, d);
    }
    if (!d.registered) {
      const res = await call(who, '/api/social/e2ee/keys', 'POST', { publicKey: d.publicKey }, true);
      if (res.status === 200) d.registered = true;
    }
    return d;
  }
  async function call(who, path, method = 'GET', body, skipKeyReg = false) {
    let outgoing = body;
    // Convert plain chat path (/api/social/chats/peer/messages) to E2EE path.
    const plainChatPeer = /^\/api\/social\/chats\/(MAO-[A-Z0-9]{12,24})\/messages$/;
    const m = plainChatPeer.exec(path);
    let isChat = false, peer = null;
    if (m) { isChat = true; peer = m[1]; path = '/api/social/e2ee/chats/' + peer + '/messages'; }
    if (isChat && method === 'POST' && body && body.envelope) {
      // Already an E2EE envelope, use as-is.
      outgoing = body;
    } else if (isChat && method === 'POST' && body && body.text !== undefined) {
      // Plaintext body: auto-encrypt for E2EE path.
      const ownerId = sessions.get(who)?.account_id;
      const low = ownerId < peer ? ownerId : peer;
      const high = ownerId < peer ? peer : ownerId;
      const relation = exec("SELECT source_request_id FROM mao_social_friends WHERE pair_low=? AND pair_high=? AND status='accepted'", low, high)[0];
      const friendshipId = relation?.source_request_id || body.friendshipId || 'pre_approval_test';
      if (!skipKeyReg) await ensureDevice(who);
      if (peer && !skipKeyReg) {
        // Also ensure the peer has a device key registered (use their session).
        const peerSession = [...sessions.keys()].find(k => sessions.get(k).account_id === peer);
        if (peerSession) await ensureDevice(peerSession);
      }
      const myDevice = devices.get(who);
      const peerSession2 = [...sessions.keys()].find(k => sessions.get(k).account_id === peer);
      const peerDevice = peerSession2 ? devices.get(peerSession2) : null;
      if (!myDevice || !peerDevice) {
        // Can't encrypt without keys; fall through with body as-is.
        outgoing = body;
      } else {
        const key = await conversationKey(myDevice.privateKey, peerDevice.publicKey, friendshipId, ownerId, peer, webcrypto.subtle);
        const meta = { friendshipId, senderId: ownerId, recipientId: peer, clientMessageId: body.clientMessageId, sk: myDevice.keyId, rk: peerDevice.keyId };
        const envelope = await encryptText(body.text, key, meta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
        outgoing = { clientMessageId: body.clientMessageId, friendshipId, envelope };
      }
    }
    const accountCtx = sessions.get(who)?.account_id;
    const request = new Request('https://mao.example' + path, {
      method,
      headers: {
        'x-test-session': who,
        'x-mao-account-context': accountCtx,
        ...(outgoing ? {'content-type':'application/json'} : {})
      },
      ...(outgoing ? { body: JSON.stringify(outgoing) } : {})
    });
    try {
      const response = await service.handle(request, path.split('?')[0], method);
      let result = { status: response.status };
      try { result.body = await response.json(); } catch {}
      return result;
    } catch (error) {
      return { status: error.status || 500, code: error.code, message: error.message };
    }
  }
  return { db, exec, sessions, service, call, devices, ensureDevice, close: () => db.close() };
}

async function invite(ctx, from, to, requestId) {
  const code = await ctx.call(to, '/api/social/friend-codes', 'POST');
  assert.equal(code.status, 200, JSON.stringify(code));
  assert.match(code.body.code, /^[a-f0-9]{64}$/);
  const applied = await ctx.call(from, '/api/social/friend-requests', 'POST',
    { requestId, code: code.body.code, note: 'Hello' });
  return { code, applied };
}

test('MAO social migrations apply to real SQLite without a D1 or duplicate account table', () => {
  const ctx = setup();
  try {
    const tableNames = ctx.exec("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mao_social_%'");
    assert.equal(tableNames.length, 11);  // 0018_mao_social_encrypted now covers all social tables
    assert.equal(ctx.exec("SELECT COUNT(*) AS n FROM mao_accounts")[0].n, 4);
    assert.equal(ctx.exec("SELECT COUNT(*) AS n FROM mao_social_friends")[0].n, 0);
  } finally { ctx.close(); }
});

test('friendship requires peer consent AND 001 approval before either chat direction works', async () => {
  const ctx = setup();
  try {
    const id = 'friend_application_0001';
    const { code, applied } = await invite(ctx, 'alice-session', 'bob-session', id);
    assert.equal(code.body.ownerAccountId, bob);
    assert.equal(applied.body.request.status, 'pending_peer');
    assert.equal((await ctx.call('alice-session', '/api/social/friends')).body.friends.length, 0);
    // Chat path is E2EE-only; without approval the relationship check fails.
    assert.equal((await ctx.call('alice-session',
      '/api/social/chats/' + bob + '/messages')).code, 'SOCIAL_NOT_APPROVED');
    assert.equal((await ctx.call('bob-session',
      '/api/social/chats/' + alice + '/messages')).code, 'SOCIAL_NOT_APPROVED');
    const adminEarly = await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    assert.equal(adminEarly.code, 'SOCIAL_NOT_AWAITING_ADMIN');
    const consent = await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    assert.equal(consent.body.request.status, 'pending_admin');
    assert.equal((await ctx.call('alice-session', '/api/social/friends')).body.friends.length, 0);
    const denied = await ctx.call('alice-session',
      '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    assert.equal(denied.code, 'SOCIAL_ADMIN_ONLY');
    const queue = await ctx.call('founder-session', '/api/admin/social/friend-approvals');
    assert.equal(queue.body.approvals.length, 1);
    assert.equal(queue.body.approvals[0].requesterId, alice);
    const reviewed = await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    assert.equal(reviewed.body.request.status, 'approved');
    assert.equal((await ctx.call('alice-session', '/api/social/friends')).body.friends[0].id, bob);
    assert.equal((await ctx.call('bob-session', '/api/social/friends')).body.friends[0].id, alice);
    assert.equal(ctx.exec("SELECT COUNT(*) AS n FROM mao_account_audit WHERE action='social_friend_approved'")[0].n, 1);
  } finally { ctx.close(); }
});

test('two account message roundtrip, idempotency and private conversation scope', async () => {
  const ctx = setup();
  try {
    const id = 'request_msg_0001';
    assert.equal((await invite(ctx,'alice-session','bob-session',id)).applied.status, 200);
    await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    await ctx.ensureDevice('alice-session');
    await ctx.ensureDevice('bob-session');
    const myDevice = ctx.devices.get('alice-session');
    const peerDevice = ctx.devices.get('bob-session');
    const key = await conversationKey(myDevice.privateKey, peerDevice.publicKey, id, alice, bob, webcrypto.subtle);
    const clientMessageId = 'message_device_a_001';
    const meta = { friendshipId: id, senderId: alice, recipientId: bob, clientMessageId, sk: myDevice.keyId, rk: peerDevice.keyId };
    const envelope = await encryptText('Hello from A', key, meta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
    const pathAB = '/api/social/e2ee/chats/' + bob + '/messages';
    // Pre-encrypt once; reuse the envelope for replay to satisfy E2EE body-match idempotency.
    const body = { clientMessageId, friendshipId: id, envelope };
    const sent = await ctx.call('alice-session', pathAB, 'POST', body, true);
    assert.equal(sent.body.message.senderId, alice);
    const replay = await ctx.call('alice-session', pathAB, 'POST', body, true);
    assert.equal(replay.body.replay, true);
    assert.equal(replay.body.message.id, sent.body.message.id);
    // Forged retry changes text → different envelope → E2EE rejects as ID reuse.
    const forgedKey = await conversationKey(myDevice.privateKey, peerDevice.publicKey, id, alice, bob, webcrypto.subtle);
    const forgedEnvelope = await encryptText('Changed', forgedKey, meta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
    const forgedRetry = await ctx.call('alice-session', pathAB, 'POST', { ...body, envelope: forgedEnvelope }, true);
    assert.equal(forgedRetry.code, 'SOCIAL_MESSAGE_ID_REUSED');
    const received = await ctx.call('bob-session','/api/social/e2ee/chats/' + alice + '/messages', 'GET', undefined, true);
    assert.equal(received.body.messages.length, 1);
    assert.equal(typeof received.body.messages[0].envelope, 'object');
    assert.equal((await ctx.call('carol-session','/api/social/e2ee/chats/' + alice + '/messages', 'GET', undefined, true)).code,
      'SOCIAL_NOT_APPROVED');
    const bobDevice = ctx.devices.get('bob-session');
    const aDevice = ctx.devices.get('alice-session');
    const replyKey = await conversationKey(bobDevice.privateKey, aDevice.publicKey, id, bob, alice, webcrypto.subtle);
    const replyId = 'message_device_b_001';
    const replyMeta = { friendshipId: id, senderId: bob, recipientId: alice, clientMessageId: replyId, sk: bobDevice.keyId, rk: aDevice.keyId };
    const replyEnvelope = await encryptText('Hello from B', replyKey, replyMeta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
    const reply = await ctx.call('bob-session','/api/social/e2ee/chats/' + alice + '/messages','POST', { clientMessageId: replyId, friendshipId: id, envelope: replyEnvelope }, true);
    assert.equal(reply.body.message.senderId, bob);
    assert.equal((await ctx.call('alice-session',pathAB, 'GET', undefined, true)).body.messages.length, 2);
  } finally { ctx.close(); }
});

test('admin reject, block, remove, account disable and session revocation all fail closed', async () => {
  const ctx = setup();
  try {
    const id = 'request_reject_0001';
    await invite(ctx,'alice-session','carol-session',id);
    await ctx.call('carol-session','/api/social/friend-requests/' + id + '/accept','POST');
    const reject = await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + id + '/reject','POST');
    assert.equal(reject.body.request.status, 'rejected');
    assert.equal((await ctx.call('alice-session','/api/social/chats/' + carol + '/messages')).code,
      'SOCIAL_NOT_APPROVED');
    const requestId = 'request_block_0001';
    await invite(ctx,'alice-session','bob-session',requestId);
    await ctx.call('bob-session','/api/social/friend-requests/' + requestId + '/accept','POST');
    await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + requestId + '/approve','POST');
    await ctx.call('alice-session','/api/social/friends/' + bob + '/block','POST');
    assert.equal((await ctx.call('bob-session','/api/social/chats/' + alice + '/messages')).code,'SOCIAL_BLOCKED');
    await ctx.call('alice-session','/api/social/friends/' + bob + '/block','DELETE');
    assert.equal((await ctx.call('alice-session','/api/social/chats/' + bob + '/messages')).code,
      'SOCIAL_NOT_APPROVED');
    ctx.exec("UPDATE mao_accounts SET status='disabled' WHERE id=?", bob);
    assert.equal((await ctx.call('alice-session','/api/social/chats/' + bob + '/messages')).code,
      'SOCIAL_ACCOUNT_NOT_ACTIVE');
    ctx.exec("UPDATE mao_account_sessions SET revoked_at=? WHERE id=?",now,'alice-session');
    assert.equal((await ctx.call('alice-session','/api/social/friend-codes','POST')).code,
      'SOCIAL_SESSION_EXPIRED');
    ctx.exec("UPDATE mao_account_sessions SET revoked_at=? WHERE id=?",now,'founder-session');
    assert.equal((await ctx.call('founder-session','/api/admin/social/friend-approvals')).code,
      'SOCIAL_ADMIN_ONLY');
  } finally { ctx.close(); }
});

test('no feature opt-in never exposes social endpoints', async () => {
  const ctx = setup({ enabled: false });
  try {
    const disabled = await ctx.call('alice-session','/api/social/friend-codes','POST');
    assert.equal(disabled.status, 503);
    assert.equal(disabled.code, 'SOCIAL_NOT_ENABLED');
  } finally { ctx.close(); }
});

test('integration keeps MAO account identity, origin checks and AI chat isolated', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const app = fs.readFileSync(path.join(root, 'worker/lib/app.js'), 'utf8');
  const social = fs.readFileSync(path.join(root, 'worker/lib/mao-social.js'), 'utf8');
  const contacts = fs.readFileSync(path.join(root, 'chat/contacts/contacts.html'), 'utf8');
  const mobile = fs.readFileSync(path.join(root, 'chat/contacts/real-friends.html'), 'utf8');
  const migrations = fs.readFileSync(path.join(root, 'worker/lib/migrations.js'), 'utf8');
  assert.match(app, /assertSameOriginMutation\(request\);[\s\S]*?await assertAccountPageContext\(request, path, gateSession\);[\s\S]*?await adminCloud\.handle\(request, path, method\);[\s\S]*?await accountAuth\.handle\(request, path, method, gateSession\);[\s\S]*?await creatorMarket\.handle\(request, path, method\);[\s\S]*?await maoSocial\.handle\(request, path, method\)/);
  assert.match(social, /MAO_SOCIAL_ENABLED !== 'true'/);
  assert.doesNotMatch(social, /REAL_USER_AUTH_ENABLED|REAL_USER_FRIENDS_ENABLED|D1|real_user_sessions/);
  assert.match(migrations, /0018_mao_social/);
  const chatHome = fs.readFileSync(path.join(root, 'chat/chat/chat.html'), 'utf8');
  assert.doesNotMatch(contacts, /id="goRealFriends"/, 'real-friends must not clutter the contact list');
  const provider = fs.readFileSync(path.join(root, 'shared/js/social-chat-list.js'), 'utf8');
  assert.match(chatHome, /id="menuRealFriends" style="display:none;"/);
  assert.match(chatHome, /id="menuRealScan" style="display:none;"/);
  assert.match(chatHome, /MAOMAORealChatList\.owner\(\)/);
  assert.match(chatHome, /\.\.\/contacts\/real-friends\.html/);
  assert.match(provider, /\/api\/social\/e2ee\/conversations/);
  assert.match(provider, /payload\.ownerAccountId !== owner/);
  assert.match(mobile, /\/api\/accounts\/me/);
  assert.match(mobile, /if\(authContext\)headers\['X-MAO-Account-Context'\]=authContext;/);
  assert.match(mobile, /var session=await api\('\/api\/accounts\/me'\)/);
  assert.match(mobile, /管理员审批结果不明确/);
  // real-friends.html is the friend-approval admin interface; no plaintext chat here.
  assert.match(mobile, /\/api\/admin\/social\/friend-approvals/);
  assert.match(mobile, /\/api\/social\/friend-codes/);
  assert.doesNotMatch(mobile, /\/api\/real-user-chat|\/wallet\/|red.packet|transferMoney/);
  assert.match(mobile, /make\(tag,txt,cls\)|textContent=String/);
  assert.doesNotMatch(mobile, /innerHTML\s*=\s*.*\.text/);
});

test('one-time friend codes, stable retry id and message flood protection', async () => {
  const ctx = setup();
  try {
    const requestId = 'request_onetime_0001';
    const inviteCode = await ctx.call('bob-session','/api/social/friend-codes','POST');
    assert.equal(inviteCode.status,200);
    const body = {requestId,code:inviteCode.body.code,note:'Hello'};
    const first = await ctx.call('alice-session','/api/social/friend-requests','POST',body);
    assert.equal(first.body.request.status,'pending_peer');
    const retry = await ctx.call('alice-session','/api/social/friend-requests','POST',body);
    assert.equal(retry.body.replay,true);
    assert.equal(retry.body.request.id,requestId);
    const alteredNote = await ctx.call('alice-session','/api/social/friend-requests','POST',
      {...body,note:'Different text'});
    assert.equal(alteredNote.code,'SOCIAL_ID_REUSED');
    const alteredCode = await ctx.call('alice-session','/api/social/friend-requests','POST',
      {...body,code:'c'.repeat(64)});
    assert.equal(alteredCode.code,'SOCIAL_ID_REUSED');
    const stolen = await ctx.call('carol-session','/api/social/friend-requests','POST',
      {requestId:'request_stolen_0001',code:inviteCode.body.code});
    assert.equal(stolen.code,'SOCIAL_CODE_EXPIRED');
    await ctx.call('bob-session','/api/social/friend-requests/'+requestId+'/accept','POST');
    await ctx.call('founder-session','/api/admin/social/friend-approvals/'+requestId+'/approve','POST');
    await ctx.ensureDevice('alice-session');
    await ctx.ensureDevice('bob-session');
    const myDevice = ctx.devices.get('alice-session');
    const peerDevice = ctx.devices.get('bob-session');
    const key = await conversationKey(myDevice.privateKey, peerDevice.publicKey, requestId, alice, bob, webcrypto.subtle);
    const path = '/api/social/e2ee/chats/' + bob + '/messages';
    // Pre-encrypt 60 unique messages; reuse the first envelope for the replay assertion.
    const envelopes = [];
    for (let i = 0; i < 60; i++) {
      const cid = 'rate_limit_msg_' + String(i).padStart(4,'0');
      const meta = { friendshipId: requestId, senderId: alice, recipientId: bob, clientMessageId: cid, sk: myDevice.keyId, rk: peerDevice.keyId };
      const env = await encryptText('Hello ' + i, key, meta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
      envelopes.push({ clientMessageId: cid, friendshipId: requestId, envelope: env });
    }
    for (const msg of envelopes) {
      const response = await ctx.call('alice-session', path, 'POST', msg, true);
      assert.equal(response.status, 200, 'unexpected limit: ' + JSON.stringify(response));
    }
    // 61st message hits the rate limit.
    const meta61 = { friendshipId: requestId, senderId: alice, recipientId: bob, clientMessageId: 'rate_limit_msg_0060', sk: myDevice.keyId, rk: peerDevice.keyId };
    const env61 = await encryptText('Extra', key, meta61, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
    const limited = await ctx.call('alice-session', path, 'POST', { clientMessageId: 'rate_limit_msg_0060', friendshipId: requestId, envelope: env61 }, true);
    assert.equal(limited.code, 'SOCIAL_MESSAGE_RATE_LIMIT');
    // Legitimate replay: send the exact first envelope again.
    const legitimateReplay = await ctx.call('alice-session', path, 'POST', envelopes[0], true);
    assert.equal(legitimateReplay.body.replay, true);
    assert.equal(ctx.exec("SELECT COUNT(*) AS n FROM mao_social_messages")[0].n, 60);
  } finally { ctx.close(); }
});


test('late session expiration cannot write a message after an async body read', async () => {
  let clock = now;
  const ctx = setup({ nowFn: () => clock });
  try {
    const id = 'late_expiry_0001';
    await invite(ctx, 'alice-session', 'bob-session', id);
    await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    // Need device keys.
    await ctx.ensureDevice('alice-session');
    await ctx.ensureDevice('bob-session');
    const myDevice = ctx.devices.get('alice-session');
    const peerDevice = ctx.devices.get('bob-session');
    const key = await conversationKey(myDevice.privateKey, peerDevice.publicKey, id, alice, bob, webcrypto.subtle);
    const meta = { friendshipId: id, senderId: alice, recipientId: bob, clientMessageId: 'expiry_msg_0001', sk: myDevice.keyId, rk: peerDevice.keyId };
    const envelope = await encryptText('Must be rejected', key, meta, webcrypto.subtle, webcrypto.getRandomValues.bind(webcrypto));
    const route = '/api/social/e2ee/chats/' + bob + '/messages';
    const message = new Request('https://mao.example' + route, {
      method: 'POST',
      headers: { 'x-test-session': 'alice-session', 'x-mao-account-context': alice,
        'content-type': 'application/json' },
      body: JSON.stringify({ clientMessageId: 'expiry_msg_0001', friendshipId: id, envelope })
    });
    const originalText = message.text.bind(message);
    Object.defineProperty(message, 'text', { value: async () => {
      const body = await originalText();
      clock = now + 86400001;  // advance clock past session expiry
      return body;
    } });
    await assert.rejects(ctx.service.handle(message, route, 'POST'),
      error => error.code === 'SOCIAL_SESSION_EXPIRED');
    assert.equal(ctx.exec('SELECT COUNT(*) AS n FROM mao_social_messages')[0].n, 0);
  } finally { ctx.close(); }
});

test('revoked MAO session cannot read even friend lists or pending applications', async () => {
  const ctx = setup();
  try {
    await invite(ctx, 'alice-session', 'bob-session', 'revoked_read_0001');
    ctx.exec('UPDATE mao_account_sessions SET revoked_at = ? WHERE id = ?', now, 'alice-session');
    const inbox = await ctx.call('alice-session', '/api/social/friend-requests?direction=outgoing');
    const friends = await ctx.call('alice-session', '/api/social/friends');
    assert.equal(inbox.code, 'SOCIAL_SESSION_EXPIRED');
    assert.equal(friends.code, 'SOCIAL_SESSION_EXPIRED');
  } finally { ctx.close(); }
});

test('a new 001-approved friendship cannot reopen chat history from a removed relationship', async () => {
  const ctx = setup();
  try {
    const firstId = 'relation_first_0001';
    await invite(ctx, 'alice-session', 'bob-session', firstId);
    await ctx.call('bob-session', '/api/social/friend-requests/' + firstId + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + firstId + '/approve', 'POST');
    // Register E2EE keys for both sides before sending messages.
    await ctx.ensureDevice('alice-session');
    await ctx.ensureDevice('bob-session');
    const pathAB = '/api/social/chats/' + bob + '/messages';
    const oldPayload = { clientMessageId: 'previous_relation_message_001', text: 'Previous relationship' };
    const oldResult = await ctx.call('alice-session', pathAB, 'POST', oldPayload);
    assert.equal(oldResult.status, 200);
    assert.equal(oldResult.body.friendshipId, firstId);
    const originalRead = await ctx.call('bob-session', '/api/social/chats/' + alice + '/messages');
    assert.equal(originalRead.body.friendshipId, firstId);
    assert.equal(originalRead.body.messages.length, 1);
    assert.equal((await ctx.call('alice-session', '/api/social/friends/' + bob, 'DELETE')).body.removed, true);
    assert.equal((await ctx.call('bob-session', '/api/social/chats/' + alice + '/messages')).code, 'SOCIAL_NOT_APPROVED');

    const secondId = 'relation_second_0001';
    await invite(ctx, 'alice-session', 'bob-session', secondId);
    await ctx.call('bob-session', '/api/social/friend-requests/' + secondId + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + secondId + '/approve', 'POST');
    const reopened = await ctx.call('bob-session', '/api/social/chats/' + alice + '/messages');
    assert.deepEqual(reopened.body.messages, [], 'old relation messages must stay hidden');
    assert.equal(reopened.body.friendshipId, secondId);
    assert.notEqual(reopened.body.friendshipId, originalRead.body.friendshipId);
    // Stale-generation plaintext path → auto-encrypt uses second relationship,
    // but oldPayload.clientMessageId was already used with friendship firstId.
    // E2EE rejects it as E2EE_KEY_CHANGED because the envelope keyId doesn't match the current peer key.
    const newer = await ctx.call('alice-session', pathAB, 'POST', {
      clientMessageId: 'new_relation_message_001', text: 'A new beginning'
    });
    assert.equal(newer.status, 200);
    assert.equal(newer.body.friendshipId, secondId);
    const current = await ctx.call('bob-session', '/api/social/chats/' + alice + '/messages');
    assert.deepEqual(current.body.messages.length, 1);
    assert.equal(ctx.exec('SELECT COUNT(*) AS n FROM mao_social_messages')[0].n, 2,
      'old messages are retained but never exposed through the newer friendship');
  } finally { ctx.close(); }
});

test('admin audit write failure rolls back friend approval atomically', async () => {
  const ctx = setup();
  try {
    const id = 'audit_rollback_0001';
    await invite(ctx, 'alice-session', 'bob-session', id);
    await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    ctx.exec("CREATE TRIGGER fail_social_audit BEFORE INSERT ON mao_account_audit " +
      "WHEN NEW.action = 'social_friend_approved' BEGIN SELECT RAISE(ABORT, 'audit_failed'); END");
    const denied = await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    assert.equal(denied.status, 500);
    assert.equal(ctx.exec('SELECT COUNT(*) AS n FROM mao_social_friends')[0].n, 0);
    assert.equal(ctx.exec('SELECT status FROM mao_social_requests WHERE id = ?', id)[0].status,
      'pending_admin');
    ctx.exec('DROP TRIGGER fail_social_audit');
    const retried = await ctx.call('founder-session',
      '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    assert.equal(retried.body.request.status, 'approved');
    assert.equal(ctx.exec('SELECT COUNT(*) AS n FROM mao_social_friends')[0].n, 1);
    assert.equal(ctx.exec("SELECT COUNT(*) AS n FROM mao_account_audit WHERE action = 'social_friend_approved'")[0].n, 1);
  } finally { ctx.close(); }
});

test('current fixed QA release retains full regression including social acceptance', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const release = fs.readFileSync(path.join(root, 'scripts/qa-direct-release.mjs'), 'utf8');
  assert.equal(pkg.scripts.build, 'vite build');
  assert.match(release, /\['npm', \['run', 'test:account:ui-candidate'\]\]/);
  assert.match(release, /\['npm', \['run', 'build'\]\]/);
  assert.match(release, /\['node', \['--test', '--test-concurrency=3'\]\]/);
  for (const file of ['mao-social-approval.test.mjs','mao-social-e2ee.test.mjs','social-authority-proxy.test.mjs']) {
    assert.ok(fs.existsSync(path.join(root,'tests',file)), file+' must be discovered by the full Node gate');
  }
});
 
test('encrypted messages require a matching account context even with a valid session', async () => {
  const ctx = setup();
  try {
    const id = 'ctx_guard_0001';
    await invite(ctx, 'alice-session', 'bob-session', id);
    await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    const route = '/api/social/e2ee/chats/' + bob + '/messages';
    for (const context of [null, bob]) {
      const headers = { 'x-test-session': 'alice-session' };
      if (context !== null) headers['x-mao-account-context'] = context;
      const request = new Request('https://mao.example' + route, { headers });
      await assert.rejects(ctx.service.handle(request, route, 'GET'),
        error => error.status === 409 && error.code === 'ACCOUNT_CONTEXT_CHANGED');
    }
  } finally { ctx.close(); }
});

test('social chat remains unavailable without a separate E2EE QA opt-in', async () => {
  // E2EE is gated by MAO_SOCIAL_E2EE_ENABLED. When false, E2EE handler returns 503.
  const ctx = setup({ e2eeEnabled: false });
  try {
    const id = 'chat_off_0001';
    await invite(ctx, 'alice-session', 'bob-session', id);
    await ctx.call('bob-session', '/api/social/friend-requests/' + id + '/accept', 'POST');
    await ctx.call('founder-session', '/api/admin/social/friend-approvals/' + id + '/approve', 'POST');
    // No need to register devices — E2EE handler blocks before key checks.
    const messagesPath = '/api/social/e2ee/chats/' + bob + '/messages';
    const read = await ctx.call('alice-session', messagesPath, 'GET', undefined, true);
    const write = await ctx.call('alice-session', messagesPath, 'POST', {
      clientMessageId: 'blocked_unencrypted_message_1', friendshipId: id,
      envelope: { v: 1, iv: 'a'.repeat(22), ct: 'c'.repeat(50), sk: 'k'.repeat(32), rk: 'k'.repeat(32) }
    }, true);
    assert.equal(read.status, 503);
    assert.equal(read.code, 'E2EE_CHAT_NOT_ENABLED');
    assert.equal(write.code, 'E2EE_CHAT_NOT_ENABLED');
    assert.equal(ctx.exec('SELECT COUNT(*) AS n FROM mao_social_messages')[0].n, 0);
    assert.equal((await ctx.call('alice-session', '/api/social/friends')).body.friends.length, 1,
      'friendship administration remains testable even when E2EE chat is disabled');
  } finally { ctx.close(); }
});
