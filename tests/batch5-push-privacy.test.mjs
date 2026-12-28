import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { buildOutboundPushPayload } from '../worker/lib/app.js';
import { applyMigrations } from '../worker/lib/migrations.js';
import { executeCloudTick } from '../worker/lib/cloud-role-executor.js';
import { createStore } from '../worker/lib/store.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const base = {
  characterId: 'role-1', serverMessageId: 'autonomy_msg_1234567890',
  timestamp: 1700000000000, accountId: 'MAO-ABCDEFGHIJKL',
  characterName: '小满', messageText: '今晚的月亮很好看 https://example.com/x'
};

test('B5-1 default payload shows character name and content, no URL', () => {
  const p = buildOutboundPushPayload(base);
  assert.equal(p.title, '小满');
  assert.match(p.body, /今晚的月亮很好看/);
  assert.doesNotMatch(JSON.stringify(p), /https?:|example\.com/);
  assert.equal(p.previewMode, 'full');
});

test('B5-2 name_only hides content; generic hides name and content', () => {
  const nameOnly = buildOutboundPushPayload({ ...base, previewMode: 'name_only' });
  assert.equal(nameOnly.title, '小满');
  assert.doesNotMatch(nameOnly.body, /月亮/);
  const generic = buildOutboundPushPayload({ ...base, previewMode: 'generic' });
  assert.equal(generic.title, 'Mao');
  assert.doesNotMatch(JSON.stringify(generic), /小满|月亮/);
  const invalid = buildOutboundPushPayload({ ...base, previewMode: 'bogus' });
  assert.equal(invalid.title, 'Mao', 'unknown mode fails closed to generic');
  assert.doesNotMatch(JSON.stringify(invalid), /小满|月亮/);
});

test('B5-3 manifest notification app name is Mao', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.name, 'Mao');
  assert.equal(manifest.short_name, 'Mao');
});

function loadServiceWorker({ accountActive = true } = {}) {
  const listeners = {};
  const shown = [];
  const resubscribed = [];
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    registration: {
      scope: 'https://mao.example/',
      showNotification: async (title, options) => { shown.push({ title, options }); },
      pushManager: {
        subscribe: async options => { resubscribed.push(options); return { endpoint: 'https://push.example/new' }; }
      }
    },
    clients: { matchAll: async () => [], openWindow: async () => null, claim: async () => {} },
    location: { origin: 'https://mao.example' },
    skipWaiting: async () => {}
  };
  const fetchMock = async () => ({
    ok: accountActive,
    json: async () => ({ account: { id: 'MAO-ABCDEFGHIJKL', status: 'active' } })
  });
  const context = {
    self, console, URL, fetch: fetchMock, setTimeout, clearTimeout,
    caches: { open: async () => ({ match: async () => null, put: async () => {}, delete: async () => {} }), keys: async () => [], delete: async () => true }
  };
  context.globalThis = context;
  new Script(read('sw.js'), { filename: 'sw.js' }).runInNewContext(context);
  async function push(payload) {
    let waited;
    listeners.push({ data: payload === null ? null : { json: () => payload }, waitUntil: p => { waited = p; } });
    await waited;
  }
  return { listeners, shown, resubscribed, push };
}

const chatPayload = {
  type: 'chat_message', accountId: 'MAO-ABCDEFGHIJKL', roleId: 'role-1',
  title: '小满', body: '今晚的月亮很好看', tag: 'maomao-chat-abc123',
  cloudInbox: true, previewMode: 'full'
};

test('B5-4 SW shows role name and content for cloud-generated messages', async () => {
  const sw = loadServiceWorker();
  await sw.push(chatPayload);
  assert.equal(sw.shown.length, 1);
  assert.equal(sw.shown[0].title, '小满');
  assert.match(sw.shown[0].options.body, /月亮/);
  assert.equal(sw.shown[0].options.renotify, false);
  assert.equal(sw.shown[0].options.tag, 'maomao-chat-abc123');
});

test('B5-5 SW re-crops by previewMode even if payload carries content', async () => {
  const sw = loadServiceWorker();
  await sw.push({ ...chatPayload, previewMode: 'name_only' });
  assert.equal(sw.shown[0].title, '小满');
  assert.doesNotMatch(sw.shown[0].options.body, /月亮/);
  const sw2 = loadServiceWorker();
  await sw2.push({ ...chatPayload, previewMode: 'generic' });
  assert.equal(sw2.shown[0].title, 'Mao');
  assert.doesNotMatch(JSON.stringify(sw2.shown[0]), /小满|月亮/);
});

