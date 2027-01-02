import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function fixture(overrides = {}) {
  const requests = [];
  const window = {
    document: {querySelector: () => ({content: 'account-a'})},
    __MAO_ACCOUNT_SCOPE__: {ready:true, accountId:'account-a'},
    RoleWorldbookBindings: {filterBooks: () => ({ok:true, books:[]})},
    PhoneStorage: {
      getCharacters: () => [{id: 'a', name: '同名'}, {id: 'b', name: '同名'}],
      getWorldbooks: () => [],
      getMemories: () => [{sourceRoleId: 'b', text: 'OTHER_MEMORY'}, {text: 'UNOWNED_MEMORY'}],
      getChatHistory: () => [{privateFromGroup: true, text: 'PRIVATE_GROUP'}, {text: 'VISIBLE_CHAT'}],
      getMoments: () => [{authorId: 'me', content: 'PRIVATE_MOMENT'}],
      getFinanceRecords: () => [{title: 'PRIVATE_FINANCE', amount: 99}],
      ...overrides
    },
    PhoneAPI: {completeJSON: async (request) => { requests.push(request); return {ok: true}; }}
  };
  const localStorage = {getItem: () => null};
  for (const name of ['phone_context']) {
    runInNewContext(readFileSync('shared/js/phone/' + name + '.js', 'utf8'), {window, localStorage});
  }
  return {window, requests};
}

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

test('dynamic audiences require explicit visibility and every group viewer, and reflect revocation', () => {
  const window = {};
  runInNewContext(readFileSync('shared/js/phone/role-public-timeline.js', 'utf8'), {window});
  const post = {authorId: 'a', accountId: 'account-a', time: Date.now(), content: 'fixture'};
  let friends = true;
  const options = {accountId: 'account-a', viewerIds: ['b'], isFriend: () => friends};
  const collect = (extra, opts = options) => window.RolePublicTimeline.collectRolePublicMoments('a', [{...post, ...extra}], opts);
  assert.equal(collect({visibility: 'public'}).length, 1);
  assert.equal(collect({visibility: 'friends'}).length, 1);
  assert.equal(collect({visibility: 'friends', accountId: undefined}, {...options, accountId: undefined}).length, 0);
  assert.equal(collect({visibility: 'friends'}, {...options, viewerIds: []}).length, 0);
  assert.equal(collect({visibility: 'friends'}, {...options, isFriend: undefined}).length, 0);
  friends = false;
  assert.equal(collect({visibility: 'friends'}).length, 0);
  assert.equal(collect({visibility: 'custom', visibleTo: ['b']}).length, 1);
  assert.equal(collect({visibility: 'custom', visibleTo: ['b']}, {...options, viewerIds: ['b', 'c']}).length, 0);
  for (const extra of [{}, {visibility: 'private'}, {visibility: 'public', revoked: true},
    {visibility: 'public', deletedAt: Date.now()}, {visibility: 'public', authorId: 'b'},
    {visibility: 'public', accountId: 'account-b'}, {visibility: 'custom', visibleTo: 'b'}]) {
    assert.equal(collect(extra).length, 0);
  }
});

test('account and binding prerequisites are mandatory and stored roles are rechecked', () => {
  const {window} = fixture();
  const build = window.PhoneContext.buildPhoneRoleContext;
  const document = window.document;
  delete window.document;
  assert.throws(() => build('a', 'cafe'), /作用域/);
  window.document = document;
  const bridge = window.RoleWorldbookBindings;
  delete window.RoleWorldbookBindings;
  assert.throws(() => build('a', 'cafe'), /WORLD_BOOK_BINDINGS_UNAVAILABLE/);
  window.RoleWorldbookBindings = bridge;
  const pending = window.PhoneContext.prepareAppPrompt('a', 'cafe', 'fixture task');
  assert.ok(pending.ok);
  window.PhoneStorage.getCharacters = () => [{id:'a',name:'changed'}];
  assert.throws(() => pending.verify(), /CONTEXT_SOURCES_CHANGED/);
});

test('worldbook budget skips oversized entries and retains the stable order of complete entries', () => {
  const {window} = fixture();
  const result = window.PhoneContext.buildWorldbookInjectionText([{title: '书', entries: [
    {name: '末尾', position: 'back', content: '第三'},
    {name: '过长', position: 'front', content: '甲'.repeat(120)},
    {name: '靠前', position: 'front', content: '第一'},
    {name: '普通', content: '第二'},
    {name: '普通', content: '第二'}
  ]}], {maxChars: 50, maxEntries: 3});
  assert.equal(result, '【书 · 靠前】\n第一\n\n【书 · 普通】\n第二\n\n【书 · 末尾】\n第三');
});

test('friend audience accepts a scoped grant and rejects revoked, changed and mismatched grants', () => {
  const {window} = fixture();
  let grant = {accountId: 'account-a', authorRoleId: 'a', viewerRoleId: 'b',
    userAuthorized: true, status: 'accepted', version: 'revision-1'};
  const audience = window.PhoneContext.prepareFriendAudience((...ids) => {
    assert.deepEqual(ids, ['account-a', 'a', 'b']);
    return grant;
  });
  assert.equal(audience.isFriend('a', 'b'), true);
  assert.equal(audience.isFriend('a', 'unverified'), false);
  assert.doesNotThrow(() => audience.verify());
  grant = {...grant, version: 'revision-2'};
  assert.throws(() => audience.verify(), /FRIEND_AUDIENCE_CHANGED/);
  grant = {...grant, accountId: 'account-b'};
  assert.equal(audience.isFriend('a', 'b'), false);
  grant = {...grant, accountId: 'account-a', revoked: true};
  assert.equal(audience.isFriend('a', 'b'), false);
  assert.equal(window.PhoneContext.prepareFriendAudience().isFriend('a', 'b'), false);
});

