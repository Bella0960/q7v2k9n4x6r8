// Legacy-A #2 regression: special-message mapping, [记住:] extraction,
// JSON reply unwrap, outgoing persistence whitelist, poll/photo guards.
// Pure node + vm over the real runtime/policy/parser sources.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function makeHarness({ reply = '好呀。', withMemoryRecall = true } = {}) {
  const store = new Map();
  const memories = [];
  const toasts = [];
  const sandbox = { console, setTimeout, clearTimeout, crypto: globalThis.crypto };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  sandbox.toast = m => toasts.push(m);
  sandbox.__MAO_V21_R21_STATE__ = { page: 'chat', contact: '角色', messages: {} };
  sandbox.renderChat = () => {};
  sandbox.MAOMAOChatRoleContext = {
    buildSavedSourceEnvelope: () => ({ ok: true, expandedProtocol: 'protocol' }),
  };
  sandbox.MAOMAOChatService = {
    sendTurnStream: async opts => {
      opts.onPaint(reply);
      return { ok: true, streamResult: { ok: true, fullText: reply } };
    },
  };
  if (withMemoryRecall) {
    sandbox.MemoryRecall = {
      upsertMemory: (roleId, input) => { memories.push({ roleId, ...input }); return { ok: true }; },
      getMemoriesResult: () => ({ ok: true, value: [] }),
    };
  }
  store.set('ai_custom_characters', JSON.stringify([{ id: 'c1', name: '角色' }]));
  store.set('phone_groups', JSON.stringify([
    { id: 'g1', name: '测试群', groupName: '测试群', members: [{ id: 'c1', name: '角色' }] },
  ]));
  store.set('api_settings', JSON.stringify({ apiKey: 'test-key' }));
  vm.createContext(sandbox);
  vm.runInContext(read('shared/js/phone/chat-message-policy.js'), sandbox);
  vm.runInContext(read('shared/js/phone/ai-response-parser.js'), sandbox);
  vm.runInContext(read('shared/js/chat-v21-chat-runtime.js'), sandbox);
  return { sandbox, store, memories, toasts, api: sandbox.MaoV21Chat };
}

test('toViewMessage maps all 12 special types with renderer fields', () => {
  const h = makeHarness();
  const seed = [
    { mid: '1', role: 'assistant', type: 'poll', text: '投票', options: ['甲', { text: '乙' }], vote: 1, closed: true },
    { mid: '2', role: 'assistant', type: 'chain', text: '接龙', entries: ['a', 'b'], closed: false },
    { mid: '3', role: 'assistant', type: 'todo', text: '买牛奶', due: '2027-01-01', note: '低脂', done: true },
    { mid: '4', role: 'assistant', type: 'momentShare', text: '动态', author: 'Aki', date: '1.2', excerpt: '摘' },
    { mid: '5', role: 'assistant', type: 'gameResult', text: '对局', outcome: '获胜', note: '3:1' },
    { mid: '6', role: 'assistant', type: 'groupInvite', text: '静寂观测站', inviteStatus: 'bogus', inviter: 'Una' },
    { mid: '7', role: 'assistant', type: 'gift', text: '枯梅', accepted: true },
    { mid: '8', role: 'assistant', type: 'family', text: '2,000.00', accepted: false },
    { mid: '9', role: 'assistant', type: 'anniversary', text: '相识', date: '01 . 02' },
    { mid: '10', role: 'assistant', type: 'innerVoice', text: '心声内容' },
    { mid: '11', role: 'assistant', type: 'privateHint', text: '私聊通道', target: 'Aki' },
    { mid: '12', role: 'assistant', type: 'call', duration: 42, callType: 'voice' },
    { mid: '13', role: 'assistant', type: 'card', text: 'Aki', cardId: '@aki', cardName: 'Aki' },
    { mid: '14', role: 'assistant', type: 'location', text: '车站', address: '站前', coord: '1, 2' },
    { mid: '15', role: 'assistant', type: 'poll', text: '坏投票' },
    { mid: '16', role: 'assistant', type: 'image' },
    { mid: '17', role: 'assistant', type: 'file', file: { name: 'a.txt', url: 'blob:x', size: 3 } },
  ];
  h.store.set('chat_history_c1', JSON.stringify(seed));
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  h.api.refresh();
  const v = h.sandbox.__MAO_V21_R21_STATE__.messages['角色'];
  assert.deepEqual([...v.slice(0, 12).map(m => m.type)],
    ['poll', 'chain', 'todo', 'momentShare', 'gameResult', 'groupInvite',
     'gift', 'family', 'anniversary', 'innerVoice', 'privateHint', 'call']);
  assert.deepEqual([...v[0].options], ['甲', '乙']);
  assert.equal(v[0].vote, 1); assert.equal(v[0].closed, true);
  assert.deepEqual([...v[1].entries], ['a', 'b']);
  assert.equal(v[2].due, '2027-01-01'); assert.equal(v[2].done, true);
  assert.equal(v[3].author, 'Aki'); assert.equal(v[3].excerpt, '摘');
  assert.equal(v[4].outcome, '获胜');
  assert.equal(v[5].inviteStatus, 'pending'); assert.equal(v[5].inviter, 'Una');
  assert.equal(v[6].accepted, true); assert.equal(v[7].accepted, false);
  assert.equal(v[8].date, '01 . 02');
  assert.equal(v[10].target, 'Aki');
  assert.equal(v[11].duration, 42);
  assert.equal(v[12].cardId, '@aki'); assert.equal(v[12].cardName, 'Aki');
  assert.equal(v[13].coord, '1, 2');
  // Malformed rows normalize instead of throwing in renderChat.
  assert.deepEqual([...v[14].options], []);
  assert.equal(v[15].photo, '');
  assert.equal(v[16].file.url, undefined);
});

