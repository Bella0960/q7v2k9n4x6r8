import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, join, resolve, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

/* R59 B 轨｜全页面上下文统一契约。
 *
 * 模型请求可能消费「角色人设 / 世界书 / 记忆」的页面必须满足：
 *  1. 世界书注入只有一套实现：ChatContextPolicy.buildWorldbookInjectionText。
 *     页面不得自己拼接世界书文本，也不得自行实现 scope/mount 过滤。
 *  2. 每个消费页都必须显式处理「用户明确关闭 / 挂载记录」：
 *     引用 RoleWorldbookBindings（filterBooks/read）或识别 enabled===false。
 *  3. 消费页清单是显式的：新增/移除都会让本测试失败，必须同步审计。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'tests', 'worker', 'docs',
  'perf', 'scripts', 'android', '.devcontainer', 'preview', 'previews',
  // 本地预览产物目录（完整 Vite 构建副本），不是源码，不能参与消费方/调用者清单扫描
  'output']);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (!SKIP_DIRS.has(entry)) walk(full, out);
    } else if (/\.(html|js)$/i.test(entry) && entry !== 'sw.js') {
      out.push(full);
    }
  }
  return out;
}

const files = walk(root).map(full => ({
  path: relative(root, full).split(sep).join('/'),
  source: readFileSync(full, 'utf8')
}));

/* 实际把世界书文本注入提示词的页面级消费方（共享模块另行校验）。
   chat-notifier 只检测共享模块可用性，注入由 chat-role-context /
   chat-scheduled-role-context 完成，因此不在页面级清单内。
   2026-12-12 审计（基线 98c327add）：chat-detail 的世界书装配已整体委托
   MAOMAOChatRoleContext.buildWorldbookContext（chat-role-context.js，
   仍在 SHARED_CONSUMERS），页面不再调用 buildWorldbookInjectionText、
   不再直接读取 phone_worldbooks，故移出页面级清单，改由下方
   委托契约测试锁定「聊天只经共享模块消费世界书」。 */
const PAGE_CONSUMERS = [
  'diary/diary.html',
  'library/library.html'
];

/* 聊天页委托消费：上下文装配必须经共享模块，不得回退为页面级实现。 */
const CHAT_DETAIL = 'chat/chat/chat-detail.html';

/* 共享上下文模块：只允许它们调用注入函数封装。 */
const SHARED_CONSUMERS = [
  'shared/js/phone/chat-context-policy.js',
  'shared/js/phone/chat-role-context.js',
  'shared/js/phone/chat-scheduled-role-context.js',
  'shared/js/phone/phone_context.js',
  // 日记/回忆应用共享读取边界：仍只调用唯一的 buildWorldbookInjectionText，
  // 由账号作用域 owns/scoped 与挂载列表过滤，仅作为独立应用的共享适配层。
  'shared/js/mao-notebook.js'
];

