import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* Hidden-segment cross-module leak contract.
 * Legacy multi-bubble delete only marks message.hiddenSegments and keeps the
 * stored original. Every reader outside the chat runtime (AI context,
 * memory recall, search text, quote snapshots) must project the visible
 * segments instead of reading message.text raw. Readers on pages without
 * ChatMessagePolicy loaded must fail closed (empty), never leak.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

const SECRET = '秘密隐藏段XYZ';
const legacy = {
  mid: 'm1', role: 'assistant', type: 'text', time: Date.now() - 86400000 * 30,
  text: `可见第一段聊聊旅行计划。\n\n${SECRET}不要外传。\n\n可见第三段继续旅行。`,
  hiddenSegments: [1], hiddenSegmentsAt: 1,
  translation: 'whole translation incl secret'
};
const user = { mid: 'm0', role: 'user', type: 'text', time: legacy.time - 1000, text: '聊聊旅行计划' };
const tail = { mid: 'm2', role: 'user', type: 'text', time: Date.now(), text: '继续' };

function load({ policy = true } = {}) {
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  if (policy) runInNewContext(read('shared/js/phone/chat-message-policy.js'), sandbox);
  runInNewContext(read('shared/js/phone/chat-context-policy.js'), sandbox);
  runInNewContext(read('shared/js/phone/memory_recall.js'), sandbox);
  return sandbox;
}

test('policy projection: visible text, clone hygiene, quote withdrawal', () => {
  const { ChatMessagePolicy: P } = load();
  assert.equal(P.visibleSegmentText(legacy), '可见第一段聊聊旅行计划。\n\n可见第三段继续旅行。');
  assert.equal(P.visibleSegmentText(user), null);
  assert.equal(P.getMessageText(legacy).includes(SECRET), false);
  assert.equal(P.getMessageText({ ...legacy, hiddenInV21: true }), '');
  assert.equal(P.isSearchableMessage({ ...legacy, hiddenSegments: [0, 1, 2] }), false);
  const clone = P.projectVisibleMessage(legacy);
  assert.equal(clone.text.includes(SECRET), false);
  assert.equal('hiddenSegments' in clone, false);
  assert.equal('translation' in clone, false);
  assert.equal(legacy.text.includes(SECRET), true, 'stored original untouched');
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'm1#1' }, legacy), true);
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'm1#0' }, legacy), false);
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'm1#0' }, { ...legacy, hiddenInV21: true }), true);
});

test('AI context (single + group) excludes hidden segment and withdrawn quote', () => {
  const { ChatContextPolicy: C } = load();
  const quoting = { ...tail, quote: { mid: 'm1', bubbleId: 'm1#1', text: `${SECRET}不要外传。`, authorName: 'TA' } };
  for (const opts of [{}, { isGroupChat: true }]) {
    const out = JSON.stringify(C.mapHistoryToApiMessages([user, legacy, quoting], null, opts));
    assert.equal(out.includes(SECRET), false, JSON.stringify(opts));
    assert.equal(out.includes('可见第一段'), true);
  }
  const wholeHidden = { ...legacy, hiddenInV21: true, hiddenSegments: undefined };
  for (const opts of [{}, { isGroupChat: true }]) {
    const out = JSON.stringify(C.mapHistoryToApiMessages([user, wholeHidden, tail], null, opts));
    assert.equal(out.includes(SECRET), false, 'whole-hidden ' + JSON.stringify(opts));
  }
});

test('memory recall excludes hidden segment and whole-hidden message', () => {
  const { MemoryRecall: R } = load();
  const out = R.buildHistoricalRecallText([user, legacy, tail], '旅行计划 秘密', { excludeRecent: 1 });
  assert.equal(out.includes(SECRET), false);
  assert.equal(out.includes('可见第一段'), true);
  const wholeHidden = { ...legacy, hiddenInV21: true, hiddenSegments: undefined };
  const out2 = R.buildHistoricalRecallText([user, wholeHidden, tail], '旅行计划 秘密', { excludeRecent: 1 });
  assert.equal(out2.includes(SECRET), false);
});

