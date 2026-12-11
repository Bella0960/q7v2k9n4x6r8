import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

function group(id = 'g1') {
  return { id, name: '周末推理群', ownerId: '__user', userMembership: 'joined',
    members: [
      { id: 'r1', name: '林序' },
      { id: 'r2', name: '陈望' },
      { id: 'r3', name: '沈知' }
    ] };
}
function createHarness(randomOverride = null) {
  const records = new Map();
  const storage = {
    failWrite: false,
    getItem(key) { return records.has(key) ? records.get(key) : null; },
    setItem(key, value) {
      if (this.failWrite) throw new Error('QuotaExceededError');
      records.set(key, String(value));
    },
    removeItem(key) { records.delete(key); }
  };
  const window = { localStorage: storage, navigator: {
    locks: { request(name, options, run) { return Promise.resolve().then(run); } }
  } };
  const context = { window, localStorage: storage, console };
  // Deterministic regression: opaque session IDs can accidentally contain a role ID.
  if (typeof randomOverride === 'number') {
    const controlledMath = Object.create(Math);
    controlledMath.random = () => randomOverride;
    context.Math = controlledMath;
  }
  for (const script of [
    'shared/js/phone/phone_storage.js',
    'shared/js/phone/chat-history-atomic.js',
    'shared/js/phone/group-game-session.js',
    'shared/js/phone/group-game-chat-receipts.js',
    'shared/js/phone/chat-context-policy.js'
  ]) vm.runInNewContext(read(script), context, { filename: script });
  return { window, storage, records,
    games: window.GroupGameSessions,
    receipts: window.GroupGameChatReceipts };
}
function start(h, id = 'g1', allowPrivate = false) {
  return h.games.start({ group: group(id), actorId: '__user',
    gameId: 'mystery', badRoleId: 'r2', allowPrivate });
}
function finish(h, id = 'g1') {
  return h.games.finish({ group: group(id), groupId: id, actorId: '__user' });
}
function post(h, session, g = group()) {
  return h.receipts.publish({ group: g, session, actorId: '__user' });
}
function history(h, id = 'g1') {
  return JSON.parse(h.storage.getItem('chat_history_' + id) || '[]');
}

test('verified finish publishes once to original group chat; private votes never leak', async () => {
  const h = createHarness();
  const original = [{ mid: 'old1', time: 1700000000000,
    role: 'user', text: '旧群消息必须保留' }];
  h.storage.setItem('chat_history_g1', JSON.stringify(original));
  const started = start(h);
  assert.equal(started.ok, true);
  assert.equal(h.games.castVote({ groupId: 'g1', sessionId: started.session.sessionId,
    voterId: 'r1', targetId: 'r2', eventId: 'gvr1' }).ok, true);
  assert.equal(h.games.castVote({ groupId: 'g1', sessionId: started.session.sessionId,
    voterId: 'r3', targetId: 'r1', eventId: 'gvr3' }).ok, true);

  const ended = finish(h);
  assert.equal(ended.ok, true);
  assert.equal(h.receipts.check({ group: group(), session: ended.session,
    actorId: '__user' }).exists, false);
  const created = await post(h, ended.session);
  assert.equal(created.ok, true);
  assert.equal(created.duplicate, false);
  const again = await post(h, ended.session);
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(history(h).length, 2);
  assert.deepEqual(history(h)[0], original[0]);
  const record = history(h)[1];
  assert.equal(record.role, 'system');
  assert.equal(record.type, 'group_game_result');
  assert.equal(record.mid, 'm_game_result_' + ended.session.sessionId);
  assert.equal(record.groupGame.revealedRoleId, 'r2');
  assert.equal(record.groupGame.voteCount, 2);
  assert.equal(record.groupGame.correctVotes, 1);
  assert.equal(record.groupGame.voteTally.find(v => v.targetId === 'r2').count, 1);
  // Vote events and voter identities must not appear in public tally rows.
  // Do not scan opaque random session IDs for accidental matching bytes.
  assert.doesNotMatch(record.text, /gvr1|gvr3|私聊内容/);
  assert.equal(Object.hasOwn(record.groupGame, 'voterId'), false);
  for (const tally of record.groupGame.voteTally) {
    assert.equal(Object.hasOwn(tally, 'voterId'), false);
    assert.equal(Object.hasOwn(tally, 'eventId'), false);
    assert.equal(Object.hasOwn(tally, 'privateMessage'), false);
  }
  assert.equal(h.receipts.check({ group: group(), session: ended.session,
    actorId: '__user' }).exists, true);
});

