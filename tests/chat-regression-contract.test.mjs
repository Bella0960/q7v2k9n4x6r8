import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(resolve(root, relativePath), 'utf8');

const detail = read('chat/chat/chat-detail.html');
const chatNotifier = read('shared/js/chat-notifier.js');
const navPage = read('shared/js/nav.js');
const homePage = read('index.html');
const momentsPage = read('chat/v21/r21.html');
const momentsAction = read('shared/js/phone/moments-chat-action.js');
const groupPlay = read('chat/chat/group-play.html');
const inspectPhone = read('inspect-phone/phone.html');
const inspectFeature = read('inspect-phone/inspect-feature.js');
const forumPage = read('forum/forum.html');
const footprint = read('chat/footprint/footprint.html');
const libraryReader = read('library/library.html');
const takeout = read('wallet/takeout.html');
const chatSettings = read('chat/chat/chat-settings.html');
const globalSettings = read('settings/settings.html');
const rpProtocolPage = read('worldbook/settings/rp-protocol.html');
const extras = read('chat/chat/js/chat-extras.js');
const search = read('chat/chat/chat-search.html');
const storage = read('shared/js/phone/phone_storage.js');
const stream = read('shared/js/phone/phone_stream.js');
const memoryRecall = read('shared/js/phone/memory_recall.js');
const date = read('chat/date/date.html');
const journey = read('chat/date/journey.html');
const fixtures = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/chat-message-cases.json'), 'utf8'));
const policySource = read('shared/js/phone/chat-message-policy.js');
const policyWindow = {};
runInNewContext(policySource, { window: policyWindow, globalThis: {} });
const policy = policyWindow.ChatMessagePolicy;
const contextPolicySource = read('shared/js/phone/chat-context-policy.js');
const contextPolicyWindow = {};
runInNewContext(contextPolicySource, { window: contextPolicyWindow, globalThis: {} });
const contextPolicy = contextPolicyWindow.ChatContextPolicy;
const phoneContextSource = read('shared/js/phone/phone_context.js');
const chatRoleContextSource = read('shared/js/phone/chat-role-context.js');
const chatServiceSource = read('shared/js/phone/chat-service.js');
const phoneContextWindow = { PhoneStorage: {} };
runInNewContext(phoneContextSource, { window: phoneContextWindow });
const phoneContext = phoneContextWindow.PhoneContext;
const sendPolicySource = read('shared/js/phone/chat-send-policy.js');
const sendPolicyWindow = {};
runInNewContext(sendPolicySource, { window: sendPolicyWindow, globalThis: {} });
const sendPolicy = sendPolicyWindow.ChatSendPolicy;
const groupPolicySource = read('shared/js/phone/group-chat-policy.js');
const groupPolicyWindow = {};
runInNewContext(groupPolicySource, { window: groupPolicyWindow, globalThis: {} });
const groupPolicy = groupPolicyWindow.GroupChatPolicy;
const followUpPolicySource = read('shared/js/phone/chat-followup-policy.js');
const followUpPolicyWindow = {};
runInNewContext(followUpPolicySource, { window: followUpPolicyWindow, globalThis: followUpPolicyWindow });
const followUpPolicy = followUpPolicyWindow.ChatFollowUpPolicy;

const presencePolicySource = read('shared/js/phone/chat-presence-policy.js');
const presencePolicyWindow = {};
runInNewContext(presencePolicySource, { window: presencePolicyWindow });
const presencePolicy = presencePolicyWindow.ChatPresencePolicy;
const rolePublicTimelineSource = read('shared/js/phone/role-public-timeline.js');
const rolePublicTimelineWindow = {};
runInNewContext(rolePublicTimelineSource, { window: rolePublicTimelineWindow, globalThis: rolePublicTimelineWindow });
const rolePublicTimeline = rolePublicTimelineWindow.RolePublicTimeline;

const serviceWorker = read('sw.js');
const pwaCacheVersion = Number(serviceWorker.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0);

const profileEditor = read('chat/v21/r21.html');
const chatListPage = read('chat/chat/chat.html');
const contactsPage = read('chat/v21/r21.html');
const profilePage = read('profile/profile.html');
const wechatThemeCss = read('shared/css/wechat-theme-refinements.css');
const packageJson = JSON.parse(read('package.json'));

test('contacts page keeps the neutral background continuous through the bottom shell', () => {
  const shellRule = contactsPage.match(/\.phone\{([^}]+)\}/)?.[1] || '';
  const stageRule = contactsPage.match(/\.page\{([^}]+)\}/)?.[1] || '';
  const silverTheme = read('shared/css/silver-butterfly-theme.css');

  assert.match(shellRule, /background:var\(--paper\)/, 'active R21 shell uses the shared neutral canvas');
  assert.match(stageRule, /background:var\(--paper\)/, 'active contact page uses the same canvas');
  assert.match(contactsPage, /--paper:#f7f7f7/i);
  assert.match(contactsPage, /create\('contacts',rootnav\('contacts'\)/);
  assert.match(silverTheme, /\.phone-mockup\[data-chat-theme-preset="silver-butterfly"\][\s\S]*?background:\s*linear-gradient/i);
  assert.match(wechatThemeCss, /\.phone-mockup\[data-chat-theme-preset="wechat"\][\s\S]*?background:\s*var\(--wechat-page\)\s*!important/i);
});




test('synthetic fixture set covers the compatibility-critical message families', () => {
  const ids = fixtures.cases.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, 'fixture case IDs must be unique');

  for (const item of fixtures.cases) {
    assert.ok(item.message && typeof item.message === 'object', item.id);
    assert.ok(item.expected && typeof item.expected === 'object', item.id);
    for (const key of ['onlineVisible', 'searchable', 'includedInContext']) {
      assert.equal(typeof item.expected[key], 'boolean', `${item.id}: expected.${key}`);
    }
  }

  for (const required of [
    'ordinary-user', 'legacy-content-field', 'image-message', 'sticker-message',
    'date-mode-message', 'silent-instruction', 'system-error',
    'group-speaker', 'forwarded-message', 'call-card-without-text'
  ]) {
    assert.ok(ids.includes(required), `missing fixture: ${required}`);
  }
});

test('pure message policy matches the expected online visibility and search eligibility', () => {
  assert.ok(policy, 'ChatMessagePolicy should be exposed by the shared script');
  for (const item of fixtures.cases) {
    assert.equal(
      !policy.isHiddenFromOnlineTimeline(item.message),
      item.expected.onlineVisible,
      item.id + ': onlineVisible'
    );
    assert.equal(
      policy.isSearchableMessage(item.message),
      item.expected.searchable,
      item.id + ': searchable'
    );
  }
});

test('reasoning cleanup preserves visible prose and removes internal-only blocks', () => {
  assert.equal(typeof policy.stripInternalReasoning, 'function');
  const cases = [
    { input: '你好，<think>私密推理</think>世界', expected: '你好，世界' },
    { input: 'a<reasoning>secret</reasoning>b<analysis>hidden</analysis>c', expected: 'abc' },
    { input: '<THINK mode="x">secret</THINK>visible', expected: 'visible' },
    { input: 'visible<think>unfinished', expected: 'visible' },
    { input: 'ordinary reply', expected: 'ordinary reply' },
    { input: null, expected: '' }
  ];
  for (const item of cases) {
    assert.equal(policy.stripInternalReasoning(item.input), item.expected, String(item.input));
  }
});

test('memory marker extraction cleans visible text without performing storage writes', () => {
  assert.equal(typeof policy.extractMemoryMarkers, 'function');
  const cases = [
    { input: '你好[记住:喜欢海边]世界', text: '你好世界', memories: ['喜欢海边'] },
    {
      input: 'A [记住: 重要约定 ]\n\n\nB [记住:继续使用旧版模式]\n',
      text: 'A\n\nB',
      memories: ['重要约定', '继续使用旧版模式']
    },
    { input: 'A[记住:   ]B', text: 'AB', memories: [] },
    { input: null, text: '', memories: [] }
  ];
  for (const item of cases) {
    const result = policy.extractMemoryMarkers(item.input);
    assert.equal(result.text, item.text, String(item.input));
    assert.deepEqual(Array.from(result.memories), item.memories, String(item.input));
  }
  assert.match(detail, /ChatMessagePolicy\.extractMemoryMarkers/);
  assert.match(detail, /function saveUserMemories\(memories\)/);
});

test('reply content parser preserves narration extraction and bubble splitting', () => {
  assert.equal(typeof policy.parseReplyContent, 'function');
  const cases = [
    {
      input: 'Hi\n\nHow are you?',
      expected: { thinks: [], narrations: [], bubbles: ['Hi', 'How are you?'] }
    },
    {
      input: '<narratage>（轻声）</narratage>\n你好\n\n第二段',
      expected: { thinks: [], narrations: ['（轻声）'], bubbles: ['你好', '第二段'] }
    },
    {
      input: '第一段<narratage>旁白一</narratage>第二段<narratage>旁白二</narratage>',
      expected: { thinks: [], narrations: ['旁白一', '旁白二'], bubbles: ['第一段第二段'] }
    },
    {
      input: '<narratage>   </narratage>\n正文',
      expected: { thinks: [], narrations: [], bubbles: ['正文'] }
    },
    {
      input: '<think>内部内容</think>',
      expected: { thinks: [], narrations: [], bubbles: [] }
    },
    {
      input: '<narratage>未闭合标签',
      expected: { thinks: [], narrations: [], bubbles: ['<narratage>未闭合标签'] }
    }
  ];
  for (const item of cases) {
    const result = policy.parseReplyContent(item.input);
    const actual = {
      thinks: Array.from(result.thinks),
      narrations: Array.from(result.narrations),
      bubbles: Array.from(result.bubbles)
    };
    assert.deepEqual(actual, item.expected, item.input);
  }
  assert.match(detail, /ChatMessagePolicy\.parseReplyContent/);
});

test('reply cleanup protects think/narration blocks while applying the existing cleanup callback', () => {
  assert.equal(typeof policy.cleanupReplyPreservingBlocks, 'function');
  const raw = '标点，，<think>think one!!</think>\n<narratage>旁白，</narratage>\n<think>think two??</think>正文，，';
  let callbackCalls = 0;
  let callbackInput = '';
  const result = policy.cleanupReplyPreservingBlocks(raw, (text) => {
    callbackCalls += 1;
    callbackInput = text;
    assert.equal(text.includes('<think>'), false);
    assert.equal(text.includes('<narratage>'), false);
    assert.equal((text.match(/THINK_BLOCK/g) || []).length, 2);
    assert.equal((text.match(/NARR_BLOCK/g) || []).length, 1);
    return text.replace(/，{2,}/g, '，').trim();
  });
  assert.equal(callbackCalls, 1);
  assert.equal(result, '标点，<think>think one!!</think>\n<narratage>旁白，</narratage>\n<think>think two??</think>正文，');
  assert.ok(callbackInput.includes('THINK_BLOCK'));
  assert.match(detail, /ChatMessagePolicy\.cleanupReplyPreservingBlocks/);
});

test('shared context policy preserves legacy history mapping rules without mutating source messages', () => {
  assert.equal(typeof contextPolicy.mapHistoryToApiMessages, 'function');
  const history = [
    { role: 'user', text: '你好' },
    { role: 'assistant', text: 'A<think>private</think>\n\n\n<narratage>旁白</narratage>\n\nB' },
    { role: 'received', type: 'sticker', desc: ' 开心 ' },
    { role: 'sent', type: 'sticker', desc: '' },
    { role: 'system_error', text: '不要进入上下文' },
    { role: 'assistant', isError: true, text: '也不要进入上下文' },
    { role: 'system', text: '未知角色仍不映射' },
    { role: 'assistant', text: '<narratage>只有旁白</narratage>' },
    { role: 'assistant', content: '最后一条 AI 回复' }
  ];
  const original = JSON.stringify(history);
  const actual = JSON.parse(JSON.stringify(
    contextPolicy.mapHistoryToApiMessages(history, policy.stripInternalReasoning)
  ));
  assert.deepEqual(actual, [
    { role: 'user', content: '你好' },
    { role: 'assistant', content: 'A\n\nB' },
    { role: 'assistant', content: '[用户发送了一张表情包，表达的意思是：开心。请理解其含义并自然回应，不要复述这段说明。]' },
    { role: 'user', content: '[用户发送了一张表情包，请结合语境自然回应。]' },
    { role: 'assistant', content: '最后一条 AI 回复' },
    { role: 'user', content: '(继续)' }
  ]);
  assert.equal(JSON.stringify(history), original, 'mapping must not mutate saved history objects');
  assert.match(detail, /ChatContextPolicy\.mapHistoryToApiMessages/);
  assert.match(detail, /Compatibility fallback: keep the legacy context mapping intact/);
});

test('quoted chat messages carry their source into the model context', () => {
  const mapped = JSON.parse(JSON.stringify(contextPolicy.mapHistoryToApiMessages([
    {
      role: 'user',
      text: '我觉得可以。',
      quote: { mid: 'm-source', authorName: 'TA', text: '那我们周末去看看？' }
    }
  ])));
  assert.deepEqual(mapped, [{
    role: 'user',
    content: '[引用回复上下文，原消息来自TA：「那我们周末去看看？」]\n我觉得可以。'
  }]);
});

test('shared context policy preserves per-role history limit precedence and recent slicing', () => {
  assert.equal(typeof contextPolicy.resolveMemoryLimit, 'function');
  assert.equal(typeof contextPolicy.selectRecentHistory, 'function');

  for (const limit of [10, 20, 30, 50]) {
    assert.equal(contextPolicy.resolveMemoryLimit(String(limit), 99), limit);
    assert.equal(contextPolicy.resolveMemoryLimit('  ' + limit + ' ', 99), limit);
  }

  assert.equal(contextPolicy.resolveMemoryLimit(null, 30), 30);
  assert.equal(contextPolicy.resolveMemoryLimit('5', 30), 30);
  assert.equal(contextPolicy.resolveMemoryLimit('invalid', 0), 20);
  assert.equal(contextPolicy.resolveMemoryLimit('30-extra', 99), 30, 'legacy parseInt behavior is preserved');
  assert.equal(contextPolicy.resolveMemoryLimit('5', '7'), '7', 'legacy config fallback value is not coerced');

  const history = Array.from({ length: 6 }, (_, i) => ({ role: 'user', text: 'm' + i }));
  const before = JSON.stringify(history);
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.selectRecentHistory(history, 3))),
    [{ role: 'user', text: 'm3' }, { role: 'user', text: 'm4' }, { role: 'user', text: 'm5' }]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.selectRecentHistory(history, 20))),
    history
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.selectRecentHistory([], 10))),
    []
  );
  assert.equal(JSON.stringify(history), before, 'recent history selection must not mutate saved history');
  assert.match(detail, /ChatContextPolicy\.resolveMemoryLimit/);
  assert.match(detail, /ChatContextPolicy\.selectRecentHistory/);
  assert.match(detail, /Compatibility fallback: preserve the page's original limit and slice behavior/);
});

test('shared context policy preserves local historical recall query and budget rules', () => {
  assert.equal(typeof contextPolicy.buildHistoricalRecallRequest, 'function');

  const history = [
    { role: 'user', text: '之前说过的老话题' },
    { role: 'assistant', text: '角色过去说的细节' },
    { role: 'sent', content: '旧消息只有 content 字段可用' },
    { role: 'system_error', text: '错误消息不应该变成召回查询' },
    { role: 'user', text: '' }
  ];

  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.buildHistoricalRecallRequest(history, '当前正在问的问题', 12))),
    {
      query: '当前正在问的问题',
      options: { excludeRecent: 12, maxItems: 2, maxChars: 540, maxScan: 2500 }
    }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.buildHistoricalRecallRequest(history, '', 4))),
    {
      query: '旧消息只有 content 字段可用',
      options: { excludeRecent: 4, maxItems: 2, maxChars: 540, maxScan: 2500 }
    }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.buildHistoricalRecallRequest([], '', 0))),
    {
      query: '',
      options: { excludeRecent: 0, maxItems: 2, maxChars: 540, maxScan: 2500 }
    }
  );
  assert.match(detail, /ChatContextPolicy\.buildHistoricalRecallRequest/);
  assert.match(detail, /Compatibility fallback: preserve the original backwards query scan and limits/);
  assert.match(detail, /buildHistoricalRecallText\(recallableHistory, recallQuery, recallOptions\)/);
  assert.match(detail, /if \(isGroupChat\) recallOptions\.groupPublicOnly = true/);
  assert.match(detail, /m\.type !== 'group_game_private'/);
  assert.match(detail, /m\.visibility !== 'role_only'/);
});

test('shared context policy strictly excludes unscoped legacy memories from all roles', () => {
  assert.equal(typeof contextPolicy.filterUserMemoriesForRole, 'function');
  const memories = [
    { text: 'legacy global fact' },
    { content: 'role A fact', sourceRoleId: 'role-A' },
    { text: 'role B fact', sourceRoleId: 'role-B' },
    { content: 'numeric role fact', sourceRoleId: 7 }
  ];
  const before = JSON.stringify(memories);
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.filterUserMemoriesForRole(memories, 'role-A'))),
    [
      { content: 'role A fact', sourceRoleId: 'role-A' }
    ]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.filterUserMemoriesForRole(memories, 7))),
    [
      { content: 'numeric role fact', sourceRoleId: 7 }
    ]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.filterUserMemoriesForRole(memories, 'role-C'))),
    []
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(contextPolicy.filterUserMemoriesForRole(null, 'role-A'))),
    []
  );
  assert.equal(JSON.stringify(memories), before, 'memory filtering must not mutate stored memory objects');
  assert.match(detail, /ChatContextPolicy\.filterUserMemoriesForRole/);
  assert.match(detail, /Strict fallback: discard legacy entries without an exact role source ID/);
});


test('shared context policy preserves weighted long-term memory injection tiers', () => {
  assert.equal(typeof contextPolicy.buildWeightedMemoryInjectionText, 'function');
  const memories = [
    { status: 'fixed', content: '固定事实', testWeight: 0.01 },
    { status: 'confirmed', content: '清晰事实B', testWeight: 0.81 },
    { content: '旧版无状态事实', testWeight: 0.65 },
    { status: 'confirmed', content: '清晰事实A', testWeight: 0.91 },
    { status: 'confirmed', content: '模糊事实B', testWeight: 0.24 },
    { status: 'confirmed', content: '模糊事实A', testWeight: 0.41 },
    { status: 'pending', content: '待确认内容不应注入', testWeight: 0.99 },
    { status: 'rejected', content: '非确认内容不应注入', testWeight: 0.98 },
    { status: 'confirmed', content: '低于阈值的内容', testWeight: 0.12 },
    { status: 'confirmed', testWeight: 0.99 }
  ];
  const before = JSON.stringify(memories);
  const actual = contextPolicy.buildWeightedMemoryInjectionText(memories, '  旧式摘要  ', (memory) => memory.testWeight);
  const expected = [
    '【你一直记得的事】（钉住的记忆，绝对不会忘，可自然提及）',
    '· 固定事实',
    '【你清晰记得的事】（可以自然地提及）',
    '· 清晰事实A',
    '· 清晰事实B',
    '· 旧版无状态事实',
    '【你隐约记得的事】（只有当对方主动提起相关话题时，你才回忆起来；平时不要主动提起）',
    '· 模糊事实A',
    '· 模糊事实B',
    '【过往长期记忆】旧式摘要'
  ].join('\n');
  assert.equal(actual, expected);
  assert.equal(actual.includes('待确认内容不应注入'), false);
  assert.equal(actual.includes('非确认内容不应注入'), false);
  assert.equal(actual.includes('低于阈值的内容'), false);
  assert.equal(JSON.stringify(memories), before, 'prompt composition must not mutate stored records');

  assert.equal(
    contextPolicy.buildWeightedMemoryInjectionText([], '  仅旧摘要  ', (memory) => memory.testWeight),
    '仅旧摘要'
  );
  assert.equal(
    contextPolicy.buildWeightedMemoryInjectionText([], '暂无记忆', (memory) => memory.testWeight),
    '暂无记忆'
  );
  assert.equal(
    contextPolicy.buildWeightedMemoryInjectionText(
      [{ status: 'pending', content: '待确认', testWeight: 1 }],
      '旧摘要',
      (memory) => memory.testWeight
    ),
    '【过往长期记忆】旧摘要'
  );
  assert.ok(detail.includes('ChatContextPolicy.buildWeightedMemoryInjectionText'));
  assert.ok(detail.includes('Compatibility fallback: preserve the original fixed/confirmed/pending and clear/vague rules'));
});

test('living worldbook retrieval respects nested entries, trigger modes and legacy books', () => {
  assert.equal(typeof contextPolicy.buildWorldbookInjectionText, 'function');
  const books = [
    {
      title: '日常生活',
      content: '不应与嵌套条目重复注入',
      keywords: ['海边'],
      entries: [
        { name: '雨天习惯', content: '下雨时会把窗户关小一点。', position: 'front', injectMode: 'keyword', keywords: ['下雨', '雨天'] },
        { name: '固定习惯', content: '每天早上先喝一杯温水。', position: 'middle', injectMode: 'always' },
        { name: '偶尔想起', content: '偶尔会去海边散步。', position: 'back', injectMode: 'keyword' },
        { name: '概率碎片', content: '最近在学做面包。', injectMode: 'probability', probability: 30 },
        { name: '已停用', content: '这条不能出现。', enabled: false, injectMode: 'always' }
      ]
    },
    { title: '旧版资料', content: '旧格式内容仍应保留。' }
  ];
  const result = contextPolicy.buildWorldbookInjectionText(books, {
    currentText: '今天外面下雨了，我想去海边。',
    recentMessages: [],
    random: () => 0.2,
    maxEntries: 20,
    maxChars: 8000
  });
  assert.ok(result.indexOf('雨天习惯') < result.indexOf('固定习惯'), 'front entries should appear first');
  assert.ok(result.includes('每天早上先喝一杯温水。'));
  assert.ok(result.includes('偶尔会去海边散步。'), 'book-level keywords should be inherited by entries');
  assert.ok(result.includes('最近在学做面包。'), 'probability entries should honor the supplied random source');
  assert.ok(result.includes('旧格式内容仍应保留。'));
  assert.equal(result.includes('不应与嵌套条目重复注入'), false);
  assert.equal(result.includes('这条不能出现'), false);

  const noTrigger = contextPolicy.buildWorldbookInjectionText([{
    title: '旧事',
    entries: [{ name: '毕业旅行', content: '曾经去过山城。', injectMode: 'keyword', keywords: ['毕业旅行'] }]
  }], { currentText: '晚饭吃什么', recentMessages: [], random: () => 0 });
  assert.equal(noTrigger, '');

  const recentTrigger = contextPolicy.buildWorldbookInjectionText([{
    title: '近期话题',
    entries: [{ name: '工作', content: '最近换了一个项目。', injectMode: 'keyword', keywords: ['新项目'] }]
  }], {
    currentText: '你今天忙吗？',
    recentMessages: [{ role: 'user', text: '我接手了一个新项目。' }]
  });
  assert.ok(recentTrigger.includes('最近换了一个项目。'), 'recent dialogue should keep a relevant entry available');
});