test('fail closed when ChatMessagePolicy is not loaded on the page', () => {
  const sb = load({ policy: false });
  const ctx = JSON.stringify(sb.ChatContextPolicy.mapHistoryToApiMessages([user, legacy, tail], null, {}));
  assert.equal(ctx.includes(SECRET), false);
  assert.equal(ctx.includes('可见第一段'), false, 'whole message withheld rather than leaked');
  const recall = sb.MemoryRecall.buildHistoricalRecallText([user, legacy, tail], '旅行计划 秘密', { excludeRecent: 1 });
  assert.equal(recall.includes(SECRET), false);
});

test('malformed hiddenSegments fail closed instead of leaking raw text', () => {
  const { ChatMessagePolicy: P, ChatContextPolicy: C } = load();
  for (const mark of [['1'], [-1], [1.5], '1', [0, 'x'], [null], {}]) {
    const m = { ...legacy, hiddenSegments: mark };
    assert.equal(P.visibleSegmentText(m), '', JSON.stringify(mark));
    assert.equal(P.getMessageText(m), '', JSON.stringify(mark));
    const out = JSON.stringify(C.mapHistoryToApiMessages([user, m, tail], null, {}));
    assert.equal(out.includes(SECRET), false, JSON.stringify(mark));
    assert.equal(out.includes('可见第一段'), false, 'whole message withheld ' + JSON.stringify(mark));
  }
  for (const mark of [undefined, null, [], false, 0, '']) {
    const m = { ...legacy, hiddenSegments: mark };
    assert.equal(P.visibleSegmentText(m), null, JSON.stringify(mark));
    assert.equal(P.getMessageText(m).includes(SECRET), true, 'no mark keeps raw path');
  }
  assert.equal(P.getMessageText({ ...legacy, hiddenSegments: undefined, deleted: true }), '');
  assert.equal(P.getMessageText({ ...legacy, hiddenSegments: undefined, recalled: true }), '');
});

test('projected clone strips nested text carriers', () => {
  const { ChatMessagePolicy: P } = load();
  const rich = {
    ...legacy,
    quote: { mid: 'm9', bubbleId: 'm9#0', text: SECRET },
    transcript: SECRET, card: { name: 'x', text: SECRET }, desc: SECRET,
    roleThoughtText: SECRET, innerVoice: SECRET, message: SECRET
  };
  const clone = P.projectVisibleMessage(rich);
  assert.equal(JSON.stringify(clone).includes(SECRET), false);
  for (const key of ['quote', 'transcript', 'card', 'desc', 'roleThoughtText', 'innerVoice', 'message']) {
    assert.equal(key in clone, false, key);
  }
  assert.equal(clone.text.includes('可见第一段'), true);
});

test('quote without a locatable segment is conservatively suppressed', () => {
  const { ChatMessagePolicy: P } = load();
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1' }, legacy), true, 'no bubbleId');
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'm1' }, legacy), true, 'bubbleId without #index');
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'other#0' }, legacy), true, 'contradictory bubbleId');
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1', bubbleId: 'm1#0' }, legacy), false, 'visible segment quote kept');
  assert.equal(P.isQuoteWithdrawn({ mid: 'm1' }, { ...legacy, hiddenSegments: undefined }), false);
});

test('quote suppression does not depend on ChatMessagePolicy being loaded', () => {
  const sb = load({ policy: false });
  const C = sb.ChatContextPolicy;
  const quote = (bubbleId) => ({
    ...tail, quote: { mid: 'm1', bubbleId, text: `${SECRET}不要外传。`, authorName: 'TA' }
  });
  for (const bubbleId of ['m1#1', 'm1', undefined]) {
    const out = JSON.stringify(C.mapHistoryToApiMessages([user, legacy, quote(bubbleId)], null, {}));
    assert.equal(out.includes(SECRET), false, String(bubbleId));
  }
  // A quote of a still-visible segment survives the local check.
  const visibleQuote = { ...tail, quote: { mid: 'm1', bubbleId: 'm1#0', text: '可见第一段聊聊旅行计划。' } };
  const kept = JSON.stringify(C.mapHistoryToApiMessages([user, legacy, visibleQuote], null, {}));
  assert.equal(kept.includes('引用回复上下文'), true);
  // Whole-message withdrawal suppresses even without the policy.
  const wholeHidden = { ...legacy, hiddenInV21: true, hiddenSegments: undefined };
  const out2 = JSON.stringify(C.mapHistoryToApiMessages([user, wholeHidden, quote('m1#0')], null, {}));
  assert.equal(out2.includes(SECRET), false);
  // Malformed marks suppress quotes too.
  const malformed = { ...legacy, hiddenSegments: ['1'] };
  const out3 = JSON.stringify(C.mapHistoryToApiMessages([user, malformed, quote('m1#0')], null, {}));
  assert.equal(out3.includes(SECRET), false);
});