test('B5-6 account mismatch shows only generic Mao notice, no role/content', async () => {
  const sw = loadServiceWorker({ accountActive: false });
  await sw.push(chatPayload);
  assert.equal(sw.shown.length, 1, 'userVisibleOnly: a visible notice is still required');
  assert.equal(sw.shown[0].title, 'Mao');
  assert.doesNotMatch(JSON.stringify(sw.shown[0]), /小满|月亮|role-1/);
});

test('B5-7 pushsubscriptionchange resubscribes with previous key', async () => {
  const sw = loadServiceWorker();
  assert.equal(typeof sw.listeners.pushsubscriptionchange, 'function');
  let waited;
  sw.listeners.pushsubscriptionchange({
    oldSubscription: { options: { applicationServerKey: new Uint8Array([1, 2, 3]) } },
    newSubscription: null,
    waitUntil: p => { waited = p; }
  });
  await waited;
  assert.equal(sw.resubscribed.length, 1);
  assert.equal(sw.resubscribed[0].userVisibleOnly, true);
});

test('B5-8 cloud executor stores character name in outbound payload', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const exec = (sql, ...args) => db.prepare(sql).all(...args);
  const timestamp = Date.now();
  applyMigrations(exec, timestamp);
  const account = 'MAO-CLOUDROLE0002';
  exec(`INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
    VALUES(?,'cloud-user2','cloud-user2','salt','hash','user','active',?,?,?)`, account, timestamp, timestamp, timestamp);
  exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
    VALUES('session2',?,'token',?,?,?)`, account, timestamp, timestamp + 300000, timestamp);
  exec("INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at) VALUES('device2','hash',?,?,?)", account, timestamp, timestamp);
  exec("INSERT INTO cloud_role_context VALUES (?,'role',1,2,'device2','session2','Fictional guide')", account);
  exec("INSERT INTO cloud_role_notification_names (account_id,character_id,character_name,updated_at) VALUES (?,'role','小满',?)", account, timestamp);
  exec(`INSERT INTO activity_queue (id,device_id,character_id,scheduled_at,payload_json,created_at,updated_at)
    VALUES('task1','device2','role',?,'{"contextVersion":2}',?,?)`, timestamp, timestamp, timestamp);
  await executeCloudTick({
    store: createStore(exec), now: () => timestamp,
    config: { leaseMs: 60000, tickLimit: 4, retryBackoffMs: [1000] },
    policy: () => ({ autonomyAllowed: true, characterState: 'active' }),
    env: {
      MAO_CLOUD_ROLE_EXECUTOR: 'true', MAO_CLOUD_ROLE_MODEL: '@cf/test-model',
      AI: { async run() { return { response: 'Good morning!' }; } }
    }
  });
  const rows = exec('SELECT payload_json FROM outbound_messages');
  assert.equal(rows.length, 1);
  const payload = JSON.parse(rows[0].payload_json);
  assert.equal(payload.characterName, '小满');
  assert.equal(payload.text, 'Good morning!');
});

test('B5-9 settings page exposes preview mode and client syncs it', () => {
  const html = read('settings/cloud-push.html');
  assert.match(html, /id="cloudPushPreviewMode"/);
  assert.match(html, /value="name_only"/);
  assert.match(html, /value="generic"/);
  const js = read('shared/js/cloud-push-client.js');
  assert.match(js, /\/api\/push\/preview-mode/);
  const app = read('worker/lib/app.js');
  assert.match(app, /'\/api\/push\/preview-mode'/);
});

test('B5-10 preview-mode API is device-authenticated and account-bound', async () => {
  const { createHarness, SENTINELS } = await import('./fixtures/admin-cloud-harness.mjs');
  const { createHash } = await import('node:crypto');
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const deviceId = 'batch5device0001batch5';
  const secret = 'batch5secret0001batch5secret0001batch5se';
  const hash = createHash('sha256')
    .update(`${SENTINELS.pepper}|${deviceId}|${secret}`).digest('hex');
  h.exec(`INSERT INTO devices (id, secret_hash, user_id, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)`, deviceId, hash, admin.accountId, h.clock.t, h.clock.t);
  const auth = { 'x-device-auth': deviceId + '.' + secret };
  const get = () => h.call('/api/push/preview-mode',
    { cookie: admin.cookie, accountId: admin.accountId, headers: auth });
  assert.equal((await get()).json.previewMode, 'full', 'default shows name and content');
  const put = await h.call('/api/push/preview-mode', {
    method: 'PUT', cookie: admin.cookie, accountId: admin.accountId,
    headers: auth, body: { previewMode: 'generic' }
  });
  assert.equal(put.status, 200);
  assert.equal((await get()).json.previewMode, 'generic');
  const bad = await h.call('/api/push/preview-mode', {
    method: 'PUT', cookie: admin.cookie, accountId: admin.accountId,
    headers: auth, body: { previewMode: 'everything' }
  });
  assert.equal(bad.status, 400);
  const anon = await h.call('/api/push/preview-mode',
    { cookie: admin.cookie, accountId: admin.accountId });
  assert.equal(anon.status, 401);
  const rows = h.exec('SELECT account_id, device_id, preview_mode FROM push_notification_preferences');
  assert.deepEqual(rows.map(r => ({ ...r })),
    [{ account_id: admin.accountId, device_id: deviceId, preview_mode: 'generic' }]);
});

/* ---- P1 remediation: cross-account cache, dual device_id, PUT failure ---- */

function loadPushClient({ accountId, saved, fetchImpl }) {
  const window = {
    location: { hostname: 'mao.example' },
    isSecureContext: true,
    __MAO_ACCOUNT_SCOPE__: { ready: true, accountId }
  };
  const localStorage = {
    getItem: k => (saved.has(k) ? saved.get(k) : null),
    setItem: (k, v) => saved.set(k, String(v)),
    removeItem: k => saved.delete(k),
    key: i => [...saved.keys()][i] ?? null,
    get length() { return saved.size; }
  };
  const document = {
    currentScript: { src: 'https://mao.example/shared/js/cloud-push-client.js' },
    querySelector: sel => sel.includes('mao-account-id')
      ? { content: window.__MAO_ACCOUNT_SCOPE__.accountId, getAttribute: () => window.__MAO_ACCOUNT_SCOPE__.accountId }
      : null,
    getElementById: () => null,
    addEventListener() {}
  };
  const context = {
    window, document, localStorage, URL, fetch: fetchImpl,
    navigator: { userAgent: 'test', maxTouchPoints: 0 },
    console: { warn() {} },
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    btoa: s => Buffer.from(s, 'binary').toString('base64')
  };
  new Script(read('shared/js/cloud-push-client.js'),
    { filename: 'cloud-push-client.js' }).runInNewContext(context);
  return window.MaomaoCloud;
}

test('B5-11 client preview cache is bound to account+device; legacy key purged; clearDevice clears it', async () => {
  const saved = new Map([
    ['cloud_push_preview_mode_v1', 'full'], // legacy unbound residue
    ['cloud_device_v1', JSON.stringify({ deviceId: 'device-shared-1', secret: 's'.repeat(32) })]
  ]);
  let serverMode = 'generic';
  const fetchImpl = async (path, init = {}) => {
    assert.match(path, /\/api\/push\/preview-mode$/);
    if (init.method === 'PUT') serverMode = JSON.parse(init.body).previewMode;
    return { ok: true, status: 200, json: async () => ({ ok: true, previewMode: serverMode }) };
  };
  const acctA = 'MAO-AAAAAAAAAAAA';
  const acctB = 'MAO-BBBBBBBBBBBB';
  // Account A explicitly chooses full on this browser/device.
  const clientA = loadPushClient({ accountId: acctA, saved, fetchImpl });
  await clientA.setPushPreviewMode('full');
  assert.equal(saved.has('cloud_push_preview_mode_v1'), false, 'legacy global key purged unread');
  const aKeys = [...saved.keys()].filter(k => k.startsWith('cloud_push_preview_mode_v2:'));
  assert.deepEqual(aKeys, [`cloud_push_preview_mode_v2:${acctA}:device-shared-1`]);
  // Account B on the same browser must not read A's cached full: with no
  // device-bound cache of its own it asks the server (generic).
  serverMode = 'generic';
  const clientB = loadPushClient({ accountId: acctB, saved, fetchImpl });
  assert.equal((await clientB.getPushPreviewMode()).previewMode, 'generic');
  assert.equal(saved.get(`cloud_push_preview_mode_v2:${acctB}:device-shared-1`), 'generic');
  assert.equal(saved.get(`cloud_push_preview_mode_v2:${acctA}:device-shared-1`), 'full',
    "B's sync does not touch A's bound cache");
  // clearDevice removes the device credential and every bound cache for it.
  clientB._internal.clearDevice();
  assert.equal(saved.has('cloud_device_v1'), false);
  assert.deepEqual([...saved.keys()].filter(k => k.startsWith('cloud_push_preview_mode_v2:')), []);
});

test('B5-12 PUT failure leaves local cache and selector tier unchanged (no silent widening)', async () => {
  const saved = new Map([
    ['cloud_device_v1', JSON.stringify({ deviceId: 'device-put-1', secret: 's'.repeat(32) })],
    ['cloud_push_preview_mode_v2:MAO-CCCCCCCCCCCC:device-put-1', 'generic']
  ]);
  const fetchImpl = async () => ({
    ok: false, status: 503,
    json: async () => ({ ok: false, error: { code: 'DOWN', message: '云端不可用' } })
  });
  const client = loadPushClient({ accountId: 'MAO-CCCCCCCCCCCC', saved, fetchImpl });
  await assert.rejects(client.setPushPreviewMode('full'), /云端不可用/);
  assert.equal(saved.get('cloud_push_preview_mode_v2:MAO-CCCCCCCCCCCC:device-put-1'), 'generic',
    'failed PUT must not cache the wider tier');
  // Selector rollback wiring is present in the change handler.
  const js = read('shared/js/cloud-push-client.js');
  assert.match(js, /previewModeSelect\.value = previous;/);
});

test('B5-13 subscribe seed never overwrites stored tier; dual device_id fails closed to generic', async () => {
  const { createHarness, SENTINELS } = await import('./fixtures/admin-cloud-harness.mjs');
  const { createHash } = await import('node:crypto');
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const mkDevice = id => {
    const secret = (id + '-secret').padEnd(40, 'x');
    const hash = createHash('sha256').update(`${SENTINELS.pepper}|${id}|${secret}`).digest('hex');
    h.exec(`INSERT INTO devices (id, secret_hash, user_id, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?)`, id, hash, admin.accountId, h.clock.t, h.clock.t);
    return { 'x-device-auth': id + '.' + secret };
  };
  const authA = mkDevice('batch5deviceA001batch5');
  const authB = mkDevice('batch5deviceB001batch5');
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/batch5-dual-device',
    expirationTime: null,
    keys: {
      p256dh: Buffer.from([4, ...Array(64).fill(9)]).toString('base64url'),
      auth: Buffer.from(Array(16).fill(11)).toString('base64url')
    }
  };
  const call = (path, headers, body) => h.call(path,
    { method: 'POST', cookie: admin.cookie, accountId: admin.accountId, headers, body });
  // Device A (settings client) chooses generic explicitly.
  const put = await h.call('/api/push/preview-mode', {
    method: 'PUT', cookie: admin.cookie, accountId: admin.accountId,
    headers: authA, body: { previewMode: 'generic' }
  });
  assert.equal(put.status, 200);
  // Device B (cloud-inbox identity, same browser) subscribes carrying a
  // stale 'full' seed: it must be ignored, B resolves generic.
  const sub = await call('/api/push/subscriptions', authB,
    { previewMode: 'full', subscription });
  assert.equal(sub.status, 200, sub.text);
  assert.equal(sub.json.previewMode, 'generic', 'dual device_id must not widen to full');
  const rows = h.exec('SELECT device_id, preview_mode FROM push_notification_preferences ORDER BY device_id');
  assert.deepEqual(rows.map(r => ({ ...r })),
    [{ device_id: 'batch5deviceA001batch5', preview_mode: 'generic' }],
    'seed created no row for device B and did not overwrite A');
  const getB = await h.call('/api/push/preview-mode',
    { cookie: admin.cookie, accountId: admin.accountId, headers: authB });
  assert.equal(getB.json.previewMode, 'generic');
  // Re-subscribing A with a stale full seed also cannot overwrite.
  const resub = await call('/api/push/subscriptions', authA,
    { previewMode: 'full', subscription: { ...subscription, endpoint: subscription.endpoint + '-a' } });
  assert.equal(resub.json.previewMode, 'generic');
});

test('B5-14 first-ever subscribe seed is stored; cloud-inbox backfills stored name', async () => {
  const { createHarness, SENTINELS } = await import('./fixtures/admin-cloud-harness.mjs');
  const { createHash } = await import('node:crypto');
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const deviceId = 'batch5deviceSeed01batch';
  const secret = 'seed-secret'.padEnd(40, 'y');
  const hash = createHash('sha256').update(`${SENTINELS.pepper}|${deviceId}|${secret}`).digest('hex');
  h.exec(`INSERT INTO devices (id, secret_hash, user_id, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)`, deviceId, hash, admin.accountId, h.clock.t, h.clock.t);
  const sub = await h.call('/api/push/subscriptions', {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId,
    headers: { 'x-device-auth': deviceId + '.' + secret },
    body: {
      previewMode: 'name_only',
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/batch5-seed',
        expirationTime: null,
        keys: {
          p256dh: Buffer.from([4, ...Array(64).fill(7)]).toString('base64url'),
          auth: Buffer.from(Array(16).fill(5)).toString('base64url')
        }
      }
    }
  });
  assert.equal(sub.status, 200, sub.text);
  assert.equal(sub.json.previewMode, 'name_only', 'explicit pre-enrollment choice seeds first row');
  const inbox = read('chat/chat/cloud-inbox.js');
  assert.match(inbox, /nameInput\.value = current\.characterName/);
  assert.match(inbox, /nameBackfilled \? '' : String\(current\.characterName/);
});
