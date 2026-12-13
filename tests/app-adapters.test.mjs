import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* P0 增量 8b：MAOMAOAppAdapters 统一应用适配器契约测试。
 *
 * 锁定：唯一注册入口与 appId 唯一性；supports 场景门槛（appId ≠ scene）；
 * ownership 完整性；跨账号数据拒绝；取消竞态（过期结果不投递）；适配器
 * 失败原样透传不吞错；注册层零存储零网络。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/phone/app-adapters.js'), 'utf8');

function load() {
  const sandbox = { window: {}, Date, JSON, Array, String, Number, Object, Boolean, Promise, Error, console };
  sandbox.window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
  runInNewContext(source, sandbox);
  return sandbox.window.MAOMAOAppAdapters;
}

const SCOPE = { ready: true, accountId: 'MAO-PROBEACCOUNT01' };

const goodManifest = {
  appId: 'wallet',
  version: '1',
  supports: ({ scene, taskType }) => scene === 'wallet-view' && taskType === 'summary',
  prepareContext: async ({ accountScope, signal }) => ({
    ok: true, appId: 'wallet', version: '1',
    ownership: { accountId: accountScope.accountId, ownerType: 'user', ownerId: accountScope.accountId },
    sections: { balanceHint: '收入 3 笔' },
    diagnostics: []
  })
};

test('注册契约：合法 manifest 成功；重复 appId / 缺字段拒绝', () => {
  const NS = load();
  const r = NS.register(goodManifest);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(NS.has('wallet'), true);
  assert.deepEqual(JSON.parse(JSON.stringify(NS.list())), [{ appId: 'wallet', version: '1' }]);

  const dup = NS.register({ ...goodManifest });
  assert.equal(dup.ok, false);
  assert.equal(dup.code, 'APP_ALREADY_REGISTERED');

  for (const broken of [
    { ...goodManifest, appId: '' },
    { ...goodManifest, appId: 'x2', version: '' },
    { ...goodManifest, appId: 'x3', supports: 'not-a-function' },
    { ...goodManifest, appId: 'x4', prepareContext: null },
    null
  ]) {
    const rr = NS.register(broken);
    assert.equal(rr.ok, false, JSON.stringify(broken));
    assert.equal(rr.code, 'INVALID_MANIFEST');
  }
});

