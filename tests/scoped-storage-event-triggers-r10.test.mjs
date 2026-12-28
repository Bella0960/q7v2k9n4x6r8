import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// R10: remaining cross-tab storage listeners registered in legacy-r9
// (group settings home + chat list page). Ordinary accounts currently get a
// double account-scope prefix on physical keys; both listeners must decode
// through the shared policy helper, ignore other accounts, and keep working
// with single-prefix keys after the rescue migration.

const ACCOUNT = 'MAO-ABCDEFGHIJKL';
const PREFIX = '__mao_account_v1__' + encodeURIComponent(ACCOUNT) + '__';
const OTHER = '__mao_account_v1__MAO-ZZZZZZZZZZZZ__';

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

test('group settings storage listener decodes scoped keys', () => {
  const source = readFileSync(new URL('../shared/js/group-settings-home.js', import.meta.url), 'utf8');
  const match = source.match(/root\.addEventListener\('storage', function \(event\) \{[\s\S]*?\n    \}\);/);
  assert.ok(match, 'storage listener found');
  const policy = loadPolicy({ accountId: ACCOUNT, role: 'user', ready: true });
  let handler = null;
  let renders = 0;
  runInNewContext(match[0], {
    root: { addEventListener: (type, cb) => { handler = cb; }, ChatMessagePolicy: policy },
    gid: 'g1',
    render: () => { renders++; },
  });
  handler({ key: OTHER + OTHER + 'phone_groups' });
  handler({ key: 'phone_groups' });
  assert.equal(renders, 0, 'foreign/raw keys ignored for scoped user');
  handler({ key: PREFIX + PREFIX + 'phone_groups' });
  handler({ key: PREFIX + 'chat_pin_g1' });
  handler({ key: PREFIX + PREFIX + 'chat_pin_other' });
  assert.equal(renders, 2, 'own double/single prefix keys render, other group pin does not');
});

test('chat list storage listener decodes scoped keys', () => {
  const source = readFileSync(new URL('../chat/chat/chat.html', import.meta.url), 'utf8');
  const match = source.match(/window\.addEventListener\('storage', function\(event\) \{[\s\S]*?\n    \}\);/);
  assert.ok(match, 'storage listener found');
  const policy = loadPolicy({ accountId: ACCOUNT, role: 'user', ready: true });
  let handler = null;
  let profiles = 0;
  let lists = 0;
  runInNewContext(match[0], {
    window: {
      addEventListener: (type, cb) => { handler = cb; },
      ChatMessagePolicy: policy,
    },
    PROFILE_KEY: 'myProfile',
    CHARACTERS_KEY: 'ai_custom_characters',
    renderProfile: () => { profiles++; },
    renderChatList: () => { lists++; },
  });
  handler({ key: OTHER + OTHER + 'myProfile' });
  handler({ key: OTHER + OTHER + 'phone_groups' });
  handler({ key: 'myProfile' });
  assert.deepEqual([profiles, lists], [0, 0], 'foreign/raw keys ignored for scoped user');
  handler({ key: PREFIX + PREFIX + 'myProfile' });
  handler({ key: PREFIX + PREFIX + 'ai_custom_characters' });
  handler({ key: PREFIX + 'phone_groups' });
  handler({ key: PREFIX + PREFIX + 'chat_lastread_r1' });
  handler({ key: PREFIX + PREFIX + 'chat_group_read_g1' });
  handler({ key: PREFIX + PREFIX + 'chat_history_r1' });
  handler({ key: null });
  assert.deepEqual([profiles, lists], [1, 6], 'own scoped keys and clear-all refresh');
});