test('世界书注入消费方清单与精确 head 一致（唯一注入实现）', () => {
  const consumers = files
    .filter(file => /buildWorldbookInjectionText\s*\(/.test(file.source))
    .map(file => file.path)
    .filter(path => !SHARED_CONSUMERS.includes(path))
    .sort();
  assert.deepEqual(consumers, [...PAGE_CONSUMERS].sort(),
    '页面级世界书消费方变化：必须审计并同步本清单');
  for (const path of SHARED_CONSUMERS) {
    const file = files.find(item => item.path === path);
    assert.ok(file, path + ' 必须存在');
  }
});

test('聊天页只能经共享角色上下文注入并拒绝读取失败', () => {
  const detail = files.find(f => f.path === 'chat/chat/chat-detail.html').source;
  const shared = files.find(f => f.path === 'shared/js/phone/chat-role-context.js').source;
  assert.doesNotMatch(detail, /localStorage\.getItem\(\s*['"]phone_worldbooks['"]/);
  assert.match(detail, /const lore = assemblerSections\.worldbook/);
  assert.match(detail, /if \(!lore\.ok\) throw Error\(lore\.code\)/);
  assert.doesNotMatch(detail, /scope\s*!?===?\s*['"]local['"]/);
  assert.match(shared, /global\.RoleWorldbookBindings/);
  assert.match(shared, /bridge\.filterBooks\(conversationId, books, role\)/);
  assert.match(shared, /bridge\.selectMountedBooks\(books, group\.ids\.concat\(own\.ids\)\)/);
});

test('页面消费方不得自行实现世界书 scope / 挂载过滤', () => {
  for (const path of PAGE_CONSUMERS) {
    const file = files.find(item => item.path === path);
    assert.ok(file, path + ' 必须存在');
    assert.doesNotMatch(file.source, /scope\s*===\s*['"]local['"]/,
      path + ' 不得自行实现 scope 过滤，应委托 WorldbookResolver');
    assert.doesNotMatch(file.source, /scope\s*!==\s*['"]local['"]/,
      path + ' 不得自行实现 scope 过滤，应委托 WorldbookResolver');
  }
});

test('每个页面消费方都显式处理绑定开关与禁用书（fail-closed 前提）', () => {
  for (const path of PAGE_CONSUMERS) {
    const file = files.find(item => item.path === path);
    const guarded = /RoleWorldbookBindings/.test(file.source) ||
      /enabled\s*===\s*false/.test(file.source) ||
      /enabled\s*!==\s*false/.test(file.source);
    assert.equal(guarded, true,
      path + ' 必须显式处理用户关闭/禁用（RoleWorldbookBindings 或 enabled:false）');
  }
});

test('页面消费方都登记在模型调用者清单中（上下文只用于真实请求）', () => {
  const inventory = readFileSync(resolve(root, 'tests/model-caller-inventory.test.mjs'), 'utf8');
  for (const path of [...PAGE_CONSUMERS, CHAT_DETAIL]) {
    assert.ok(inventory.includes("'" + path + "'"),
      path + ' 必须同时登记在 model-caller-inventory 调用者清单');
  }
});

test('聊天页世界书装配只经共享模块委托，不回退页面级实现（fail-closed 委托契约）', () => {
  const file = files.find(item => item.path === CHAT_DETAIL);
  assert.ok(file, CHAT_DETAIL + ' 必须存在');
  // 委托入口必须存在：角色解析、模型历史与世界书装配全部走 MAOMAOChatRoleContext。
  // 世界书装配自增量 8 起经 ContextAssembler worldbook 段直通同一实现
  // （MAOMAOChatRoleContext.buildWorldbookContext），页面级直调已移除。
  for (const entry of ['MAOMAOChatRoleContext.resolveRole',
    'MAOMAOChatRoleContext.getModelHistory']) {
    assert.match(file.source, new RegExp(entry.replace(/\./g, '\\.') + '\\s*\\('),
      CHAT_DETAIL + ' 必须经 ' + entry + ' 委托（唯一注入实现）');
  }
  assert.match(file.source, /assemblerSections\.worldbook/,
    CHAT_DETAIL + ' 的世界书装配必须经 ContextAssembler worldbook 段委托');
  const assemblerFile = files.find(item => item.path === 'shared/js/phone/context-assembler.js');
  assert.ok(assemblerFile, 'shared/js/phone/context-assembler.js 必须存在');
  assert.match(assemblerFile.source, /roleContext\.buildWorldbookContext\(/,
    'ContextAssembler 必须经 MAOMAOChatRoleContext.buildWorldbookContext 直通（唯一装配实现）');
  // 不得出现页面级注入调用或直接世界书库读取（feature-detection 除外）。
  assert.doesNotMatch(file.source, /(window\.)?ChatContextPolicy\.buildWorldbookInjectionText\s*\(/,
    CHAT_DETAIL + ' 不得页面级调用注入封装，应委托 MAOMAOChatRoleContext');
  assert.doesNotMatch(file.source, /localStorage\.getItem\(\s*['"]phone_worldbooks['"]/,
    CHAT_DETAIL + ' 不得直接读取 phone_worldbooks，应经共享模块');
  // 绑定/禁用处理已下沉共享模块：chat-role-context.js 必须保持 fail-closed 前提。
  const bridge = files.find(item => item.path === 'shared/js/phone/chat-role-context.js');
  assert.ok(bridge, 'shared/js/phone/chat-role-context.js 必须存在');
  assert.match(bridge.source, /RoleWorldbookBindings/,
    '共享模块必须保留 RoleWorldbookBindings 绑定处理');
  assert.match(bridge.source, /enabled/,
    '共享模块必须处理禁用书（enabled 状态）');
});

test('增量 10 任务 04：WorldbookResolver 保持零生产消费者（唯一解析所有者裁定）', () => {
  const resolver = files.find(item => item.path === 'shared/js/phone/worldbook-resolver.js');
  assert.ok(resolver, 'worldbook-resolver.js 必须存在（归并裁定保留源码与测试）');
  assert.match(resolver.source, /归并裁定/, '归并裁定头注释必须登记');
  // 生产链路（页面与其余共享模块）不得消费 resolve()——防止出现第二决策源。
  const productionConsumers = files
    .filter(file => file.path !== 'shared/js/phone/worldbook-resolver.js')
    .filter(file => /WorldbookResolver\.resolve\s*\(/.test(file.source))
    .map(file => file.path);
  assert.deepEqual(productionConsumers, [],
    '出现新的 WorldbookResolver.resolve 生产消费者：必须先归并到 RoleWorldbookBindings 或重新裁定');
});
