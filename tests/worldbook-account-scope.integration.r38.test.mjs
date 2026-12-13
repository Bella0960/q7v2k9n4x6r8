/**
 * B03-03 R38-B：世界书挂载 × 真实账号隔离 集成测试
 *
 * 不模拟账号隔离机制本身。本测试加载仓库真实的：
 *   - shared/js/mao-account-scope.js   （Worker 注入的账号命名空间运行时）
 *   - shared/js/phone/role-worldbook-bindings.js （被测桥接）
 *
 * 两个账号沙箱共享同一份底层原生 localStorage，模拟"同一浏览器先后登录
 * 两个普通账号"，用相同 roleId 验证物理隔离；并覆盖唯一 super_admin 继续
 * 读写创作者原始未分区数据。
 *
 * 运行：node --test tests/worldbook-account-scope.integration.r38.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE_SRC = readFileSync(resolve(root, 'shared/js/mao-account-scope.js'), 'utf8');
const BINDINGS_SRC = readFileSync(resolve(root, 'shared/js/phone/role-worldbook-bindings.js'), 'utf8');

const ACCOUNT_A = 'MAO-AAAAAAAAAAAA';
const ACCOUNT_B = 'MAO-BBBBBBBBBBBB';
const FOUNDER = 'MAO-FOUNDER000001';
const NS = id => '__mao_account_v1__' + encodeURIComponent(id) + '__';
const ROLE = 'role_shared';

/** 原生 Storage 语义：底层是共享 Map，两个沙箱可指向同一份 */
function nativeStorage(backing, opts = {}) {
  return {
    get length() { return backing.size; },
    key(index) {
      const list = Array.from(backing.keys());
      const k = list[Number(index)];
      return k === undefined ? null : k;
    },
    getItem(k) {
      const v = backing.get(String(k));
      return v === undefined ? null : v;
    },
    setItem(k, v) {
      if (opts.failOn && String(k).indexOf(opts.failOn) !== -1) {
        throw new Error('QuotaExceededError');
      }
      backing.set(String(k), String(v));
    },
    removeItem(k) { backing.delete(String(k)); },
    clear() { backing.clear(); }
  };
}

/**
 * 复刻一个已认证页面：Worker 先注入 meta，再加载 scope 脚本，最后加载应用脚本。
 * runScope=false 用来制造"meta 已注入但隔离运行时没装成功"的真实故障。
 */
function bootPage(backing, options = {}) {
  const { accountId = '', role = '', runScope = true, failOn = null } = options;
  const metas = {};
  if (accountId) metas['meta[name="mao-account-id"]'] = { content: accountId };
  if (role) metas['meta[name="mao-account-role"]'] = { content: role };

  const win = {
    document: {
      querySelector(selector) { return metas[selector] || null; },
      open() {}, write() {}, close() {},
      addEventListener() {}, hidden: false
    },
    localStorage: nativeStorage(backing, { failOn }),
    sessionStorage: nativeStorage(new Map()),
    indexedDB: {
      open() { return {}; },
      deleteDatabase() {},
      databases() { return Promise.resolve([]); }
    },
    caches: {
      open() { return Promise.resolve({ match() { return Promise.resolve(null); } }); },
      delete() { return Promise.resolve(true); },
      has() { return Promise.resolve(false); },
      keys() { return Promise.resolve([]); },
      match() { return Promise.resolve(null); }
    },
    // 会话巡检挂起即可：本测试不关心重定向，只关心 scope 是否安装完成。
    fetch() { return new Promise(() => {}); },
    URL, Headers, console,
    location: {
      href: 'https://mao.test/chat/chat/chat-detail.html',
      origin: 'https://mao.test',
      replace() {}
    },
    setTimeout() { return 0; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    addEventListener() {},
    stop() {}
  };
  win.window = win;

  const ctx = createContext(win);
  if (runScope) runInContext(SCOPE_SRC, ctx);
  runInContext(BINDINGS_SRC, ctx);
  return { win, ctx, bridge: win.RoleWorldbookBindings, backing };
}

const ids = result => Array.from(result.ids || []);

/* ================= 一、两个普通账号：相同 roleId 物理隔离 ================= */

test('R38-A1 普通账号写入落到自身账号命名空间，不触碰无前缀键', () => {
  const backing = new Map();
  const a = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });

  const saved = a.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.ok(backing.has(NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE),
    '应写入 A 的命名空间物理键：' + Array.from(backing.keys()).join(','));
  assert.equal(backing.has('chat_worldbooks_' + ROLE), false,
    '不得写入创作者无前缀键');
});