test('[记住:] marker is stripped from visible text and saved via MemoryRecall', async () => {
  const h = makeHarness({ reply: '好呀，我记下了。\n[记住:用户生日是3月5日]' });
  h.store.set('chat_history_c1', '[]');
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  const res = await h.api.sendText('记住我的生日');
  assert.equal(res.ok, true);
  const history = JSON.parse(h.store.get('chat_history_c1'));
  assert.ok(!history.some(m => String(m.text || '').includes('[记住:')),
    'marker must not persist in visible history');
  assert.ok(history.some(m => String(m.text || '').includes('好呀')));
  assert.equal(h.memories.length, 1);
  assert.equal(h.memories[0].roleId, 'c1');
  assert.equal(h.memories[0].content, '用户生日是3月5日');
  assert.equal(h.memories[0].source, 'ai-marker');
});

test('[记住:] fallback writes role-scoped user_memory when MemoryRecall absent', async () => {
  const h = makeHarness({ reply: '嗯。[记住:喜欢雪]', withMemoryRecall: false });
  h.store.set('chat_history_c1', '[]');
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  await h.api.sendText('hi');
  const list = JSON.parse(h.store.get('user_memory'));
  assert.equal(list.length, 1);
  assert.equal(list[0].text, '喜欢雪');
  assert.equal(list[0].sourceRoleId, 'c1');
});

test('group reply strips marker but never saves personal memory', async () => {
  const h = makeHarness({ reply: '群里说。[记住:群内秘密]' });
  h.store.set('chat_history_g1', '[]');
  h.sandbox.__MAO_V21_R21_STATE__.contact = '测试群';
  h.api.open({ id: 'g1', type: 'group', name: '测试群' });
  const res = await h.api.sendText('hi');
  assert.equal(res.ok, true);
  const history = JSON.parse(h.store.get('chat_history_g1'));
  assert.ok(!history.some(m => String(m.text || '').includes('[记住:')));
  assert.equal(h.memories.length, 0);
  assert.equal(h.store.has('user_memory'), false);
});