function loadNotebook({ policy = true } = {}) {
  const wholeHidden = { ...legacy, mid: 'm8', hiddenInV21: true, hiddenSegments: undefined };
  const quoting = {
    mid: 'm9', role: 'user', type: 'text', time: Date.now(),
    text: '引用上面', quote: { mid: 'm1', bubbleId: 'm1#1', text: `${SECRET}不要外传。` }
  };
  const prompts = [];
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.document = { addEventListener() {}, querySelector: () => null };
  sandbox.localStorage = { getItem: () => null };
  sandbox.PhoneStorage = {
    getCharacters: () => [{ id: 'r1', name: '角色', personality: '温和' }],
    getChatHistory: () => [user, legacy, wholeHidden, quoting],
    getWorldbooks: () => []
  };
  sandbox.PhoneAPI = {
    complete: async (req) => { prompts.push(req); return '生成正文'; }
  };
  if (policy) runInNewContext(read('shared/js/phone/chat-message-policy.js'), sandbox);
  runInNewContext(read('shared/js/phone/chat-context-policy.js'), sandbox);
  runInNewContext(read('shared/js/mao-notebook.js'), sandbox);
  return { sandbox, prompts };
}

test('mao-notebook history/generate project hidden segments, fail closed without policy', async () => {
  const withPolicy = loadNotebook();
  const hist = withPolicy.sandbox.MaoNotebook.history('r1');
  assert.equal(JSON.stringify(hist).includes(SECRET), false);
  assert.equal(hist.some(m => m.mid === 'm8'), false, 'whole-hidden filtered');
  assert.equal(hist.find(m => m.mid === 'm1').text.includes('可见第一段'), true);
  assert.equal('quote' in hist.find(m => m.mid === 'm9'), false, 'withdrawn quote stripped');
  await withPolicy.sandbox.MaoNotebook.generate('r1', '写日记', '输入');
  assert.equal(withPolicy.prompts[0].system.includes(SECRET), false);
  assert.equal(withPolicy.prompts[0].system.includes('可见第一段'), true);

  const noPolicy = loadNotebook({ policy: false });
  const hist2 = noPolicy.sandbox.MaoNotebook.history('r1');
  assert.equal(JSON.stringify(hist2).includes(SECRET), false);
  assert.equal(hist2.some(m => m.mid === 'm1'), false, 'marked message withheld without policy');
  assert.equal(hist2.some(m => m.mid === 'm8'), false);
  assert.equal('quote' in hist2.find(m => m.mid === 'm9'), false);
  await noPolicy.sandbox.MaoNotebook.generate('r1', '写日记', '输入');
  assert.equal(noPolicy.prompts[0].system.includes(SECRET), false);
  assert.equal(noPolicy.prompts[0].system.includes('可见第一段'), false);
});