test('cancelled session generates a no-reveal receipt with no secret fields', async () => {
  const h = createHarness();
  const started = start(h);
  assert.equal(started.ok, true);
  const cancelled = h.games.cancel({ group: group(), groupId: 'g1', actorId: '__user' });
  assert.equal(cancelled.ok, true);
  const created = await post(h, cancelled.session);
  assert.equal(created.ok, true);
  const record = history(h)[0];
  assert.equal(record.groupGame.status, 'cancelled');
  assert.equal(record.groupGame.revealedRoleId, '');
  assert.equal(record.groupGame.revealedName, '');
  assert.deepEqual(Array.from(record.groupGame.voteTally), []);
  assert.match(record.text, /身份未揭晓/);
  // Only public disclosure fields are relevant. An opaque random sessionId
  // can contain "r2" by chance without revealing any player's hidden role.
  assert.doesNotMatch(record.text, /陈望|r2|bad|winner/);
  assert.equal(record.groupGame.revealedRoleId, '');
  assert.equal(record.groupGame.revealedName, '');
  assert.deepEqual(Array.from(record.groupGame.voteTally), []);
  for (const privateField of ['badRoleId', 'secretRoleId', 'secret', 'ballots',
    'privateVotes', 'privateMessages', 'winner']) {
    assert.equal(Object.hasOwn(record.groupGame, privateField), false,
      privateField + ' must not enter the public cancellation receipt');
  }
  assert.equal((await post(h, cancelled.session)).duplicate, true);
  assert.equal(start(h).ok, true, 'the next round can start after posting cancellation');
});


test('opaque cancellation session ID containing r2 must not look like a private role leak', async () => {
  const forcedRandom = Number.parseInt('7r2abcde', 36) / (36 ** 8);
  const h = createHarness(forcedRandom);
  const started = start(h);
  assert.equal(started.ok, true);
  assert.match(started.session.sessionId, /r2/, 'fixture must contain role-like bytes');
  const cancelled = h.games.cancel({ group: group(), groupId: 'g1', actorId: '__user' });
  assert.equal(cancelled.ok, true);
  assert.equal((await post(h, cancelled.session)).ok, true);
  const receipt = history(h)[0];
  assert.equal(receipt.groupGame.sessionId, cancelled.session.sessionId);
  assert.equal(receipt.groupGame.revealedRoleId, '');
  assert.equal(receipt.groupGame.revealedName, '');
  assert.deepEqual(Array.from(receipt.groupGame.voteTally), []);
  assert.doesNotMatch(receipt.text, /陈望|r2|bad|winner/);
  assert.equal(Object.hasOwn(receipt.groupGame, 'badRoleId'), false);
  assert.equal(Object.hasOwn(receipt.groupGame, 'privateVotes'), false);
});

test('malformed or non-array history is protected, with no replacement', async () => {
  for (const corrupt of ['{', '{}', '{"messages":[]}']) {
    const h = createHarness();
    const ended = finishAfterStart(h);
    h.storage.setItem('chat_history_g1', corrupt);
    const result = await post(h, ended.session);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'HISTORY_CORRUPT');
    assert.equal(h.storage.getItem('chat_history_g1'), corrupt);
  }
});

function finishAfterStart(h) {
  assert.equal(start(h).ok, true);
  const result = finish(h);
  assert.equal(result.ok, true);
  return result;
}