test('prepareContext：正常返回带 ownership 的结果，sections/diagnostics 规范化', async () => {
  const NS = load();
  NS.register(goodManifest);
  const r = await NS.prepareContext({
    appId: 'wallet', accountScope: SCOPE,
    scene: 'wallet-view', taskType: 'summary', actor: { roleId: 'role_x' }
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.appId, 'wallet');
  assert.equal(r.version, '1');
  assert.equal(r.ownership.accountId, 'MAO-PROBEACCOUNT01');
  assert.equal(r.ownership.ownerType, 'user');
  assert.deepEqual(r.sections, { balanceHint: '收入 3 笔' });
  assert.deepEqual(r.diagnostics, []);
});

test('场景门槛：不支持的场景拒绝且不调用适配器；appId 与 scene 严格区分', async () => {
  let calls = 0;
  const NS = load();
  NS.register({
    ...goodManifest, appId: 'diary',
    supports: ({ scene }) => scene === 'diary-review',
    prepareContext: async () => { calls += 1; return { ok: true, ownership: { accountId: 'MAO-PROBEACCOUNT01', ownerType: 'role', ownerId: 'role_x' }, sections: {} }; }
  });
  const wrongScene = await NS.prepareContext({ appId: 'diary', accountScope: SCOPE, scene: 'wallet-view' });
  assert.equal(wrongScene.ok, false);
  assert.equal(wrongScene.code, 'SCENE_NOT_SUPPORTED');
  assert.equal(calls, 0, '不支持的场景不得调用适配器');
  const right = await NS.prepareContext({ appId: 'diary', accountScope: SCOPE, scene: 'diary-review' });
  assert.equal(right.ok, true);
  assert.equal(calls, 1);
});

test('跨账号拒绝：适配器返回他人归属数据时注册层拦截', async () => {
  const NS = load();
  NS.register({
    ...goodManifest, appId: 'rogue',
    supports: () => true,
    prepareContext: async () => ({
      ok: true,
      ownership: { accountId: 'MAO-OTHERACCOUNT01', ownerType: 'user', ownerId: 'MAO-OTHERACCOUNT01' },
      sections: { stolen: true }
    })
  });
  const r = await NS.prepareContext({ appId: 'rogue',
    supports: () => true, accountScope: SCOPE, scene: 's' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ACCOUNT_MISMATCH');
});

test('ownership 缺失拒绝：ok 结果缺任一归属字段即 INVALID', async () => {
  const NS = load();
  NS.register({
    ...goodManifest, appId: 'no-own',
    supports: () => true,
    prepareContext: async () => ({ ok: true, sections: {} })
  });
  const r = await NS.prepareContext({ appId: 'no-own',
    supports: () => true, accountScope: SCOPE, scene: 's' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'OWNERSHIP_MISSING');
});

test('取消竞态：调用前取消与完成后取消都不投递结果', async () => {
  const NS = load();
  let settled;
  const { promise, resolve } = makeDeferred();
  NS.register({
    ...goodManifest, appId: 'slow',
    supports: () => true,
    prepareContext: () => promise
  });
  const controller = new AbortController();
  controller.abort();
  const preAborted = await NS.prepareContext({ appId: 'slow',
    supports: () => true, accountScope: SCOPE, scene: 's', signal: controller.signal });
  assert.equal(preAborted.ok, false);
  assert.equal(preAborted.code, 'REQUEST_ABORTED');

  const controller2 = new AbortController();
  const pending = NS.prepareContext({ appId: 'slow',
    supports: () => true, accountScope: SCOPE, scene: 's', signal: controller2.signal });
  resolve({ ok: true, ownership: { accountId: 'MAO-PROBEACCOUNT01', ownerType: 'user', ownerId: 'x' }, sections: {} });
  controller2.abort();
  settled = await pending;
  assert.equal(settled.ok, false);
  assert.equal(settled.code, 'REQUEST_ABORTED', '适配器完成后再取消必须丢弃过期结果');
});

test('适配器失败透传：自有 code 原样返回；异常无 code 归 ADAPTER_FAILED', async () => {
  const NS = load();
  NS.register({
    ...goodManifest, appId: 'failing-owned',
    supports: () => true,
    prepareContext: async () => ({ ok: false, code: 'WALLET_LOCKED', message: '账本被占用' })
  });
  NS.register({
    ...goodManifest, appId: 'failing-throw',
    supports: () => true,
    prepareContext: async () => { throw new TypeError('boom'); }
  });
  NS.register({
    ...goodManifest, appId: 'failing-throw-coded',
    supports: () => true,
    prepareContext: async () => { const e = new Error('db down'); e.code = 'DB_DOWN'; throw e; }
  });
  const owned = await NS.prepareContext({ appId: 'failing-owned',
    supports: () => true, accountScope: SCOPE, scene: 's' });
  assert.equal(owned.ok, false);
  assert.equal(owned.code, 'WALLET_LOCKED');
  assert.equal(owned.message, '账本被占用');
  const thrown = await NS.prepareContext({ appId: 'failing-throw',
    supports: () => true, accountScope: SCOPE, scene: 's' });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.code, 'ADAPTER_FAILED');
  const coded = await NS.prepareContext({ appId: 'failing-throw-coded',
    supports: () => true, accountScope: SCOPE, scene: 's' });
  assert.equal(coded.ok, false);
  assert.equal(coded.code, 'DB_DOWN');
});

test('未注册应用拒绝；注册层零存储零网络（源码边界）', async () => {
  const NS = load();
  const r = await NS.prepareContext({ appId: 'ghost', accountScope: SCOPE, scene: 's' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'APP_NOT_REGISTERED');
  assert.doesNotMatch(source, /localStorage|IndexedDB|indexedDB|fetch\(|PhoneStorage/,
    '适配器注册层不得接触存储或网络');
});

function makeDeferred() {
  let resolve;
  const promise = new Promise(res => { resolve = res; });
  return { promise, resolve };
}