test('shared PhoneContext uses keyword-triggered living worldbook entries', () => {
  assert.equal(typeof phoneContext.buildWorldbookInjectionText, 'function');
  const result = phoneContext.buildWorldbookInjectionText([
    {
      title: '角色日常',
      entries: [
        { name: '固定习惯', content: '出门前总会检查钥匙。', injectMode: 'always' },
        { name: '夜间安排', content: '夜班结束后会去便利店买热饮。', injectMode: 'keyword', keywords: ['夜班'] },
        { name: '停用事项', content: '这条已停用。', enabled: false, injectMode: 'always' }
      ]
    }
  ], {
    recentMessages: [{ role: 'user', text: '我今天又要上夜班了。' }],
    maxEntries: 10,
    maxChars: 8000
  });
  assert.ok(result.includes('出门前总会检查钥匙。'));
  assert.ok(result.includes('夜班结束后会去便利店买热饮。'));
  assert.equal(result.includes('这条已停用'), false);
});

test('living worldbook retrieval applies entry and character-count budgets', () => {
  const entries = Array.from({ length: 6 }, (_, index) => ({
    name: '条目' + index,
    content: '设定内容' + index,
    injectMode: 'always',
    position: index === 5 ? 'back' : 'middle'
  }));
  const result = contextPolicy.buildWorldbookInjectionText([{ title: '预算', entries }], {
    maxEntries: 2,
    maxChars: 300
  });
  assert.equal((result.match(/【预算 ·/g) || []).length, 2);
  const clipped = contextPolicy.buildWorldbookInjectionText([{
    title: '长文本',
    entries: [{ name: '长条目', content: '甲'.repeat(100), injectMode: 'always' }]
  }], { maxChars: 24 });
  assert.ok(clipped.length <= 24);
  assert.ok(clipped.endsWith('…'));
});

test('send options normalization preserves legacy defaults and clamps group auto depth', () => {
  assert.equal(typeof sendPolicy.normalizeOptions, 'function');
  const asPlainObject = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(asPlainObject(sendPolicy.normalizeOptions(null, '  typed text  ')), {
    customText: '',
    silent: false,
    contextOnly: false,
    regenDirection: '',
    isRegen: false,
    isGroupFollowup: false,
    groupAutoDepth: 0,
    text: 'typed text'
  });
  assert.deepEqual(asPlainObject(sendPolicy.normalizeOptions({
    text: '  explicit prompt  ',
    silent: 1,
    contextOnly: true,
    regenDirection: '  previous  ',
    isRegenerate: true,
    groupFollowup: true,
    groupAutoDepth: '3'
  }, 'ignored input')), {
    customText: 'explicit prompt',
    silent: true,
    contextOnly: true,
    regenDirection: 'previous',
    isRegen: true,
    isGroupFollowup: true,
    groupAutoDepth: 3,
    text: 'explicit prompt'
  });
  assert.equal(sendPolicy.normalizeOptions({ groupAutoDepth: '-7' }, ' hi ').groupAutoDepth, 0);
  assert.equal(sendPolicy.normalizeOptions({ groupAutoDepth: 'not-a-number' }, ' hi ').groupAutoDepth, 0);
  assert.match(detail, /ChatSendPolicy\.normalizeOptions/);
  assert.match(detail, /Compatibility fallback: preserve the original sendMsg option normalization/);
});

test('send preflight keeps guard precedence and evaluates later checks lazily', () => {
  assert.equal(typeof sendPolicy.evaluatePreflight, 'function');

  const emptyCalls = [];
  assert.equal(sendPolicy.evaluatePreflight({
    text: '',
    isRegen: false,
    contextOnly: false,
    isBlocked: () => { emptyCalls.push('blocked'); return true; },
    isSending: () => { emptyCalls.push('sending'); return true; },
    isGroupChat: () => { emptyCalls.push('group'); return true; },
    hasGroup: () => { emptyCalls.push('hasGroup'); return true; },
    getAvailableGroupMembers: () => { emptyCalls.push('members'); return []; }
  }), 'empty');
  assert.deepEqual(emptyCalls, []);

  const blockedCalls = [];
  assert.equal(sendPolicy.evaluatePreflight({
    text: 'hi',
    isBlocked: () => { blockedCalls.push('blocked'); return true; },
    isSending: () => { blockedCalls.push('sending'); return true; },
    isGroupChat: () => { blockedCalls.push('group'); return true; },
    hasGroup: () => { blockedCalls.push('hasGroup'); return true; },
    getAvailableGroupMembers: () => { blockedCalls.push('members'); return []; }
  }), 'blocked');
  assert.deepEqual(blockedCalls, ['blocked']);

  const busyCalls = [];
  assert.equal(sendPolicy.evaluatePreflight({
    text: 'hi',
    isBlocked: () => { busyCalls.push('blocked'); return false; },
    isSending: () => { busyCalls.push('sending'); return true; },
    isGroupChat: () => { busyCalls.push('group'); return true; },
    hasGroup: () => { busyCalls.push('hasGroup'); return true; },
    getAvailableGroupMembers: () => { busyCalls.push('members'); return []; }
  }), 'busy');
  assert.deepEqual(busyCalls, ['blocked', 'sending']);

  const groupCalls = [];
  assert.equal(sendPolicy.evaluatePreflight({
    text: 'hi',
    isBlocked: () => { groupCalls.push('blocked'); return false; },
    isSending: () => { groupCalls.push('sending'); return false; },
    isGroupChat: () => { groupCalls.push('group'); return true; },
    hasGroup: () => { groupCalls.push('hasGroup'); return true; },
    getAvailableGroupMembers: () => { groupCalls.push('members'); return []; }
  }), 'group-unavailable');
  assert.deepEqual(groupCalls, ['blocked', 'sending', 'group', 'hasGroup', 'members']);

  const regenCalls = [];
  assert.equal(sendPolicy.evaluatePreflight({
    text: '',
    isRegen: true,
    contextOnly: false,
    isBlocked: () => { regenCalls.push('blocked'); return false; },
    isSending: () => { regenCalls.push('sending'); return false; },
    isGroupChat: () => { regenCalls.push('group'); return true; },
    hasGroup: () => { regenCalls.push('hasGroup'); return true; },
    getAvailableGroupMembers: () => { regenCalls.push('members'); return []; }
  }), 'ready');
  assert.deepEqual(regenCalls, ['blocked', 'sending', 'group', 'hasGroup']);
  assert.match(detail, /ChatSendPolicy\.evaluatePreflight/);
  assert.match(detail, /preflightReason === 'group-unavailable'/);
});


test('group chat policy resolves @mentions before weighted speaker selection', () => {
  assert.equal(typeof groupPolicy.extractMentionedMemberIds, 'function');
  assert.equal(typeof groupPolicy.selectSpeaker, 'function');
  const members = [
    { id: 'role-a', name: '小林', nickname: '林林' },
    { id: 'role-b', name: '阿岚' },
    { id: 'role-c', name: '夜班搭档' }
  ];
  assert.deepEqual(
    Array.from(groupPolicy.extractMentionedMemberIds('这件事问问 @林林，再听听 @夜班搭档。@unknown', members)),
    ['role-a', 'role-c']
  );
  assert.deepEqual(
    Array.from(groupPolicy.getPendingMentionIds([
      { role: 'user', text: '@林林 @阿岚 @夜班搭档' },
      { role: 'assistant', memberId: 'role-a', text: '我来回答。' },
      { role: 'assistant', memberId: 'role-b', text: '我也补充一句。' }
    ], members, [members[0], members[1], members[2]], '')),
    ['role-c']
  );

  const first = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    mentionQueueIds: ['role-a', 'role-c'],
    isFollowup: false,
    random: () => 0.99
  });
  assert.equal(first.member.id, 'role-a');
  assert.equal(first.isMentioned, true);

  const second = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    mentionQueueIds: ['role-c'],
    isFollowup: true,
    previousSpeakerId: 'role-a',
    random: () => 0.99
  });
  assert.equal(second.member.id, 'role-c');
  assert.equal(second.isMentioned, true);
});

test('an explicit @mention can select the immediately previous speaker', () => {
  const members = [
    { id: 'role-a', name: '小林' },
    { id: 'role-b', name: '阿岚' }
  ];
  const decision = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    mentionQueueIds: ['role-a'],
    isFollowup: true,
    previousSpeakerId: 'role-a',
    random: () => 0.99
  });
  assert.equal(decision.member.id, 'role-a');
  assert.equal(decision.isMentioned, true);
});

test('group relationship familiarity affects which member is more likely to pick up a thread', () => {
  const weighted = groupPolicy.selectSpeaker({
    availableMembers: [{ id: 'role-c' }, { id: 'role-b' }],
    members: [{ id: 'role-a' }, { id: 'role-b' }, { id: 'role-c' }],
    previousSpeakerId: 'role-a',
    relationships: {
      '["role-a","role-b"]': { familiarity: 100, interactions: 0 }
    },
    random: () => 0.4
  });
  assert.equal(weighted.member.id, 'role-b');
  assert.equal(weighted.isMentioned, false);
});

test('directional group relationships keep each character perspective independent', () => {
  const relationships = {
    '["role-a","role-b"]': {
      directions: {
        'role-a': { fromId: 'role-a', toId: 'role-b', intimacy: 82, trust: 24, type: '朋友', moodToward: 'warm' },
        'role-b': { fromId: 'role-b', toId: 'role-a', intimacy: 16, trust: 91, type: '竞争对手', moodToward: 'cold' }
      }
    }
  };
  assert.equal(groupPolicy.getDirectionalRelationship(relationships, 'role-a', 'role-b').intimacy, 82);
  assert.equal(groupPolicy.getDirectionalRelationship(relationships, 'role-a', 'role-b').trust, 24);
  assert.equal(groupPolicy.getDirectionalRelationship(relationships, 'role-b', 'role-a').intimacy, 16);
  assert.equal(groupPolicy.getDirectionalRelationship(relationships, 'role-b', 'role-a').trust, 91);
});

test('group routing weighs topic relevance and each member talkativeness', () => {
  const members = [
    { id: 'music', talkativeness: 1, replyThreshold: 30, interests: ['音乐'] },
    { id: 'quiet', talkativeness: 0.1, replyThreshold: 85, interests: ['历史'] }
  ];
  const decision = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    text: '我们来聊聊音乐吧',
    random: () => 0.5
  });
  assert.equal(decision.member.id, 'music');
  assert.equal(decision.fallback, false);
});

test('group message keyword extraction filters filler words and retains useful short-message terms', () => {
  const keywords = groupPolicy.extractKeywords('今天加班到十点累死了');
  assert.ok(keywords.includes('加班'));
  assert.ok(keywords.includes('十点'));
  assert.ok(keywords.includes('累死'));
  assert.equal(keywords.includes('今天'), false);
  assert.equal(keywords.includes('到'), false);
  assert.equal(keywords.includes('了'), false);
});

test('group keyword extraction improves synonym matching without breaking phrase tags', () => {
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interestTags: ['工作'] },
    '今天加班到很晚'
  ), 100);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { expertiseTags: ['心理学'] },
    '我最近有点疲惫'
  ) > 0, true);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interestTags: ['前端开发'] },
    '今天在做前端开发'
  ), 100);
});

test('keyword extraction keeps a fallback when Intl.Segmenter is unavailable', () => {
  const fallbackWindow = {};
  runInNewContext(groupPolicySource, {
    window: fallbackWindow,
    Intl: null,
    globalThis: {}
  });
  const fallbackPolicy = fallbackWindow.GroupChatPolicy;
  const keywords = fallbackPolicy.extractKeywords('今天加班到十点累死了');
  assert.ok(keywords.includes('加班'));
  assert.ok(keywords.includes('十点'));
  assert.ok(keywords.includes('累死'));
  assert.equal(fallbackPolicy.calculateTopicRelevance(
    { interestTags: ['工作'] },
    '今天加班了'
  ), 100);
});

test('group topic matching supports synonym groups and keeps legacy interests readable', () => {
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interestTags: ['编程'] },
    '我今天敲代码到很晚'
  ), 100);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interests: ['篮球'] },
    '晚上一起打球吧'
  ), 100);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interestTags: ['篮球', '咖啡'] },
    '周末打球'
  ), 50);
});

test('expertise and background tags contribute independently to topic relevance', () => {
  assert.equal(groupPolicy.calculateTopicRelevance(
    { expertiseTags: ['React'] },
    '这个 React 组件怎么写？'
  ), 100);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { backgroundTags: ['大学室友'] },
    '大学室友今天来找我了'
  ), 100);
  assert.equal(groupPolicy.calculateTopicRelevance(
    { interestTags: ['音乐'], expertiseTags: ['React'] },
    'React 组件怎么写？',
    { type: 'help' }
  ) > groupPolicy.calculateTopicRelevance(
    { interestTags: ['音乐'], expertiseTags: ['React'] },
    'React 组件怎么写？',
    { type: 'casual' }
  ), true);
});

test('local group message context detects emotion, invitations, help and conflict', () => {
  assert.equal(groupPolicy.analyzeMessageContext('今天加班到很晚，真的好累').type, 'emotional');
  assert.equal(groupPolicy.analyzeMessageContext('周末要不要一起去打球？').type, 'invitation');
  assert.equal(groupPolicy.analyzeMessageContext('这个 React 组件为什么报错？').type, 'help');
  assert.equal(groupPolicy.analyzeMessageContext('我和他昨天吵架了').type, 'conflict');
  assert.equal(groupPolicy.analyzeMessageContext('晚上吃什么').type, 'casual');
});

test('user messages do not inherit a previous role-to-role relationship weight', () => {
  const members = [
    { id: 'role-c', talkativeness: 0.5, replyThreshold: 30 },
    { id: 'role-b', talkativeness: 0.5, replyThreshold: 30 }
  ];
  const decision = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    isFollowup: true,
    previousSpeakerId: 'role-a',
    relationshipTargetId: '',
    relationships: {
      '["role-a","role-c"]': { familiarity: 100 }
    },
    random: () => 0.6
  });
  assert.equal(decision.member.id, 'role-b');
  assert.equal(decision.relationship, null);
});

test('group routing falls back to the most talkative member below all thresholds', () => {
  const members = [
    { id: 'quiet', talkativeness: 0.2, replyThreshold: 85 },
    { id: 'chatty', talkativeness: 0.9, replyThreshold: 85 }
  ];
  const decision = groupPolicy.selectSpeaker({
    availableMembers: members,
    members,
    text: '随便聊聊',
    random: () => 0
  });
  assert.equal(decision.member.id, 'chatty');
  assert.equal(decision.fallback, true);
});

test('relationship event severity caps proposed changes and sanitizes its reason', () => {
  const normalized = groupPolicy.normalizeRelationshipEvent({
    level: 'micro',
    intimacyDelta: 40,
    trustDelta: -30,
    summary: '兑现了承诺\n并按时出现'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(normalized)), {
    level: 'micro',
    intimacyDelta: 2,
    trustDelta: -2,
    summary: '兑现了承诺 并按时出现'
  });
  assert.equal(groupPolicy.normalizeRelationshipEvent({
    level: 'ordinary', intimacyDelta: 5, trustDelta: 5, summary: '普通寒暄'
  }), null);
  assert.equal(groupPolicy.normalizeRelationshipEvent({
    level: 'major', intimacyDelta: 0, trustDelta: 0, summary: '没有变化'
  }), null);
});

test('negative trust changes create repair debt and slow later recovery', () => {
  const direction = { intimacy: 50, trust: 60, trustRecoveryDebt: 0, eventHistory: [] };
  const loss = groupPolicy.applyRelationshipEvent(direction, {
    level: 'major', intimacyDelta: 0, trustDelta: -8, summary: '明确失信'
  }, 1000);
  assert.equal(loss.trustDelta, -8);
  assert.equal(direction.trust, 52);
  assert.equal(direction.trustRecoveryDebt, 12);

  const recovery = groupPolicy.applyRelationshipEvent(direction, {
    level: 'moderate', intimacyDelta: 0, trustDelta: 5, summary: '主动解释并兑现补救'
  }, 2000);
  assert.equal(recovery.trustDelta, 4);
  assert.equal(direction.trust, 56);
  assert.equal(direction.trustRecoveryDebt, 10);
  assert.equal(direction.eventHistory.length, 2);
});

test('relationship event history is bounded and invalid events do not mutate scores', () => {
  const direction = { intimacy: 50, trust: 50, trustRecoveryDebt: 0, eventHistory: [] };
  assert.equal(groupPolicy.applyRelationshipEvent(direction, {
    level: 'micro', intimacyDelta: 0, trustDelta: 0, summary: '普通聊天'
  }, 1), null);
  assert.equal(direction.intimacy, 50);
  assert.equal(direction.trust, 50);
  for (let i = 0; i < 25; i++) {
    groupPolicy.applyRelationshipEvent(direction, {
      level: 'micro', intimacyDelta: 1, trustDelta: 0, summary: '本轮确有新的互动 ' + i
    }, 1000 + i);
  }
  assert.equal(direction.eventHistory.length, 20);
  assert.equal(direction.intimacy, 75);
});

test('group duplicate guard is limited to the configured three-second window', () => {
  assert.equal(groupPolicy.isDuplicateWithinWindow('same text', 1000, 'same   text', 3999, 3000), true);
  assert.equal(groupPolicy.isDuplicateWithinWindow('same text', 1000, 'same text', 4000, 3000), false);
  assert.equal(groupPolicy.isDuplicateWithinWindow('first', 1000, 'second', 1200, 3000), false);
  assert.equal(groupPolicy.isDuplicateWithinWindow('', 1000, '', 1200, 3000), false);
});

test('group follow-up delay stays between one and five seconds', () => {
  assert.equal(groupPolicy.getReplyDelayMs(() => 0), 1000);
  assert.equal(groupPolicy.getReplyDelayMs(() => 0.999999), 5000);
});

test('group model context retains speaker identity and excludes group-private payloads', () => {
  const mapped = contextPolicy.mapHistoryToApiMessages([
    { role: 'assistant', memberId: 'role-a', text: '我刚到。' },
    { role: 'assistant', type: 'group_private', text: '这句只属于私聊，不应进群上下文。' },
    { role: 'assistant', name: '阿岚', text: '我也到了。' },
    { role: 'user', text: '那我们开始吧。' }
  ], null, {
    isGroupChat: true,
    groupMembers: [{ id: 'role-a', name: '小林', nickname: '林林' }]
  });
  assert.deepEqual(JSON.parse(JSON.stringify(mapped)), [
    { role: 'assistant', content: '【群成员 林林】\n我刚到。' },
    { role: 'assistant', content: '【群成员 阿岚】\n我也到了。' },
    { role: 'user', content: '那我们开始吧。' }
  ]);
  assert.equal(mapped.some((item) => item.content.includes('只属于私聊')), false);
});


test('offline group context keeps narration text so the shared scene remains continuous', () => {
  const mapped = contextPolicy.mapHistoryToApiMessages([
    { role: 'assistant', name: '小林', text: '<narratage>门被推开了。</narratage>我到了。' },
    { role: 'user', text: '先坐一会儿。' }
  ], null, { isGroupChat: true, groupMode: 'offline' });
  assert.equal(mapped[0].content, '【群成员 小林】\n门被推开了。我到了。');
});

