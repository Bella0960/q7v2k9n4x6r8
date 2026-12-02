import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function fixture(overrides = {}) {
  const requests = [];
  const window = {
    PhoneStorage: {
      getCharacters: () => [{id: 'a', name: '同名'}, {id: 'b', name: '同名'}],
      getWorldbooks: () => [],
      getMemories: () => [{sourceRoleId: 'b', text: 'OTHER_MEMORY'}, {text: 'UNOWNED_MEMORY'}],
      getChatHistory: () => [{privateFromGroup: true, text: 'PRIVATE_GROUP'}, {text: 'VISIBLE_CHAT'}],
      getMoments: () => [{authorId: 'me', content: 'PRIVATE_MOMENT'}],
      getFinanceRecords: () => [{title: 'PRIVATE_FINANCE', amount: 99}],
      ...overrides
    },
    PhoneApps: {get: () => ({name: 'fixture', jsonSchema: '{}'})},
    PhoneAPI: {completeJSON: async (request) => { requests.push(request); return {ok: true}; }}
  };
  const localStorage = {getItem: () => null};
  for (const name of ['phone_context', 'phone_engine']) {
    runInNewContext(readFileSync('shared/js/phone/' + name + '.js', 'utf8'), {window, localStorage});
  }
  return {window, requests};
}

test('actual PhoneEngine prompt excludes unowned memories, private group content and unauthorized snapshots', async () => {
  const {window, requests} = fixture();
  await window.PhoneEngine.refreshApp({contactId: 'a', appId: 'cafe'});
  assert.equal(requests.length, 1);
  assert.match(requests[0].user, /VISIBLE_CHAT/);
  assert.doesNotMatch(requests[0].user, /OTHER_MEMORY|UNOWNED_MEMORY|PRIVATE_GROUP|PRIVATE_MOMENT|PRIVATE_FINANCE/);
});

test('scoped old memory remains usable and explicit ownership conflicts are excluded', () => {
  const {window} = fixture({result: {
    getMemories: () => ({ok: true, meta: {source: 'chat_memories_a'}, value: [
      'SCOPED_LEGACY', {sourceRoleId: 'b', text: 'CONFLICT'}, {sourceRoleId: 'a', text: 'EXPLICIT_OWNER'}
    ]})
  }});
  const prompt = window.PhoneContext.buildPhoneRoleContext('a', 'cafe');
  assert.match(prompt, /SCOPED_LEGACY/);
  assert.match(prompt, /EXPLICIT_OWNER/);
  assert.doesNotMatch(prompt, /CONFLICT/);
});

test('shared engine refuses corrupted required sources, wrong account and missing schema before calling models', async () => {
  const options = {contactId: 'a', appId: 'cafe'};
  for (const source of ['getWorldbooks', 'getChatHistory', 'getMemories']) {
    const {window, requests} = fixture({result: {[source]: () => ({ok: false, error: {code: 'CORRUPT_DATA'}})}});
    await assert.rejects(window.PhoneEngine.refreshApp(options));
    assert.equal(requests.length, 0);
  }
  const {window, requests} = fixture();
  window.document = {querySelector: () => ({content: 'account-a'})};
  window.__MAO_ACCOUNT_SCOPE__ = {ready: true, accountId: 'account-b'};
  await assert.rejects(window.PhoneEngine.refreshApp(options), /作用域/);
  window.__MAO_ACCOUNT_SCOPE__.accountId = 'account-a';
  window.PhoneApps.get = () => ({name: 'missing schema'});
  await assert.rejects(window.PhoneEngine.refreshApp(options), /schema/);
  assert.equal(requests.length, 0);
});

test('speaker binding failures cannot reuse a stale dossier mount', () => {
  const window = {RoleWorldbookBindings: {read: () => ({ok: false})}};
  runInNewContext(readFileSync('shared/js/phone/chat-role-context.js', 'utf8'), {window});
  const select = window.MAOMAOChatRoleContext.selectWorldbooksForGroupSpeaker;
  const books = [{id: 'own'}, {id: 'other'}];
  const role = {id: 'a', worldBookIds: ['other']};
  assert.throws(() => select(books, [], role), /speaker-worldbook-storage/);
  window.RoleWorldbookBindings.read = () => ({ok: true, ids: ['own']});
  assert.deepEqual(Array.from(select(books, [], role), book => book.id), ['own']);
});

test('shared context never defaults to global lore and bounds Unicode context', () => {
  const {window} = fixture({
    getWorldbooks: () => [{id: 'g', scope: 'global', content: 'UNMOUNTED_GLOBAL'}],
    getChatHistory: () => [{text: 'VISIBLE_CHAT'}]
  });
  assert.doesNotMatch(window.PhoneContext.buildPhoneRoleContext('a', 'cafe'), /UNMOUNTED_GLOBAL/);
  const large = fixture({getCharacters: () => [{id: 'a', persona: '😀'.repeat(20000)}]});
  const context = large.window.PhoneContext.buildPhoneRoleContext('a', 'cafe');
  assert.equal(Array.from(context).length, 16000);
  assert.equal(context.isWellFormed(), true);
});

test('live binding bridge and resolver use the same persisted mounts', () => {
  const data = new Map([
    ['ai_custom_characters', JSON.stringify([{id: 'a', worldBookIds: ['a1']}])],
    ['chat_worldbooks_a', '[]']
  ]);
  const localStorage = {getItem: key => data.get(key) ?? null};
  const window = {localStorage};
  for (const name of ['role-worldbook-bindings', 'worldbook-resolver']) {
    runInNewContext(readFileSync('shared/js/phone/' + name + '.js', 'utf8'), {window, localStorage});
  }
  const books = [{id: 'a1'}, {id: 'a1'}, {id: 'g', scope: 'global'}];
  for (const mount of ['[]', '["a1"]', '{broken']) {
    data.set('chat_worldbooks_a', mount);
    const direct = window.RoleWorldbookBindings.filterBooks('a', books);
    const adapted = window.WorldbookResolver.resolve({contactId: 'a', books});
    assert.equal(adapted.ok, direct.ok);
    assert.deepEqual(Array.from(adapted.books, item => item.id),
      Array.from(direct.books || [], item => item.id));
  }
});

test('saved source API validates group membership before resolving lore', () => {
  const window = {};
  runInNewContext(readFileSync('shared/js/phone/chat-role-context.js', 'utf8'), {window});
  const build = window.MAOMAOChatRoleContext.buildSavedSourceEnvelope;
  const result = build({storage: {getItem() { assert.fail('read before membership check'); }},
    role: {id: 'outsider'}, group: {id: 'g', members: [{id: 'speaker'}]}});
  assert.equal(result.ok, false);
  assert.equal(result.code, 'group-speaker');
});