test('R38-A2 相同 roleId 下，B 读不到 A 的挂载', () => {
  const backing = new Map();
  const a = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  a.bridge.save(ROLE, ['la']);

  const b = bootPage(backing, { accountId: ACCOUNT_B, role: 'user' });
  const read = b.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.equal(read.ok, true, JSON.stringify(read));
  assert.deepEqual(ids(read), [], 'B 不得读到 A 的挂载：' + JSON.stringify(ids(read)));
});

test('R38-A3 B 的保存不覆盖 A；A 再读仍是原值', () => {
  const backing = new Map();
  const a = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  a.bridge.save(ROLE, ['la']);

  const b = bootPage(backing, { accountId: ACCOUNT_B, role: 'user' });
  const savedB = b.bridge.save(ROLE, ['lb']);
  assert.equal(savedB.ok, true, JSON.stringify(savedB));

  const readA = a.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(readA), ['la'], 'A 的挂载被覆盖了：' + JSON.stringify(ids(readA)));
  const readB = b.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(readB), ['lb']);

  // 两个物理键同时存在，互不影响
  assert.equal(backing.get(NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE), '["la"]');
  assert.equal(backing.get(NS(ACCOUNT_B) + 'chat_worldbooks_' + ROLE), '["lb"]');
});

test('R38-A4 角色档案字段同样按账号隔离（同 roleId 不串）', () => {
  const backing = new Map();
  const a = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  a.bridge.save(ROLE, ['la'], { roles: [{ id: ROLE, worldBookIds: [] }] });

  const b = bootPage(backing, { accountId: ACCOUNT_B, role: 'user' });
  const readB = b.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(readB), []);

  const charsA = JSON.parse(backing.get(NS(ACCOUNT_A) + 'ai_custom_characters'));
  assert.deepEqual(charsA[0].worldBookIds, ['la']);
  assert.equal(backing.has(NS(ACCOUNT_B) + 'ai_custom_characters'), false);
});

/* ================= 二、唯一 super_admin 保留创作者原始数据 ================= */

test('R38-A5 super_admin 继续读取创作者未分区旧数据', () => {
  const backing = new Map();
  backing.set('chat_worldbooks_' + ROLE, JSON.stringify(['creator_book']));

  const f = bootPage(backing, { accountId: FOUNDER, role: 'super_admin' });
  const read = f.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.equal(read.ok, true, JSON.stringify(read));
  assert.deepEqual(ids(read), ['creator_book'], '创作者数据未被迁移或清空');
});

test('R38-A6 super_admin 写入仍落原生键，不创建账号命名空间', () => {
  const backing = new Map();
  backing.set('chat_worldbooks_' + ROLE, JSON.stringify(['creator_book']));

  const f = bootPage(backing, { accountId: FOUNDER, role: 'super_admin' });
  const saved = f.bridge.save(ROLE, ['creator_new']);
  assert.equal(saved.ok, true, JSON.stringify(saved));

  assert.equal(backing.get('chat_worldbooks_' + ROLE), '["creator_new"]');
  const namespaced = Array.from(backing.keys()).filter(k => k.indexOf('__mao_account_v1__') === 0);
  assert.deepEqual(namespaced, [], '管理员不得把创作者数据搬进普通账号命名空间：' + namespaced.join(','));
});

test('R38-A7 管理员与普通账号共存时互不可见', () => {
  const backing = new Map();
  backing.set('chat_worldbooks_' + ROLE, JSON.stringify(['creator_book']));

  const f = bootPage(backing, { accountId: FOUNDER, role: 'super_admin' });
  const a = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });

  const readA = a.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(readA), [], '普通账号不得读到创作者原始数据');

  a.bridge.save(ROLE, ['la']);
  const readF = f.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(readF), ['creator_book'], '普通账号写入不得污染创作者数据');
});

/* ================= 三、scope 缺失 / 损坏 / 身份不符 → fail-closed ================= */

test('R38-B1 meta 已注入但 scope 未就绪：读被拒绝', () => {
  const backing = new Map();
  // 造一个活数据：如果这里错误地退回原生 storage，就会读到它
  backing.set('chat_worldbooks_' + ROLE, JSON.stringify(['creator_book']));

  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user', runScope: false });
  const read = page.bridge.read(ROLE);
  assert.equal(read.ok, false, '必须 fail-closed');
  assert.equal(read.error, 'ACCOUNT_SCOPE_UNAVAILABLE');
  assert.equal(read.ids, undefined, '不得返回任何挂载');
});