function loadNotifier({ policy = true } = {}) {
  const store = new Map();
  const newest = { ...legacy, time: Date.now() };
  store.set('ai_custom_characters', JSON.stringify([{ id: 'r1', name: '角色' }]));
  store.set('phone_groups', '[]');
  store.set('chat_history_r1', JSON.stringify([user, newest]));
  store.set('chat_lastread_r1', '0');
  const popups = [];
  const win = { addEventListener() {}, __MAO_ACCOUNT_SCOPE__: { accountId: 'A', ready: true } };
  if (policy) runInNewContext(read('shared/js/phone/chat-message-policy.js'), { window: win });
  const sandbox = {
    window: win, URL, URLSearchParams, console,
    document: {
      readyState: 'complete', visibilityState: 'visible', currentScript: null,
      querySelector: () => null,
      getElementById: () => ({ style: {} }),
      createElement: () => ({ classList: { add() {}, remove() {} }, addEventListener() {} }),
      head: { appendChild() {} },
      body: { appendChild: node => popups.push(node.innerHTML) }
    },
    location: { pathname: '/home.html', search: '' },
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v))
    },
    sessionStorage: { getItem: () => null, setItem() {} },
    setInterval: () => 1, setTimeout: () => 1, clearTimeout() {},
    requestAnimationFrame() {}
  };
  runInNewContext(read('shared/js/chat-notifier.js'), sandbox);
  return popups;
}

test('notifier unread preview projects hidden segments, fail closed without policy', () => {
  const popups = loadNotifier();
  assert.equal(popups.length, 1);
  assert.equal(popups[0].includes(SECRET), false);
  assert.equal(popups[0].includes('可见第一段'), true);
  const noPolicy = loadNotifier({ policy: false });
  assert.equal(noPolicy.length, 1);
  assert.equal(noPolicy[0].includes(SECRET), false);
  assert.equal(noPolicy[0].includes('可见第一段'), false, 'preview withheld without policy');
});

test('TXT export projects hidden segments incl. voice/location bodies', () => {
  const { ChatMessagePolicy: P } = load();
  const source = read('shared/js/chat-v21-p0.js');
  const start = source.indexOf('window.v21R4ExportChat = function () {');
  const end = source.indexOf('/* 04 模拟来电', start);
  assert.ok(start >= 0 && end > start);
  const history = [
    legacy,
    { mid: 'v1', role: 'assistant', type: 'voice', duration: 3, time: 2,
      text: `可见语音段。\n\n${SECRET}`, hiddenSegments: [1], transcript: SECRET },
    { mid: 'l1', role: 'assistant', type: 'location', time: 3,
      text: `可见地点。\n\n${SECRET}`, hiddenSegments: [1], address: SECRET },
    { ...legacy, mid: 'm8', hiddenInV21: true, hiddenSegments: undefined }
  ];
  let exported = '';
  const win = { ChatMessagePolicy: P };
  const sandbox = {
    window: win, console,
    activeConversation: () => ({ id: 'r1', name: '角色' }),
    readJSON: () => history,
    profileName: () => '我',
    toast() {},
    Blob: class { constructor(parts) { exported = parts.join(''); } },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    document: {
      createElement: () => ({ click() {}, remove() {} }),
      body: { appendChild() {} }
    },
    setTimeout: () => 1
  };
  runInNewContext(source.slice(start, end), sandbox);
  win.v21R4ExportChat();
  assert.equal(exported.includes(SECRET), false);
  assert.equal(exported.includes('可见第一段'), true);
  assert.equal(exported.includes('可见语音段'), true);
});

test('runtime forward + favorites carry only visible segments', async () => {
  const { ChatMessagePolicy: P } = load();
  const source = read('shared/js/chat-v21-chat-runtime.js');
  const slice = (from, to) => {
    const a = source.indexOf(from);
    const b = source.indexOf(to, a);
    assert.ok(a >= 0 && b > a, from);
    return source.slice(a, b);
  };
  const code = [
    slice('  function hiddenSegmentSet(', '  var stickerReads'),
    slice('  NS.listFavorites = function () {', '  function translationDiagnostic('),
    slice('  NS.forwardMessage = async function (sourceMid, targetId) {', '  NS.requestTakeout')
  ].join('\n');
  const rich = {
    ...legacy, favorite: true, favoritedAt: 5,
    quote: { mid: 'm9', text: SECRET }, transcript: SECRET,
    card: { name: 'x', text: SECRET }, desc: SECRET,
    roleThoughtText: SECRET, innerVoice: SECRET
  };
  const appended = [];
  const sandbox = {
    console,
    global: { ChatMessagePolicy: P },
    NS: { listContacts: () => ({ roles: [{ id: 'r2' }], groups: [] }) },
    current: { id: 'r1', type: 'role' },
    characters: () => [{ id: 'r1', name: '角色' }],
    groups: () => [],
    loadRaw: () => [rich],
    clonePlainData: v => JSON.parse(JSON.stringify(v)),
    uid: p => p + '1',
    appendMessages: async (id, msgs) => { appended.push(...msgs); }
  };
  runInNewContext(code, sandbox);
  const favorites = sandbox.NS.listFavorites();
  assert.equal(favorites.length, 1);
  assert.equal(JSON.stringify(favorites).includes(SECRET), false);
  assert.equal(favorites[0].message.text.includes('可见第一段'), true);

  const result = await sandbox.NS.forwardMessage('m1', 'r2');
  assert.equal(result.ok, true);
  assert.equal(appended.length, 1);
  assert.equal(JSON.stringify(appended[0]).includes(SECRET), false);
  assert.equal(appended[0].text.includes('可见第一段'), true);
  for (const key of ['quote', 'transcript', 'card', 'desc', 'roleThoughtText', 'innerVoice', 'hiddenSegments']) {
    assert.equal(key in appended[0], false, key);
  }
});

