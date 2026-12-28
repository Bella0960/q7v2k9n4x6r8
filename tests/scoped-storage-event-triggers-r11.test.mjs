import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

// R11 residual closeout: same-class storage listeners left after r9/r10.
// - cloud-push-client role-preview name refresh only accepted a SINGLE
//   account-scope prefix, so ordinary accounts (double prefix until the
//   rescue migration) never refreshed cross-tab.
// - cloud context flush accepted the raw pending key for scoped users and
//   ignored scope.ready, unlike notifier/policy (review-r10 P3).
// - chat-v21-bridge moments card only listened for the raw 'moments' key.
// All three must decode own-prefix (one or more layers) only, reject other
// accounts and scoped raw keys, and keep single-prefix behaviour after the
// rescue migration.

const ACCOUNT = 'MAO-ABCDEFGHIJKL';
const PREFIX = '__mao_account_v1__' + encodeURIComponent(ACCOUNT) + '__';
const OTHER = '__mao_account_v1__MAO-ZZZZZZZZZZZZ__';

function loadPolicy(scope) {
  const source = readFileSync(new URL('../shared/js/phone/chat-message-policy.js', import.meta.url), 'utf8');
  const window = { __MAO_ACCOUNT_SCOPE__: scope };
  runInNewContext(source, { window });
  return window.ChatMessagePolicy;
}

test('cloud role-preview storage listener decodes own prefix layers', () => {
  const source = readFileSync(new URL('../shared/js/cloud-push-client.js', import.meta.url), 'utf8');
  const helper = source.match(/function decodeOwnStorageKey\(key\) \{[\s\S]*?\n  \}/);
  assert.ok(helper, 'decodeOwnStorageKey helper found');
  const listener = source.match(/global\.addEventListener\?\.\('storage',function\(e\)\{[^\n]*\}\);/);
  assert.ok(listener, 'role-preview storage listener found');
  let handler = null;
  let refreshes = 0;
  const global = {
    __MAO_ACCOUNT_SCOPE__: { ready: true, accountId: ACCOUNT, role: 'user' },
    addEventListener: (type, cb) => { handler = cb; },
  };
  runInNewContext(helper[0] + '\n' + listener[0], {
    global,
    rolePreviewOwner: () => ACCOUNT,
    refreshRolePreviewNames: () => { refreshes++; },
  });
  handler({ key: OTHER + OTHER + 'ai_custom_characters' });
  handler({ key: 'ai_custom_characters' });
  handler({ key: null });
  assert.equal(refreshes, 0, 'foreign/raw/null keys ignored for scoped user');
  handler({ key: PREFIX + 'ai_custom_characters' });
  handler({ key: PREFIX + PREFIX + 'ai_custom_characters' });
  assert.equal(refreshes, 2, 'own single/double prefix keys refresh');
});

test('cloud context flush rejects scoped raw key and unready scope', async () => {
  const source = readFileSync(new URL('../shared/js/cloud-push-client.js', import.meta.url), 'utf8');
  const values = new Map([['cloud_device_v1', JSON.stringify({ deviceId: 'synthetic-device', secret: 's'.repeat(40) })]]);
  const events = [];
  const winEvents = new Map();
  const document = {
    currentScript: { src: 'https://fixture.test/shared/js/cloud-push-client.js' },
    visibilityState: 'visible',
    addEventListener() {}, removeEventListener() {},
  };
  const storage = {
    getItem: k => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: k => values.delete(k),
    get length() { return values.size; },
    key: i => [...values.keys()][i],
  };
  const fetch = async path => {
    events.push(path);
    return { ok: true, json: async () => path === '/api/presence/config'
      ? { ok: true, heartbeatTtlMs: 9000, leaseDurationMs: 12000 } : { ok: true } };
  };
  const scope = { ready: true, accountId: ACCOUNT, role: 'user' };
  const window = {
    document, navigator: {}, crypto: webcrypto, AbortController,
    __MAO_ACCOUNT_SCOPE__: scope,
    addEventListener(k, f) { winEvents.set(k, f); },
    removeEventListener(k) { winEvents.delete(k); },
    setInterval() { return 1; }, clearInterval() {},
  };
  runInNewContext(source, { window, document, navigator: window.navigator, localStorage: storage, URL, fetch, console: { warn() {} } });
  const flush = () => new Promise(r => setImmediate(r));
  const manager = await window.MaomaoCloud.startCharacterPresence('role', () => true);
  await flush();
  const pendingKey = 'cloud_context_pending_v1:role';
  values.set(pendingKey, 'synthetic-event-1');
  events.length = 0;
  winEvents.get('storage')({ key: pendingKey, newValue: 'synthetic-event-1' });
  await flush();
  assert.deepEqual(events, [], 'raw pending key ignored for scoped user');
  scope.ready = false;
  winEvents.get('storage')({ key: PREFIX + PREFIX + pendingKey, newValue: 'synthetic-event-1' });
  await flush();
  assert.deepEqual(events, [], 'unready scope does not flush');
  scope.ready = true;
  winEvents.get('storage')({ key: PREFIX + pendingKey, newValue: 'synthetic-event-1' });
  await flush();
  assert.deepEqual(events, ['/api/characters/role/context-version'], 'single-prefix key flushes after rescue');
  manager.stop();
});

test('bridge moments storage listener decodes scoped keys', () => {
  const source = readFileSync(new URL('../shared/js/chat-v21-bridge.js', import.meta.url), 'utf8');
  const match = source.match(/window\.addEventListener\('storage', function \(event\) \{\n(?:.*\n)*?    \}\);/);
  assert.ok(match, 'moments storage listener found');
  for (const withPolicy of [true, false]) {
    let handler = null;
    let renders = 0;
    const scope = { ready: true, accountId: ACCOUNT, role: 'user' };
    const window = {
      __MAO_ACCOUNT_SCOPE__: scope,
      ChatMessagePolicy: withPolicy ? loadPolicy(scope) : undefined,
      addEventListener: (type, cb) => { handler = cb; },
    };
    runInNewContext(match[0], {
      window, MOMENTS_KEY: 'moments', renderMomentCard: () => { renders++; },
    });
    handler({ key: OTHER + OTHER + 'moments' });
    handler({ key: 'moments' });
    handler({ key: null });
    assert.equal(renders, 0, `foreign/raw/null ignored (policy=${withPolicy})`);
    handler({ key: PREFIX + PREFIX + 'moments' });
    handler({ key: PREFIX + 'moments' });
    assert.equal(renders, 2, `own double/single prefix renders (policy=${withPolicy})`);
  }
});