test('R38-B2 scope 未就绪：写被拒绝且不落任何键', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user', runScope: false });
  const before = Array.from(backing.keys());

  const saved = page.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'ACCOUNT_SCOPE_UNAVAILABLE');
  assert.deepEqual(Array.from(backing.keys()), before, '拒绝写入时不得产生任何键');
});

test('R38-B3 scope 未就绪：filterBooks 同样拒绝（不静默放行空集）', () => {
  const page = bootPage(new Map(), { accountId: ACCOUNT_A, role: 'user', runScope: false });
  const filtered = page.bridge.filterBooks(ROLE, [{ id: 'la', title: 'A' }]);
  assert.equal(filtered.ok, false);
  assert.equal(filtered.error, 'ACCOUNT_SCOPE_UNAVAILABLE');
});

test('R38-B4 scope 身份与 meta 不一致：拒绝读写', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  // 模拟另一个标签页换了账号，本页 scope 与自身 meta 不再一致
  page.win.__MAO_ACCOUNT_SCOPE__ = Object.freeze({ accountId: ACCOUNT_B, role: 'user', ready: true });

  const read = page.bridge.read(ROLE);
  assert.equal(read.ok, false);
  assert.equal(read.error, 'ACCOUNT_SCOPE_MISMATCH');

  const saved = page.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'ACCOUNT_SCOPE_MISMATCH');
});

test('R38-B5 meta 中账号 ID 格式非法：拒绝', () => {
  const page = bootPage(new Map(), { accountId: 'not-a-mao-id', role: 'user' });
  const read = page.bridge.read(ROLE);
  assert.equal(read.ok, false);
  assert.equal(read.error, 'ACCOUNT_IDENTITY_INVALID');
});

test('R38-B6 scope ready 非布尔真值：拒绝', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  page.win.__MAO_ACCOUNT_SCOPE__ = { accountId: ACCOUNT_A, role: 'user', ready: 'yes' };
  const read = page.bridge.read(ROLE);
  assert.equal(read.ok, false);
  assert.equal(read.error, 'ACCOUNT_SCOPE_UNAVAILABLE');
});

test('R38-B7 无认证 meta（本地开发）保留现有行为', () => {
  const backing = new Map();
  const page = bootPage(backing, {});
  const saved = page.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(backing.get('chat_worldbooks_' + ROLE), '["la"]');

  const read = page.bridge.read(ROLE, { id: ROLE, worldBookIds: [] });
  assert.deepEqual(ids(read), ['la']);
});

/* ================= 四、差分回归：损坏 / 写入失败 ================= */

test('R38-C1 账号内挂载损坏：明确报错且原值不被覆盖', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  const physical = NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE;
  backing.set(physical, '{broken');

  const read = page.bridge.read(ROLE);
  assert.equal(read.ok, false);
  assert.equal(read.error, 'CORRUPT_LEGACY_BINDING');
  assert.equal(backing.get(physical), '{broken', '损坏数据不得被读操作改写');

  const saved = page.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, false, '损坏时保存必须拒绝');
  assert.equal(backing.get(physical), '{broken');
});

test('R38-C2 账号内写入失败：回滚且不伪报成功', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user', failOn: 'chat_worldbooks_' });
  const saved = page.bridge.save(ROLE, ['la']);
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'STORAGE_WRITE_FAILED');
  assert.equal(backing.has(NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE), false, '失败后不得残留半写数据');
});

test('R38-C3 显式清空在账号命名空间内仍生效且不复活', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  page.bridge.save(ROLE, ['la'], { roles: [{ id: ROLE, worldBookIds: ['la'] }] });
  page.bridge.save(ROLE, [], { roles: [{ id: ROLE, worldBookIds: ['la'] }] });

  const read = page.bridge.read(ROLE);
  assert.deepEqual(ids(read), [], '显式清空后不得复活旧值');
});

test('R38-C4 物理键格式：命名空间前缀 + 逻辑键，可被 storage 事件识别', () => {
  const backing = new Map();
  const page = bootPage(backing, { accountId: ACCOUNT_A, role: 'user' });
  page.bridge.save(ROLE, ['la']);

  const physical = NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE;
  assert.equal(backing.get(physical), '["la"]');
  // 记录事实：StorageEvent.key 是物理键，与页面用的逻辑键不同
  assert.notEqual(physical, 'chat_worldbooks_' + ROLE);
  assert.ok(physical.indexOf('__mao_account_v1__') === 0);
});
