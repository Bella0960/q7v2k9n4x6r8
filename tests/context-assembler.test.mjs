import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* P0 增量 7：MAOMAOContextAssembler 统一上下文协调入口契约（chat-single v1）。
 *
 * 协调层职责边界（锁定）：
 *  - 硬失败：账号身份无效 / 角色缺失 / 会话不匹配 → {ok:false, code}；
 *  - 各 section 经既有领域接口直通（角色库 PhoneStorage.getCharacters、
 *    聊天域 MAOMAOChatRoleContext.buildCharacterSocialPrompt /
 *    buildWorldbookContext / isPersonaIncomplete），不复制算法；
 *  - 记忆召回/用户资料/应用上下文 v1 如实登记为委托边界（warnings）；
 *  - 源码级禁止：协调层不得直读 ai_custom_characters / phone_worldbooks /
 *    chat_memories_ 原始键，不得包含 localStorage 直读写。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const assemblerSource = read('shared/js/phone/context-assembler.js');

const WORLDBOOKS = [
  { id: 'wx', title: 'X私设', scope: 'local', content: '林晚的私设：画具必须按颜色排列。' }
];

const ROLE = {
  id: 'role_x', name: '林晚',
  persona: '林晚是一名自由插画师，住在老城区。她喜欢水彩和分镜。',
  tone: '温柔但嘴硬',
  npcCharacters: [{ name: '陈屿', relation: '表哥', category: 'family', awareness: 'known', profession: '船舶维修师' }],
  lifeLine: '本月在准备插画投稿。',
  lifeEvents: [{ title: '投稿截稿', date: '2026-12-28', status: 'planned', createdAt: 5 }]
};

function loadSandbox({ characters = [ROLE], worldbooks = WORLDBOOKS, mounts = ['wx'], accountMeta = '', scope = null, groups = null, resultAdapter = false, groupMemoryModule = null } = {}) {
  const storageData = {
    ai_custom_characters: JSON.stringify(characters),
    phone_worldbooks: JSON.stringify(worldbooks),
    chat_worldbooks_role_x: JSON.stringify(mounts),
    chat_worldbooks_role_y: JSON.stringify(['wy']),
    chat_worldbooks_g1: JSON.stringify(['g_common'])
  };
  if (groups) storageData.phone_groups = JSON.stringify(groups);
  const documentStub = {
    querySelector(selector) {
      if (selector === 'meta[name="mao-account-id"]') {
        return accountMeta ? { getAttribute: () => accountMeta } : null;
      }
      return null;
    }
  };
  const sandbox = {
    window: {},
    Date, JSON, Array, String, Number, Object, Boolean, Math, Symbol, Error, TypeError, console,
    document: documentStub
  };
  // 协调层经 IIFE 参数 window 读取 document；绑定桥读 VM 全局 document——两处都要有。
  sandbox.window.document = documentStub;
  // PhoneStorage 最小桩：getCharacters（角色库正式入口）+ getWorldbooks（绑定桥数据源）。
  sandbox.window.PhoneStorage = {
    getCharacters() { return JSON.parse(storageData.ai_custom_characters); },
    getWorldbooks() { return JSON.parse(storageData.phone_worldbooks); }
  };
  if (resultAdapter) {
    // result 适配器（PhoneStorage.result）：真实 probe 契约（区分 NOT_FOUND / CORRUPT_DATA）。
    const probe = key => {
      if (!Object.prototype.hasOwnProperty.call(storageData, key)) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'missing ' + key, retryable: true } };
      }
      try {
        const parsed = JSON.parse(storageData[key]);
        if (!Array.isArray(parsed)) {
          return { ok: false, error: { code: 'CORRUPT_DATA', message: 'expected array: ' + key, retryable: false } };
        }
        return { ok: true, value: parsed, meta: { found: true } };
      } catch (_) {
        return { ok: false, error: { code: 'CORRUPT_DATA', message: 'JSON parse failed: ' + key, retryable: false } };
      }
    };
    sandbox.window.PhoneStorage.result = {
      getCharacters() { return probe('ai_custom_characters'); },
      getGroups() { return probe('phone_groups'); }
    };
  }
  if (groupMemoryModule) sandbox.window.GroupMemoryEvents = groupMemoryModule;
  const localStorageStub = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(storageData, key) ? storageData[key] : null; },
    setItem(key, value) { storageData[key] = value; },
    removeItem(key) { delete storageData[key]; }
  };
  // 协调层经 window.localStorage（buildWorldbookContext 的 store 默认值），
  // 绑定桥读 VM 全局裸 localStorage——两处必须同一存储。
  sandbox.window.localStorage = localStorageStub;
  sandbox.localStorage = localStorageStub;
  if (scope) sandbox.window.__MAO_ACCOUNT_SCOPE__ = scope;
  // 聊天域模块真实加载（世界书解析/社会上下文/人设完整性全走真实实现）。
  const roleContextSource = read('shared/js/phone/chat-role-context.js');
  runInNewContext(roleContextSource, sandbox);
  // buildWorldbookContext 依赖 ChatContextPolicy.buildWorldbookInjectionText。
  runInNewContext(read('shared/js/phone/chat-context-policy.js'), sandbox);
  const bindingsSource = read('shared/js/phone/role-worldbook-bindings.js');
  runInNewContext(bindingsSource, sandbox);
  runInNewContext(assemblerSource, sandbox);
  return sandbox.window;
}