test('quote with only bubbleId resolves source; out-of-range segment suppresses', () => {
  const { ChatMessagePolicy: P, ChatContextPolicy: C } = load();
  assert.equal(P.isQuoteWithdrawn({ bubbleId: 'm1#99' }, legacy), true, 'out-of-range');
  assert.equal(P.isQuoteWithdrawn({ bubbleId: 'm1#00' }, legacy), true, 'non-canonical');
  assert.equal(P.isQuoteWithdrawn({ bubbleId: 'm1#2' }, legacy), false, 'visible segment kept');
  const quoting = (bubbleId) => ({
    ...tail, quote: { bubbleId, text: `${SECRET}不要外传。`, authorName: 'TA' }
  });
  for (const bubbleId of ['m1#1', 'm1#99', 'm1']) {
    const out = JSON.stringify(C.mapHistoryToApiMessages([user, legacy, quoting(bubbleId)], null, {}));
    assert.equal(out.includes(SECRET), false, 'no-mid quote ' + bubbleId);
  }
  const kept = JSON.stringify(C.mapHistoryToApiMessages(
    [user, legacy, { ...tail, quote: { bubbleId: 'm1#2', text: '可见第三段继续旅行。' } }], null, {}));
  assert.equal(kept.includes('引用回复上下文'), true, 'no-mid visible quote kept');
  // Same without the policy loaded (local mirror).
  const sb = load({ policy: false });
  for (const bubbleId of ['m1#1', 'm1#99', 'm1#00']) {
    const out = JSON.stringify(sb.ChatContextPolicy.mapHistoryToApiMessages(
      [user, legacy, quoting(bubbleId)], null, {}));
    assert.equal(out.includes(SECRET), false, 'no-policy no-mid quote ' + bubbleId);
  }
});

function sliceSource(source, from, to) {
  const a = source.indexOf(from);
  const b = source.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from);
  return source.slice(a, b);
}

test('settings image-generation context projects hidden segments, fail closed without policy', () => {
  const { ChatMessagePolicy: P } = load();
  const wholeHidden = { ...legacy, mid: 'm8', text: '整条隐藏生图秘密', hiddenInV21: true, hiddenSegments: undefined };
  const history = [user, legacy, wholeHidden];
  const code = sliceSource(read('settings/js/image-generation.js'),
    '    function visibleContextText(', '    function clearObjectUrls(');
  const run = (policy) => {
    const sandbox = {
      console,
      window: policy ? { ChatMessagePolicy: P } : {},
      storage: { getChatHistory: () => history },
      currentRole: () => ({ name: '角色' })
    };
    sandbox.globalThis = sandbox;
    runInNewContext(code + '\nglobalThis.__ctx = conversationContext;', sandbox);
    return sandbox.__ctx('r1');
  };
  const withPolicy = run(true);
  assert.equal(withPolicy.includes(SECRET), false);
  assert.equal(withPolicy.includes('整条隐藏生图秘密'), false);
  assert.equal(withPolicy.includes('可见第一段'), true);
  const noPolicy = run(false);
  assert.equal(noPolicy.includes(SECRET), false);
  assert.equal(noPolicy.includes('可见第一段'), false, 'marked message withheld without policy');
  assert.equal(noPolicy.includes('聊聊旅行计划'), true);
  // The dedicated page loads the policy so visible segments survive.
  const page = read('settings/image-generation.html');
  assert.ok(page.indexOf('chat-message-policy.js') >= 0 &&
    page.indexOf('chat-message-policy.js') < page.indexOf('js/image-generation.js'));
});