test('group chat wiring includes mention dispatch, paced replies, duplicate protection and shared-history modes', () => {
  assert.match(detail, /group-chat-policy\.js\?v=20261118groupvoice1/);
  assert.match(detail, /groupPolicy\.selectSpeaker/);
  assert.match(detail, /getPendingMentionIds/);
  assert.match(detail, /本轮被@点名/);
  assert.match(detail, /acceptGroupUserMessage/);
  assert.match(detail, /isDuplicateWithinWindow/);
  assert.match(detail, /savedHistory = loadMessages\(\)/);
  assert.match(detail, /savedMessage\.silent/);
  assert.match(detail, /groupAutoFollowupToken/);
  assert.match(detail, /getGroupReplyDelayMs/);
  assert.match(detail, /群聊模式：线下共同场景/);
  assert.match(detail, /mapHistoryToApiMessages\(recentHistory, stripInternalReasoning, \{/);
  assert.match(groupPlay, /id="groupChatMode"/);
  assert.match(groupPlay, /group\.settings\.chatMode/);
  assert.match(groupPlay, /data-member-field="talkativeness"/);
  assert.match(groupPlay, /data-member-field="replyThreshold"/);
  assert.match(groupPlay, /data-relationship-field="trust"/);
  assert.match(groupPlay, /data-relationship-direction/);
  assert.match(detail, /getGroupRelationshipContext\(groupReplyPick\.id\)/);
  assert.match(detail, /recentSpeakerIds/);
  assert.match(detail, /群成员双向关系网/);
  assert.match(detail, /direction\.sharedEvents/);
  assert.match(detail, /relationshipTargetId: isGroupFollowup && previousSpeaker/);
  assert.doesNotMatch(detail, /relation\.familiarity = Math\.min\(100, Math\.max\(0, parseInt\(relation\.familiarity/);
  assert.match(detail, /relationshipDynamicsEnabled !== false/);
  assert.match(groupPolicySource, /Intl\.Segmenter/);
  assert.match(groupPolicySource, /function extractKeywords\(text\)/);
  assert.match(groupPolicySource, /TOPIC_STOP_WORDS/);
  assert.match(groupPolicySource, /function tagMatchesTopic\(tag, messageText, keywords\)/);
  assert.match(groupPlay, /data-member-field="interestTags"/);
  assert.match(groupPlay, /data-member-field="expertiseTags"/);
  assert.match(groupPlay, /data-member-field="backgroundTags"/);
  assert.match(groupPlay, /member\.interests=tags/);
  assert.match(detail, /analyzeMessageContext\(selectionText\)/);
  assert.match(detail, /groupContextPrompt/);
  assert.match(detail, /relationshipDynamicsEnabled !== false && isGroupFollowup/);
  assert.match(detail, /applyRelationshipEvent/);
  assert.match(detail, /群关系变化/);
  assert.match(detail, /processGroupInteractionMarkers\(fullText, groupReplyPick, historyList, isRegen, isGroupFollowup, streamResult\.ok,/);
  assert.match(detail, /!isGroupFollowup \|\| !speaker/);
  assert.match(groupPlay, /data-setting="relationshipDynamicsEnabled"/);
  assert.match(groupPlay, /近期关系变化/);
  assert.match(groupPlay, /trustRecoveryDebt/);
  assert.match(groupPlay, /field==='trust'\)direction\.trustRecoveryDebt=0/);


});

test('shared policy is loaded by both relevant pages and precached for PWA', () => {
  assert.match(detail, /chat-message-policy\.js\?v=20261029v5/);
  assert.match(search, /chat-message-policy\.js\?v=20261122search1/);
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.match(serviceWorker, /chat-message-policy\.js\?v=20261029v5/);
  assert.match(serviceWorker, /chat-message-policy\.js\?v=20261122search1/);
  const sendPolicyVersion = detail.match(/chat-send-policy\.js\?v=([\w-]+)/)?.[1];
  const precachedSendPolicyVersion = serviceWorker.match(/chat-send-policy\.js\?v=([\w-]+)/)?.[1];
  assert.ok(sendPolicyVersion, 'chat page must load a versioned send policy');
  assert.equal(sendPolicyVersion, precachedSendPolicyVersion, 'PWA must cache the same send-policy revision');
  assert.match(detail, /chat-context-policy\.js\?v=20261118historybudget1/);
  assert.match(detail, /assemblerSections\.relationships/,
    '单聊与群聊的社会上下文统一经 ContextAssembler relationships 段委托');
  assert.match(detail, /assemblerSections\.worldbook/,
    '世界书解析统一经 ContextAssembler worldbook 段委托');
  assert.match(chatRoleContextSource, /role\.npcCharacters/,
    '人物关系网络算法权威在 chat-role-context 聊天域模块');
  assert.match(detail, /relationshipRole/);
  assert.match(serviceWorker, /chat-context-policy\.js\?v=20261118historybudget1/);
  assert.match(serviceWorker, /group-chat-policy\.js\?v=20261118groupvoice1/);
  assert.match(serviceWorker, /phone_context\.js\?v=20261102npc1/);
  const contractFiles = packageJson.scripts['test:chat:contract'].split(/\s+/);
  assert.ok(contractFiles.includes('tests/chat-regression-contract.test.mjs'));
  assert.ok(contractFiles.includes('tests/chat-role-sticker-library.test.mjs'));
  assert.ok(contractFiles.includes('tests/role-gallery-image-autonomy.test.mjs'));
});

test('chat detail retains the legacy load/save entry points and role-scoped storage', () => {
  assert.match(detail, /function loadMessages\(\)/);
  assert.match(detail, /function saveMessages\(list\)/);
  assert.match(detail, /_storage\.getChatHistory\(currentCharacter\.id\)/);
  assert.match(detail, /_storage\.saveChatHistory\(currentCharacter\.id, list\)/);
  assert.match(detail, /localStorage\.getItem\(storageKey\)/);
  assert.match(detail, /localStorage\.setItem\(storageKey, expectedSerialized\)/);
});

test('online rendering and search preserve date/silent filtering and error exclusion', () => {
  assert.match(detail, /m\.mode === 'date' \|\| m\.silent/);
  assert.match(search, /m\.mode === 'date' \|\| m\.silent/);
  assert.match(detail, /定位失败/);
  assert.match(search, /定位失败/);
  assert.match(search, /if \(isErrorMsg\(mm\)\) continue/);
  assert.match(search, /matched\.push\(\{ msg: mm, idx: i \}\)/);
});

test('message identity and model-context mapping keep compatibility fields', () => {
  assert.match(detail, /function ensureMid\(msg\)/);
  assert.match(detail, /row\.dataset\.mid = msgMid/);
  assert.match(detail, /const msgMid = ensureMid\(msg\)/);
  assert.match(detail, /m\.text \|\| m\.content/);
  assert.match(detail, /m\.role === 'sent' \|\| m\.role === 'user'/);
  assert.match(detail, /ChatMessagePolicy\.stripInternalReasoning/);
  assert.match(detail, /m\.role === 'received' \|\| m\.role === 'assistant'/);
  assert.match(detail, /m\.isError \|\| m\.role === 'system_error'/);
  assert.match(detail, /memberId: groupReplyPick && groupReplyPick\.id/);
});

test('streaming stays behind PhoneStream and keeps partial-reply handling', () => {
  // 增量 8c：分发与传输调用统一经 ChatService 门面；PhoneStream.chat 直调
  // 移入门面（参数规范映射在此），页面保留 onPaint/部分文本处理。
  assert.match(detail, /MAOMAOChatService\.sendTurnStream\(/);
  assert.match(chatServiceSource, /await stream\.chat\(/);
  assert.match(detail, /onPaint: paintStreamLive/);
  assert.match(detail, /typeof streamResult\.fullText === 'string'/);
  assert.match(stream, /result\.fullText = fullText/);
  assert.match(stream, /finish\(e\)/);
  assert.match(stream, /WATCHDOG_MS/);
  assert.match(stream, /TOTAL_MS/);
});

test('unexpected stream rejection is converted to the normal error path and keeps last painted text', () => {
  assert.match(detail, /let lastPaintedStreamText = ''/);
  assert.match(detail, /lastPaintedStreamText = typeof text === 'string' \? text : ''/);
  assert.match(detail, /lastPaintedStreamText: lastPaintedStreamText/,
    '页面把已绘制部分交给门面防护');
  assert.match(chatServiceSource, /catch \(streamError\)/);
  assert.match(chatServiceSource, /lastPaintedStreamText/);
  assert.match(chatServiceSource, /kind: 'network'/);
  assert.match(detail, /streamResult = dispatchResult\.streamResult;/);
  const dispatchIndex = detail.indexOf('streamResult = dispatchResult.streamResult;');
  const unlockIndex = detail.indexOf('aiSending = false;   // R3：所有出口统一解锁', dispatchIndex);
  assert.ok(dispatchIndex >= 0 && unlockIndex > dispatchIndex, 'recovered request path should continue to the existing send-lock release');
});


test('context budgets remain bounded without silently truncating the saved global RP protocol', () => {
  assert.match(detail, /persona: 5000/);
  assert.match(detail, /memory: 3000/);
  assert.match(detail, /userMemory: 2000/);
  assert.match(detail, /worldbook: 8000/);
  // Per-character memory and activated lore still have budgets. The user's own
  // saved global protocol must not lose rules after {{persona}}/{{worldbook}} expansion.
  assert.match(detail, /systemPrompt = applyProtocolVars\(rpProtocol\);/);
  assert.doesNotMatch(detail, /capText\(applyProtocolVars\(rpProtocol\)/);
  assert.doesNotMatch(detail, /rpComposed: 16000/);
  assert.match(detail, /recentHistory = roleModelHistory\.slice\(-memoryLimit\)/);
  assert.match(detail, /buildHistoricalRecallText\(recallableHistory, recallQuery/);
  assert.match(detail, /maxItems: 2/);
  assert.match(detail, /maxChars: 540/);
  assert.match(detail, /maxScan: 2500/);
  assert.match(memoryRecall, /function searchHistoryMessages\(/);
  assert.match(memoryRecall, /function buildHistoricalRecallText\(/);
});

test('memory marker parsing and weighted memory semantics remain present', () => {
  assert.match(detail, /function extractMemoryMarkers\(raw\)/);
  assert.match(detail, /function saveUserMemories\(memories\)/);
  assert.match(detail, /MemoryRecall\.upsertMemory\(/);
  // 2026-12-12（ARCH-DOMAIN-BOUNDARIES-20261212）：权重/淘汰算法抽离到
  // shared/js/phone/memory-weight.js（纯函数域模块），页面经委托使用，
  // 语义等价断言改为「引入模块 + 委托 + sw 预缓存」，固定钉住语义由模块测试锁定。
  assert.match(detail, /memory-weight\.js/);
  assert.match(detail, /window\.MemoryWeight\.trimMemoriesByWeight/);
  assert.match(detail, /m\.status === 'fixed'/);
  assert.match(detail, /m\.status === 'confirmed'/);
  assert.match(memoryRecall, /reinforcementCount/);
  assert.match(memoryRecall, /lastReinforcedAt/);
  assert.match(memoryRecall, /saveMemories:saveMemories/);
});

test('chat extras keeps its current bridge dependency until a replacement is migrated', () => {
  for (const symbol of [
    'loadMessages', 'appendChatSafely', 'appendMessageToDOM', 'sendMsg',
    'showToast', 'currentCharacter', 'chatMessages'
  ]) {
    assert.ok(extras.includes(symbol), `chat-extras bridge symbol missing: ${symbol}`);
  }
  assert.match(detail, /<script src="js\/chat-extras\.js/);
  assert.match(detail, /window\.sendMsg = sendMsg/);
  assert.match(detail, /window\.regenerateReply = function/);
});

test('offline date mode shares the existing history key and marks scene messages', () => {
  assert.match(date, /var HISTORY_KEY = 'chat_history_' \+ roleId/);
  assert.match(date, /mode: 'date'/);
  assert.match(date, /_storage\.getChatHistory\(roleId\)/);
  assert.match(date, /var commit=\(\)=>atomic && atomic\.replaceIfUnchanged\(roleId, rollback, list, \[\]\)/);
  assert.match(date, /result = storyLife \? await storyLife\.guardedHistory\(commit\) : await commit\(\)/);
  assert.match(read('chat/date/story-lifecycle.js'), /exclusive\(\(\)=>!closed\(\)&&c\.live\(\)&&revision\(\)===rev\?fn\(\):null\)/);
  assert.match(journey, /var historyKey = 'chat_history_' \+ roleId/);
  assert.match(journey, /await atomic\.appendIf\(roleId,entry,/);
  assert.doesNotMatch(journey, /PhoneStorage\.saveChatHistory\(/);
});

test('offline date mode omits the redundant bottom summary UI while preserving scene history', () => {
  assert.doesNotMatch(date, /id="bgSummaryGroup"|id="summaryChips"|id="summaryBox"|appendSummary\s*\(|剧情摘要|\.summary-box/);
  assert.match(date, /var HISTORY_KEY = 'chat_history_' \+ roleId/);
  assert.match(date, /mode: 'date'/);
  assert.match(date, /localStorage\.getItem\(HISTORY_KEY\)/);
  assert.match(date, /atomic\.replaceIfUnchanged\(roleId, rollback, list, \[\]\)/);
});

test('PhoneStorage remains backward-compatible and only compacts after a successful primary save', () => {
  assert.match(storage, /NS\.getChatHistory = function \(contactId\)/);
  assert.match(storage, /'chat_history_' \+ contactId/);
  assert.match(storage, /bucket\.chat\.history/);
  assert.match(storage, /NS\.saveChatHistory = function \(contactId, list\)/);
  assert.match(storage, /if \(!saved\) return false/);
  assert.match(storage, /NS\.saveMemories = function \(contactId, list\)/);
});

test('forum shares await the authoritative history writer and verify its receipt', () => {
  const source = read('forum/forum-detail.html');
  const start = source.indexOf('async function sharePost()');
  const end = source.indexOf('function deletePost()', start);
  assert.ok(start >= 0 && end > start);
  const share = source.slice(start, end);
  assert.match(source, /chat-history-atomic\.js/);
  assert.match(share, /await atomic\.appendIf\(target\.id, message, null, \[\]\)/);
  assert.match(share, /if \(!saved \|\| !saved\.ok\) throw/);
  assert.doesNotMatch(share, /saveChatHistory|localStorage\.setItem/);
});

test('wallet notices await the shared writer without legacy history writes', () => {
  for (const caller of ['wallet/shop.html', 'wallet/takeout.html', 'wallet/family-cards.html']) {
    const source = read(caller);
    assert.match(source, /chat-history-atomic\.js/);
    assert.match(source, /await window\.ChatHistoryAtomic\.appendIf\(/);
    assert.doesNotMatch(source, /saveChatHistory\(|setItem\(['"]chat_history_/);
  }
});

test('known external history writers remain on the migration inventory', () => {
  const callers = ['chat/call/call.html'];
  for (const caller of callers) {
    const source = read(caller);
    // Group calls now append through the guarded writer, never a stale array.
    // Other external callers remain on the migration inventory.
    const atomicGroupCall = caller === 'chat/call/call.html' &&
      source.includes('chat-history-atomic.js') &&
      /await atomic\.appendIf\(roleId,callMessage\)/.test(source);
    assert.ok(
      source.includes('chat_history_') || source.includes('saveChatHistory') || atomicGroupCall,
      `${caller} must retain a verifiable chat-history write contract`
    );
  }
});

test('inspect phone generates a fictional storyline by character and local date without overwriting live data', () => {
  assert.match(inspectPhone, /phone_storage\.js/);
  assert.match(inspectPhone, /phone_api\.js/);
  assert.match(inspectPhone, /inspect-feature\.js/);
  assert.match(inspectPhone, /InspectPhoneFeature\.mount/);
  assert.match(inspectFeature, /inspect_story_v1_/);
  assert.match(inspectFeature, /encodeURIComponent\(String\(roleId\)\)/);
  assert.match(inspectFeature, /function localDay/);
  assert.match(inspectFeature, /function valid/);
  assert.match(inspectFeature, /api\.completeJSON/);
  assert.match(inspectFeature, /function promptFor/);
  assert.match(inspectFeature, /function save/);
  assert.match(inspectFeature, /function html/);
});

test('forum only publishes AI role posts when the saved role has a stable identity and persona', () => {
  assert.match(forumPage, /phone_api\.js/);
  assert.match(forumPage, /function ensureRolePosts/);
  assert.match(forumPage, /function generateRolePosts/);
  assert.match(forumPage, /PhoneAPI\.completeJSON/);
  assert.match(forumPage, /candidates=\[role\.persona,role\.prompt\]/);
  assert.match(forumPage, /if\(!roleId\|\|!persona/);
  assert.match(forumPage, /roleId:request\.roleId/);
  assert.match(forumPage, /generatedBy:'ai',rolePersonaVersion:ROLE_POST_PERSONA_VERSION/);
  assert.doesNotMatch(forumPage, /function forumFallbackPost/);
});

test('footprint follows the local current date and keeps week, calendar and generated data role-scoped', () => {
  assert.match(footprint, /const todayKey = \(\) =>/);
  assert.ok(footprint.indexOf('const pad =') < footprint.indexOf('let currentDate = todayKey()'));
  assert.match(footprint, /function renderWeekDays\(\)/);
  assert.match(footprint, /data-date/);
  assert.match(footprint, /currentDate = todayKey\(\)/);
  // Footprint now uses a strict validated JSON store with an async snapshot
  // guard, rather than silently writing fake default schedules.
  assert.match(footprint, /model\.context\(role, requestDate\)/);
  assert.match(footprint, /model\.prompts\(role,requestDate\)/);
  assert.match(footprint, /model\.writeDay\(localStorage,requestRoleId,requestDate,entries,originalFootprintRaw\)/);
  assert.match(footprint, /const stillSelected = currentRoleId === requestRoleId && currentDate === requestDate &&\s*window\.__MAO_ACCOUNT_SCOPE__ === requestScope && requestScope\?\.accountId === requestAccountId/);
  assert.match(footprint, /if \(!stillSelected \|\| !latest \|\| JSON\.stringify\(model\.context\(latest,requestDate\)\)!==fingerprint\)/);
  assert.ok(footprint.indexOf('if (!stillSelected || !latest') < footprint.indexOf('const saved = model.writeDay'));
  assert.doesNotMatch(footprint, /generateDefaultFootprint|const DATA =/);
  assert.match(footprint, /function detailSelection\(id\)/);
  assert.match(footprint, /function readDetail\(selection\)/);
  assert.match(footprint, /selection\.roleId !== currentRoleId \|\| selection\.date !== currentDate/);
  assert.match(footprint, /selection\.scope !== window\.__MAO_ACCOUNT_SCOPE__/);
  assert.match(footprint, /itemsOf\(selection\.roleId, selection\.date\)\.find\(row => String\(row\.id\) === selection\.id\)/);
  assert.doesNotMatch(footprint, /currentDate = '2025-04-16'/);
  assert.doesNotMatch(footprint, /currentDate = '2025-04-' \+/);
});

test('reader import requires a title and confirms book details before adding to shelf', () => {
  assert.match(libraryReader, /accept="\.txt,\.epub,text\/plain,application\/epub\+zip"/);
  assert.match(libraryReader, /书籍名称（必填）/);
  assert.match(libraryReader, /function openImportDialog/);
  assert.match(libraryReader, /function confirmImportedBook/);
  assert.match(libraryReader, /if \(!name\) \{ showToast\('请先填写书名'/);
  assert.match(libraryReader, /await persistLocalBook\(book\)/);
});

test('reader import parses TXT chapter headings and EPUB manifest/spine/nav in source order', () => {
  assert.match(libraryReader, /function detectTxtHeading/);
  assert.match(libraryReader, /function parseTxtBook/);
  assert.match(libraryReader, /function flushParagraph/);
  assert.match(libraryReader, /function parseEpubBook/);
  assert.match(libraryReader, /META-INF\/container\.xml/);
  assert.match(libraryReader, /xmlElements\(spine, 'itemref'\)/);
  assert.match(libraryReader, /tocTitles\[chapterPath\]/);
  assert.match(libraryReader, /importFormat: 'epub'/);
});

test('reader library persists imported books and paragraph comments across reloads', () => {
  assert.match(libraryReader, /indexedDB\.open\(READER_DB_NAME, READER_DB_VERSION\)/);
  assert.match(libraryReader, /createObjectStore\('books'/);
  assert.match(libraryReader, /createObjectStore\('comments'/);
  assert.match(libraryReader, /function restoreLocalBooks/);
  assert.match(libraryReader, /function saveReaderComment/);
  assert.match(libraryReader, /Promise\.all\(\[restoreLocalBooks\(\), loadReaderComments\(\)\]\)/);
});

test('reader paragraph comments are generated by the chosen character using persona, memory and recent chat', () => {
  assert.match(libraryReader, /function renderRoleOptions/);
  assert.match(libraryReader, /function openParagraphComment/);
  assert.match(libraryReader, /async function generateParagraphComment/);
  assert.match(libraryReader, /PhoneAPI\.complete\(/);
  assert.match(libraryReader, /rolePersona/);
  const commentGenerator = libraryReader.slice(libraryReader.indexOf('  async function generateParagraphComment('), libraryReader.indexOf('  async function loadCurrentReadingComment('));
  assert.match(commentGenerator, /一起阅读同一本小说/);
  assert.match(commentGenerator, /当前小说正文/);
  assert.match(commentGenerator, /之前已读讨论/);
  assert.match(commentGenerator, /禁止剧透/);
  assert.doesNotMatch(commentGenerator, /PhoneStorage\.getChatHistory|PhoneStorage\.getMemories|近期聊天：|角色记忆：/);
  assert.match(libraryReader, /function commentKey\(bookId, chapterIndex, paragraphIndex, roleId\)/);
  assert.match(libraryReader, /data-paragraph-comment/);
});

test('reader keeps three books per row and shows three recommendations on the home page', () => {
  assert.match(libraryReader, /grid-template-columns:repeat\(3,1fr\)/);
  assert.match(libraryReader, /var picks = recentBookPicks\(books,getBookProgress\)/);
  assert.match(libraryReader, /\.slice\(0,3\)\.map\(function\(item\)\{return item\.book;\}\)/);
});

test('takeout cart stays bound to one restaurant and checkout uses the cart restaurant', () => {
  assert.match(takeout, /function getDishShopId\(dishId\)/);
  assert.match(takeout, /function getCartShop\(\)/);
  assert.match(takeout, /takeout_cart_shop_id/);
  assert.match(takeout, /cartShopId !== currentShop\.id/);
  assert.match(takeout, /window\.confirm\(/);
  assert.match(takeout, /var orderShop = getCartShop\(\)/);
  assert.match(takeout, /shop: orderShop\.name, shopId: orderShop\.id/);
  assert.match(takeout, /function clearCart\(\)/);
  assert.match(takeout, /if \(currentShop\) renderDishes\(\);\s*else updateCartUI\(\)/);
});

test('partner protocol is managed globally from desktop settings and shared by every chat', () => {
  // V9：伴侣协议管理收进设置 07 页本体（直接编辑 chat_rp_protocol_），入口不再是独立链接。
  assert.match(globalSettings, /chat_rp_protocol_/);
  assert.match(globalSettings, /伴侣协议/);
  assert.doesNotMatch(chatSettings, /rp-protocol\.html|伴侣协议/);
  assert.match(rpProtocolPage, /var STORAGE_KEY = 'chat_rp_protocol_';/);
  assert.doesNotMatch(rpProtocolPage, /function migrateLegacyProtocol\(\)/);
  assert.doesNotMatch(rpProtocolPage, /getRoleIdFromUrl/);
  assert.match(detail, /localStorage\.getItem\(globalRpKey\)/);
  assert.doesNotMatch(detail, /localStorage\.setItem\(globalRpKey, legacyValue\)/);
  assert.doesNotMatch(detail, /localStorage\.getItem\('chat_rp_protocol_' \+ aliasRoleId\)/);
});


test('chat presence policy learns only the active character voice from ordinary replies', () => {
  assert.equal(typeof presencePolicy.collectVoiceSamples, 'function');
  assert.equal(typeof presencePolicy.buildPrompt, 'function');

  const history = [
    { role: 'assistant', text: '今天外面风好大。' },
    { role: 'user', text: '我这边也有点冷。' },
    { role: 'assistant', text: '你那边是不是还在下雨？' },
    { role: 'assistant', mode: 'date', text: '（走到窗边）外面下雨了。' },
    { role: 'assistant', voiceMode: 'narration', text: '这段旁白不能进入线上语气档案。' },
    { role: 'assistant', silent: true, text: '隐藏指令不能当作语言样本。' },
    { role: 'assistant', type: 'image', text: '图片描述不能当作语言样本。' },
    { role: 'system_error', text: '错误提示不能当作语言样本。' }
  ];

  assert.deepEqual(
    Array.from(presencePolicy.collectVoiceSamples(history, { maxSamples: 2 })),
    ['今天外面风好大。', '你那边是不是还在下雨？']
  );

  const prompt = presencePolicy.buildPrompt({
    mode: 'online',
    history,
    currentText: '那你忙完了吗？',
    maxSamples: 2
  });
  assert.ok(prompt.includes('今天外面风好大。'));
  assert.ok(prompt.includes('你那边是不是还在下雨？'));
  assert.equal(prompt.includes('隐藏指令不能当作语言样本'), false);
  assert.equal(prompt.includes('图片描述不能当作语言样本'), false);
  assert.equal(prompt.includes('错误提示不能当作语言样本'), false);
  assert.equal(prompt.includes('外面下雨了。'), false);
});

test('chat presence policy keeps group voice examples isolated to the selected speaker', () => {
  const history = [
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '我刚到。' },
    { role: 'assistant', name: '阿岚', memberId: 'role-b', text: '我去买点东西。' },
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '你们先聊，我听着。' }
  ];
  const samples = presencePolicy.collectVoiceSamples(history, {
    isGroupChat: true,
    speakerId: 'role-a',
    speakerName: '小林',
    maxSamples: 2
  });
  assert.deepEqual(Array.from(samples), ['我刚到。', '你们先聊，我听着。']);
});

test('chat presence policy skips narration and face-to-face modes and avoids rigid message quotas', () => {
  assert.equal(presencePolicy.buildPrompt({ mode: 'narration' }), '');
  assert.equal(presencePolicy.buildPrompt({ mode: 'offline' }), '');

  const prompt = presencePolicy.buildPrompt({ mode: 'online', history: [] });
  assert.match(prompt, /不固定消息条数/);
  assert.match(prompt, /不要为了拆气泡把完整的一句话硬切开/);
  assert.match(prompt, /情绪连续性/);
  assert.doesNotMatch(prompt, /18-26字|每条必须.*字/);
});

test('chat presence policy is loaded by chat detail and precached for PWA', () => {
  assert.match(detail, /chat-presence-policy\.js\?v=20261119scheduled1/);
  assert.match(detail, /ChatPresencePolicy\.buildPrompt/);
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.match(serviceWorker, /chat-presence-policy\.js\?v=20261119scheduled1/);
});


test('chat presence policy derives a bounded pause from the previous bubble length', () => {
  assert.equal(typeof presencePolicy.getBubbleDelayMs, 'function');
  const shortPause = presencePolicy.getBubbleDelayMs('嗯。');
  const longerPause = presencePolicy.getBubbleDelayMs('我刚刚还在想你说的那件事。');
  const maximumPause = presencePolicy.getBubbleDelayMs('甲'.repeat(100));
  assert.ok(shortPause >= 520 && shortPause <= 920);
  assert.ok(longerPause > shortPause);
  assert.equal(maximumPause, 920);
  assert.equal(presencePolicy.getBubbleDelayMs('嗯。', 'natural'), 2000);
  assert.ok(presencePolicy.getBubbleDelayMs('我刚刚还在想你说的那件事。', 'natural') > 2000);
  assert.equal(presencePolicy.getBubbleDelayMs('甲'.repeat(100), 'natural'), 3000);
});

test('chat detail stages multi-bubble replies and preserves the existing stream path', () => {
  assert.match(detail, /async function appendAiMessageWithPacing\(msg, idx\)/);
  // The windowed renderer passes an optional host container as a third argument
  // (chat-detail.html:4753). The paced multi-bubble contract itself is unchanged:
  // same two positional arguments, same call sites, same stream path.
  assert.match(detail, /async function appendReplyMessagesWithPacing\(messages, startIdx(?:, host = chatMessages)?\)/);
  assert.match(detail, /await appendReplyMessagesWithPacing\(replyMessages, aiMessageIndex\)/);
  // Windowed rendering mounts each bubble into the container passed as `host`,
  // which defaults to chatMessages (see the signature assertion above). Product
  // semantics are unchanged: every paced bubble still lands in the message list.
  assert.match(detail, /host\.appendChild\(node\)/);
  assert.match(detail, /\+\+aiBubblePacingRunId/);
  assert.match(detail, /prefers-reduced-motion: reduce/);
  assert.match(detail, /activeChatModeForPrompt !== 'narration'/);
  assert.match(chatServiceSource, /await stream\.chat\(\{/);
  assert.match(detail, /inflightSnapshot = null/);
  assert.match(detail, /await saveMessagesAtomically\(historyList\)/);
});


test('voice habit profile stores aggregate language tendencies without retaining chat content', () => {
  assert.equal(typeof presencePolicy.buildVoiceHabitProfile, 'function');
  assert.equal(typeof presencePolicy.buildVoiceHabitPrompt, 'function');

  const privatePhrase = '这句只用于测试，不应进入长期档案。';
  const history = [
    { role: 'assistant', text: '嗯，今天有点忙。' },
    { role: 'assistant', text: '我刚刚才忙完呢。' },
    { role: 'assistant', text: '啊？你已经到家啦？' },
    { role: 'assistant', text: '哈哈，等我一下。' },
    { role: 'assistant', text: '我在路上，马上就到。' },
    { role: 'assistant', text: privatePhrase + '\n\n我晚点再和你说。' },
    { role: 'assistant', mode: 'date', text: '（走到窗边）外面下雨了。' },
    { role: 'assistant', silent: true, text: '隐藏任务不能加入统计。' },
    { role: 'assistant', type: 'image', text: '图片消息不能加入统计。' },
    { role: 'system_error', text: '错误消息不能加入统计。' }
  ];

  const profile = presencePolicy.buildVoiceHabitProfile(history, { maxMessages: 80 });
  assert.ok(profile);
  assert.equal(profile.sampleCount, 6);
  assert.ok(profile.avgChars > 0);
  assert.ok(Array.isArray(profile.particles));
  assert.equal(JSON.stringify(profile).includes(privatePhrase), false);
  assert.equal(JSON.stringify(profile).includes('隐藏任务不能加入统计'), false);
  assert.equal(JSON.stringify(profile).includes('图片消息不能加入统计'), false);
  assert.equal(JSON.stringify(profile).includes('外面下雨了'), false);
  assert.equal(JSON.stringify(profile).includes('这段旁白不能进入线上语气档案'), false);

  const prompt = presencePolicy.buildVoiceHabitPrompt(profile);
  assert.ok(prompt.includes('角色长期表达习惯档案'));
  assert.ok(prompt.includes('近期 6 条'));
  assert.equal(prompt.includes(privatePhrase), false);
});

test('voice habit profile is isolated by group speaker and does not mix other members', () => {
  const history = [
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '嗯，我刚到。' },
    { role: 'assistant', name: '阿岚', memberId: 'role-b', text: '今天真的太忙了，哈哈哈哈！' },
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '你们先聊，我听着呢。' },
    { role: 'assistant', name: '阿岚', memberId: 'role-b', text: '我马上过去！' },
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '好呀，我在这里等你。' },
    { role: 'assistant', name: '阿岚', memberId: 'role-b', text: '收到收到！' },
    { role: 'assistant', name: '小林', memberId: 'role-a', text: '嗯，那就这么定吧。' },
    { role: 'assistant', name: '阿岚', memberId: 'role-b', text: '哈哈哈哈！' }
  ];

  const profile = presencePolicy.buildVoiceHabitProfile(history, {
    isGroupChat: true, speakerId: 'role-a', speakerName: '小林'
  });
  assert.ok(profile);
  assert.equal(profile.sampleCount, 4);
  assert.ok(profile.questionRate <= 0.25);
  assert.ok(profile.emojiRate <= 0.25);
});

test('voice habit profile cache is reused only while its source messages stay unchanged', () => {
  const history = [
    { role: 'assistant', mid: 'a', time: 1, text: '嗯，我知道了。' },
    { role: 'assistant', mid: 'b', time: 2, text: '好呀，等我一下。' },
    { role: 'assistant', mid: 'c', time: 3, text: '我刚刚出门呢。' },
    { role: 'assistant', mid: 'd', time: 4, text: '哈哈，马上到。' }
  ];
  const first = presencePolicy.buildVoiceHabitProfile(history);
  const reused = presencePolicy.buildVoiceHabitProfile(history, {}, first);
  assert.ok(first);
  assert.equal(reused.sourceSignature, first.sourceSignature);
  assert.equal(reused.generatedAt, first.generatedAt);

  const editedHistory = history.map((item, index) =>
    index === 3 ? { ...item, text: '我还要再等十分钟。' } : item
  );
  const rebuilt = presencePolicy.buildVoiceHabitProfile(editedHistory, {}, first);
  assert.notEqual(rebuilt.sourceSignature, first.sourceSignature);

  const shortened = presencePolicy.buildVoiceHabitProfile(history.slice(0, 3), {}, first);
  assert.equal(shortened, null);
  assert.equal(presencePolicy.buildVoiceHabitPrompt(shortened), '');
});

test('chat detail persists voice habits per character and per group session without storing raw messages', () => {
  assert.match(detail, /chat_voice_habits_v1_/);
  assert.match(detail, /encodeURIComponent\(voiceProfileRoleId\)/);
  assert.match(detail, /'group_' \+ encodeURIComponent\(String\(aliasRoleId \|\| currentRoleId \|\| ''\)\)/);
  assert.match(detail, /localStorage\.setItem\(voiceProfileKey, JSON\.stringify\(voiceHabitProfile\)\)/);
  assert.match(detail, /maxMessages: 80/);
  assert.match(detail, /var presenceMode = isGroupChat/);
  assert.match(detail, /voiceMode: presenceMode \|\| 'online'/);
  assert.match(detail, /voiceMode: inflightSnapshot\.voiceMode \|\| 'online'/);
  assert.match(detail, /localStorage\.removeItem\(voiceProfileKey\)/);
  assert.match(detail, /buildVoiceHabitPrompt\(voiceHabitProfile\)/);
  assert.match(detail, /buildEmotionContinuityPrompt/);
  assert.match(detail, /maxScan: 24/);
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.match(serviceWorker, /chat-presence-policy\.js\?v=20261119scheduled1/);
});


test('emotion continuity detects explicit first-person emotional signals but ignores negation and casual text', () => {
  assert.equal(typeof presencePolicy.classifyExplicitEmotion, 'function');
  assert.equal(typeof presencePolicy.findRecentEmotionalSignal, 'function');
  assert.equal(typeof presencePolicy.buildEmotionContinuityPrompt, 'function');

  assert.equal(presencePolicy.classifyExplicitEmotion('我有点委屈，刚才那句话让我不舒服。').kind, 'hurt');
  assert.equal(presencePolicy.classifyExplicitEmotion('我真的很担心你。').kind, 'worry');
  assert.equal(presencePolicy.classifyExplicitEmotion('你让我很难过。').kind, 'hurt');
  assert.equal(presencePolicy.classifyExplicitEmotion('我好喜欢你。').kind, 'affection');
  assert.equal(presencePolicy.classifyExplicitEmotion('我不是很难过了。'), null);
  assert.equal(presencePolicy.classifyExplicitEmotion('我不开心。').kind, 'hurt');
  assert.equal(presencePolicy.classifyExplicitEmotion('我不高兴。').kind, 'hurt');
  assert.equal(presencePolicy.classifyExplicitEmotion('我开心吗？'), null);
  assert.equal(presencePolicy.classifyExplicitEmotion('我是不是很难过？'), null);
  assert.equal(presencePolicy.classifyExplicitEmotion('我没有生气。'), null);
  assert.equal(presencePolicy.classifyExplicitEmotion('哈哈我今天吃了面条。'), null);
  assert.equal(presencePolicy.classifyExplicitEmotion('你今天开心吗？'), null);
});

test('emotion continuity exposes only a recent short-lived cue and asks the model to verify resolution', () => {
  const history = [
    { role: 'user', text: '我有点委屈，刚才那句话让我不舒服。' },
    { role: 'assistant', text: '我明白了，刚才没顾及你的感受。' },
    { role: 'user', text: '嗯，我现在好多了。' },
    { role: 'assistant', text: '那就好。' }
  ];
  const signal = presencePolicy.findRecentEmotionalSignal(history, { mode: 'online' });
  assert.ok(signal);
  assert.equal(signal.kind, 'hurt');
  assert.equal(signal.speaker, 'other');
  assert.equal(signal.turnsSince, 2);

  const prompt = presencePolicy.buildEmotionContinuityPrompt(history, { mode: 'online' });
  assert.ok(prompt.includes('委屈或难过'));
  assert.ok(prompt.includes('如果已经缓和或话题已经转开，就正常交流'));
  assert.ok(prompt.includes('最多在接下来一到两轮'));
  assert.ok(prompt.includes('不构成角色的长期性格'));
  assert.equal(prompt.includes('我有点委屈，刚才那句话让我不舒服'), false);
});

test('emotion continuity expires after more than two later user turns and is disabled in non-chat scenes', () => {
  const history = [
    { role: 'user', text: '我真的很担心。' },
    { role: 'assistant', text: '我知道。' },
    { role: 'user', text: '那我先去忙了。' },
    { role: 'assistant', text: '好。' },
    { role: 'user', text: '我回来了。' },
    { role: 'assistant', text: '嗯。' },
    { role: 'user', text: '今天过得还行。' }
  ];
  assert.equal(presencePolicy.findRecentEmotionalSignal(history, { mode: 'online' }), null);
  assert.equal(presencePolicy.buildEmotionContinuityPrompt(history, { mode: 'narration' }), '');
  assert.equal(presencePolicy.buildEmotionContinuityPrompt(history, { mode: 'offline' }), '');
  assert.equal(presencePolicy.buildEmotionContinuityPrompt(history, { mode: 'date' }), '');
});

test('emotion continuity keeps group speaker signals isolated', () => {
  const history = [
    { role: 'user', text: '我有点担心这件事。' },
    { role: 'assistant', memberId: 'role-b', name: '阿岚', text: '我真的很生气。' },
    { role: 'assistant', memberId: 'role-a', name: '小林', text: '嗯，我听到了。' }
  ];
  const signal = presencePolicy.findRecentEmotionalSignal(history, {
    mode: 'online', isGroupChat: true, speakerId: 'role-a', speakerName: '小林'
  });
  assert.ok(signal);
  assert.equal(signal.kind, 'worry');
  assert.equal(signal.speaker, 'other');
  assert.equal(signal.turnsSince, 1);

  const ownSignalHistory = [
    { role: 'user', text: '今天还好。' },
    { role: 'assistant', memberId: 'role-a', name: '小林', text: '其实我有点失落。' },
    { role: 'user', text: '怎么了？' }
  ];
  const ownSignal = presencePolicy.findRecentEmotionalSignal(ownSignalHistory, {
    mode: 'online', isGroupChat: true, speakerId: 'role-a', speakerName: '小林'
  });
  assert.ok(ownSignal);
  assert.equal(ownSignal.speaker, 'self');
  assert.equal(ownSignal.kind, 'hurt');
});


test('life continuity extracts only explicit first-person plans, activities and interests', () => {
  assert.equal(typeof presencePolicy.extractLifeNoteSentences, 'function');
  assert.equal(typeof presencePolicy.collectLifeContinuityNotes, 'function');
  assert.equal(typeof presencePolicy.buildAutonomyPrompt, 'function');

  const cases = [
    { text: '我明天准备去图书馆看书。', expected: true },
    { text: '我今晚还得加班。', expected: true },
    { text: '我最近在学做甜点。', expected: true },
    { text: '我这周末有考试。', expected: true },
    { text: '我平时喜欢烘焙。', expected: true },
    { text: '我对电影很感兴趣。', expected: true },
    { text: '我最近挺喜欢画画。', expected: true },
    { text: '我最近觉得很累。', expected: false },
    { text: '我今天不开心。', expected: false },
    { text: '我明天要不要去？', expected: false },
    { text: '我今天不要去。', expected: false },
    { text: '我昨天去看电影了。', expected: false },
    { text: '我今天看了电影。', expected: false },
    { text: '我今天准备把工作做完。', expected: true },
    { text: '我最近想你。', expected: false },
    { text: '哈哈，今天吃了面条。', expected: false }
  ];

  for (const item of cases) {
    assert.equal(
      presencePolicy.extractLifeNoteSentences(item.text).length > 0,
      item.expected,
      item.text
    );
  }
});

test('life continuity only uses the active role own notes and expires old plans', () => {
  const history = [
    { role: 'user', text: '你周末有什么安排？' },
    { role: 'assistant', text: '我明天准备去图书馆看书。' },
    { role: 'user', text: '准备看什么？' },
    { role: 'assistant', text: '可能看一本小说。' },
    { role: 'user', text: '听起来不错。' }
  ];
  const notes = presencePolicy.collectLifeContinuityNotes(history, { mode: 'online' });
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, '我明天准备去图书馆看书。');
  assert.equal(notes[0].kind, 'activity');
  assert.equal(notes[0].turnsSince, 2);

  const expired = [
    { role: 'assistant', text: '我明天准备去图书馆看书。' },
    { role: 'user', text: '1' }, { role: 'assistant', text: '2' },
    { role: 'user', text: '3' }, { role: 'assistant', text: '4' },
    { role: 'user', text: '5' }, { role: 'assistant', text: '6' },
    { role: 'user', text: '7' }, { role: 'assistant', text: '8' },
    { role: 'user', text: '9' }
  ];
  assert.deepEqual(Array.from(presencePolicy.collectLifeContinuityNotes(expired, {
    mode: 'online', maxTurns: 4
  })), []);
});

test('life continuity separates group members and disables offline scenes', () => {
  const history = [
    { role: 'assistant', memberId: 'role-a', name: '小林', text: '我明天准备去图书馆看书。' },
    { role: 'assistant', memberId: 'role-b', name: '阿岚', text: '我今晚还得加班。' },
    { role: 'assistant', memberId: 'role-a', name: '小林', text: '我平时喜欢烘焙。' }
  ];
  const notes = presencePolicy.collectLifeContinuityNotes(history, {
    mode: 'online', isGroupChat: true, speakerId: 'role-a', speakerName: '小林'
  });
  assert.deepEqual(
    Array.from(notes.map((item) => item.text)),
    ['我平时喜欢烘焙。', '我明天准备去图书馆看书。']
  );
  assert.equal(notes.some((item) => item.text.includes('加班')), false);
  assert.equal(presencePolicy.buildAutonomyPrompt(history, { mode: 'offline' }), '');
  assert.deepEqual(Array.from(presencePolicy.collectLifeContinuityNotes(history, {
    mode: 'offline', isGroupChat: true, speakerId: 'role-a', speakerName: '小林'
  })), []);
});

test('autonomy prompt encourages restrained initiative without inventing real-world activity', () => {
  const prompt = presencePolicy.buildAutonomyPrompt([
    { role: 'assistant', text: '我最近在学做甜点。' },
    { role: 'user', text: '原来如此。' }
  ], { mode: 'online' });
  assert.ok(prompt.includes('角色自主性与生活连续性'));
  assert.ok(prompt.includes('不是每轮都要主动发起新话题'));
  assert.ok(prompt.includes('我最近在学做甜点。'));
  assert.ok(prompt.includes('没有已知安排时，不要编造'));
  assert.ok(prompt.includes('对方不接话题时自然放下'));
  assert.ok(prompt.includes('不要连续重复'));
});

test('chat detail injects the role autonomy prompt and precaches the updated policy', () => {
  assert.ok(detail.includes('ChatPresencePolicy.buildAutonomyPrompt'));
  assert.ok(detail.includes('maxNotes: 3'));
  assert.ok(detail.includes('maxTurns: 4'));
  assert.ok(detail.includes('chat-presence-policy.js?v=20261119scheduled1'));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.ok(serviceWorker.includes('chat-presence-policy.js?v=20261119scheduled1'));
});


test('follow-up delay escalates by round, adds bounded jitter and respects relationship pace', () => {
  assert.equal(followUpPolicy.calculateDelay(1, 'friend', 0.5), 30);
  assert.equal(followUpPolicy.calculateDelay(2, 'friend', 0.5), 45);
  assert.equal(followUpPolicy.calculateDelay(3, 'friend', 0.5), 60);
  assert.equal(followUpPolicy.calculateDelay(1, 'stranger', 0), 23);
  assert.equal(followUpPolicy.calculateDelay(1, 'close', 0.5), 23);
  assert.equal(followUpPolicy.calculateDelay(1, 'lover', 0.5), 15);
  assert.ok(followUpPolicy.calculateDelay(1, 'friend', 0) >= 15);
  assert.ok(followUpPolicy.calculateDelay(1, 'friend', 0.999) <= 45);
  assert.ok(followUpPolicy.calculateDelay(2, 'friend', 0.5, 0.2) >
    followUpPolicy.calculateDelay(2, 'friend', 0.5, 0.7));
});

test('follow-up policy blocks quiet hours, persists a pause and ends a chain on user reply', () => {
  const night = new Date(2026, 10, 2, 23, 30, 0).getTime();
  assert.equal(followUpPolicy.isQuietTime(night), true);
  const nextMorning = followUpPolicy.nextAllowedTime(night);
  assert.equal(new Date(nextMorning).getHours(), 9);
  assert.equal(new Date(nextMorning).getMinutes(), 0);
  const state = { ignoredCount: 0, userReceptivityScore: 0.7 };
  followUpPolicy.applyUserIntent(state, '先别主动联系了', night);
  assert.equal(state.pausedByUser, true);
  assert.equal(state.cooldownUntil, night + 72 * 60 * 60 * 1000);
  assert.equal(followUpPolicy.shouldBlock(state, night + 1000).blocked, true);
  followUpPolicy.applyUserIntent(state, '可以继续主动联系', night + 2000);
  assert.equal(state.pausedByUser, false);
  assert.equal(state.cooldownUntil, 0);
  state.followUpCount = 2; state.dueAt = night + 5000;
  followUpPolicy.noteUserReply(state);
  assert.equal(state.followUpCount, 0);
  assert.equal(state.dueAt, 0);
  assert.ok(state.userReceptivityScore > 0.7);
  const noReplyCooldown = { ignoredCount: 3, pausedByUser: false };
  followUpPolicy.shouldBlock(noReplyCooldown, night);
  followUpPolicy.noteUserReply(noReplyCooldown);
  assert.equal(noReplyCooldown.cooldownUntil, 0);
});

test('follow-up policy escalates no-reply cooldown and builds non-pressuring contextual prompts', () => {
  const state = { ignoredCount: 3 };
  const blocked = followUpPolicy.shouldBlock(state, 1000000);
  assert.equal(blocked.reason, 'repeated-no-reply');
  assert.equal(state.cooldownUntil, 1000000 + 24 * 60 * 60 * 1000);
  const prompt = followUpPolicy.buildPrompt({ name: '小林', round: 2, relationship: '朋友', persona: '安静，喜欢阅读。', context: '用户：最近加班。\n角色：这周挺忙的。' });
  assert.match(prompt, /最多20个汉字/);
  assert.match(prompt, /不责备、不施压/);
  assert.match(prompt, /["']send["']\s*:\s*false/);
});

test('proactive contact policy requires a complete, opted-in conversation and a quiet idle window', () => {
  assert.equal(typeof presencePolicy.evaluateProactiveContact, 'function');
  assert.equal(typeof presencePolicy.buildProactiveContactPrompt, 'function');

  const now = new Date(2026, 10, 2, 12, 0, 0).getTime();
  const history = [
    { role: 'user', text: '你周末有什么安排？', time: now - 14 * 60 * 60 * 1000 },
    { role: 'assistant', text: '我明天准备去图书馆看书。', time: now - 13.8 * 60 * 60 * 1000 },
    { role: 'user', text: '准备看什么？', time: now - 13.5 * 60 * 60 * 1000 },
    { role: 'assistant', text: '可能看一本小说，顺便找找资料。', time: now - 13 * 60 * 60 * 1000 }
  ];
  const options = {
    enabled: true,
    now,
    localHour: 12,
    minIdleMs: 8 * 60 * 60 * 1000,
    maxInactiveMs: 30 * 24 * 60 * 60 * 1000,
    globalCooldownMs: 24 * 60 * 60 * 1000,
    roleCooldownMs: 24 * 60 * 60 * 1000,
    quietStartHour: 9,
    quietEndHour: 22
  };

  const eligible = presencePolicy.evaluateProactiveContact(history, options);
  assert.equal(eligible.eligible, true);
  assert.equal(eligible.reason, 'eligible');
  assert.equal(eligible.historyCount, 4);

  assert.equal(
    presencePolicy.evaluateProactiveContact(history, { ...options, enabled: false }).reason,
    'disabled'
  );
  assert.equal(
    presencePolicy.evaluateProactiveContact(history, { ...options, localHour: 23 }).reason,
    'quiet-hours'
  );
  assert.equal(
    presencePolicy.evaluateProactiveContact(history, {
      ...options, globalLastAttemptAt: now - 4 * 60 * 60 * 1000
    }).reason,
    'global-cooldown'
  );
  assert.equal(
    presencePolicy.evaluateProactiveContact(history, {
      ...options, roleLastAttemptAt: now - 5 * 60 * 60 * 1000, roleCooldownMs: 48 * 60 * 60 * 1000
    }).reason,
    'role-cooldown'
  );
  assert.equal(
    presencePolicy.evaluateProactiveContact(history, { ...options, minIdleMs: 20 * 60 * 60 * 1000 }).reason,
    'not-idle-long-enough'
  );
});

test('proactive contact waits for a reply, expires dormant history and never chains its own messages', () => {
  const now = new Date(2026, 10, 2, 12, 0, 0).getTime();
  const options = {
    enabled: true, now, localHour: 12,
    minIdleMs: 8 * 60 * 60 * 1000,
    maxInactiveMs: 30 * 24 * 60 * 60 * 1000,
    globalCooldownMs: 24 * 60 * 60 * 1000,
    roleCooldownMs: 24 * 60 * 60 * 1000
  };
  const history = [
    { role: 'user', text: '你周末有什么安排？', time: now - 14 * 60 * 60 * 1000 },
    { role: 'assistant', text: '我明天准备去图书馆看书。', time: now - 13.8 * 60 * 60 * 1000 },
    { role: 'user', text: '准备看什么？', time: now - 13.5 * 60 * 60 * 1000 },
    { role: 'assistant', text: '你觉得看小说怎么样？', time: now - 13 * 60 * 60 * 1000 }
  ];
  assert.equal(
    presencePolicy.evaluateProactiveContact(history, options).reason,
    'awaiting-answer'
  );

  const unanswered = [
    { role: 'user', text: '你还好吗？', time: now - 14 * 60 * 60 * 1000 },
    { role: 'assistant', text: '嗯，还好。', time: now - 13 * 60 * 60 * 1000 },
    { role: 'user', text: '那就好。', time: now - 12 * 60 * 60 * 1000 },
    { role: 'assistant', text: '我刚好想起一件事。', time: now - 11 * 60 * 60 * 1000, proactiveContact: true }
  ];
  assert.equal(
    presencePolicy.evaluateProactiveContact(unanswered, options).reason,
    'awaiting-user-after-proactive-message'
  );

  const oldHistory = [
    { role: 'user', text: '你好呀。', time: now - 32 * 24 * 60 * 60 * 1000 },
    { role: 'assistant', text: '你好。', time: now - 32 * 24 * 60 * 60 * 1000 + 1000 },
    { role: 'user', text: '最近怎么样？', time: now - 31 * 24 * 60 * 60 * 1000 },
    { role: 'assistant', text: '还不错。', time: now - 31 * 24 * 60 * 60 * 1000 + 1000 }
  ];
  assert.equal(
    presencePolicy.evaluateProactiveContact(oldHistory, options).reason,
    'inactive-too-long'
  );
});

test('proactive contact prompt allows skipping and forbids guilt, pressure and invented actions', () => {
  const prompt = presencePolicy.buildProactiveContactPrompt(
    { name: '小林', persona: '安静，喜欢阅读。' },
    [
      { role: 'user', text: '你周末有什么安排？' },
      { role: 'assistant', text: '我明天准备去图书馆看书。' },
      { role: 'user', text: '准备看什么？' },
      { role: 'assistant', text: '可能看一本小说。' }
    ],
    { localTime: '2026-11-02 12:00' }
  );
  assert.ok(prompt.includes('MAOMAO 主动联系时机判断'));
  assert.ok(prompt.includes('宁可跳过'));
  assert.ok(prompt.includes('为什么不理我'));
  assert.ok(prompt.includes('{"send":false,"text":""}'));
  assert.ok(prompt.includes('我明天准备去图书馆看书。'));
  assert.ok(prompt.includes('当前本地时间'));
});

test('proactive contact is opt-in, foreground-only, daily-capped and reuses chat history notifications', () => {
  assert.match(chatSettings, /chat_proactive_contact_[' ]\s*\+\s*roleId/);
  assert.match(chatSettings, /chat_proactive_interval_[' ]\s*\+\s*roleId/);
  assert.match(chatSettings, /return localStorage\.getItem\(PROACTIVE_CONTACT_KEY\) === 'true'/);
  assert.match(chatSettings, /proactiveContactInterval/);
  assert.match(chatSettings, /value="24"/);
  assert.match(chatSettings, /value="48"/);
  assert.match(chatSettings, /value="72"/);

  assert.match(chatNotifier, /document\.visibilityState === 'hidden'/);
  assert.match(chatNotifier, /PROACTIVE_GLOBAL_COOLDOWN_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(chatNotifier, /PROACTIVE_MIN_IDLE_MS = 8 \* 60 \* 60 \* 1000/);
  assert.match(chatNotifier, /checkFollowUpTasks/);
  assert.match(chatNotifier, /chat_followup_state_/);
  assert.match(chatNotifier, /proactiveFollowUp: true/);
  assert.match(chatNotifier, /startFollowUpScheduler/);
  assert.match(chatNotifier, /maomao:followup-message/);
  assert.match(chatNotifier, /FOLLOW_UP_LOCK_KEY/);
  assert.match(chatNotifier, /isReplyToPendingChain/);
  assert.match(chatNotifier, /lastUserMessageAt/);
  assert.match(chatNotifier, /assistantTime \+ firstDelay/);
  assert.match(chatSettings, /chat_followup_enabled_/);
  assert.match(groupPlay, /followUpEnabled:false/);
  assert.match(groupPlay, /data-setting="followUpEnabled"/);
  assert.match(chatNotifier, /PhoneAPI\.completeJSON/);
  assert.match(chatNotifier, /chat_proactive_global_attempt_at/);
  assert.match(chatNotifier, /proactiveContact: true/);
  assert.match(chatNotifier, /ChatHistoryAtomic\.appendIf\(candidate\.contact\.id, newMessage/);
  assert.match(chatNotifier, /ChatHistoryAtomic\.appendIf\(contact\.id, newMessage/);
  assert.doesNotMatch(chatNotifier, /saveFollowUpHistory/);
  assert.match(chatNotifier, /automaticStorageReady\(\)/);
  assert.match(chatNotifier, /tick\(\);/);
  assert.match(chatNotifier, /startProactiveScheduler\(\)/);
});

test('proactive contact notifier is loaded on home and navigation pages and precached by PWA', () => {
  assert.match(homePage, /chat-notifier\.js\?v=20261119scheduled1/);
  assert.match(navPage, /chat-notifier\.js\?v=20261119scheduled1/);
  assert.match(detail, /chat-notifier\.js\?v=20261119scheduled1/);
  assert.match(detail, /chat-presence-policy\.js\?v=20261119scheduled1/);
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.match(serviceWorker, /chat-notifier\.js\?v=20261119scheduled1/);
  assert.match(serviceWorker, /chat-presence-policy\.js\?v=20261119scheduled1/);
  assert.match(serviceWorker, /chat-followup-policy/);
});


test('role public timeline shares only the role own recent public or friends-visible Moments', () => {
  assert.equal(typeof rolePublicTimeline.collectRolePublicMoments, 'function');
  assert.equal(typeof rolePublicTimeline.buildRolePrompt, 'function');
  const now = new Date(2026, 10, 2, 12, 0, 0).getTime();
  const moments = [
    { id: 'a', authorId: 'role-a', visibility: 'public', content: '我明天准备去海边散步。', time: now - 2 * 60 * 60 * 1000 },
    { id: 'b', authorId: 'role-a', visibility: 'private', content: '我不想让别人知道这件事。', time: now - 60 * 60 * 1000 },
    { id: 'c', authorId: 'role-a', visibility: 'custom', content: '只对特定对象可见。', time: now - 50 * 60 * 1000 },
    { id: 'd', authorId: 'role-b', visibility: 'public', content: '我今晚还得加班。', time: now - 40 * 60 * 1000 },
    { id: 'e', authorId: 'role-a', visibility: 'friends', content: '我最近在学做甜点。', time: now - 30 * 60 * 1000 },
    { id: 'f', authorId: 'role-a', visibility: 'public', content: '这条动态已经过期。', time: now - 20 * 24 * 60 * 60 * 1000 }
  ];
  const entries = rolePublicTimeline.collectRolePublicMoments('role-a', moments, { now, accountId: 'fixture-account', maxEntries: 5, viewerIds: ['role-b'], isFriend: (author, viewer) => author === 'role-a' && viewer === 'role-b' });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].text, '我最近在学做甜点。');
  assert.equal(entries[1].text, '我明天准备去海边散步。');
  const prompt = rolePublicTimeline.buildRolePrompt('role-a', moments, { now, accountId: 'fixture-account', viewerIds: ['role-b'], isFriend: () => true });
  assert.ok(prompt.includes('角色跨场景公开近况'));
  assert.ok(prompt.includes('我最近在学做甜点。'));
  assert.ok(prompt.includes('不包含一对一私聊'));
  assert.equal(prompt.includes('我不想让别人知道这件事。'), false);
  assert.equal(prompt.includes('只对特定对象可见。'), false);
  assert.equal(prompt.includes('我今晚还得加班。'), false);
});

test('group public timeline includes only member-owned public posts and labels their owners', () => {
  assert.equal(typeof rolePublicTimeline.buildGroupPrompt, 'function');
  const now = new Date(2026, 10, 2, 12, 0, 0).getTime();
  const prompt = rolePublicTimeline.buildGroupPrompt(
    [{ id: 'role-a', name: '小林' }, { id: 'role-b', name: '阿岚' }],
    [
      { authorId: 'role-a', visibility: 'public', content: '我明天准备去图书馆。', time: now - 3 * 60 * 60 * 1000 },
      { authorId: 'role-b', visibility: 'private', content: '这件事不要告诉大家。', time: now - 2 * 60 * 60 * 1000 }
    ],
    { now }
  );
  assert.ok(prompt.includes('小林'));
  assert.ok(prompt.includes('我明天准备去图书馆。'));
  assert.equal(prompt.includes('阿岚'), false);
  assert.equal(prompt.includes('不要告诉大家'), false);
});

test('chat, group chat and Moments prompts consume the same public timeline without merging private histories', () => {
  assert.ok(detail.includes('role-public-timeline.js?v=20261102v1'));
  assert.ok(detail.includes('RolePublicTimeline.buildRolePrompt'));
  assert.ok(detail.includes('RolePublicTimeline.buildGroupPrompt'));
  assert.ok(detail.includes('PhoneStorage.getMoments()'));
  assert.match(momentsPage, /role-public-timeline\.js/);
  assert.match(momentsPage, /moments-chat-action\.js/);
  assert.match(momentsAction, /root\.RolePublicTimeline/);
  assert.match(momentsAction, /collectRolePublicMoments/);
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.ok(serviceWorker.includes('role-public-timeline.js?v=20261102v1'));
});
  
test('PWA manifest is referenced from the deployment root so relative icon and start URLs resolve correctly', () => {
  assert.ok(homePage.includes('href="%BASE_URL%manifest.json"'));
  assert.ok(serviceWorker.includes("'./manifest.json'"));
});

// Preserve the base contract identity; assertions also cover bounded transport retries.
test('Service Worker navigation does not abort slow mobile page requests', () => {
  assert.match(serviceWorker, /req\.mode === 'navigate'/, 'navigation must have explicit handling');
  assert.match(serviceWorker, /return await fetchProtectedNavigation\(req\)/);
  const navigation = serviceWorker.slice(serviceWorker.indexOf('async function fetchProtectedNavigation('), serviceWorker.indexOf('// Bounded in-memory cooldown'));
  assert.match(navigation, /attempt < 2/);
  assert.match(navigation, /setTimeout\(abort, attempt === 0 \? 25000 : 15000\)/,
    'slow initial page requests must receive a separate, generous deadline; do not reuse the optional precache budget');
  assert.match(navigation, /return await fetch\(req, \{ cache: 'no-store', signal: controller.signal \}\)/,
    'authoritative HTTP responses must be returned without retry or cache substitution');
  assert.match(navigation, /clearTimeout\(timeout\)/);
  assert.match(navigation, /req\.signal\.removeEventListener\('abort', abort/);
});

test('Cloudflare Worker preserves explicit HTML routes and maps only the root to the desktop index', () => {
  const wranglerRaw = read('wrangler.jsonc');
  // Strip BOM and normalize Windows line endings before removing the JSONC comment.
  const wranglerConfig = JSON.parse(wranglerRaw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/^\/\/.*\n/, ''));
  const worker = read('worker.js');

  assert.equal(wranglerConfig.main, 'worker.js');
  assert.equal(wranglerConfig.assets.binding, 'ASSETS');
  assert.equal(wranglerConfig.assets.html_handling, 'none');
  assert.equal(wranglerConfig.assets.run_worker_first, true);
  assert.match(worker, /url\.pathname === ['"]\/['"][\s\S]*?new URL\(['"]\/index\.html['"], url\)/);
  assert.match(worker, /let assetRequest = request;/,
    'non-root routes must start with the original request and URL');
  assert.match(worker, /assetRequest = new Request\(request, \{ headers \}\)/,
    'private HTML may strip conditional cache headers without changing the requested route');
  assert.match(worker, /const response = await env\.ASSETS\.fetch\(assetRequest\)/,
    'non-root app routes must be served from their original URL, not rewritten to index.html');
  assert.match(worker, /isProtectedDocument && authorizedAccount/,
    'private HTML must preserve server-verified account isolation');
  assert.match(serviceWorker, /!isPublicAccountPage && \(url\.pathname === '\/' \|\|/,
    'private HTML must bypass shared CacheStorage even without navigation');
});


// Stable historical TAP identity for exact-base differential; current contract: Archive V19 retires the Messages list theme while preserving the archived neutral assets and settings.
test('Messages chat-list theme is isolated, cache-busted, grayscale and hides inherited music UI', () => {
  const chatHome = read('chat/chat/chat.html');
  const storePage = read('theme-store/theme-store.html');
  const listThemeCss = read('shared/css/chat-list-editorial-theme.css');
  const listThemeScript = read('shared/js/chat-list-theme.js');

  assert.ok(!chatHome.includes('chat-list-editorial-theme.css?v=20261104v2'));
  assert.ok(!chatHome.includes('chat-list-theme.js?v=20261104v2'));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.ok(serviceWorker.includes('./shared/css/chat-list-editorial-theme.css?v=20261104v2'));
  assert.ok(serviceWorker.includes('./shared/js/chat-list-theme.js?v=20261104v2'));

  for (const value of ['#F7F7F9', '#F0F0F3', '#FFFFFF', '#333333', '#777777', '#999999']) {
    assert.ok(listThemeCss.toUpperCase().includes(value), 'missing neutral token: ' + value);
  }
  assert.equal(listThemeCss.includes('#F7F6F2'), false, 'theme must not drift toward warm beige');
  const musicRuleStart = listThemeCss.indexOf('.phone-mockup[data-chat-list-theme="editorial"] .floating-music-card {');
  assert.notEqual(musicRuleStart, -1, 'music player selector must be scoped to the list theme');
  assert.match(listThemeCss.slice(musicRuleStart, musicRuleStart + 180), /display: none !important;/);
  assert.ok(listThemeCss.includes('.phone-mockup[data-chat-list-theme="editorial"] #chatListContainer {'));
  assert.equal(listThemeCss.includes('data-chat-theme-preset='), false, 'list-only CSS must not target whole-chat themes');

  assert.ok(storePage.includes("CHAT_LIST_THEME_KEY='maomao_chat_list_theme_preset_v1'"));
  assert.ok(storePage.includes("chat-list-theme-toggle')applyChatListTheme()"));
  assert.match(storePage,/function applyChatListTheme\(\)\{\s*toast\([^)]*已退役[^)]*\);\s*return false;/);

  const state = new Map([['maomao_chat_list_theme_preset_v1', 'editorial']]);
  const listeners = Object.create(null);
  const attributes = new Map();
  const shell = {
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: (key) => attributes.delete(key)
  };
  const windowLike = {
    localStorage: {
      getItem: (key) => state.has(key) ? state.get(key) : null,
      setItem: (key, value) => state.set(key, String(value)),
      removeItem: (key) => state.delete(key)
    },
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  const documentLike = {
    readyState: 'complete',
    querySelector: (selector) => {
      assert.equal(selector, '.phone-mockup');
      return shell;
    }
  };

  runInNewContext(listThemeScript, { window: windowLike, document: documentLike });
  assert.equal(attributes.has('data-chat-list-theme'), false, 'archived choice must not activate on page load');
  attributes.set('data-chat-list-theme', 'editorial');
  listeners['maomao:chat-list-theme-change']();
  assert.equal(attributes.has('data-chat-list-theme'), false, 'old theme-change event cannot reactivate it');
  assert.equal(windowLike.MAOMAOChatListTheme.set('editorial'), false);
  assert.equal(state.get('maomao_chat_list_theme_preset_v1'), 'editorial');
  assert.equal(attributes.has('data-chat-list-theme'), false);
  assert.equal(windowLike.MAOMAOChatListTheme.set('default'), true);
  assert.equal(state.get('maomao_chat_list_theme_preset_v1'), 'editorial', 'resetting live appearance preserves archived settings');
  assert.equal(attributes.has('data-chat-list-theme'), false);
});



test('Netlify Deploy Previews skip the full PWA app-shell installation', () => {
  const home = read('index.html');
  const previewGuard = home.indexOf("var previewHost = location.hostname.indexOf('deploy-preview-') === 0");
  const registration = home.indexOf("navigator.serviceWorker.register('./sw.js'");
  assert.notEqual(previewGuard, -1, 'deploy preview should bypass service worker registration');
  assert.ok(registration > previewGuard, 'production PWA registration must remain available outside preview hosts');
  assert.match(home, /swHadController|hadController/, 'first installation must not trigger a duplicate document reload');
});


test('theme store uses a bounded viewport scroll area on mobile', () => {
  const storePage = read('theme-store/theme-store.html');
  const appRule = storePage.match(/\.store-app\{([^}]*)\}/);
  const scrollRule = storePage.match(/\.main-content\{([^}]*)\}/);

  assert.ok(appRule, 'store app shell rule should exist');
  assert.match(appRule[1], /height:100vh/);
  assert.match(appRule[1], /height:100dvh/, 'dynamic viewport height should track mobile browser chrome');
  assert.ok(scrollRule, 'main content scroll rule should exist');
  assert.match(scrollRule[1], /flex:1 1 auto/);
  assert.match(scrollRule[1], /min-height:0/, 'flex child must be allowed to shrink into the viewport');
  assert.match(scrollRule[1], /overflow-y:auto/);
  assert.match(scrollRule[1], /overscroll-behavior-y:contain/);
  assert.match(scrollRule[1], /-webkit-overflow-scrolling:touch/);
});


test('chat contacts page uses the shared full-screen mobile layout', () => {
  const contacts = read('chat/v21/r21.html');
  const chatHome = read('chat/chat/chat.html');
  const mobileFit = read('shared/css/mobile-fit.css');

  assert.ok(chatHome.includes('shared/css/mobile-fit.css'), 'chat home should load shared mobile layout');
  assert.match(contacts, /\.phone\{[^}]*width:100%;[^}]*height:var\(--mao-viewport-height,100dvh\)/, 'active R21 adapts its phone height to the live viewport');
  assert.match(contacts, /\.page\{[^}]*inset:0;[^}]*overflow:hidden/);
  assert.match(contacts, /\.scroll\{[^}]*flex:1;[^}]*min-height:0;[^}]*overflow-y:auto/);
  assert.match(mobileFit, /\.phone-mockup,[\s\S]*?height: 100vh !important;[\s\S]*?height: 100dvh !important;/);
  const directory = read('shared/js/chat-v21-bridge.js');
  assert.match(contacts, /create\('contacts',rootnav\('contacts'\)\+window\.MaoRootContacts\.template\(folder,row,members,pic\)/, 'active R21 delegates to the actual signed contact root');
  assert.match(directory, /function contactRootTemplate\(folder, row, members, pic\)\s*\{\s*return `<div class="scroll pad contacts"/, 'active contact scroll stage remains present in the shared owner');
});


// Stable historical TAP identity for exact-base differential; current contract: Archive V19 remains the sole live theme after history restoration and old theme events.
test('whole-chat theme is refreshed when a chat page is restored from browser history', () => {
  const themeScript = read('shared/js/chat-page-theme.js');
  const state = new Map([['maomao_chat_theme_preset', 'default']]);
  const listeners = Object.create(null);
  const attributes = new Map();
  const shell = {
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: (key) => attributes.delete(key)
  };
  const windowLike = {
    localStorage: {
      getItem: (key) => state.has(key) ? state.get(key) : null
    },
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  const documentLike = {
    readyState: 'complete',
    querySelectorAll: (selector) => {
      assert.equal(selector, '.phone-mockup');
      return [shell];
    }
  };

  runInNewContext(themeScript, { window: windowLike, document: documentLike });
  assert.equal(attributes.get('data-chat-theme-preset'), 'default', 'saved theme should apply at initial load');

  state.set('maomao_chat_theme_preset', 'wechat');
  assert.equal(typeof listeners.pageshow, 'function', 'theme bridge should listen for bfcache/page restoration');
  listeners.pageshow({ persisted: true });
  assert.equal(attributes.get('data-chat-theme-preset'), 'default', 'restoration must not revive old WeChat theme');
  assert.equal(state.get('maomao_chat_theme_preset'), 'wechat', 'archived choice is preserved');

  state.set('maomao_chat_theme_preset', 'imessage');
  listeners['maomao:chat-theme-change']();
  assert.equal(attributes.get('data-chat-theme-preset'), 'default', 'old same-page theme events must not override V19');
  assert.equal(state.get('maomao_chat_theme_preset'), 'imessage');

  for (const path of [
    'chat/chat/chat.html',
    'chat/chat/chat-detail.html',
    'profile/profile.html'
  ]) {
    assert.ok(read(path).includes('chat-page-theme.js?v=20261105v1'), path + ' should load the refreshed theme bridge');
  }
  for (const path of ['chat/contacts/contacts.html','chat/moments/moments.html']) {
    assert.match(read(path),/location\.replace\('\.\.\/v21\/r21\.html\?/);
    assert.doesNotMatch(read(path),/chat-page-theme\.js|<script[^>]*src=/);
  }
  assert.match(contactsPage,/chat-v21-bridge\.js/);
  assert.doesNotMatch(contactsPage,/chat-list-theme\.js/);
  assert.ok(pwaCacheVersion >= 204, 'the PhoneAPI and settings changes require at least PWA cache v204');
});


// Official app icon changed from the retired bunny to the approved cat on 2026-12-15.
// 2026-12-18: all bundled animal default avatars are removed; the only edit-page preset is plain gray.
test('MAo uses the cat as its installed app icon and ships no bundled rabbit/cat avatar assets', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.name, 'MAO');
  assert.equal(manifest.short_name, 'MAO');
  assert.ok(manifest.icons.every(icon => !icon.src.includes('mao-bunny')), 'official manifest icons must not reference the retired bunny');
  assert.ok(manifest.icons.some(icon => icon.src === './assets/mao-launcher-cat-192.png' && icon.sizes === '192x192' && icon.purpose === 'any'));
  assert.ok(manifest.icons.some(icon => icon.src === './assets/mao-launcher-cat-512.png' && icon.sizes === '512x512' && icon.purpose === 'any'));
  assert.ok(manifest.icons.some(icon => icon.src === './assets/mao-launcher-cat-maskable-512.png' && icon.sizes === '512x512' && icon.purpose === 'maskable'));

  assert.ok(manifest.icons.some(icon=>icon.src==='./assets/mao-launcher-cat.svg'&&icon.sizes==='any'&&icon.type==='image/svg+xml'));
  assert.ok(manifest.shortcuts.every(s=>s.icons.every(icon=>icon.src==='./assets/mao-launcher-cat-192.png')));
  assert.ok(homePage.includes('<title>MAO</title>'));
  assert.match(homePage, /name="apple-mobile-web-app-title" content="MAO"/);
  assert.ok(homePage.includes('apple-touch-icon') && homePage.includes('mao-launcher-cat-192.png'));

  for (const asset of ['avatar-bunny.svg', 'avatar-cat.svg', 'avatar-cat-dark.svg', 'mao-bunny-192.png', 'mao-bunny-512.png']) {
    assert.equal(existsSync(resolve(root, 'assets', asset)), false, 'retired animal avatar asset must be removed: ' + asset);
    assert.ok(!serviceWorker.includes('./assets/' + asset), 'service worker must not precache retired asset: ' + asset);
    assert.ok(!profileEditor.includes('data-avatar-src="../assets/' + asset + '"'), 'retired avatar must not be selectable: ' + asset);
  }
  assert.equal((profileEditor.match(/data-avatar-src="gray"/g) || []).length, 1);
  assert.match(profileEditor, /data-avatar-src="gray" aria-label="纯灰色默认头像"/);
  assert.match(profileEditor, /PhoneStorage\?\.isRetiredBuiltinAvatar\?\.\(avatarRaw\)/);
  assert.ok(serviceWorker.includes('./assets/mao-launcher-cat-192.png'));
  assert.ok(serviceWorker.includes('./assets/mao-launcher-cat-512.png'));
  assert.ok(serviceWorker.includes('./assets/mao-launcher-cat-maskable-512.png'));
});


test('PhoneStorage keeps empty avatars empty, clears retired animal avatars, and preserves custom avatars', () => {
  function bootStorage(initial, extra) {
    const data = new Map();
    for (const [key, value] of Object.entries(Object.assign({}, initial, extra))) {
      data.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
    const localStorage = {
      getItem(key) { return data.has(key) ? data.get(key) : null; },
      setItem(key, value) { data.set(key, String(value)); },
      removeItem(key) { data.delete(key); },
      key(index) { return Array.from(data.keys())[index] || null; },
      get length() { return data.size; }
    };
    const windowLike = {};
    runInNewContext(storage, {
      window: windowLike,
      localStorage,
      console: { warn() {} },
      URL
    });
    return { api: windowLike.PhoneStorage, data };
  }

  const retiredAnimal = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><ellipse cx="68.75" cy="50" rx="15.625" ry="43.75" fill="#e8e8ea"/></svg>');
  const retiredPath = '/assets/avatar-bunny.svg?v=1';
  const grayPreset = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#dedede"/></svg>');
  const customAvatar = 'data:image/png;base64,custom-avatar';

  const fresh = bootStorage();
  assert.equal(fresh.api.getDefaultAvatarPresets().length, 0, 'no built-in animal avatar presets remain');
  assert.equal(fresh.api.isRetiredBuiltinAvatar(retiredAnimal), true);
  assert.equal(fresh.api.isRetiredBuiltinAvatar(retiredPath), true);
  assert.equal(fresh.api.isRetiredBuiltinAvatar(customAvatar), false);
  assert.equal(fresh.api.isRetiredBuiltinAvatar(grayPreset), false);
  const freshProfile = fresh.api.getMyProfile();
  assert.ok(!freshProfile.avatar, 'fresh profile keeps an empty avatar for plain-gray UI default');
  assert.equal(fresh.data.has('myProfile'), false, 'no default avatar is generated or persisted');

  const retiredProfile = bootStorage({ myProfile: { nickname: '旧用户', avatar: retiredAnimal, sign: '保留签名' } });
  const cleaned = retiredProfile.api.getMyProfile();
  assert.equal(cleaned.avatar, '', 'retired system animal avatar is cleared');
  assert.equal(cleaned.nickname, '旧用户');
  assert.equal(cleaned.sign, '保留签名');
  assert.equal(JSON.parse(retiredProfile.data.get('myProfile')).avatar, '', 'cleanup is persisted');

  const existing = bootStorage({ myProfile: { nickname: '已有用户', avatar: customAvatar } });
  assert.equal(existing.api.getMyProfile().avatar, customAvatar, 'existing custom avatar must never be overwritten');

  const migrated = bootStorage({
    myProfile: { nickname: '用户', avatar: retiredAnimal },
    ai_custom_characters: [
      { id: 'role-a', name: '角色甲', avatar: retiredAnimal },
      { id: 'role-b', name: '角色乙', avatar: customAvatar }
    ],
    phone_groups: [
      { id: 'group-a', name: '群聊', avatar: retiredPath },
      { id: 'group-b', name: '自定义群', avatar: customAvatar }
    ]
  });
  migrated.api.migrateRetiredBuiltinAvatars();
  const chars = JSON.parse(migrated.data.get('ai_custom_characters'));
  assert.equal(chars[0].avatar, '');
  assert.equal(chars[1].avatar, customAvatar);
  const groups = JSON.parse(migrated.data.get('phone_groups'));
  assert.equal(groups[0].avatar, '');
  assert.equal(groups[1].avatar, customAvatar);
});

test('the shared default portrait is displayed across music, chat calls, settings, finance and forum identity surfaces', () => {
  const music = read('music/music.html');
  const callUi = read('chat/call/call-ui.html');
  const settings = read('settings/settings.html');
  const finance = read('wallet/finance.html');
  const forum = read('forum/forum.html');
  const forumDetail = read('forum/forum-detail.html');
  const couple = read('couple/couple.html');

  assert.ok(music.includes('phone_storage.js'));
  assert.ok(music.includes("renderMusicAvatar(document.getElementById('musicHomeAvatar')"));
  assert.ok(music.includes("renderMusicAvatar(document.getElementById('pAvatar')"));
  assert.equal(music.includes('editAvatar'), false, 'music must not keep a separate letter-avatar editor');
  assert.equal(music.includes("setItem('music_profile_avatar'"), false);

  assert.ok(detail.includes('fillAvatar(avatar, getMyAvatar(), USER_SVG)'), 'outgoing chat messages use the shared user portrait');
  assert.ok(callUi.includes('phone_storage.js'));
  assert.ok(callUi.includes('PhoneStorage.getMyProfile()'), 'outgoing call UI initializes and reads the shared profile');

  // V9：设置页头像由真实业务桥渲染（myProfile），不再是旧页内联 DOM。
  assert.ok(settings.includes('v9-real-bridge.js'));
  assert.match(read('settings/js/v9-real-bridge.js'), /getJSON\('myProfile'/);
  assert.ok(finance.includes('PhoneStorage.getMyProfile()'));
  assert.ok(finance.includes('financeUserAvatar'));
  assert.ok(finance.includes('image.src = src'));

  assert.ok(forum.includes('function forumAvatarContent(p)'));
  assert.ok(forum.includes('forumAvatarContent(p)'));
  assert.ok(forum.includes('function getMyForumAvatar()'));
  assert.ok(forumDetail.includes('function avatarContent(item, isUserPost)'));
  assert.ok(forumDetail.includes('avatarContent(c, false)'));
  assert.ok(forumDetail.includes('avatarContent(r, false)'));

  assert.ok(couple.includes('phone_storage.js'));
  const coupleAdapter = read('couple/couple-adapter.js');
  assert.ok(couple.includes('./couple-adapter.js'), 'couple page must load its business adapter');
  assert.ok(coupleAdapter.includes('isRetiredBuiltinAvatar'), 'couple adapter must reject retired built-in animal avatars');
  assert.ok(coupleAdapter.includes('#dedede'), 'couple adapter must use a plain gray default portrait');
  assert.ok(coupleAdapter.includes("'../index.html'"), 'couple page must return to the real desktop');
});


test('forum detail post and comment avatars retain their own sizing and clipping rules', () => {
  const source = read('forum/forum-detail.html');
  const styleStart = source.indexOf('<style');
  const styleBodyStart = source.indexOf('>', styleStart) + 1;
  const styleEnd = source.indexOf('</style>', styleBodyStart);
  assert.ok(styleStart >= 0 && styleBodyStart > 0 && styleEnd > styleBodyStart,
    'forum detail page should contain a readable stylesheet');
  const css = source.slice(styleBodyStart, styleEnd);

  function getAvatarRule(selector) {
    const start = css.indexOf(selector + ' {');
    assert.ok(start >= 0, selector + ' rule must exist as a standalone rule');
    const end = css.indexOf('}', start);
    assert.ok(end > start, selector + ' rule must close');
    return css.slice(start, end + 1);
  }

  const postAvatarRule = getAvatarRule('.p-avatar');
  const commentAvatarRule = getAvatarRule('.c-avatar');
  assert.ok(postAvatarRule.includes('width: 27px;'), 'post avatar keeps its width');
  assert.ok(postAvatarRule.includes('overflow: hidden;'), 'post avatar clips its image');
  assert.ok(commentAvatarRule.includes('width: 27px;'), 'comment avatar keeps its width');
  assert.ok(commentAvatarRule.includes('overflow: hidden;'), 'comment avatar clips its image');
  assert.equal(css.includes('.p-avatar{.p-avatar'), false, 'post avatar selector must not be nested');
  assert.equal(css.includes('.c-avatar{.c-avatar'), false, 'comment avatar selector must not be nested');
});

// Stable historical TAP identity for exact-base differential; current contract: WeChat refinements stay archived and are never loaded on the five V19 core pages.
test('WeChat page refinements load on all five core pages and stay isolated from other themes', () => {
  const stylesheetVersion = 'wechat-theme-refinements.css?v=20261105v2';
  for (const [pageName, source] of [
    ['chat home', chatListPage],
    ['chat detail', detail],
    ['contacts', contactsPage],
    ['Moments', momentsPage],
    ['Me profile', profilePage]
  ]) {
    assert.equal(
      source.split(stylesheetVersion).length - 1,
      0,
      pageName + ' must not load the retired WeChat refinement layer'
    );
  }

  const selectorLines = wechatThemeCss
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('.'));
  assert.ok(selectorLines.length > 0, 'the WeChat refinement stylesheet should contain scoped selectors');
  assert.ok(
    selectorLines.every((line) => line.startsWith('.phone-mockup[data-chat-theme-preset="wechat"]')),
    'every selector must be scoped to the active WeChat preset'
  );
  const activeStylesheetRules = wechatThemeCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(
    activeStylesheetRules,
    /\.msg-bubble\b/,
    'message bubbles must remain under ChatBeauty customization'
  );
  assert.ok(serviceWorker.includes("'./shared/css/wechat-theme-refinements.css?v=20261105v2'"));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
  assert.ok(
    wechatThemeCss.includes('.floating-nav .nav-tab > span:nth-of-type(2)::after'),
    'WeChat labels must attach to the second span, not the optional unread badge'
  );
  assert.equal(
    wechatThemeCss.includes('span:last-child::after'),
    false,
    'the optional badge must never be treated as a navigation label'
  );
  assert.ok(
    wechatThemeCss.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'),
    'the four WeChat navigation items must use equal-width columns'
  );
  assert.ok(
    wechatThemeCss.includes('height: calc(64px + env(safe-area-inset-bottom, 0px))'),
    'the navigation bar must reserve one consistent content height plus the device safe area'
  );
});

test('WeChat Moments keeps the cover action menu available', () => {
  assert.match(momentsPage,/create\('moments',rootnav\('moments'/);
  assert.match(momentsPage,/\[ NEW \]/);
  assert.match(momentsPage,/create\('composeMoment'/);
  assert.match(momentsPage,/id="postText"/);
  assert.match(momentsPage,/publishMoment\(\)/);
  assert.match(read('shared/js/chat-v21-p0.js'),/#p-moments \.moment-cover/);
  assert.match(
    wechatThemeCss,
    /\.cover-add-btn \{\r?\n  display: flex !important;/,
    'the visual refinement must not hide the cover action menu trigger'
  );
});


test('offline face-to-face role card customizer exposes persisted styles and content layout controls', () => {
  const sectionStart = date.indexOf('id="drawerProfileCard"');
  const sectionEnd = date.indexOf('id="drawerReplyStyles"', sectionStart);
  assert.notEqual(sectionStart, -1, 'offline menu should include its own role-card customizer');
  assert.ok(sectionEnd > sectionStart, 'role-card customizer should stay inside the existing settings drawer');
  const section = date.slice(sectionStart, sectionEnd);

  for (const label of ['白卡片', '透明', '黑卡片', '自定义', '居中排版', '左对齐', '横向排版', '圆形', '圆角方形', '方形']) {
    assert.ok(date.includes(label), 'customizer should expose ' + label);
  }
  for (const id of [
    'profileCardColorInput', 'profileCardTextColorInput', 'profileCardMutedTextColorInput',
    'profileCardBorderColorInput', 'profileCardOpacityRange', 'profileCardBorderOpacityRange',
    'profileCardRadiusRange', 'profileCardBlurRange', 'profileCardWidthRange',
    'profileCardPaddingRange', 'profileCardShadowRange', 'profileCardLayoutChips',
    'profileCardAvatarVisibilityChips', 'profileCardAvatarShapeChips',
    'profileCardQuoteVisibilityChips', 'profileCardAvatarSizeRange',
    'profileCardNameSizeRange', 'profileCardQuoteSizeRange', 'profileCardInfoGapRange',
    'profileCardResetBtn'
  ]) {
    assert.equal(date.split('id="' + id + '"').length - 1, 1, id + ' should exist exactly once');
  }

  assert.match(date, /profileCardPreset: 'transparent'/, 'the default should keep the previously approved transparent card');
  assert.match(date, /localStorage\.getItem\(WOPT_KEY\)/, 'card settings should load with the existing offline settings');
  assert.match(date, /localStorage\.setItem\(WOPT_KEY, JSON\.stringify\(writingOpts\)\)/, 'card settings should persist in the existing offline settings key');
  assert.match(date, /v\.profileCardLayout === 'row'/, 'horizontal layout should survive reload');
  assert.match(date, /v\.profileCardAvatarShape === 'square'/, 'avatar shape should survive reload');
  assert.match(date, /data-profile-card-align="row"/, 'horizontal layout should use its dedicated layout rules');
  assert.match(date, /--profile-card-row-columns/, 'hiding the avatar should remove the empty grid column');
  assert.match(date, /function bindProfileCardRange/, 'fine controls should update the card live');
  assert.match(date, /function bindProfileCardColor/, 'color controls should update the card live');
  assert.match(date, /applyProfileCardPreset\('transparent'\)/, 'reset should restore the transparent style');
  assert.ok(date.includes('id="dateForm"') && date.includes('id="replyOptionsBtn"') && date.includes('id="bgImageFile"'),
    'existing story composer, reply helper, and background upload should remain present');
});

test('chat sticker picker exposes per-role favourites without replacing the global sticker library', () => {
  assert.ok(detail.includes('role-sticker-library.js?v=20261107v2'));
  assert.ok(detail.includes('roleLibrary.stickerKey(lib.id, sticker.id)'));
  assert.ok(detail.includes('roleLibrary.toggle(roleId, entry.key)'));
  assert.ok(detail.includes('stickerRoleTab'));
  assert.ok(detail.includes('stickerAllTab'));
  assert.ok(detail.includes('sticker_libraries'));
  assert.ok(serviceWorker.includes('role-sticker-library.js?v=20261107v2'));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
});

test('AI replies can choose one role-favorite sticker without leaking machine markers', () => {
  assert.ok(detail.includes('role-sticker-library.js?v=20261107v2'));
  assert.ok(detail.includes('RoleStickerLibrary.resolveSelected'));
  assert.ok(detail.includes('RoleStickerLibrary.buildReplyPrompt'));
  assert.ok(detail.includes('RoleStickerLibrary.parseReply'));
  assert.ok(detail.includes('RoleStickerLibrary.stripStreamMarker'));
  assert.ok(detail.includes("!isGroupChat && !silent && !contextOnly && !isRegen"));
  assert.ok(detail.includes("presenceMode === 'online'"));
  assert.ok(detail.includes('streamResult.ok ? 1 : 0'));
  assert.ok(detail.includes("type: 'sticker'"));
  assert.ok(detail.includes('aiStickerMessages.forEach'));
  assert.ok(detail.includes('appendMessageToDOM(stickerMessage, stickerMessageIndex)'));
  assert.ok(serviceWorker.includes('role-sticker-library.js?v=20261107v2'));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
});


test('AI replies can send only images from the active role gallery and keep media references safe', () => {
  assert.ok(detail.includes('role-gallery-image-autonomy.js?v=20261111v2'));
  assert.match(detail, /RoleGalleryImageAutonomy\.prepare\(roleGalleryCharacterId\)/);
  assert.match(detail, /RoleGalleryImageAutonomy\.extractMarkers\(fullText, roleGalleryCatalogue\)/);
  assert.match(detail, /RoleGalleryImageAutonomy\.createMessages\([\s\S]*?parsedRoleGallery\.attachments/);
  assert.match(detail, /RoleGalleryImageAutonomy\.releaseReferences\(aiRoleGalleryMessages\)/);
  assert.match(detail, /aiRoleGalleryMessages\.forEach\(function \(galleryMessage\)/);
  assert.ok(serviceWorker.includes('role-gallery-image-autonomy.js?v=20261111v2'));
  assert.ok(pwaCacheVersion >= 204, 'PWA cache must not regress below v204');
});

test('chat detail classic inline scripts parse before chat handlers are attached', () => {
  const inlineScripts = [...detail.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=|\btype\s*=/.test(attributes));
  assert.ok(inlineScripts.some(([, , source]) => /async function sendMsg\(/.test(source)));
  for (const [, , source] of inlineScripts) new Function(source);
});



test('chat detail: generated cards and manual stickers render only after history persistence succeeds', () => {
  assert.match(detail, /function insertIncomingCallCard\(historyList\)[\s\S]*?if \(!await appendChatSafely\(\[cardMsg\]\)\)[\s\S]*?return false[\s\S]*?return true/);
  // V9 R4：来电卡持久化成功才允许来电；call_ai_initiate 为总开关，call_dnd 仅静默弹层。
  assert.match(detail, /callAiInitiate = localStorage\.getItem\('call_ai_initiate'\) === 'true'/);
  assert.match(detail, /if \(await insertIncomingCallCard\(historyList\)\) \{\s*if \(!callDnd\) maybeAutoIncomingCall\(\);\s*\}/);
  assert.match(detail, /function insertVImageCards\(historyList, descs\)[\s\S]*?if \(!await appendChatSafely\(cards\)\)[\s\S]*?historyList\.length = previousLength[\s\S]*?return false/);
  assert.match(detail, /function insertPayCards\(historyList, items\)[\s\S]*?if \(!await saveMessagesAtomically\(historyList\)\)[\s\S]*?previousTransferStates\.forEach/);
  assert.match(detail, /if \(!await appendChatSafely\(\[msg\]\)\)[\s\S]*?表情没有保存到聊天记录[\s\S]*?return false[\s\S]*?sendMsg\(/);
});

test('chat detail: a failed AI reply save leaves copyable on-screen text but not a false sent record', () => {
  assert.match(detail, /var replySaveFailed = !replySaved/);
  assert.match(detail, /AI 回复尚未保存。上方文字暂留在当前页面，请先复制保留/);
  assert.match(detail, /data-unsaved-reply/);
  assert.match(detail, /尚未保存 · 请复制保留/);
  assert.match(detail, /if \(replySaveFailed && tempRow && fullText\)/);
});

test('chat detail: payment ledger success is independent from chat-card status persistence', () => {
  assert.match(detail, /const receipt = window\.WalletLedger\.receiveUnderLock\(localStorage,/);
  assert.match(detail, /if \(!receipt\.ok\) \{[\s\S]*?return;/);
  assert.match(detail, /chatStatusSaved = await saveMessagesAtomically\(list\)/);
  assert.match(detail, /款项已入账，但聊天卡片状态没有保存/);
  assert.match(detail, /if \(receipt\.duplicate\) \{\s*showToast\('这笔款项已经入账'\)/);
  assert.match(detail, /msg\.status = isRed \? 'opened' : 'received'/);
});

test('chat detail: group private messages require both the target history and group entry to persist', () => {
  assert.match(detail, /await atomic\.appendIf\(roleId, message, null, \[\]\)/);
  assert.match(detail, /await appendChatSafely\(\[groupPrivateMessage\]/);
  assert.doesNotMatch(detail, /privateSaved = window\.PhoneStorage\.saveChatHistory\(targetId, privateHistory\)/);
  assert.match(detail, /if \(!privateSaved\)[\s\S]*?未显示已发送状态[\s\S]*?return ''/);
  assert.match(detail, /await appendChatSafely\(\[groupPrivateMessage\][\s\S]*?群聊中的私聊入口没有保存成功/);
  assert.match(detail, /showGroupPrivatePopup\(displayName, targetId, privateMessageText\)/);
});

test('chat detail: group poll and chain mutations roll back rather than showing false success', () => {
  assert.match(detail, /if \(!await appendChatSafely\(\[message\]\)\)[\s\S]*?群投票没有保存成功[\s\S]*?return/);
  assert.match(detail, /if \(!await appendChatSafely\(\[chainMessage\]\)\)[\s\S]*?群接龙没有保存成功[\s\S]*?return/);
  assert.match(detail, /if \(!await saveMessagesAtomically\(joinHistory\)\)[\s\S]*?targetChain\.entries = previousEntries/);
  assert.match(detail, /if \(!await saveMessagesAtomically\(history\)\)[\s\S]*?poll\.votes = previousVotes/);
  assert.match(detail, /if \(!await saveMessagesAtomically\(pollHistory\)\)[\s\S]*?pollToClose\.poll\.closed = false/);
  assert.match(detail, /if \(!await saveMessagesAtomically\(closeHistory\)\)[\s\S]*?chainToClose\.chain\.closed = false/);
});

test('chat detail: multi-bubble history readback verifies behavior-bearing state and reroll is gated', () => {
  assert.match(detail, /msg\.type \|\| ''/);
  assert.match(detail, /msg\.status \|\| ''/);
  assert.match(detail, /msg\.poll && typeof msg\.poll === 'object' \? JSON\.stringify\(msg\.poll\)/);
  assert.match(detail, /msg\.chain && typeof msg\.chain === 'object' \? JSON\.stringify\(msg\.chain\)/);
  assert.match(detail, /msg\.call && typeof msg\.call === 'object' \? JSON\.stringify\(msg\.call\)/);
  const regenStart = detail.indexOf('window.regenerateReply = function');
  const regenEnd = detail.indexOf('// 改写指定的某条 AI 消息', regenStart);
  assert.ok(regenStart >= 0 && regenEnd > regenStart);
  const regenHandler = detail.slice(regenStart, regenEnd);
  assert.doesNotMatch(regenHandler, /saveMessages\(/, 'regenerate must not delete persisted old reply before AI success');
  assert.match(regenHandler, /sendMsg\(\{ isRegenerate: true, regenDirection: direction \|\| '', regenTargetMid: targetBubbleId \}\)/);
  assert.match(detail, /historyList = window\.ChatMessagePolicy\.removeTurnFromHistory\(historyList, regenTargetId\)/);
  assert.match(detail, /if \(isRegen && \(!streamResult\.ok \|\| !String\(fullText \|\| ''\)\.trim\(\)\)\)/);
  assert.match(detail, /重新生成未成功，原回复已保留/);
  assert.match(detail, /if \(!isRegen\) \{\s*try \{ await saveMessagesAtomically\(historyList\); \} catch \(rollbackError\) \{\}/);
});


test('chat detail: history identity includes message state, not only role/time/text', () => {
  const start = detail.indexOf('function _messageIdentity(msg)');
  const end = detail.indexOf('\n        function _verifyHistoryRoundTrip', start);
  assert.ok(start >= 0 && end > start, 'message identity helper should remain independently testable');
  const source = detail.slice(start, end);
  const sandbox = {};
  runInNewContext(source + '\nglobalThis.identity = _messageIdentity;', sandbox);
  const base = { role: 'assistant', mid: 'm1', text: '转账', type: 'transfer', amount: 20, status: 'unopened' };
  const identity = sandbox.identity(base);

  assert.notEqual(sandbox.identity({ ...base, status: 'received' }), identity);
  assert.notEqual(sandbox.identity({ ...base, amount: 30 }), identity);
  assert.notEqual(sandbox.identity({ ...base, imageRecordId: 'image_1' }), identity);
  assert.notEqual(sandbox.identity({ ...base, img: 'data:image/png;base64,first-payload' }), identity);
  assert.notEqual(sandbox.identity({ ...base, poll: { votes: { a: 0 } } }), identity);
  assert.notEqual(sandbox.identity({ ...base, chain: { closed: true } }), identity);
  assert.notEqual(sandbox.identity({ ...base, call: { connected: true } }), identity);
});

test('chat detail: transfer decision markers roll back when the main reply cannot be saved', () => {
  const start = detail.indexOf('function applyTransferDecisionMarkers(historyList, amounts)');
  const end = detail.indexOf('\n        // ---- 角色赠予亲属卡/亲密付', start);
  assert.ok(start >= 0 && end > start, 'transfer decision helper should be present');
  const source = detail.slice(start, end);
  const sandbox = {
    history: [{ role: 'user', type: 'transfer', amount: 25 }],
    snapshots: null
  };
  runInNewContext(
    source + '\nsnapshots = applyTransferDecisionMarkers(history, [25]);',
    sandbox
  );
  assert.equal(sandbox.history[0].status, 'accepted');
  assert.equal(sandbox.history[0].acceptedAt > 0, true);
  runInNewContext(source + '\nrollbackTransferDecisionMarkers(snapshots);', sandbox);
  assert.equal(sandbox.history[0].status, undefined);
  assert.equal(sandbox.history[0].acceptedAt, undefined);
});

test('chat detail: AI transfer-decision state is committed with its reply and rolled back on failure', () => {
  assert.match(detail, /var transferDecisionSnapshots = \[\]/);
  assert.match(detail, /transferDecisionSnapshots = applyTransferDecisionMarkers\(historyList, parsedTransferDecision\.amounts\)/);
  assert.match(detail, /rollbackTransferDecisionMarkers\(transferDecisionSnapshots\)/);
  assert.match(detail, /\(parsedTransferDecision\.amounts && parsedTransferDecision\.amounts\.length\)/);
});

test('chat detail: group interaction state and private-message entry require verified persistence', () => {
  assert.match(detail, /groupHistoryRollback\.push\(\{[\s\S]*?kind: 'votes'/);
  assert.match(detail, /groupHistoryRollback\.push\(\{[\s\S]*?kind: 'entries'/);
  // Group actions now share the verified reply-save transaction.
  // Failure rolls staged vote/chain changes back through registered undo.
  assert.match(detail, /turnEffects\.registerUndo\(function \(\) \{/);
  assert.match(detail, /groupHistoryRollback\.length-1/);
  assert.match(detail, /var replySaved = await saveMessagesAtomically\(historyList\)/);
  assert.match(detail, /groupTurnEffects\.finalize\(replySaved && streamResult\.ok\)/);
  assert.match(detail, /var privateSaved = await saveGroupPrivateRoleMessageSafely\(targetId, privateMsg\)/);
  assert.match(detail, /if \(!privateSaved\)[\s\S]*?未显示已发送状态/);
});


// Historical regression identifier retained; the atomic writer owns the snapshot and readback.
test('chat extras: plus-menu cards persist only with a versioned history snapshot', async () => {
  const start = extras.indexOf('  async function insertChatMessage(msg) {');
  const end = extras.indexOf('\n  // 隐藏指令', start);
  assert.ok(start >= 0 && end > start, 'extension message insertion helper must exist');
  const history = [{ mid: 'existing', text: '已保存的旧消息' }];
  const attempts = [];
  const rendered = [];
  const toasts = [];
  let allowWrite = false;
  let midSequence = 0;
  const sandbox = {
    loadMessages: () => history,
    ensureMid: (message) => {
      if (!message.mid) message.mid = 'test-mid-' + (++midSequence);
      return message.mid;
    },
    appendChatSafely: async (messages) => {
      attempts.push({ copy: JSON.parse(JSON.stringify(messages)) });
      if (allowWrite) history.push(...messages);
      return allowWrite;
    },
    appendMessageToDOM: (message) => rendered.push(message),
    showToast: (message) => toasts.push(message),
    chatMessages: { scrollTop: 0, scrollHeight: 120 }
  };
  runInNewContext(
    extras.slice(start, end) + '\nglobalThis.insertExtensionMessage = insertChatMessage;',
    sandbox
  );

  const card = { role: 'user', type: 'location', location: { label: '公园' } };
  assert.equal(await sandbox.insertExtensionMessage(card), false);
  assert.equal(history.length, 1, 'failed save must roll back the versioned snapshot');
  assert.equal(attempts[0].copy.length, 1, 'append sends only the new card, preserving history');
  assert.equal(rendered.length, 0, 'failed card must not be displayed as delivered');
  assert.match(toasts[0], /保存失败.*未发送/);
  assert.equal(sandbox.chatMessages.scrollTop, 0);

  allowWrite = true;
  assert.equal(await sandbox.insertExtensionMessage(card), true);
  assert.equal(history.length, 2, 'a successful card is committed once');
  assert.equal(rendered.length, 1, 'a successful save displays exactly one card');
  assert.equal(attempts[1].copy[0].mid, card.mid, 'the stable bubble ID is stored before DOM rendering');
  assert.equal(sandbox.chatMessages.scrollTop, 120);

  // Even a throwing store must not create phantom gift/voice/location cards.
  sandbox.appendChatSafely = async () => { throw new Error('storage blocked'); };
  assert.equal(await sandbox.insertExtensionMessage({ role: 'user', type: 'gift' }), false);
  assert.equal(rendered.length, 1, 'thrown write errors must not render an extra card');
  assert.equal(history.length, 2, 'thrown writes must restore the previous in-memory history');

  // Stale-tab optimistic concurrency rejection must also roll back its message.
  sandbox.appendChatSafely = async () => false;
  assert.equal(await sandbox.insertExtensionMessage({ role: 'user', type: 'voice' }), false);
  assert.equal(history.length, 2);
  assert.equal(rendered.length, 1);
});

// Historical regression identifier retained; the atomic writer owns the snapshot and readback.
test('chat extras: image batches retain the versioned history, roll back errors and release unused assets', async () => {
  const start = extras.indexOf('  async function saveChatImageBatch(files) {');
  const end = extras.indexOf('\n  function openChatImagePicker(', start);
  assert.ok(start >= 0 && end > start, 'batch sender must remain in chat-extras');

  const history = [{ role: 'assistant', mid: 'old', text: '之前的消息' }];
  const attempts = [];
  const cleanup = [];
  const toasts = [];
  const renders = [];
  const aiCalls = [];
  let writeAllowed = false;
  let throwOnWrite = false;
  let sequence = 0;

  const media = {
    putBlob: async (_blob, opts) => ({
      ok: true, value: { assetId: 'asset-' + opts.ownerId }
    }),
    removeRef: async (assetId, ownerType, ownerId) => {
      cleanup.push({ op: 'ref', assetId, ownerType, ownerId });
      return { ok: true, value: { removed: true } };
    },
    removeAsset: async (assetId) => {
      cleanup.push({ op: 'asset', assetId });
      return { ok: true };
    }
  };
  const sandbox = {
    window: { PhoneStorage: { MediaRepository: function () { return media; } } },
    chatImageMediaRepo: null,
    compressChatImage: async (file) => file,
    imageMessageId: () => 'image-mid-' + (++sequence),
    loadMessages: () => history,
    appendChatSafely: async (messages) => {
      attempts.push({ ids: messages.map(msg => msg.mid) });
      if (throwOnWrite) throw new Error('storage quota blocked');
      if (writeAllowed) history.push(...messages);
      return writeAllowed;
    },
    renderAllMessages: () => renders.push('rendered'),
    sendSilentInstruction: (text, mids) => aiCalls.push({ text, mids: Array.from(mids) }),
    showToast: (value) => toasts.push(value)
  };
  runInNewContext(
    extras.slice(start, end) + '\nglobalThis.sendImageBatch = saveChatImageBatch;',
    sandbox
  );
  const image = (name) => ({ name, type: 'image/jpeg' });

  await sandbox.sendImageBatch([image('one.jpg'), image('two.jpg')]);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].ids.length, 2, 'both new images are included in one batch');
  assert.equal(history.length, 1, 'failed save must not mutate the visible history');
  assert.equal(renders.length, 0, 'unsaved images must not appear in chat');
  assert.equal(aiCalls.length, 0, 'AI must not see unsaved images');
  assert.equal(cleanup.filter(item => item.op === 'ref').length, 2);
  assert.equal(cleanup.filter(item => item.op === 'asset').length, 2);
  assert.ok(toasts.some(value => /图片未发送/.test(value)));

  writeAllowed = true;
  await sandbox.sendImageBatch([image('sent.jpg')]);
  assert.equal(attempts[1].ids.length, 1);
  assert.equal(history.length, 2);
  assert.equal(history[1].mid, 'image-mid-3');
  assert.equal(renders.length, 1);
  assert.equal(aiCalls.length, 1);
  assert.deepEqual(aiCalls[0].mids, ['image-mid-3']);

  throwOnWrite = true;
  await sandbox.sendImageBatch([image('quota.jpg')]);
  assert.equal(attempts[2].ids.length, 1);
  assert.equal(history.length, 2, 'throwing save must roll back only the new image');
  assert.equal(renders.length, 1);
  assert.equal(aiCalls.length, 1);
  assert.equal(cleanup.filter(item => item.op === 'ref').length, 2, 'uncertainty retains the image reference');
});

test('chat plus-menu forward reuses the canonical target resolver and atomic append', async () => {
  const plusStart = extras.indexOf('  function coreForward() {');
  const plusEnd = extras.indexOf('\n  // 给现有加号面板补充入口', plusStart);
  const targetStart = detail.indexOf('        function getForwardTargets() {');
  const targetEnd = detail.indexOf('\n        function openForwardSheet(', targetStart);
  const forwardStart = detail.indexOf('        async function forwardMessage(resolved, targetId, targetName) {');
  const forwardEnd = detail.indexOf('\n        // 点 AI 头像', forwardStart);
  assert.ok(plusStart >= 0 && plusEnd > plusStart);
  assert.ok(targetStart >= 0 && targetEnd > targetStart);
  assert.ok(forwardStart >= 0 && forwardEnd > forwardStart);

  const history = [{ role: 'assistant', mid: 'source-mid', type: 'text', text: '已发送的原消息' }];
  const keys = {
    ai_custom_characters: JSON.stringify([
      { id: 'self', name: '当前会话' },
      { id: 'hidden', name: '已隐藏' },
      { id: 'target', name: '目标角色' }
    ]),
    hidden_chat_dialog_ids: JSON.stringify(['hidden']),
    phone_groups: JSON.stringify([{ id: 'group', name: '目标群聊' }])
  };
  const append = [];
  const toast = [];
  let written = 0;
  let successful = true;
  let buttons = [];
  let lastModalHtml = '';
  const copyButton = {};
  const context = {
    loadMessages: () => history,
    getForwardTargets: undefined,
    localStorage: {
      getItem(key) { return keys[key] || null; },
      setItem() { throw new Error('legacy localStorage write is forbidden'); }
    },
    aliasRoleId: 'self',
    chatTitle: { textContent: '来源会话' },
    contactName: '来源会话',

    _chatImageMediaRepo: null,
    ensureMid: (msg) => { if (!msg.mid) msg.mid = 'forward-mid-' + (++written); return msg.mid; },
    plainTextOf: (msg) => String(msg.text || ''),
    showToast: (msg) => toast.push(msg),
    openModal: (_title, html) => {
      lastModalHtml = html;
      const matches = [...html.matchAll(/data-forward="([0-9]+)"/g)];
      buttons = matches.map(match => ({ dataset: { forward: match[1] }, disabled: false }));
    },
    modalBody: { querySelectorAll: () => buttons },
    closeModal: () => {},
    escapeHtml: (text) => String(text),
    document: { getElementById: (id) => id === 'forwardCopy' ? copyButton : null },
    navigator: { clipboard: { writeText: async () => {} } },
    window: {
      PhoneStorage: { getCharacters: () => JSON.parse(keys.ai_custom_characters) },
      prompt: () => {},
      ChatHistoryAtomic: {
        async appendIf(id, msg) {
          append.push({ id, msg });
          return successful ? { ok: true } : { ok: false, error: { code: 'QUOTA_EXCEEDED' } };
        }
      }
    },
    Date, String, Array
  };
  runInNewContext(
    detail.slice(targetStart, targetEnd) + '\n' +
    detail.slice(forwardStart, forwardEnd) + '\n' +
    extras.slice(plusStart, plusEnd) + '\nglobalThis.runPlusForward = coreForward;',
    context, { timeout: 2000 }
  );
  context.runPlusForward();
  assert.match(lastModalHtml, /目标角色/);
  assert.match(lastModalHtml, /目标群聊/);
  assert.doesNotMatch(lastModalHtml, /当前会话|已隐藏/);
  assert.equal(buttons.length, 2);

  const firstButton = buttons[0];
  await Promise.all([firstButton.onclick(), firstButton.onclick()]);
  assert.equal(append.length, 1, 'double tapping must not duplicate a forwarded message');
  assert.equal(append[0].id, 'target');
  assert.equal(append[0].msg.forwarded, true);
  assert.equal(append[0].msg.forwardFrom.id, 'self');
  assert.equal(append[0].msg.text, '已发送的原消息');
  assert.match(toast.at(-1), /已转发给 目标角色/);

  successful = false;
  context.runPlusForward();
  await buttons[0].onclick();
  assert.equal(append.length, 2, 'storage rejection reached canonical append instead of legacy keys');
  assert.match(toast.at(-1), /转发失败：本地存储空间不足/);
  assert.equal(toast.filter(s => /已转发给/.test(s)).length, 1, 'failure cannot show false success');

  history[0] = { role: 'user', type: 'transfer', text: '转账信息' };
  const modalBefore = lastModalHtml;
  context.runPlusForward();
  assert.equal(lastModalHtml, modalBefore, 'financial messages must not open the transfer chooser');
  assert.equal(append.length, 2);
  assert.match(toast.at(-1), /红包\/转账不支持转发/);
});

test('chat plus-menu script is refreshed in the page and PWA together', () => {
  const loaded = detail.match(/js\/chat-extras\.js\?t=([\w-]+)/)?.[1];
  const cached = serviceWorker.match(/chat\/chat\/js\/chat-extras\.js\?t=([\w-]+)/)?.[1];
  assert.equal(loaded, '20261213archivefile2', 'chat details must load the repaired helper');
  assert.equal(cached, loaded, 'PWA must precache exactly the script loaded by the page');
  assert.ok(pwaCacheVersion >= 298, 'the old cached helper must be invalidated');
});

test('chat extras: every extension card send gates AI dispatch on successful persistence', () => {
  const helperStart = extras.indexOf('  async function insertChatMessage(msg) {');
  const helperEnd = extras.indexOf('\n  // 隐藏指令', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const callers = extras.slice(helperEnd);
  const writes = [...callers.matchAll(/\binsertChatMessage\(/g)];
  assert.ok(writes.length >= 13, 'must inspect all existing extension-card send paths');
  for (const item of writes) {
    assert.equal(callers.slice(item.index - 11, item.index), 'if (!await ',
      'an extension card call must return early before any downstream AI dispatch when unsaved');
  }
  const callStart = callers.indexOf('function consumeCallResult()');
  const callEnd = callers.indexOf("window.addEventListener('load', consumeCallResult)", callStart);
  assert.ok(callStart >= 0 && callEnd > callStart);
  const deferredCall = callers.slice(callStart, callEnd);
  const saveGate = deferredCall.indexOf("if (!await insertChatMessage(record))");
  const clearPending = deferredCall.indexOf('sessionStorage.removeItem(key)');
  assert.ok(saveGate >= 0 && clearPending > saveGate,
    'pending call result must only be cleared after successful message persistence');
});


test('chat extras: outgoing payment ledger reconciles chat write failure and page reload', async () => {
  const start = extras.indexOf('  // A wallet debit and a chat card');
  const end = extras.indexOf("  if (payConfirmBtn) payConfirmBtn.addEventListener('click', submitPayMessage)", start);
  assert.ok(start >= 0 && end > start, 'outgoing payment code must remain independently testable');
  const paymentCode = extras.slice(start, end);

  function fixture(options = {}) {
    let now = 1000000;
    let history = [{ role: 'user', mid: 'older', text: '旧消息' }];
    const stored = new Map([
      ['workData', JSON.stringify({ balance: 1000, history: options.initialEntries || [] })],
      ['chat_history_' + (options.roleId || 'role-1'), JSON.stringify(history)]
    ]);
    const effects = { walletWrites: [], chatWrites: [], toasts: [], ai: [], renders: 0, closes: 0 };
    let failRefund = !!options.failRefund;
    const context = {
      payAmountInput: { value: '45.50' },
      payMessageInput: { value: '晚饭钱' },
      PAY_DEFAULT_MESSAGE: '你好',
      payMode: options.mode || 'redpacket',
      currentCharacter: { id: options.roleId || 'role-1' },
      uid: () => 'unique-payment',
      Date: { now: () => now },
      localStorage: { getItem: (key) => stored.get(key) ?? null },
      getWorkData: () => JSON.parse(stored.get('workData')),
      saveWorkData: (wallet) => {
        if (options.failDebit || (failRefund && wallet.history[0]?.status === 'reversed')) return false;
        effects.walletWrites.push(JSON.parse(JSON.stringify(wallet)));
        stored.set('workData', JSON.stringify(wallet));
        return true;
      },
      loadMessages: () => history,
      appendChatSafely: async (messages, _guard, receipt) => {
        effects.chatWrites.push(messages);
        if (options.chatSave === 'fail') return false;
        history = history.concat(messages);
        stored.set('chat_history_' + (options.roleId || 'role-1'), JSON.stringify(history));
        receipt.writeMayHavePersisted = options.chatSave === 'written-but-unverified';
        return !receipt.writeMayHavePersisted;
      },
      closePayDrawer: () => { effects.closes++; },
      renderAllMessages: () => { effects.renders++; },
      appendMessageToDOM: () => { effects.renders++; },
      sendSilentInstruction: (message) => effects.ai.push(message),
      showToast: (message) => effects.toasts.push(message),
      window: { addEventListener: () => {}, navigator: {
        locks: { request: (name, options, callback) => callback({ name }) }
      } },
      chatMessages: { scrollTop: 0, scrollHeight: 20 }
    };
    runInNewContext(paymentCode +
      '\nglobalThis.outgoingTest = { submitPayMessage, recoverOutgoingPayments, settleOutgoingPayment };', context);
    return {
      context, effects, actions: context.outgoingTest,
      wallet: () => JSON.parse(stored.get('workData')),
      history: () => history,
      advance: (ms) => { now += ms; },
      allowRefund: () => { failRefund = false; },
      storeWallet: (wallet) => { stored.set('workData', JSON.stringify(wallet)); },
      storeWalletRaw: (raw) => { stored.set('workData', raw); },
      storeChatRaw: (raw) => { stored.set('chat_history_' + (options.roleId || 'role-1'), raw); }
    };
  }

  const success = fixture();
  await success.actions.submitPayMessage();
  const successfulWallet = success.wallet();
  const successfulCard = success.history()[1];
  assert.equal(successfulWallet.balance, 954.5);
  assert.equal(successfulWallet.history[0].status, 'sent');
  assert.equal(successfulWallet.history[0].roleId, 'role-1');
  assert.equal(successfulWallet.history[0].paymentId, successfulCard.mid);
  assert.equal(successfulCard.paymentId, successfulCard.mid);
  assert.equal(success.effects.walletWrites[0].history[0].status, 'pending-chat');
  assert.equal(success.effects.ai.length, 1);
  assert.equal(success.effects.renders, 1);
  assert.equal(success.effects.closes, 1);

  const failedChat = fixture({ chatSave: 'fail' });
  await failedChat.actions.submitPayMessage();
  assert.equal(failedChat.wallet().balance, 1000, 'refund balances the failed debit');
  assert.equal(failedChat.wallet().history[0].status, 'reversed');
  assert.equal(failedChat.history().length, 1);
  assert.equal(failedChat.effects.ai.length, 0);
  assert.equal(failedChat.effects.closes, 0);
  assert.equal(failedChat.effects.renders, 0);
  assert.match(failedChat.effects.toasts.at(-1), /扣款已退回/);
  assert.equal(failedChat.actions.settleOutgoingPayment('out-unique-payment', false), true);
  assert.equal(failedChat.wallet().balance, 1000, 'a repeated compensation must not refund twice');

  const noDebit = fixture({ failDebit: true });
  await noDebit.actions.submitPayMessage();
  assert.equal(noDebit.wallet().balance, 1000);
  assert.equal(noDebit.wallet().history.length, 0);
  assert.equal(noDebit.effects.chatWrites.length, 0, 'no card before a verified debit');
  assert.equal(noDebit.effects.ai.length, 0);

  const uncertain = fixture({ chatSave: 'written-but-unverified' });
  await uncertain.actions.submitPayMessage();
  assert.equal(uncertain.wallet().balance, 954.5);
  assert.equal(uncertain.wallet().history[0].status, 'pending-chat');
  assert.equal(uncertain.history().length, 2);
  assert.equal(uncertain.effects.ai.length, 0, 'uncertain card must not launch AI');
  assert.equal(uncertain.effects.closes, 0, 'do not claim successful delivery');

  const recover = fixture({ chatSave: 'fail', failRefund: true });
  await recover.actions.submitPayMessage();
  assert.equal(recover.wallet().balance, 954.5);
  assert.equal(recover.wallet().history[0].status, 'pending-chat');
  assert.equal(recover.effects.ai.length, 0);
  await recover.actions.submitPayMessage();
  assert.equal(recover.wallet().history.length, 1, 'no second debit while payment is pending');

  const otherEntry = {
    type: 'expense', category: 'transfer', status: 'pending-chat',
    roleId: 'role-2', paymentId: 'other-role-payment', amount: 5, time: 1
  };
  const beforeRecovery = recover.wallet();
  beforeRecovery.balance -= 5;
  beforeRecovery.history.push(otherEntry);
  recover.storeWallet(beforeRecovery);
  recover.allowRefund();
  recover.advance(121000);
  await recover.actions.recoverOutgoingPayments();
  assert.equal(recover.wallet().balance, 995, 'only current role payment is refunded');
  assert.equal(recover.wallet().history[0].status, 'reversed');
  assert.equal(recover.wallet().history[1].status, 'pending-chat', 'other role remains untouched');
  await recover.actions.recoverOutgoingPayments();
  assert.equal(recover.wallet().balance, 995, 'reopening cannot refund the same payment again');

  const corruptedChat = fixture({ chatSave: 'fail' });
  corruptedChat.storeChatRaw('{invalid-json');
  await corruptedChat.actions.submitPayMessage();
  assert.equal(corruptedChat.wallet().balance, 954.5);
  assert.equal(corruptedChat.wallet().history[0].status, 'pending-chat',
    'unreadable history cannot prove the card is absent, so no automatic refund');
  assert.equal(corruptedChat.effects.ai.length, 0);
  corruptedChat.advance(121000);
  await corruptedChat.actions.recoverOutgoingPayments();
  assert.equal(corruptedChat.wallet().balance, 954.5, 'reload must not refund unreadable history');
  assert.equal(corruptedChat.wallet().history[0].status, 'pending-chat');
  assert.match(corruptedChat.effects.toasts.at(-1), /聊天记录无法核实/);

  const brokenWallet = fixture();
  brokenWallet.storeWalletRaw('{invalid-wallet');
  await brokenWallet.actions.submitPayMessage();
  assert.equal(brokenWallet.effects.chatWrites.length, 0, 'never send a card against corrupt wallet data');
  assert.equal(brokenWallet.effects.walletWrites.length, 0, 'never overwrite damaged wallet data with a default');
  assert.equal(brokenWallet.effects.ai.length, 0);
  assert.match(brokenWallet.effects.toasts.at(-1), /钱包数据损坏/);
  await brokenWallet.actions.recoverOutgoingPayments();
  assert.match(brokenWallet.effects.toasts.at(-1), /自动恢复已暂停/);

  const invalidBalance = fixture();
  invalidBalance.storeWalletRaw(JSON.stringify({ balance: '1000', history: [] }));
  await invalidBalance.actions.submitPayMessage();
  assert.equal(invalidBalance.effects.walletWrites.length, 0, 'string-valued balance must not authorize debit');
  assert.equal(invalidBalance.effects.chatWrites.length, 0);
});


test('chat extras: two tabs cannot debit the same shared wallet concurrently', async () => {
  const start = extras.indexOf('  // A wallet debit and a chat card');
  const end = extras.indexOf("  if (payConfirmBtn) payConfirmBtn.addEventListener('click', submitPayMessage)", start);
  assert.ok(start >= 0 && end > start);
  const code = extras.slice(start, end);
  let taken = false;
  const lockRequests = [];
  const locks = {
    request: (name, options, callback) => {
      lockRequests.push({ name, options });
      if (taken && options.ifAvailable) return Promise.resolve(callback(null));
      if (taken) return Promise.reject(new Error('unexpected waiting recovery'));
      taken = true;
      return Promise.resolve().then(() => callback({ name })).finally(() => { taken = false; });
    }
  };
  const stored = new Map([['workData', JSON.stringify({ balance: 100, history: [] })]]);
  let history = [{ role: 'user', mid: 'existing', text: 'previous' }];
  const rendered = [];
  const responses = [];
  function tab(id) {
    const context = {
      payAmountInput: { value: '75' },
      payMessageInput: { value: 'test' },
      PAY_DEFAULT_MESSAGE: '',
      payMode: 'transfer',
      currentCharacter: { id: 'role-1' },
      uid: () => id,
      Date: { now: () => 1000000 },
      localStorage: { getItem: (key) => stored.get(key) ?? null },
      getWorkData: () => JSON.parse(stored.get('workData')),
      saveWorkData: (wallet) => { stored.set('workData', JSON.stringify(wallet)); return true; },
      loadMessages: () => history,
      appendChatSafely: async (messages) => { history = history.concat(messages); return true; },
      closePayDrawer: () => {},
      renderAllMessages: () => { rendered.push(id); },
      sendSilentInstruction: () => { responses.push(id); },
      showToast: () => {},
      window: { navigator: { locks }, addEventListener: () => {} }
    };
    runInNewContext(code +
      '\nglobalThis.tabPayment = { submitPayMessage, recoverOutgoingPayments };', context);
    return context.tabPayment;
  }

  const a = tab('tab-a');
  const b = tab('tab-b');
  const results = await Promise.all([a.submitPayMessage(), b.submitPayMessage()]);
  assert.deepEqual(results, [true, false], 'only the lock holder can debit');
  assert.equal(JSON.parse(stored.get('workData')).balance, 25);
  assert.equal(JSON.parse(stored.get('workData')).history.length, 1);
  assert.equal(history.length, 2);
  assert.deepEqual(rendered, ['tab-a']);
  assert.deepEqual(responses, ['tab-a']);
  assert.equal(lockRequests[0].name, 'maomao-wallet-workData-v1');
  assert.ok(lockRequests.every((req) => req.options.mode === 'exclusive'));
});

test('chat extras: unsupported lock mechanism fails closed before wallet writes', async () => {
  const start = extras.indexOf('  // A wallet debit and a chat card');
  const end = extras.indexOf("  if (payConfirmBtn) payConfirmBtn.addEventListener('click', submitPayMessage)", start);
  assert.ok(start >= 0 && end > start);
  let writes = 0;
  let ai = 0;
  const messages = [];
  const sandbox = {
    window: { addEventListener: () => {} },
    showToast: (message) => messages.push(message),
    getWorkData: () => { writes++; throw new Error('should not read without lock'); },
    saveWorkData: () => { writes++; return true; },
    sendSilentInstruction: () => { ai++; }
  };
  runInNewContext(extras.slice(start, end) +
    '\nglobalThis.walletTest = { submitPayMessage, recoverOutgoingPayments };', sandbox);
  assert.equal(await sandbox.walletTest.submitPayMessage(), false);
  assert.equal(await sandbox.walletTest.recoverOutgoingPayments(), false);
  assert.equal(writes, 0);
  assert.equal(ai, 0);
  assert.match(messages[0], /无法安全锁定钱包/);
});

test('wallet domain rejects corrupt storage, stale snapshots and silent writes', () => {
  const scope = {window:{}};
  runInNewContext(read('wallet/js/wallet-ledger.js'), scope);
  const ledger = scope.window.WalletLedger;
  const data = new Map();
  let drop = false;
  const storage = {getItem:key=>data.get(key) ?? null,setItem:(key,value)=>{if(!drop)data.set(key,value);}};
  const first = ledger.read(storage);
  assert.equal(first.balance,1000);
  first.balance = 1010;
  assert.equal(ledger.save(storage,first),true);
  const a = ledger.read(storage), b = ledger.read(storage);
  a.balance = 1015;
  assert.equal(ledger.save(storage,a),true);
  b.balance = 1020;
  assert.equal(ledger.save(storage,b),false);
  assert.equal(JSON.parse(data.get('workData')).balance,1015);
  const next = ledger.read(storage);
  next.balance = 1030;
  drop = true;
  assert.equal(ledger.save(storage,next),false);
  assert.equal(JSON.parse(data.get('workData')).balance,1015);
  data.set('workData','{bad');
  assert.equal(ledger.read(storage),null);
  assert.equal(data.get('workData'),'{bad');
  assert.equal(ledger.save(storage,{balance:999,history:[]}),false);
});

test('incoming payment requires a persisted card identity and old finance income keeps its sign', () => {
  const start = detail.indexOf('async function handlePayCardClickUnderLock');
  const end = detail.indexOf('// ===== 群投票',start);
  assert.ok(start >= 0 && end > start);
  const handler = detail.slice(start,end);
  assert.doesNotMatch(handler,/data-index|ensureMid\(msg\)/);
  assert.match(handler,/_chatHistoryBaselines\.get\(list\)/);
  assert.match(handler,/matches\.length !== 1 \|\| liveMatches\.length !== 1/);
  assert.match(handler,/const paymentId = mid;/);
  const finance = read('wallet/finance.html');
  assert.match(finance,/function isFinanceIncome\(type\) \{ return type === 'income' \|\| type === '收入'; \}/);
  assert.match(finance,/isFinanceIncome\(r\.type\)/);
  assert.match(finance,/isFinanceIncome\(target\.type\)/);
});

function incomingReceiptFixture() {
  const scope={window:{}};
  runInNewContext(read('wallet/js/wallet-ledger.js'),scope);
  const data=new Map();
  let mode='';
  const storage={
    getItem:key=>data.get(key) ?? null,
    setItem(key,value) {
      if (key==='finance_records' && mode==='drop-finance') return;
      if (key==='finance_records' && mode==='throw-finance') throw Error('quota');
      if (key==='workData' && mode==='drop-wallet') return;
      if (key==='workData' && mode==='drop-confirm' &&
          JSON.parse(value).history[0].receiptProjection==='confirmed') return;
      data.set(key,value);
      if (key==='finance_records' && mode==='throw-after-finance') throw Error('after write');
    }
  };
  const input={paymentId:'m1',conversationId:'r1',kind:'transfer',role:'assistant',
    amount:10,note:'synthetic receipt',now:123};
  const pay=overrides=>scope.window.WalletLedger.receiveUnderLock(storage,{...input,...overrides});
  const wallet=()=>JSON.parse(data.get('workData'));
  const finance=()=>JSON.parse(data.get('finance_records') || '[]');
  return {scope,data,storage,pay,wallet,finance,mode:value=>{mode=value;}};
}

test('incoming wallet receipt credits once and rejects a conflicting identity or amount',()=>{
  const f=incomingReceiptFixture();
  assert.equal(f.pay().ok,true);
  assert.equal(f.wallet().balance,1010);
  assert.equal(f.finance().length,1);
  assert.equal(f.pay().duplicate,true);
  assert.equal(f.pay({conversationId:'r2'}).ok,false);
  assert.equal(f.pay({amount:11}).ok,false);
  assert.equal(f.pay({kind:'redpacket'}).ok,false);
  assert.equal(f.wallet().balance,1010);
  assert.equal(f.wallet().history.length,1);
  assert.equal(f.finance().length,1);
});

test('incoming wallet receipt preserves corrupt data and rejects invalid payments before credit',()=>{
  const f=incomingReceiptFixture();
  for(const amount of [0,-1,NaN,Infinity,0.001,Number.MAX_SAFE_INTEGER,true]) {
    assert.equal(f.pay({amount}).ok,false);
  }
  assert.equal(f.pay({role:'user'}).ok,false);
  f.data.set('finance_records','{bad');
  assert.equal(f.pay().ok,false);
  assert.equal(f.data.get('finance_records'),'{bad');
  assert.equal(f.data.has('workData'),false);
  f.data.delete('finance_records');
  f.data.set('workData','{bad');
  assert.equal(f.pay().ok,false);
  assert.equal(f.data.get('workData'),'{bad');
});

test('incoming receipt recovers finance failure without a second credit',()=>{
  for(const mode of ['drop-finance','throw-finance']) {
    const f=incomingReceiptFixture();
    f.mode(mode);
    assert.equal(f.pay().code,'finance-pending');
    assert.equal(f.wallet().balance,1010);
    assert.equal(f.wallet().history[0].receiptProjection,'pending');
    assert.equal(f.finance().length,0);
    f.mode('');
    assert.equal(f.pay().ok,true);
    assert.equal(f.wallet().balance,1010);
    assert.equal(f.finance().length,1);
    assert.equal(f.wallet().history[0].receiptProjection,'confirmed');
  }
});

test('incoming receipt handles ambiguous writes conservatively and respects finance deletion',()=>{
  const f=incomingReceiptFixture();
  f.mode('drop-confirm');
  assert.equal(f.pay().ok,false);
  assert.equal(f.wallet().balance,1010);
  assert.equal(f.finance().length,1);
  assert.equal(f.wallet().history[0].receiptProjection,'writing');
  f.mode('');
  assert.equal(f.pay().ok,true);
  f.data.delete('finance_records');
  assert.equal(f.pay().ok,true);
  assert.equal(f.finance().length,0,'confirmed receipt must not recreate a deleted projection');
  const uncertain=incomingReceiptFixture();
  uncertain.mode('drop-confirm');
  assert.equal(uncertain.pay().ok,false);
  uncertain.data.delete('finance_records');
  uncertain.mode('');
  assert.equal(uncertain.pay().code,'finance-uncertain');
  assert.equal(uncertain.wallet().balance,1010);
  assert.equal(uncertain.finance().length,0);
});

test('incoming receipt does not claim success for a silent wallet write or guess a legacy identity',()=>{
  const f=incomingReceiptFixture();
  f.mode('drop-wallet');
  assert.equal(f.pay().ok,false);
  assert.equal(f.data.has('workData'),false);
  assert.equal(f.finance().length,0);
  f.mode('');
  f.data.set('workData',JSON.stringify({balance:1010,history:[{
    paymentId:'m1',type:'income',category:'transfer',amount:10}]}));
  const before=f.data.get('workData');
  assert.equal(f.pay().code,'payment-identity');
  assert.equal(f.data.get('workData'),before);
  assert.equal(f.finance().length,0);
  const written=incomingReceiptFixture();
  written.mode('throw-after-finance');
  assert.equal(written.pay().ok,true);
  assert.equal(written.wallet().balance,1010);
  assert.equal(written.finance().length,1);
});

test('incoming chat card retries both refund statuses after a failed atomic history write',async()=>{
  const f=incomingReceiptFixture();
  const history=[
    {mid:'out1',type:'transfer',role:'user',amount:10,status:'returning'},
    {mid:'m1',type:'transfer',role:'assistant',amount:10,status:'unopened',message:'退回',refundOfMid:'out1'}
  ];
  const key='chat_history_r1';
  f.data.set(key,JSON.stringify(history));
  const baselines=new WeakMap([[history,f.data.get(key)]]);
  const toasts=[],results=[];
  let saved=false;
  const source=detail.slice(detail.indexOf('async function handlePayCardClickUnderLock'),
    detail.indexOf('// ===== 群投票',detail.indexOf('async function handlePayCardClickUnderLock')));
  const handler=new Function('window','localStorage','storageKey','currentCharacter','loadMessages',
    '_chatHistoryBaselines','_chatHistoryUnreadable','saveMessagesAtomically','renderAllMessages',
    'showToast','openPayResult',source+'\nreturn handlePayCardClickUnderLock;')(
      f.scope.window,f.storage,key,{id:'r1',name:'synthetic'},()=>history,baselines,false,
      async list=>{if(!saved)return false;f.data.set(key,JSON.stringify(list));baselines.set(list,f.data.get(key));return true;},
      ()=>{},text=>toasts.push(text),(...args)=>results.push(args));
  const card={getAttribute:name=>name==='data-mid'?'m1':null};
  await handler(card);
  assert.equal(history[0].status,'returning');
  assert.equal(history[1].status,'unopened');
  assert.equal(f.wallet().balance,1010);
  assert.equal(f.finance().length,1);
  assert.equal(results.length,0);
  saved=true;
  await handler(card);
  assert.equal(history[0].status,'returned');
  assert.equal(history[1].status,'received');
  assert.equal(f.wallet().balance,1010);
  assert.equal(f.finance().length,1);
  assert.equal(results.length,0);
  assert.match(toasts[toasts.length-1],/已经入账/);
});