test('marker-only reply saves memory without a visible bubble or error', async () => {
  const h = makeHarness({ reply: '[记住:只记这件事]' });
  h.store.set('chat_history_c1', '[]');
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  const res = await h.api.sendText('hi');
  assert.equal(res.ok, true);
  assert.equal(h.memories.length, 1);
  const history = JSON.parse(h.store.get('chat_history_c1'));
  assert.ok(!history.some(m => String(m.text || '').includes('[记住:')));
});

test('JSON-shaped reply is unwrapped before persisting', async () => {
  const h = makeHarness({ reply: '{"replies":["你好","在吗"]}' });
  h.store.set('chat_history_c1', '[]');
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  const res = await h.api.sendText('hi');
  assert.equal(res.ok, true);
  const history = JSON.parse(h.store.get('chat_history_c1'));
  const assistant = history.filter(m => m.role === 'assistant').map(m => m.text).join('\n');
  assert.ok(assistant.includes('你好'));
  assert.ok(!assistant.includes('"replies"'));
});

test('appendOutgoing persists special fields and cross-conversation target', async () => {
  const h = makeHarness();
  h.store.set('chat_history_c1', '[]');
  h.store.set('chat_history_g1', '[]');
  h.api.open({ id: 'c1', type: 'role', name: '角色' });
  const poll = await h.api.appendOutgoing(
    { type: 'poll', text: '投票', options: ['甲', '乙'], entries: [], vote: -1, closed: false });
  assert.equal(poll.ok, true);
  const invite = await h.api.appendOutgoing(
    { type: 'groupInvite', text: '测试群', inviteStatus: 'pending', inviter: 'Una' }, '测试群');
  assert.equal(invite.ok, true);
  const missing = await h.api.appendOutgoing({ type: 'gift', text: 'x' }, '不存在的人');
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'TARGET_CONVERSATION_NOT_FOUND');
  const c1 = JSON.parse(h.store.get('chat_history_c1'));
  assert.equal(c1[0].type, 'poll');
  assert.deepEqual([...c1[0].options], ['甲', '乙']);
  const g1 = JSON.parse(h.store.get('chat_history_g1'));
  assert.equal(g1[0].type, 'groupInvite');
});

test('bridge whitelist covers UI special types and gaps are explicit', () => {
  const bridge = read('shared/js/chat-v21-bridge.js');
  const set = bridge.match(/persistableOutgoingTypes = new Set\(\[([\s\S]*?)\]\)/)[1];
  for (const t of ['voice', 'location', 'card', 'sticker', 'todo', 'momentShare',
    'gameResult', 'poll', 'chain', 'gift', 'family', 'anniversary',
    'groupInvite', 'innerVoice', 'privateHint', 'call', 'file', 'image']) {
    assert.ok(set.includes("'" + t + "'"), 'missing outgoing type ' + t);
  }
  assert.match(bridge, /MEDIA BRIDGE PENDING/);
  assert.match(bridge, /MESSAGE BRIDGE PENDING/);
  assert.ok(!/catch \(_\) \{\}/.test(bridge.split('persistableOutgoingTypes')[1].split('installDirectoryBridges')[0]),
    'outgoing path must not swallow errors silently');
});

test('r21 loads ai-response-parser and guards poll/photo interpolation', () => {
  const r21 = read('chat/v21/r21.html');
  assert.ok(r21.indexOf('ai-response-parser.js') >= 0 &&
    r21.indexOf('ai-response-parser.js') < r21.indexOf('chat-v21-chat-runtime.js'),
    'parser must load before runtime');
  assert.ok(!r21.includes("m.options.map"), 'poll options must be guarded');
  assert.ok(r21.includes('(m.options||[]).map'));
  assert.ok(!r21.includes(`onclick="imageOverlay('\${m.photo}')"`),
    'photo must not be interpolated unescaped into onclick');
  assert.ok(r21.includes('imageOverlay(${esc(JSON.stringify(String(m.photo'));
  assert.ok(!r21.includes(`onclick="imageOverlay('\${img}')"`));
  assert.ok(!r21.includes(`onclick="imageOverlay('\${c.image}')"`));
});
