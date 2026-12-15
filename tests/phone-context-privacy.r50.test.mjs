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

test('shared context never defaults to global lore or silently truncates required Unicode identity', () => {
  const {window} = fixture({
    getWorldbooks: () => [{id: 'g', scope: 'global', content: 'UNMOUNTED_GLOBAL'}],
    getChatHistory: () => [{text: 'VISIBLE_CHAT'}]
  });
  assert.doesNotMatch(window.PhoneContext.buildPhoneRoleContext('a', 'cafe'), /UNMOUNTED_GLOBAL/);
  const persona = '😀'.repeat(20000) + '末尾身份标记';
  const large = fixture({getCharacters: () => [{id: 'a', persona, speechStyle:'旧版语气'}]});
  const context = large.window.PhoneContext.buildPhoneRoleContext('a', 'letters');
  assert.ok(context.includes(persona));
  assert.match(context, /语气风格：旧版语气/);
  assert.doesNotMatch(context, /VISIBLE_CHAT/);
  assert.equal(context.isWellFormed(), true);
  const huge = fixture({getCharacters: () => [{id: 'a', persona:'😀'.repeat(24001)}],
    getChatHistory: () => { assert.fail('oversized required identity must stop before optional source reads'); }});
  for (const split of [false, true]) assert.throws(
    () => huge.window.PhoneContext.buildPhoneRoleContext('a','letters',split),
    error => error.code === 'REQUIRED_PROMPT_TOO_LONG');
  const duplicate = fixture({getCharacters: () => [{id:'a',persona:'one'},{id:'a',persona:'two'}]});
  assert.throws(() => duplicate.window.PhoneContext.buildPhoneRoleContext('a','letters'), /未找到角色/);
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

test('every registered app and refreshAll fit the actual request budget', async () => {
  const {window, requests} = fixture({getChatHistory: () => [{text: '😀'.repeat(28000)}]});
  runInNewContext(readFileSync('shared/js/phone/phone_apps.js', 'utf8'), {window, console});
  const apps = window.PhoneApps;
  // The engine captures the registry when it loads.
  runInNewContext(readFileSync('shared/js/phone/phone_engine.js', 'utf8'), {window});
  for (const app of apps.list()) {
    await window.PhoneEngine.refreshApp({contactId: 'a', appId: app.id});
    assert.ok(requests.at(-1).user.includes(app.jsonSchema));
  }
  await window.PhoneEngine.refreshAll({contactId: 'a'});
  for (const app of apps.list()) {
    assert.ok(requests.at(-1).user.includes(app.jsonSchema));
    assert.ok(requests.at(-1).user.includes(app.prompt));
  }
  assert.equal(requests.length, apps.list().length + 1);
  for (const {user} of requests) {
    assert.ok(Array.from(user).length <= 24000);
    assert.ok(user.isWellFormed());
    assert.match(user, /姓名：同名/);
  }
  const {window: invalid, requests: blocked} = fixture();
  invalid.PhoneApps.get = () => ({name: 'oversize', jsonSchema: '巨'.repeat(25000)});
  await assert.rejects(invalid.PhoneEngine.refreshApp({contactId: 'a', appId: 'cafe'}), /REQUIRED_PROMPT_TOO_LONG/);
  assert.equal(blocked.length, 0);
});

test('wallet grants are scoped, projected and checked again before model dispatch', async () => {
  const {window, requests} = fixture();
  const store = new Map();
  window.document = {querySelector: () => ({content: 'account-a'})};
  window.__MAO_ACCOUNT_SCOPE__ = {ready: true, accountId: 'account-a'};
  window.localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  const opts = {contactId: 'a', appId: 'cafe', includeWallet: true};
  await assert.rejects(window.PhoneEngine.refreshApp(opts), /WALLET_PERMISSION_REQUIRED/);
  assert.equal(window.PhoneContext.setWalletContextPermission('a', true), true);
  store.set('workData', JSON.stringify({balance: 888, history: []}));
  await assert.rejects(window.PhoneEngine.refreshApp(opts), /WALLET_SCOPE_UNVERIFIED/);
  store.set('workData', JSON.stringify({accountId: 'account-a', balance: 888, history: [
    {roleId: 'a', type: 'expense', note: 'SENSITIVE', card: 'CARD', recipient: 'RECIPIENT'},
    {roleId: 'b', type: 'income'}
  ]}));
  await window.PhoneEngine.refreshApp(opts);
  assert.match(requests[0].user, /钱包活动类型】\n支出/);
  assert.doesNotMatch(requests[0].user, /SENSITIVE|CARD|RECIPIENT|888|收入/);
  const get = window.localStorage.getItem;
  window.localStorage.getItem = key => {
    if (key === 'workData') window.PhoneContext.setWalletContextPermission('a', false);
    return get(key);
  };
  await assert.rejects(window.PhoneEngine.refreshApp(opts), /WALLET_PERMISSION_CHANGED/);
  assert.equal(requests.length, 1);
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

test('PhoneEngine blocks a post revoked between assembly and dispatch', async () => {
  const post = {authorId: 'a', visibility: 'public', time: Date.now(), content: 'VISIBLE_POST'};
  let reads = 0;
  const {window, requests} = fixture({result: {getMoments() {
    reads++;
    return {ok: true, value: [{...post, revoked: reads > 1}]};
  }}});
  window.document = {querySelector: () => ({content: 'account-a'})};
  window.__MAO_ACCOUNT_SCOPE__ = {ready: true, accountId: 'account-a'};
  runInNewContext(readFileSync('shared/js/phone/role-public-timeline.js', 'utf8'), {window});
  await assert.rejects(window.PhoneEngine.refreshApp({contactId: 'a', appId: 'cafe', includeMoments: true}), /MOMENT_AUDIENCE_CHANGED/);
  assert.equal(reads, 2);
  assert.equal(requests.length, 0);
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

test('PhoneEngine discards a delayed generation after selected role switches', async () => {
  let selected = 'a';
  const writes = [];
  const {window} = fixture({getCurrentContactId: () => selected, setData: (...args) => writes.push(args)});
  let resolve;
  window.PhoneAPI.completeJSON = () => new Promise(done => { resolve = done; });
  const result = window.PhoneEngine.refreshApp({appId:'cafe'});
  selected = 'b';
  resolve({ok:true,data:{items:['old result']}});
  await assert.rejects(result, /CONTEXT_TARGET_CHANGED/);
  assert.equal(window.PhoneEngine.saveAppResult('cafe',{items:['unattributed']}), false);
  assert.deepEqual(writes, []);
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


test('chat history budget works without findLastIndex and keeps the whole recent user turn', () => {
  const {window} = fixture();
  window.PhoneAPI.validateMessages = messages => ({
    ok: messages.length <= 3, code:'FINAL_PAYLOAD_BUDGET'
  });
  const messages = [{role:'system',content:'identity'}, {role:'user',content:'old'},
    {role:'assistant',content:'old reply'}, {role:'user',content:'new'}, {role:'assistant',content:'new reply'}];
  messages.findLastIndex = undefined;
  const result = window.PhoneContext.fitChatMessages(messages, {}, []);
  assert.equal(result.ok,true);
  assert.deepEqual(messages.map(m=>m.content),['identity','new','new reply']);
});
