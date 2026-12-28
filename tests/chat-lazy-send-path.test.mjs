// Core-trio lazy send-path remediation locks (review R7, PR #666):
// per-script load timeout, fanwai send gate, directory-bridge first
// navigation single-run, install latch retry, walletRead pending queue.
// Browser behavior (immediate send, hang timeout, abort retry, first
// directory navigation) lives in chat-lazy-send-path.browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const bridge = read('../shared/js/chat-v21-bridge.js');
const p0 = read('../shared/js/chat-v21-p0.js');
const fanwai = read('../chat/chat/js/chat-fanwai.js');

test('send-path loader has the #663-consistent 10s per-script timeout', () => {
  assert.match(bridge, /SEND_PATH_LOAD_TIMEOUT_MS = 10000/);
  // Deadline from insertion; timeout rejects the gate explicitly.
  assert.match(bridge, /state\.startedAt \+ SEND_PATH_LOAD_TIMEOUT_MS/);
  assert.match(bridge, /sendPathFail\(name, 'load timeout'\)/);
  assert.match(bridge, /reject\(new Error\('SEND_PATH_UNAVAILABLE'\)\)/);
  // Failure is registered, and a late onload clears the registration.
  assert.match(bridge, /window\.__maoSendPathFailed/);
  assert.match(bridge, /__maoSendPathFailed = window\.__maoSendPathFailed\.filter/);
});

test('timed-out script is reused, never inserted twice or read as loaded', () => {
  // Per-script state keyed by name; in-flight element is pending-marked
  // and excluded from the presence check.
  assert.match(bridge, /var sendPathState = \{\}/);
  assert.match(bridge, /data-mao-send-path-pending/);
  assert.match(bridge, /!el\.hasAttribute\('data-mao-send-path-pending'\)/);
  // Only a definitive onerror drops state so retry re-inserts; the
  // timeout path keeps the element for a possible late arrival.
  assert.match(bridge, /delete sendPathState\[name\]/);
  const timeoutBlock = bridge.slice(
    bridge.indexOf('var remaining = state.startedAt'),
    bridge.indexOf('function loadSendPath()'));
  assert.doesNotMatch(timeoutBlock, /script\.remove\(\)|delete sendPathState/);
});

test('fanwai generate and character-memory provider await the send gate', () => {
  assert.match(fanwai, /function ensureSendPath\(\)/);
  assert.match(fanwai, /global\.__maoEnsureSendPath\(\)/);
  // generate(): busy claimed before the await, load failure is an
  // explicit load error, not a false "API unavailable".
  const generate = fanwai.slice(fanwai.indexOf('async function generate()'));
  assert.ok(generate.indexOf('state.busy = true') <
    generate.indexOf('await ensureSendPath()'));
  assert.match(generate, /聊天功能加载失败，请检查网络后重试/);
  assert.ok(generate.indexOf('await ensureSendPath()') <
    generate.indexOf("showNotice('聊天 API 暂时不可用')"));
  // Provider: ensures before reading MemoryRecall; requested memory
  // fails closed instead of being silently omitted.
  assert.match(fanwai, /read: async function \(context\)/);
  assert.match(fanwai, /await ensureSendPath\(\);\s*\n\s*\/\/ 复用聊天已加载/);
  assert.match(fanwai, /if \(provider\.id === 'character-memory'\) throw error;/);
});

function loadFanwaiCore(windowExtra) {
  const context = { window: { ...windowExtra }, document: undefined, console };
  vm.runInNewContext(fanwai, context, { filename: 'chat-fanwai.js' });
  return { core: context.window.MAOMAOFanwaiCore, window: context.window };
}

test('character-memory waits for MemoryRecall via the send gate', async () => {
  let ensured = 0;
  const { core, window } = loadFanwaiCore({
    __maoEnsureSendPath: async () => {
      ensured += 1;
      window.MemoryRecall = {
        getMemories: (id) => [{
          status: 'confirmed', sourceRoleId: id,
          content: '已确认的长期记忆内容', importance: 5
        }]
      };
    }
  });
  const text = await core.resolveContexts(
    { contextIds: ['character-memory'] },
    { id: 'A', name: '角色', memory: '角色自带记忆' },
    { nickname: '用户' });
  assert.equal(ensured, 1);
  assert.match(text, /角色自带记忆/);
  assert.match(text, /已确认的长期记忆内容/);
});

test('character-memory load failure fails closed, never silently omitted', async () => {
  const { core } = loadFanwaiCore({
    __maoEnsureSendPath: async () => {
      throw new Error('SEND_PATH_UNAVAILABLE');
    }
  });
  await assert.rejects(
    core.resolveContexts(
      { contextIds: ['character-memory'] },
      { id: 'A', name: '角色', memory: '' },
      { nickname: '用户' }),
    /SEND_PATH_UNAVAILABLE/);
});

test('directory first navigation runs the outer wrapper chain once', () => {
  // Stub passes routeBeforeDirectory as the inner route instead of
  // re-dispatching through window.renderRoute (which would re-run the
  // already-executing p0/R4 wrappers).
  assert.match(bridge,
    /directoryRouteWrapper\.call\(this, page, routeBeforeDirectory\)/);
  assert.match(bridge, /directoryRouteWrapper = function \(page, innerOverride\)/);
  assert.match(bridge, /typeof innerOverride === 'function'\s*\n?\s*\? innerOverride : originalRouteForDirectory/);
  const stub = bridge.slice(bridge.indexOf('var directoryRouteStub'),
    bridge.indexOf('window.renderRoute = directoryRouteStub'));
  assert.doesNotMatch(stub, /window\.renderRoute\.apply/);
});

test('directory install failure is registered and retried, not latched', () => {
  assert.match(bridge, /var directoryInstalling = false/);
  assert.match(bridge, /directoryInstalled = installDirectoryBridges\(\) === true/);
  assert.match(bridge, /window\.__maoDirectoryInstallFailed/);
  assert.match(bridge, /install failed, will retry/);
  // Runtime-not-ready early return must not latch either.
  assert.match(bridge,
    /if \(!runtime \|\| typeof runtime\.listContacts !== 'function'\) return false;/);
});

test('walletRead permission write queues instead of silently dropping', () => {
  assert.match(p0, /window\.__maoPendingWalletRead/);
  assert.match(p0, /pendingWallet\[rid\] = !!value/);
  // Flush only removes entries the write actually landed for.
  assert.match(p0, /setWalletContextPermission\(\s*\n?\s*roleId, pendingWallet\[roleId\]\) === true/);
  // Loader failure keeps the queue, warns, tells the user, and arms an
  // interaction retry; no bare catch-and-drop remains.
  assert.match(p0, /钱包读取权限待同步，加载完成后自动补写/);
  assert.match(p0, /__maoWalletRetryArmed/);
  const wallet = p0.slice(p0.indexOf("key === 'walletRead'"),
    p0.indexOf('function r4EmitChange'));
  assert.doesNotMatch(wallet, /\.catch\(function \(\) \{\}\)/);
});

test('tutorial documents the lazy first-send behavior change (#666)', () => {
  const tutorial = read('../tutorial/tutorial.js');
  assert.match(tutorial, /pr: 666, taskId: 'MAO-CORE-TRIO-PERF'/);
  assert.match(tutorial, /加载失败会明确提示并可重试/);
});