const BASE_OPTS = () => ({
  scene: 'chat-single',
  actingRoleId: 'role_x',
  conversationId: 'role_x',
  worldbook: { role: ROLE, currentText: '今天画了什么呀？', recentMessages: [], validateAlias: 'role_x' },
  socialRole: ROLE
});

test('chat-single：12 步协调产出全部 section，warnings 如实登记 v1 边界', () => {
  const w = loadSandbox();
  const result = w.MAOMAOContextAssembler.build(BASE_OPTS());
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.scene, 'chat-single');
  assert.equal(result.contextVersion, 1);
  assert.equal(result.accountId, '', '无账号 meta = 本地上下文，放行');
  assert.deepEqual(JSON.parse(JSON.stringify(result.sections.character)),
    { ok: true, roleId: 'role_x', resolvedVia: 'PhoneStorage.getCharacters' });
  assert.equal(result.sections.roleState.ok, true);
  assert.equal(typeof result.sections.roleState.personaIncomplete, 'boolean');
  assert.equal(result.sections.relationships.ok, true);
  assert.match(result.sections.relationships.text, /【主角色的人物关系网络】/);
  assert.match(result.sections.relationships.text, /【主角色生活状态与长期安排】/);
  assert.match(result.sections.relationships.text, /【主角色近期生活事件】/);
  assert.equal(result.sections.worldbook.ok, true, JSON.stringify(result.sections.worldbook));
  assert.ok(result.sections.worldbook.worldbook.includes('画具必须按颜色排列'), '世界书挂载内容进入 section');
  assert.equal(result.sections.personalMemory, null);
  assert.equal(result.sections.groupMemory, null);
  assert.equal(result.sections.userProfile, null);
  assert.equal(result.sections.appContext, null);
  for (const warning of ['personal-memory-recall-built-by-chat-scene-v1', 'user-profile-delegated-to-page-v1',
    'app-context-delegated-to-page-v1', 'cross-app-events-not-consumed-v1', 'life-events-included-in-relationships-text']) {
    assert.ok(result.warnings.includes(warning), 'warnings 必须包含 ' + warning + '，实际: ' + JSON.stringify(result.warnings));
  }
});

test('section 直通等价：relationships/worldbook/roleState 与直接调用领域接口逐字节一致', () => {
  const w = loadSandbox();
  const result = w.MAOMAOContextAssembler.build(BASE_OPTS());
  const RC = w.MAOMAOChatRoleContext;
  assert.equal(result.sections.relationships.text, RC.buildCharacterSocialPrompt(ROLE),
    'relationships 必须与聊天域函数直通输出逐字节一致');
  const directWb = RC.buildWorldbookContext({
    role: ROLE, group: false, speakerId: undefined,
    conversationId: 'role_x', validateAlias: 'role_x',
    currentText: '今天画了什么呀？', recentMessages: []
  });
  assert.deepEqual(result.sections.worldbook, directWb, 'worldbook 必须与 buildWorldbookContext 直通结果一致');
  assert.equal(result.sections.roleState.personaIncomplete, RC.isPersonaIncomplete(ROLE),
    'roleState 必须与 isPersonaIncomplete 直通一致');
});