test('save failure leaves prior messages untouched, then retry adds exactly one card', async () => {
  const h = createHarness();
  h.storage.setItem('chat_history_g1',
    JSON.stringify([{ mid: 'm-old', role: 'assistant', text: '先前聊天', time: 1000 }]));
  const ended = finishAfterStart(h);
  h.storage.failWrite = true;
  const failure = await post(h, ended.session);
  assert.equal(failure.ok, false);
  assert.equal(failure.code, 'SAVE_FAILED');
  assert.equal(history(h).length, 1);
  h.storage.failWrite = false;
  assert.equal((await post(h, ended.session)).ok, true);
  assert.equal((await post(h, ended.session)).duplicate, true);
  assert.equal(history(h).length, 2);
});

test('legacy phone_data_v2 history remains readable but write-protected until verified recovery', async () => {
  const h = createHarness();
  const legacy = [{ mid: 'legacy1', time: 1020, role: 'user', text: '来自旧存储的消息' }];
  const legacyRaw = JSON.stringify({ g1: { chat: { history: legacy } } });
  h.storage.setItem('phone_data_v2', legacyRaw);
  const projection = h.window.PhoneStorage.result.getChatHistory('g1');
  assert.equal(projection.ok, true);
  assert.equal(projection.meta.source, 'phone_data_v2');
  assert.equal(projection.value[0].mid, 'legacy1');

  const ended = finishAfterStart(h);
  const blocked = await post(h, ended.session);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'SAVE_FAILED');
  assert.equal(h.storage.getItem('chat_history_g1'), null,
    'legacy-only history must not be silently initialized or overwritten');
  assert.equal(h.storage.getItem('phone_data_v2'), legacyRaw,
    'the original legacy bytes remain untouched');
  assert.equal(history(h).length, 0);

  // Simulate a separately verified recovery writing the primary snapshot.
  h.storage.setItem('chat_history_g1', JSON.stringify(legacy));
  const created = await post(h, ended.session);
  assert.equal(created.ok, true);
  assert.deepEqual(history(h)[0], legacy[0]);
  assert.equal(history(h).length, 2);
});

test('a renamed member does not make the historical receipt duplicate conflict', async () => {
  const h = createHarness();
  const ended = finishAfterStart(h);
  assert.equal((await post(h, ended.session)).ok, true);
  const firstName = history(h)[0].groupGame.revealedName;
  const renamed = group();
  renamed.members[1].nickname = '新群头衔昵称';
  const result = await post(h, ended.session, renamed);
  assert.equal(result.ok, true);
  assert.equal(result.duplicate, true);
  assert.equal(history(h).length, 1);
  assert.equal(history(h)[0].groupGame.revealedName, firstName);
});

test('the active, stale, unauthorized or tampered session is rejected', async () => {
  const h = createHarness();
  const active = start(h);
  assert.equal(active.ok, true);
  assert.equal((await post(h, active.session)).code, 'NOT_CLOSED');
  assert.equal((await h.receipts.publish({ group: group(), session: active.session,
    actorId: 'r1' })).code, 'NO_PERMISSION');
  const ended = finish(h);
  assert.equal(ended.ok, true);
  assert.equal((await h.receipts.publish({ group: group(), session: {
    ...ended.session, sessionId: 'old_session'
  }, actorId: '__user' })).code, 'UNVERIFIED_RESULT');

  const key = 'phone_group_game_v1_g1';
  const saved = JSON.parse(h.storage.getItem(key));
  saved.voteCount = 2; // contradictory: no ballots/tally were cast
  h.storage.setItem(key, JSON.stringify(saved));
  assert.equal((await post(h, ended.session)).code, 'INVALID_TALLY');
  assert.equal(history(h).length, 0);
});