test('live role context excludes unowned memories, private group content and unauthorized snapshots', () => {
  const {window} = fixture();
  const prompt = window.PhoneContext.buildPhoneRoleContext('a', 'cafe');
  assert.match(prompt, /VISIBLE_CHAT/);
  assert.doesNotMatch(prompt, /OTHER_MEMORY|UNOWNED_MEMORY|PRIVATE_GROUP|PRIVATE_MOMENT|PRIVATE_FINANCE/);
});

test('live context refuses corrupted required sources and wrong account scope', () => {
  for (const source of ['getWorldbooks', 'getChatHistory', 'getMemories']) {
    const {window} = fixture({result: {[source]: () => ({ok: false, error: {code: 'CORRUPT_DATA'}})}});
    assert.throws(() => window.PhoneContext.prepareAppPrompt('a', 'cafe', 'task'), /无法读取/);
  }
  const {window} = fixture();
  window.__MAO_ACCOUNT_SCOPE__ = {ready: true, accountId: 'account-b'};
  assert.throws(() => window.PhoneContext.buildPhoneRoleContext('a', 'cafe'), /作用域/);
});

test('prepared app prompt fits the request budget and oversized required text is refused', () => {
  const {window} = fixture({getChatHistory: () => [{text: '😀'.repeat(28000)}]});
  const prepared = window.PhoneContext.prepareAppPrompt('a', 'cafe', 'fixture task');
  assert.equal(prepared.ok, true);
  assert.ok(prepared.text.includes('fixture task'));
  assert.match(prepared.text, /姓名：同名/);
  assert.ok(Array.from(prepared.text).length <= 24000);
  assert.equal(prepared.text.isWellFormed(), true);
  const oversized = window.PhoneContext.prepareAppPrompt('a', 'cafe', '巨'.repeat(25000));
  assert.equal(oversized.ok, false);
  assert.equal(oversized.code, 'REQUIRED_PROMPT_TOO_LONG');
});

test('budgetPrompt never truncates required text and skips oversized optional parts', () => {
  const {window} = fixture();
  const required = 'REQUIRED_TASK';
  const out = window.PhoneContext.budgetPrompt(required, ['OPTIONAL_A', 'x'.repeat(30000), 'OPTIONAL_B'], 0);
  assert.equal(out.ok, true);
  assert.ok(out.text.endsWith(required));
  assert.ok(out.text.includes('OPTIONAL_A'));
  assert.ok(out.text.includes('OPTIONAL_B'));
  assert.ok(!out.text.includes('x'.repeat(100)));
  assert.equal(out.budget.truncated, 30000);
  const reserved = window.PhoneContext.budgetPrompt('y'.repeat(100), [], 23950);
  assert.equal(reserved.ok, false);
  assert.equal(reserved.code, 'REQUIRED_PROMPT_TOO_LONG');
});

test('wallet context permission is scoped to account and role and rechecked on read', () => {
  const {window} = fixture();
  const store = new Map();
  window.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  assert.equal(window.PhoneContext.getWalletContextPermission('a'), false);
  assert.equal(window.PhoneContext.setWalletContextPermission('a', true), true);
  assert.equal(window.PhoneContext.getWalletContextPermission('a'), true);
  assert.equal(window.PhoneContext.getWalletContextPermission('b'), false);
  assert.equal(window.PhoneContext.setWalletContextPermission('missing-role', true), false);
  assert.equal(window.PhoneContext.setWalletContextPermission('a', 'yes'), false);
  window.__MAO_ACCOUNT_SCOPE__ = {ready: true, accountId: 'account-b'};
  assert.equal(window.PhoneContext.getWalletContextPermission('a'), null);
  assert.equal(window.PhoneContext.setWalletContextPermission('a', false), false);
});

test('fitChatMessages drops only unique optional sections and keeps the latest turn', () => {
  const {window} = fixture();
  window.PhoneAPI.validateMessages = messages =>
    JSON.stringify(messages).length <= 400 ? {ok: true} : {ok: false, code: 'FINAL_PAYLOAD_BUDGET'};
  const section = 'OPTIONAL_SECTION_' + 's'.repeat(300);
  const withSection = [
    {role: 'system', content: 'CONTRACT ' + section + ' END'},
    {role: 'user', content: 'latest question'},
  ];
  assert.equal(window.PhoneContext.fitChatMessages(withSection, {}, [section]).ok, true);
  assert.equal(withSection[0].content, 'CONTRACT  END');
  assert.equal(withSection[1].content, 'latest question');
  const history = [
    {role: 'system', content: 'CONTRACT'},
    {role: 'user', content: 'old ' + 'o'.repeat(300)},
    {role: 'assistant', content: 'old reply'},
    {role: 'user', content: 'newest question'},
  ];
  assert.equal(window.PhoneContext.fitChatMessages(history, {}, []).ok, true);
  assert.deepEqual(history.map(m => m.content), ['CONTRACT', 'newest question']);
  window.PhoneAPI.validateMessages = undefined;
  const unavailable = window.PhoneContext.checkFinalMessages([], {});
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, 'REQUEST_GATE_UNAVAILABLE');
});
