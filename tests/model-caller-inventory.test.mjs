import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, join, resolve, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

/* B03-07 / R59：生产模型调用者唯一清单与统一分发闸门契约。
 *
 * 目的：
 *   1. 从当前精确 head 扫描所有模型出口，保证只有 PhoneAPI / PhoneStream 两个
 *      传输实现，任何页面都不能绕过它们直接请求 /chat/completions。
 *   2. 调用者清单是显式的：新增页面调用模型时必须登记在此，防止出现未审计的
 *      新模型出口；已登记的调用者消失也会让测试失败（防止清单过期）。
 *   3. PhoneAPI.complete / completeJSON / PhoneStream.chat 必须继承共享身份闸门
 *      assertDispatchAllowed：页面声明了账号却拿不到账号作用域、或作用域账号与
 *      页面声明不一致时，一律在 fetch 之前拒绝，不消耗模型请求。 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'tests', 'worker', 'docs',
  'perf', 'scripts', 'android', '.devcontainer', 'preview', 'previews',
  // 本地预览产物目录（完整 Vite 构建副本），不是源码，不能参与消费方/调用者清单扫描
  'output']);
const SKIP_FILES = new Set(['sw.js', 'worker.js', 'worker-app.js', 'vite.config.js']);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (!SKIP_DIRS.has(entry)) walk(full, out);
    } else if (/\.(html|js)$/i.test(entry) && !SKIP_FILES.has(entry)) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(root).map(full => ({
  path: relative(root, full).split(sep).join('/'),
  source: readFileSync(full, 'utf8')
}));

/* 生产模型调用者清单（按 R59 逐项核对）。新增/删除任何调用者都必须同步本清单。 */
const EXPECTED_CALLERS = [
  'cafe/cafe.html',
  'chat/chat/chat-detail.html',
  'chat/chat/chat-settings.html',
  'chat/chat/js/chat-fanwai.js',
  'chat/date/date.html',
  'chat/date/journey.html',
  'chat/footprint/footprint.html',
  // Retired Moments document is a redirect only; the active audited caller
  // is shared/js/phone/moments-chat-action.js (listed below).
  'chat/shake/shake.html',
  'companion/live.html',
  'companion/rituals.html',
  'diary/diary.html',
  'envelope/envelope.html',
  'forum/forum.html',
  'forum/forum-detail.html',
  'forum/post-create.html',
  'games/games.html',
  'games/js/cooking.js',
  'games/js/interrogation-v20.js',
  'inspect-phone/life/life-generation-service.js',
  'library/library.html',
  'luck-room/js/luck-room.js',
  'memory-space/js/memory-business.js',
  'novel/js/novel-ai.js',
  'settings/js/settings.js',
  'shared/js/chat-notifier.js',
  'shared/js/chat-v21-chat-runtime.js', // Guarded, explicitly enabled per-turn memory calls.
  'shared/js/mao-notebook.js',
  'shared/js/phone/image-generation.js',
  'shared/js/phone/moments-chat-action.js', // Owner/audience/role checked; PhoneAPI remains the guarded transport.
  'shared/js/phone/npc-social.js',
  'wallet/finance.html',
  'worldbook/characters/js/character-ai-drafts.js',
  'worldbook/characters/js/characters-manager.js',
  'worldbook/memory/memory-v5-runtime.js',
  'worldbook/memory/memory-legacy.html'
];

/* 真实调用形态：PhoneAPI.complete(...) / PhoneAPI.completeJSON(...) /
   PhoneStream.chat(...) / window.PhoneAPI.complete 能力探测后调用。
   仅注释提及不算调用者（如 chat-role-context、character-ai-json）。 */