test('game result is a non-AI system receipt and page uses a genuine chat card', async () => {
  const h = createHarness();
  const ended = finishAfterStart(h);
  assert.equal((await post(h, ended.session)).ok, true);
  const dialogue = h.window.ChatContextPolicy.mapHistoryToApiMessages(history(h),
    text => text, { isGroupChat: true });
  assert.equal(dialogue.some(item => String(item.content).includes('坏人是')), false,
    'system receipt must not be misclassified as an AI utterance');
  const detail = read('chat/chat/chat-detail.html');
  assert.match(detail, /msg\.type === 'group_game_result'/);
  assert.match(detail, /class="group-game-result-more"/);
  assert.match(detail, /msg\.groupGame && typeof msg\.groupGame === 'object'/);
  const panel = read('shared/js/phone/group-game-panel.js');
  assert.match(panel, /GroupGameChatReceipts/);
  assert.match(panel, /postResult\(result\.session\)/);
  assert.match(panel, /groupGameReceiptRetry/);
  const page = read('chat/chat/group-play.html');
  assert.match(page, /group-game-chat-receipts\.js\?v=20261116receipt2/);
  const sw = read('sw.js');
  const cacheVersion = Number(
    (sw.match(/phone-app-pwa-v(\d+)/) || [])[1]
  ) || 0;
  assert.ok(cacheVersion >= 242,
    'QA PWA must advance beyond the existing v241 baseline');
  assert.match(sw, /group-game-chat-receipts\.js\?v=20261116receipt2/);
});


test('game pane is mounted only after its five-category settings container exists', async () => {
  const page = read('chat/chat/group-play.html');
  const settingsScript = page.search(/group-settings-layout\.js\?v=[\w-]+[^>]*\bdefer\b/);
  const gameScript = page.indexOf('group-game-panel.js?v=20261116gpanel6');
  assert.ok(settingsScript > 0 && gameScript > settingsScript,
    'both deferred scripts run at interactive/DOMContentLoaded; settings must mount before game panel');
  const settings = read('shared/js/group-settings-layout.js');
  assert.match(settings, /data-group-category/);
  const game = read('shared/js/phone/group-game-panel.js');
  assert.match(game, /document\.querySelector\('\[data-group-category="games"\]'\)/);
});


test('appointed role moderator stays credited after group nickname changes', async () => {
  const h=createHarness();
  const selected=h.games.start({group:group(),actorId:'__user',
    gameId:'mystery',hostId:'r3',badRoleId:'r2',allowPrivate:false});
  assert.equal(selected.ok,true);
  const sid=selected.session.sessionId;
  assert.equal(h.games.castVote({groupId:'g1',sessionId:sid,voterId:'r1',
    targetId:'r2',eventId:'mod-r1'}).ok,true);
  assert.equal(h.games.castVote({groupId:'g1',sessionId:sid,voterId:'r2',
    targetId:'r1',eventId:'mod-r2'}).ok,true);
  const closed=h.games.finish({group:group(),groupId:'g1',sessionId:sid,actorId:'r3'});
  assert.equal(closed.ok,true);
  const saved=await post(h,closed.session);
  assert.equal(saved.ok,true);
  const previous=history(h)[0];
  assert.equal(previous.groupGame.hostId,'r3');
  assert.equal(previous.groupGame.hostName,'沈知');
  assert.equal(previous.groupGame.revealedName,'陈望');
  assert.doesNotMatch(previous.text, /mod-r1|mod-r2/);
  assert.equal(Object.hasOwn(previous.groupGame, 'voterId'), false);
  for (const tally of previous.groupGame.voteTally) {
    assert.equal(Object.hasOwn(tally, 'voterId'), false);
    assert.equal(Object.hasOwn(tally, 'eventId'), false);
  }
  const renamed=group();
  renamed.members[2].nickname='改了名字的主持人';
  assert.equal((await post(h,closed.session,renamed)).duplicate,true);
  assert.equal(history(h).length,1);
  assert.equal(history(h)[0].groupGame.hostName,'沈知');
  const chat=read('chat/chat/chat-detail.html');
  assert.match(chat,/gameResult\.hostName/);
});

test('publishing a game receipt waits for the atomic history writer', async () => {
  const h = createHarness();
  const ended = finishAfterStart(h);
  let release;
  h.window.ChatHistoryAtomic = { appendIf() { return new Promise(resolve => { release = resolve; }); } };
  const pending = post(h, ended.session);
  assert.equal(typeof release, 'function');
  assert.deepEqual(history(h), []);
  release({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
  assert.equal((await pending).ok, false);
});
