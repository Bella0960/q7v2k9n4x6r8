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

function loadSandbox({ characters = [ROLE], worldbooks = WORLDBOOKS, mounts = ['wx'], accountMeta = '', scope = null } = {}) {
  const storageData = {
    ai_custom_characters: JSON.stringify(characters),
    phone_worldbooks: JSON.stringify(worldbooks),
    chat_worldbooks_role_x: JSON.stringify(mounts)
  };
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
  // 场景适配器未支持 → 明确失败，不假装成功。
  const r6 = w.MAOMAOContextAssembler.build({ ...BASE_OPTS(), scene: 'chat-group' });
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