const MODEL_CALL = /PhoneAPI\s*\.\s*(?:complete|completeJSON)\s*\(|PhoneStream\s*\.\s*chat\s*\(|window\.PhoneAPI\.complete\b/;

test('生产模型调用者清单与精确 head 一致，无未登记出口', () => {
  const transports = new Set(['shared/js/phone/phone_api.js', 'shared/js/phone/phone_stream.js']);
  const callers = files
    .filter(file => !transports.has(file.path) && MODEL_CALL.test(file.source))
    .map(file => file.path).sort();
  assert.deepEqual(callers, [...EXPECTED_CALLERS].sort(),
    '模型调用者清单发生变化：新增调用者必须登记并接受闸门/上下文审计');
});

test('只有 PhoneAPI 与 PhoneStream 实现 /chat/completions 请求', () => {
  const transports = ['shared/js/phone/phone_api.js', 'shared/js/phone/phone_stream.js'];
  for (const file of files) {
    if (transports.includes(file.path)) continue;
    const requestsCompletions = /\/chat\/completions/.test(file.source) &&
      /\bfetch\s*\(/.test(file.source);
    assert.equal(requestsCompletions, false,
      file.path + ' 不得绕过 PhoneAPI/PhoneStream 直接请求 /chat/completions');
  }
  for (const transport of transports) {
    const file = files.find(item => item.path === transport);
    assert.ok(file, transport + ' 必须存在');
    assert.match(file.source, /\/chat\/completions/, transport + ' 应包含唯一传输实现');
  }
});

test('两个传输实现都必须调用共享身份闸门 assertDispatchAllowed', () => {
  const api = files.find(item => item.path === 'shared/js/phone/phone_api.js').source;
  const stream = files.find(item => item.path === 'shared/js/phone/phone_stream.js').source;
  assert.match(api, /NS\.assertDispatchAllowed\s*=\s*function/, '闸门必须在 PhoneAPI 中定义');
  assert.match(api, /NS\.assertDispatchAllowed\(\)/, 'complete/completeJSON 必须在 fetch 前调用闸门');
  assert.match(stream, /assertDispatchAllowed/, 'PhoneStream 必须继承同一闸门');
});

/* ---------- 行为级：共享闸门在 fetch 之前拒绝 ---------- */

function transportPage({metaAccount = '', scope = undefined, respond} = {}) {
  const calls = [];
  const window = {
    PhoneStorage: {
      getApiConfig: () => ({model: 'fixture', apiKey: 'fixture', baseUrl: 'https://example.invalid/v1'}),
      pushApiLog() {}
    }
  };
  if (metaAccount) {
    window.document = {
      querySelector(selector) {
        if (selector !== 'meta[name="mao-account-id"]') return null;
        return {getAttribute: name => (name === 'content' ? metaAccount : null)};
      }
    };
  }
  if (scope !== undefined) window.__MAO_ACCOUNT_SCOPE__ = scope;
  const context = {
    window, AbortController, TextDecoder, setTimeout, clearTimeout,
    requestAnimationFrame: fn => fn(),
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (respond) return respond(body);
      return body.stream
        ? new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n')
        : Response.json({choices: [{message: {content: '{}'}}]});
    }
  };
  for (const name of ['phone_api', 'phone_stream']) {
    runInNewContext(readFileSync(join(root, 'shared/js/phone', name + '.js'), 'utf8'), context);
  }
  return {window, calls};
}

const MESSAGES = [{role: 'user', content: '合成消息'}];

test('页面未声明账号（本地/离线页）：闸门放行，行为不变', async () => {
  const {window, calls} = transportPage();
  assert.equal(await window.PhoneAPI.complete({messages: MESSAGES}), '{}');
  assert.equal(calls.length, 1);
});

test('页面声明账号但作用域缺失：complete/completeJSON 在 fetch 前拒绝', async () => {
  const {window, calls} = transportPage({metaAccount: 'MAO-SYNTHPAGE001'});
  await assert.rejects(window.PhoneAPI.complete({messages: MESSAGES}),
    error => error.code === 'ACCOUNT_SCOPE_UNAVAILABLE');
  await assert.rejects(window.PhoneAPI.completeJSON({messages: MESSAGES}),
    error => error.code === 'ACCOUNT_SCOPE_UNAVAILABLE');
  assert.equal(calls.length, 0, '身份无法证明时不得消耗模型请求');
});

test('作用域账号与页面声明不一致：拒绝且不发包', async () => {
  const {window, calls} = transportPage({
    metaAccount: 'MAO-SYNTHPAGE001',
    scope: Object.freeze({accountId: 'MAO-SYNTHPAGE002', role: 'user', ready: true})
  });
  await assert.rejects(window.PhoneAPI.complete({messages: MESSAGES}),
    error => error.code === 'ACCOUNT_SCOPE_MISMATCH');
  assert.equal(calls.length, 0);
});

test('作用域就绪且账号一致：正常发包', async () => {
  const {window, calls} = transportPage({
    metaAccount: 'MAO-SYNTHPAGE001',
    scope: Object.freeze({accountId: 'MAO-SYNTHPAGE001', role: 'user', ready: true})
  });
  assert.equal(await window.PhoneAPI.complete({messages: MESSAGES}), '{}');
  assert.equal(calls.length, 1);
});

test('流式入口同样受闸门保护：身份缺失/不一致一律零发包', async () => {
  const options = {model: 'fixture', apiKey: 'fixture',
    baseUrl: 'https://example.invalid/v1', messages: MESSAGES, fallbackModels: []};
  const missing = transportPage({metaAccount: 'MAO-SYNTHPAGE001'});
  const missingResult = await missing.window.PhoneStream.chat(options);
  assert.equal(missingResult.ok, false);
  assert.equal(missing.calls.length, 0);

  const mismatch = transportPage({
    metaAccount: 'MAO-SYNTHPAGE001',
    scope: Object.freeze({accountId: 'MAO-SYNTHPAGE002', role: 'user', ready: true})
  });
  const mismatchResult = await mismatch.window.PhoneStream.chat(options);
  assert.equal(mismatchResult.ok, false);
  assert.equal(mismatch.calls.length, 0);

  const matched = transportPage({
    metaAccount: 'MAO-SYNTHPAGE001',
    scope: Object.freeze({accountId: 'MAO-SYNTHPAGE001', role: 'user', ready: true})
  });
  const matchedResult = await matched.window.PhoneStream.chat(options);
  assert.equal(matchedResult.ok, true);
  assert.equal(matched.calls.length, 1);
});