test('硬失败闭口：账号身份无效 / 角色缺失 / 会话不匹配 / 场景未支持', () => {
  // meta 声明账号但作用域未就绪 → fail-closed（不静默按本地上下文处理）。
  const unready = loadSandbox({ accountMeta: 'MAO-PROBEACCOUNT01', scope: null });
  const r1 = unready.MAOMAOContextAssembler.build(BASE_OPTS());
  assert.equal(r1.ok, false);
  assert.equal(r1.code, 'ACCOUNT_SCOPE_UNAVAILABLE');
  // meta 与作用域账号不一致 → fail-closed。
  const mismatch = loadSandbox({ accountMeta: 'MAO-PROBEACCOUNT01', scope: { ready: true, accountId: 'MAO-OTHERACCOUNT01', role: 'super_admin' } });
  const r2 = mismatch.MAOMAOContextAssembler.build(BASE_OPTS());
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'ACCOUNT_SCOPE_MISMATCH');
  // 调用方自报账号与权威账号不一致 → fail-closed（自报不可作为权威）。
  const liar = loadSandbox({ accountMeta: 'MAO-PROBEACCOUNT01', scope: { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' } });
  const r3 = liar.MAOMAOContextAssembler.build({ ...BASE_OPTS(), accountId: 'MAO-OTHERACCOUNT01' });
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'ACCOUNT_SCOPE_MISMATCH');
  // 角色库中不存在 → fail-closed。
  const noRole = loadSandbox({ characters: [] });
  const r4 = noRole.MAOMAOContextAssembler.build(BASE_OPTS());
  assert.equal(r4.ok, false);
  assert.equal(r4.code, 'ROLE_NOT_FOUND');
  // chat-single 不变量被破坏 → fail-closed。
  const w = loadSandbox();
  const r5 = w.MAOMAOContextAssembler.build({ ...BASE_OPTS(), conversationId: 'role_other' });
  assert.equal(r5.ok, false);
  assert.equal(r5.code, 'CONVERSATION_MISMATCH');
  // 场景适配器未支持 → 明确失败，不假装成功（chat-group 自增量 8 起受支持）。
  const r6 = w.MAOMAOContextAssembler.build({ ...BASE_OPTS(), scene: 'chat-date' });
  assert.equal(r6.ok, false);
  assert.equal(r6.code, 'SCENE_ADAPTER_UNAVAILABLE');
});

test('软失败：领域模块缺失时 section 记录错误码，协调层不吞错不伪造数据', () => {
  const sandbox = {
    window: {},
    Date, JSON, Array, String, Number, Object, Boolean, Math, Symbol, Error, TypeError, console,
    document: { querySelector: () => null }
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.PhoneStorage = { getCharacters() { return [ROLE]; }, getWorldbooks() { return WORLDBOOKS; } };
  sandbox.window.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  // 故意不加载 chat-role-context：聊天域模块缺失时 section 必须显式失败。
  runInNewContext(assemblerSource, sandbox);
  const result = sandbox.window.MAOMAOContextAssembler.build(BASE_OPTS());
  assert.equal(result.ok, true, '身份/角色校验独立于聊天域模块，不应整体失败');
  assert.equal(result.sections.relationships.ok, false);
  assert.equal(result.sections.relationships.code, 'CHAT_ROLE_CONTEXT_UNAVAILABLE');
  assert.equal(result.sections.worldbook.ok, false);
  assert.equal(result.sections.worldbook.code, 'CHAT_ROLE_CONTEXT_UNAVAILABLE');
  assert.equal(result.sections.roleState.ok, false);
  assert.equal(result.sections.roleState.code, 'CHAT_ROLE_CONTEXT_UNAVAILABLE');
  assert.ok(result.warnings.includes('memory-recall-module-unavailable'), 'MemoryRecall 缺失必须进入 warnings');
});

test('源码边界：协调层不直读角色/世界书/记忆原始键、无 localStorage 读写', () => {
  assert.doesNotMatch(assemblerSource, /ai_custom_characters|phone_worldbooks|chat_memories_/,
    '协调层必须经领域接口，不得直读原始存储键');
  assert.doesNotMatch(assemblerSource, /localStorage\.getItem|localStorage\.setItem|localStorage\.removeItem/,
    '协调层不得直接读写 localStorage');
  assert.doesNotMatch(assemblerSource, /PhoneStream|PhoneAPI|fetch\(/,
    '协调层不发起网络请求');
});


/* ── chat-group 场景（增量 8）────────────────────────────────────────── */

const GROUP = { id: 'g1', name: '测试群', members: [
  { id: 'role_x', name: '林晚' }, { id: 'role_y', name: '陈屿' }], avatar: '' };
const GROUP_BOOKS = [
  { id: 'g_common', title: '群共享', scope: 'local', content: '群内共享设定。' },
  { id: 'wx', title: 'X私设', scope: 'local', content: '林晚的私设：画具必须按颜色排列。' },
  { id: 'wy', title: 'Y私设', scope: 'local', content: '陈屿的私设：只在船坞工作。' }
];

function groupOpts(overrides = {}) {
  return {
    scene: 'chat-group',
    actingRoleId: 'role_x',
    conversationId: 'g1',
    groupId: 'g1',
    socialRole: ROLE,
    worldbook: { role: ROLE, speakerId: 'role_x', currentText: '大家晚上好',
      recentMessages: [], validateAlias: 'g1' },
    groupMemory: { activeGame: false, maxChars: 440 },
    ...overrides
  };
}

function loadGroupSandbox(overrides = {}) {
  return loadSandbox({
    characters: [ROLE, { id: 'role_y', name: '陈屿', persona: '船舶维修师。' }],
    worldbooks: GROUP_BOOKS,
    mounts: ['wx'],
    groups: [GROUP],
    resultAdapter: true,
    groupMemoryModule: { getPublicPrompt(o) { return '[群共同记忆·' + o.groupId + '] 周三聚餐'; } },
    ...overrides
  });
}

test('chat-group：正常群聊产出全部 section，群身份与发言者归属验证通过', () => {
  const w = loadGroupSandbox();
  const result = w.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.scene, 'chat-group');
  assert.equal(result.groupId, 'g1');
  assert.equal(result.actingRoleId, 'role_x');
  assert.equal(result.sections.group.ok, true);
  assert.equal(result.sections.group.speakerIsMember, true);
  assert.equal(result.sections.character.ok, true);
  assert.equal(result.sections.roleState.ok, true);
  assert.equal(result.sections.relationships.ok, true);
  assert.match(result.sections.relationships.text, /【主角色的人物关系网络】/);
  assert.ok(result.warnings.includes('speaker-own-memory-handled-by-page-memory-sharing-rule'),
    '发言者本人单聊记忆边界必须登记');
});

test('chat-group：世界书 section 直通且发言者私人书进入、他人私人书不进入', () => {
  const w = loadGroupSandbox();
  const result = w.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(result.sections.worldbook.ok, true, JSON.stringify(result.sections.worldbook));
  const wbText = result.sections.worldbook.worldbook;
  assert.ok(wbText.includes('画具必须按颜色排列'), '发言者 role_x 的私设必须进入');
  assert.ok(!wbText.includes('只在船坞工作'), 'role_y 的私设不得进入 role_x 的上下文');
  const RC = w.MAOMAOChatRoleContext;
  const direct = RC.buildWorldbookContext({
    role: ROLE, group: true, speakerId: 'role_x', conversationId: 'g1',
    validateAlias: 'g1', currentText: '大家晚上好', recentMessages: []
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.sections.worldbook)),
    JSON.parse(JSON.stringify(direct)), 'worldbook 段与直通调用逐字节一致');
});

test('chat-group：群公开记忆经 GroupMemoryEvents 白名单直通', () => {
  const w = loadGroupSandbox();
  const result = w.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(result.sections.groupMemory.ok, true);
  assert.equal(result.sections.groupMemory.text, '[群共同记忆·g1] 周三聚餐');
});

test('chat-group：不同发言角色得到各自的上下文（role_y 视角）', () => {
  const roleY = { id: 'role_y', name: '陈屿', persona: '船舶维修师。', tone: '大嗓门' };
  const w = loadGroupSandbox();
  const result = w.MAOMAOContextAssembler.build(groupOpts({
    actingRoleId: 'role_y', socialRole: roleY,
    worldbook: { role: roleY, speakerId: 'role_y', currentText: '在', recentMessages: [], validateAlias: 'g1' }
  }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.sections.character.roleId, 'role_y');
  const wbText = result.sections.worldbook.worldbook;
  assert.ok(wbText.includes('只在船坞工作'), 'role_y 的私设进入');
  assert.ok(!wbText.includes('画具必须按颜色排列'), 'role_x 的私设不得进入 role_y 上下文');
});

test('chat-group：发言者不属于群 / 群不存在 / 角色不存在 / 会话不匹配 / 账号不匹配全部硬失败', () => {
  const w = loadGroupSandbox();
  const cases = [
    ['GROUP_NOT_FOUND', groupOpts({ groupId: 'g_missing', conversationId: 'g_missing' })],
    ['CONVERSATION_MISMATCH', groupOpts({ conversationId: 'role_x' })],
  ];
  // 账号不匹配：必须在账号模式（meta+作用域就绪）下才可校验自报账号。
  const accountMode = loadGroupSandbox({ accountMeta: 'MAO-PROBEACCOUNT01', scope: { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' } });
  const rAcc = accountMode.MAOMAOContextAssembler.build(groupOpts({ accountId: 'MAO-OTHERACCOUNT01' }));
  assert.equal(rAcc.ok, false);
  assert.equal(rAcc.code, 'ACCOUNT_SCOPE_MISMATCH');
  for (const [code, opts] of cases) {
    const r = w.MAOMAOContextAssembler.build(opts);
    assert.equal(r.ok, false, code + ' 应硬失败: ' + JSON.stringify(r));
    assert.equal(r.code, code, code + ' 错误码不符: ' + JSON.stringify(r));
  }
  // role_z 在角色库中存在但不属于群 → 归属校验硬失败。
  const outsider = loadGroupSandbox({ characters: [ROLE, { id: 'role_y', name: '陈屿', persona: 'x' }, { id: 'role_z', name: '外人', persona: 'x' }] });
  const rOut = outsider.MAOMAOContextAssembler.build(groupOpts({ actingRoleId: 'role_z', socialRole: { id: 'role_z', name: '外人' } }));
  assert.equal(rOut.ok, false);
  assert.equal(rOut.code, 'SPEAKER_NOT_IN_GROUP');
  const noRole = loadGroupSandbox({ characters: [] });
  const r = noRole.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ROLE_NOT_FOUND');
});

test('chat-group：群数据损坏必须失败闭口，不退化为空数组掩盖', () => {
  const corruptGroups = loadGroupSandbox();
  // 直接污染存储：phone_groups 非数组 → result 契约返回 CORRUPT_DATA。
  corruptGroups.localStorage.setItem('phone_groups', '{"broken":true}');
  const r = corruptGroups.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(r.ok, false);
  assert.equal(r.code, 'GROUP_DATA_CORRUPT');
  // 角色库损坏同理。
  const corruptRoles = loadGroupSandbox();
  corruptRoles.localStorage.setItem('ai_custom_characters', 'not-json');
  const r2 = corruptRoles.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'ROLE_DATA_CORRUPT');
  // 群不存在（键缺失）→ NOT_FOUND 语义。
  const noGroups = loadGroupSandbox({ groups: null });
  const r3 = noGroups.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'GROUP_NOT_FOUND');
});

test('chat-group：世界书损坏时 section 透传错误码，由页面既有路径处理', () => {
  const w = loadGroupSandbox();
  // 污染群挂载键使绑定桥读取失败 → buildWorldbookContext 返回 {ok:false,...} 原样透传。
  w.localStorage.setItem('chat_worldbooks_g1', 'not-json');
  const result = w.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(result.ok, true, '身份验证独立于世界书段');
  assert.equal(result.sections.worldbook.ok, false, '世界书段必须携带失败');
  assert.notEqual(result.sections.worldbook.code, 'SECTION_UNAVAILABLE');
});

test('chat-group：GroupMemoryEvents 缺失 → 群记忆段显式失败（页面据此停止本轮）', () => {
  const w = loadSandbox({
    characters: [ROLE, { id: 'role_y', name: '陈屿', persona: 'x' }],
    worldbooks: GROUP_BOOKS, mounts: ['wx'], groups: [GROUP], resultAdapter: true,
    groupMemoryModule: null
  });
  const result = w.MAOMAOContextAssembler.build(groupOpts());
  assert.equal(result.ok, true);
  assert.equal(result.sections.groupMemory.ok, false);
  assert.equal(result.sections.groupMemory.code, 'GROUP_MEMORY_UNAVAILABLE');
});


/* ── offline-writing 场景（增量 10 任务 01）──────────────────────────── */

function loadOfflineSandbox(overrides = {}) {
  const w = loadSandbox({
    accountMeta: 'MAO-PROBEACCOUNT01',
    scope: { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' },
    resultAdapter: true,
    ...overrides
  });
  w.localStorage.setItem('chat_rp_protocol_', '你是{{char}}。世界书：{{worldbook}}');
  return w;
}

const OFFLINE_OPTS = () => ({
  scene: 'offline-writing',
  accountId: 'MAO-PROBEACCOUNT01',
  actingRoleId: 'role_x',
  conversationId: 'role_x',
  socialRole: ROLE,
  envelope: { role: ROLE, conversationId: 'role_x', currentText: '看展览', recentMessages: [] }
});

test('offline-writing：身份验证 + envelope 直通，输出含世界书与协议', () => {
  const w = loadOfflineSandbox();
  const result = w.MAOMAOContextAssembler.build(OFFLINE_OPTS());
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.scene, 'offline-writing');
  const env = result.sections.sourceEnvelope;
  assert.equal(env.ok, true, JSON.stringify(env));
  assert.ok(env.worldbook.includes('画具必须按颜色排列'), '挂载世界书进入 envelope');
  assert.ok(env.expandedProtocol.includes('你是林晚'), '协议模板变量已展开');
  assert.equal(env.worldbookPolicyReady, true);
  const RC = w.MAOMAOChatRoleContext;
  const direct = RC.buildSavedSourceEnvelope(OFFLINE_OPTS().envelope);
  assert.deepEqual(JSON.parse(JSON.stringify(env)).worldbook,
    JSON.parse(JSON.stringify(direct.worldbook)), 'envelope 段与直通调用逐字节一致');
  assert.ok(result.warnings.includes('offline-writing-business-owned-by-date-app'),
    '赴约业务归属边界必须登记');
});

test('offline-writing：角色不存在 / 账号不匹配 / envelope 失败透传', () => {
  const noRole = loadOfflineSandbox({ characters: [] });
  const r1 = noRole.MAOMAOContextAssembler.build(OFFLINE_OPTS());
  assert.equal(r1.ok, false);
  assert.equal(r1.code, 'ROLE_NOT_FOUND');

  const w = loadOfflineSandbox();
  const r2 = w.MAOMAOContextAssembler.build({ ...OFFLINE_OPTS(), accountId: 'MAO-OTHERACCOUNT01' });
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'ACCOUNT_SCOPE_MISMATCH');

  // envelope 失败原样透传（无协议 → envelope 自身 code 'protocol'）。
  const noProtocol = loadOfflineSandbox();
  noProtocol.localStorage.setItem('chat_rp_protocol_', '');
  const r3 = noProtocol.MAOMAOContextAssembler.build(OFFLINE_OPTS());
  assert.equal(r3.ok, true, '身份验证独立于 envelope 失败');
  assert.equal(r3.sections.sourceEnvelope.ok, false);
  assert.equal(r3.sections.sourceEnvelope.code, 'protocol');
});