test('r3 role image context projects hidden segments, fail closed without policy', () => {
  const { ChatMessagePolicy: P } = load();
  const wholeHidden = { ...legacy, mid: 'm8', text: '整条隐藏生图秘密', deleted: true, hiddenSegments: undefined };
  const malformed = { ...legacy, mid: 'm7', hiddenSegments: ['1'] };
  const history = [user, legacy, malformed, wholeHidden];
  const source = read('settings/js/r3-subpages.js');
  const code = sliceSource(source, '  function visibleContextText(', '  function loadRoleCharacters(');
  const run = (policy) => {
    const sandbox = {
      console,
      window: {
        ...(policy ? { ChatMessagePolicy: P } : {}),
        PhoneStorage: { getChatHistory: () => history }
      }
    };
    sandbox.globalThis = sandbox;
    runInNewContext(code + '\nglobalThis.__ctx = roleConversationContext;', sandbox);
    return sandbox.__ctx('r1');
  };
  const withPolicy = run(true);
  assert.equal(withPolicy.includes(SECRET), false);
  assert.equal(withPolicy.includes('整条隐藏生图秘密'), false);
  assert.equal(withPolicy.includes('可见第一段'), true);
  const noPolicy = run(false);
  assert.equal(noPolicy.includes(SECRET), false);
  assert.equal(noPolicy.includes('可见第一段'), false, 'marked message withheld without policy');
  // Policy is lazy-loaded with the image modules before generation.
  assert.match(source, /IMAGE_MODULES = \[[\s\S]*?chat-message-policy\.js[\s\S]*?image-generation\.js/);
});

test('bridge preview and r21 fallback project hidden segments, fail closed without policy', () => {
  const { ChatMessagePolicy: P } = load();
  const wholeHidden = { ...legacy, mid: 'm8', time: Date.now() + 1000, text: '整条隐藏预览秘密', hiddenInV21: true, hiddenSegments: undefined };
  const newest = { ...legacy, time: Date.now() };
  const history = [user, newest, wholeHidden];
  const code = sliceSource(read('shared/js/chat-v21-bridge.js'),
    '  function text(value) {', '  function hiddenIds(');
  const run = (policy) => {
    const sandbox = {
      console,
      window: policy ? { ChatMessagePolicy: P } : {},
      readArrayTail: () => ({ items: history, complete: true }),
      readJSON: () => history,
      localStorage: { getItem: () => JSON.stringify(history) }
    };
    sandbox.globalThis = sandbox;
    runInNewContext(code +
      '\nglobalThis.__scan = scanLastMessage; globalThis.__hist = historyForR21;', sandbox);
    return sandbox;
  };
  const withPolicy = run(true);
  const preview = withPolicy.__scan(history);
  assert.equal(preview.text.includes(SECRET), false);
  assert.equal(preview.text.includes('整条隐藏预览秘密'), false, 'whole-hidden skipped');
  assert.equal(preview.text.includes('可见第一段'), true);
  const rows = withPolicy.__hist('r1', '角色', 'role');
  assert.equal(JSON.stringify(rows).includes(SECRET), false);
  assert.equal(JSON.stringify(rows).includes('整条隐藏预览秘密'), false);
  assert.equal(JSON.stringify(rows).includes('可见第一段'), true);

  const noPolicy = run(false);
  const preview2 = noPolicy.__scan(history);
  assert.equal(preview2.text, '聊聊旅行计划', 'marked preview withheld, scan continues earlier');
  const rows2 = noPolicy.__hist('r1', '角色', 'role');
  assert.equal(JSON.stringify(rows2).includes(SECRET), false);
  assert.equal(JSON.stringify(rows2).includes('可见第一段'), false);
  assert.equal(JSON.stringify(rows2).includes('聊聊旅行计划'), true);
});

test('chat-extras copy/forward last use visible projection', async () => {
  const { ChatMessagePolicy: P } = load();
  const code = sliceSource(read('chat/chat/js/chat-extras.js'),
    '  function coreCopyLast() {', '  // 给现有加号面板补充入口');
  const run = (history, policy = true) => {
    const copied = [];
    const forwarded = [];
    let buttons = [];
    const sandbox = {
      console,
      loadMessages: () => history,
      showToast() {},
      navigator: { clipboard: { writeText: async (t) => { copied.push(t); } } },
      window: { ...(policy ? { ChatMessagePolicy: P } : {}), prompt() {} },
      getForwardTargets: () => [{ id: 'r2', name: '目标' }],
      forwardMessage: async (resolved, targetId) => { forwarded.push({ resolved, targetId }); },
      openModal: (title, html) => {
        buttons = [...html.matchAll(/data-forward="([0-9]+)"/g)]
          .map(m => ({ dataset: { forward: m[1] }, disabled: false }));
      },
      modalBody: { querySelectorAll: () => buttons },
      closeModal() {},
      escapeHtml: (t) => String(t),
      document: { getElementById: () => ({}) }
    };
    sandbox.globalThis = sandbox;
    runInNewContext(code +
      '\nglobalThis.__copy = coreCopyLast; globalThis.__forward = coreForward;', sandbox);
    return { sandbox, copied, forwarded, buttons: () => buttons };
  };

  const rich = { ...legacy, desc: SECRET, quote: { mid: 'm9', text: SECRET } };
  const a = run([user, rich]);
  a.sandbox.__copy();
  await Promise.resolve();
  assert.equal(a.copied.length, 1);
  assert.equal(a.copied[0].includes(SECRET), false);
  assert.equal(a.copied[0].includes('可见第一段'), true);
  a.sandbox.__forward();
  await a.buttons()[0].onclick();
  assert.equal(a.forwarded.length, 1);
  assert.equal(JSON.stringify(a.forwarded[0].resolved).includes(SECRET), false);
  assert.equal(a.forwarded[0].resolved.text.includes('可见第一段'), true);

  // Whole-hidden last message: copy falls back to the last visible one.
  const wholeHidden = { ...legacy, mid: 'm8', hiddenInV21: true, hiddenSegments: undefined };
  const b = run([user, wholeHidden]);
  b.sandbox.__copy();
  await Promise.resolve();
  assert.deepEqual(b.copied, ['聊聊旅行计划']);

  // Without the policy a marked message is withheld, never copied raw.
  const c = run([user, rich], false);
  c.sandbox.__copy();
  await Promise.resolve();
  assert.deepEqual(c.copied, ['聊聊旅行计划']);
});

test('chat-detail /photo context projects hidden segments, fail closed without policy', () => {
  const { ChatMessagePolicy: P } = load();
  const wholeHidden = { ...legacy, mid: 'm8', text: '整条隐藏生图秘密', hiddenInV21: true, hiddenSegments: undefined };
  const history = [user, legacy, wholeHidden];
  const code = sliceSource(read('chat/chat/chat-detail.html'),
    '        function photoConversationContext(', '        // /photo 为用户显式触发');
  const run = (policy) => {
    const sandbox = { console, window: policy ? { ChatMessagePolicy: P } : {} };
    sandbox.globalThis = sandbox;
    runInNewContext(code + '\nglobalThis.__ctx = photoConversationContext;', sandbox);
    return sandbox.__ctx(history, '角色');
  };
  const withPolicy = run(true);
  assert.equal(withPolicy.includes(SECRET), false);
  assert.equal(withPolicy.includes('整条隐藏生图秘密'), false);
  assert.equal(withPolicy.includes('可见第一段'), true);
  const noPolicy = run(false);
  assert.equal(noPolicy.includes(SECRET), false);
  assert.equal(noPolicy.includes('可见第一段'), false, 'marked message withheld without policy');
});
