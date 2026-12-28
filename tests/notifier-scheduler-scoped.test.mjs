import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Ordinary accounts currently receive a double account-scope prefix on
// physical storage keys (worker double injection, rescue pending approval).
// Cross-tab storage events therefore carry the double-prefixed key. The
// unread path already decodes repeated prefixes; the proactive/follow-up
// triggers and the cloud context flush trigger must do the same, while
// still ignoring another account's namespace. Single-prefix keys (post
// rescue) must keep working.

const ACCOUNT = 'MAO-ABCDEFGHIJKL';
const PREFIX = '__mao_account_v1__' + encodeURIComponent(ACCOUNT) + '__';
const OTHER = '__mao_account_v1__MAO-ZZZZZZZZZZZZ__';

test('notifier proactive/follow-up triggers decode scoped storage keys', async () => {
  const source = readFileSync(new URL('../shared/js/chat-notifier.js', import.meta.url), 'utf8');
  const handlers = {};
  const data = new Map([
    ['ai_custom_characters', JSON.stringify([{ id: 'r', name: '角色' }])],
    ['cloud_devices', JSON.stringify({ contact: true })],
    ['chat_history_r', '[]'],
  ]);
  let proactiveReads = 0;
  let lockRequests = 0;
  const window = {
    addEventListener: (type, cb) => (handlers[type] ||= []).push(cb),
    __MAO_ACCOUNT_SCOPE__: { accountId: ACCOUNT, role: 'user', ready: true },
    navigator: {
      locks: {
        request: async (name, opts, cb) => { lockRequests++; return cb({ name }); },
      },
    },
  };
  const context = {
    window,
    navigator: window.navigator,
    document: {
      readyState: 'complete',
      visibilityState: 'visible',
      hidden: false,
      querySelector: sel => sel.includes('mao-account-id') ? { content: ACCOUNT } : null,
      getElementById: () => null,
      createElement: () => ({ classList: { remove() {} }, addEventListener() {}, style: {} }),
      head: { appendChild() {} },
      body: { appendChild() {} },
    },
    location: { pathname: '/chat/v21/home.html' },
    localStorage: {
      getItem: key => {
        if (key === 'chat_proactive_request_lock') proactiveReads++;
        return data.get(key) ?? null;
      },
      setItem: (key, val) => data.set(key, val),
    },
    sessionStorage: { getItem: () => null, setItem() {} },
    setInterval: () => 1,
    setTimeout: () => 1,
    clearTimeout() {},
    requestAnimationFrame() {},
    console: { warn() {}, error() {} },
  };
  runInNewContext(source, context);
  const flush = () => new Promise(r => setImmediate(r));
  await flush();
  const dispatch = event => (handlers.storage || []).forEach(fn => fn(event));

  // Another account's namespace must not trigger anything.
  proactiveReads = 0; lockRequests = 0;
  dispatch({ key: OTHER + OTHER + 'chat_proactive_contact_r', newValue: 'true' });
  dispatch({ key: OTHER + OTHER + 'chat_history_r', newValue: '[]' });
  await flush();
  assert.equal(proactiveReads, 0, 'foreign proactive key ignored');
  assert.equal(lockRequests, 0, 'foreign history key ignored');

  // Double-prefix (current ordinary-account physical key) must trigger.
  dispatch({ key: PREFIX + PREFIX + 'chat_proactive_contact_r', newValue: 'true' });
  await flush();
  assert.ok(proactiveReads > 0, 'double-prefix proactive key triggers check');

  lockRequests = 0;
  dispatch({ key: PREFIX + PREFIX + 'chat_followup_enabled_r', newValue: 'true' });
  await flush();
  assert.ok(lockRequests > 0, 'double-prefix follow-up key triggers check');

  // Single-prefix (post-rescue physical key) must keep triggering.
  proactiveReads = 0;
  dispatch({ key: PREFIX + 'chat_proactive_contact_r', newValue: 'true' });
  await flush();
  assert.ok(proactiveReads > 0, 'single-prefix proactive key triggers check');

  lockRequests = 0;
  dispatch({ key: PREFIX + 'phone_groups', newValue: '[]' });
  await flush();
  assert.ok(lockRequests > 0, 'single-prefix phone_groups triggers follow-up check');
});

test('isChatHistoryStorageKey accepts single/double own prefix only', () => {
  const source = readFileSync(new URL('../shared/js/phone/chat-message-policy.js', import.meta.url), 'utf8');
  const window = { __MAO_ACCOUNT_SCOPE__: { accountId: ACCOUNT, role: 'user', ready: true } };
  runInNewContext(source, { window });
  const isKey = window.ChatMessagePolicy.isChatHistoryStorageKey;
  assert.equal(isKey(PREFIX + 'chat_history_r', 'r'), true);
  assert.equal(isKey(PREFIX + PREFIX + 'chat_history_r', 'r'), true);
  assert.equal(isKey(PREFIX + PREFIX + 'chat_history_r'), true);
  assert.equal(isKey(PREFIX + PREFIX + 'chat_history_other', 'r'), false);
  assert.equal(isKey(OTHER + OTHER + 'chat_history_r', 'r'), false);
  assert.equal(isKey('chat_history_r', 'r'), false, 'raw key not accepted for scoped user');
  assert.equal(isKey(PREFIX + PREFIX + 'chat_lastread_r', 'r'), false);
  assert.equal(isKey(null, 'r'), false);
});
function loadPolicy(scope) {
  const source = readFileSync(new URL('../shared/js/phone/chat-message-policy.js', import.meta.url), 'utf8');
  const window = { __MAO_ACCOUNT_SCOPE__: scope };
  runInNewContext(source, { window });
  return window.ChatMessagePolicy;
}

test('decodeScopedStorageKey decodes own single/double prefix only', () => {
  const policy = loadPolicy({ accountId: ACCOUNT, role: 'user', ready: true });
  assert.equal(typeof policy.decodeScopedStorageKey, 'function');
  assert.equal(policy.decodeScopedStorageKey(PREFIX + 'phone_groups'), 'phone_groups');
  assert.equal(policy.decodeScopedStorageKey(PREFIX + PREFIX + 'chat_pin_g1'), 'chat_pin_g1');
  assert.equal(policy.decodeScopedStorageKey(OTHER + OTHER + 'phone_groups'), '');
  assert.equal(policy.decodeScopedStorageKey(PREFIX + OTHER + 'phone_groups'), '');
  assert.equal(policy.decodeScopedStorageKey('phone_groups'), '', 'raw key not accepted for scoped user');
  assert.equal(policy.decodeScopedStorageKey(null), '');
  assert.equal(policy.decodeScopedStorageKey(undefined), '');

  const admin = loadPolicy({ accountId: ACCOUNT, role: 'super_admin', ready: true });
  assert.equal(admin.decodeScopedStorageKey('phone_groups'), 'phone_groups');
  assert.equal(admin.decodeScopedStorageKey(OTHER + 'phone_groups'), '');

  const notReady = loadPolicy({ accountId: ACCOUNT, role: 'user', ready: false });
  assert.equal(notReady.decodeScopedStorageKey(PREFIX + PREFIX + 'phone_groups'), '');
});
