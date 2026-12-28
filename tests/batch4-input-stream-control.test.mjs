import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

// Behavior tests execute the real code (vm + boundary stubs only).
// Tests named "(static wiring)" only assert source wiring that needs a DOM
// to execute; they are smoke checks, not behavior coverage.

function loadStream(fetchImpl) {
  const window = { addEventListener() {}, removeEventListener() {} };
  runInNewContext(read('shared/js/phone/phone_stream.js'), {
    window, fetch: fetchImpl, AbortController, TextDecoder, setTimeout, clearTimeout,
    requestAnimationFrame: cb => setTimeout(cb, 0), console
  });
  return window.PhoneStream;
}
const enc = new TextEncoder();
function sseResponse(chunks, onCancel) {
  let i = 0;
  return { ok: true, status: 200, body: { getReader: () => ({
    read: () => i < chunks.length
      ? Promise.resolve({ done: false, value: enc.encode(chunks[i++]) })
      : new Promise(() => {}), // hang: only abort/[DONE] may end it
    cancel: () => { onCancel && onCancel(); return Promise.resolve(); },
    releaseLock() {}
  }) } };
}
const delta = t => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n`;
const abortError = () => Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
// Mimics real fetch: hangs until the caller's signal aborts, then rejects
// with AbortError; a pre-aborted signal rejects without dispatching.
function abortableFetch(seen) {
  return (url, opts) => {
    seen.push({ url, opts });
    if (opts.signal && opts.signal.aborted) return Promise.reject(abortError());
    return new Promise((_, reject) => {
      if (opts.signal) opts.signal.addEventListener('abort', () => reject(abortError()), { once: true });
    });
  };
}

// Extract a top-level-ish function declaration from an inline page script by
// brace matching, so the page's real logic runs in the test.
function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`${name} body not closed`);
}
function loadImeGuard(pagePath) {
  const factory = runInNewContext(`${extractFunction(read(pagePath), 'createImeGuard')}\ncreateImeGuard;`, {});
  let now = 1000;
  return { guard: factory(() => now), setNow: t => { now = t; } };
}

for (const page of ['chat/chat/chat-detail.html', 'chat/date/date.html']) {
  test(`B4-IME guard timing behavior (${page}): compositionend-before-keydown suppressed, explicit tap sends`, () => {
    const { guard, setNow } = loadImeGuard(page);
    const enter = { key: 'Enter', isComposing: false, keyCode: 13 };
    // Idle: Enter and implicit submit go through.
    assert.equal(guard.suppressEnter(enter), false);
    assert.equal(guard.suppressSubmit({}), false);
    // Composing: candidate-confirm Enter (any flavour) and implicit submit
    // are suppressed; an explicit tap on send is not. justEnded stays false
    // so the handler never preventDefaults candidate confirmation.
    guard.compositionStart();
    assert.equal(guard.suppressEnter({ ...enter, isComposing: true }), true);
    assert.equal(guard.suppressEnter(enter), true);
    assert.equal(guard.suppressEnter({ ...enter, keyCode: 229 }), true);
    assert.equal(guard.suppressSubmit({}), true);
    assert.equal(guard.suppressSubmit({ submitter: {} }), false);
    assert.equal(guard.justEnded(), false);
    // Safari order: compositionend fires BEFORE the confirming keydown, so
    // isComposing is already false. The 50ms window must still suppress it.
    setNow(1000); guard.compositionEnd();
    setNow(1010);
    assert.equal(guard.justEnded(), true);
    assert.equal(guard.suppressEnter(enter), true);
    assert.equal(guard.suppressSubmit({}), true);
    assert.equal(guard.suppressSubmit({ submitter: {} }), false, 'explicit tap still sends inside the window');
    setNow(1049);
    assert.equal(guard.suppressEnter(enter), true);
    setNow(1050);
    assert.equal(guard.suppressEnter(enter), false, 'window is <50ms, then Enter sends normally');
    assert.equal(guard.suppressSubmit({}), false);
  });

  test(`B4-IME guard blur reset behavior (${page}): stuck composition cannot wedge Enter`, () => {
    const { guard, setNow } = loadImeGuard(page);
    const enter = { key: 'Enter', isComposing: false, keyCode: 13 };
    // compositionstart with no compositionend (programmatic blur).
    guard.compositionStart();
    guard.blur();
    assert.equal(guard.suppressEnter(enter), false);
    assert.equal(guard.suppressSubmit({}), false);
    // Blur also clears the post-composition window.
    setNow(2000); guard.compositionStart(); guard.compositionEnd();
    setNow(2010); guard.blur();
    assert.equal(guard.justEnded(), false);
    assert.equal(guard.suppressEnter(enter), false);
    // A later composition cycle still guards normally.
    setNow(3000); guard.compositionStart(); guard.compositionEnd();
    setNow(3010);
    assert.equal(guard.suppressEnter(enter), true);
  });
}

test('B4-IME wiring (static wiring): both pages bind composition/blur/submit to the guard', () => {
  for (const page of ['chat/chat/chat-detail.html', 'chat/date/date.html']) {
    const src = read(page);
    assert.match(src, /addEventListener\('compositionstart'[\s\S]{0,80}?\.compositionStart\(\)/);
    assert.match(src, /addEventListener\('compositionend'[\s\S]{0,80}?\.compositionEnd\(\)/);
    assert.match(src, /addEventListener\('blur'[\s\S]{0,80}?\.blur\(\)/);
    assert.match(src, /addEventListener\('submit'[\s\S]{0,400}\.suppressSubmit\(e\)/);
    // Post-composition Enter is preventDefaulted (no stray newline) before
    // the suppress check; active composition is never preventDefaulted
    // because justEnded() is false while composing (behavior-tested above).
    assert.match(src, /justEnded\(\)\) e\.preventDefault\(\);[\s\S]{0,200}suppressEnter\(e\)/);
  }
});

test('B4-STOP ChatService.sendTurnStream forwards caller signal to PhoneStream', async () => {
  const calls = [];
  const sandbox = { window: {}, console };
  sandbox.window.PhoneContext = { checkFinalMessages: () => ({ ok: true }) };
  sandbox.window.PhoneStream = { chat(o) { calls.push(o); return { ok: true, fullText: 'x' }; } };
  runInNewContext(read('shared/js/phone/chat-service.js'), sandbox);
  const controller = new AbortController();
  await sandbox.window.MAOMAOChatService.sendTurnStream({
    apiMessages: [{ role: 'user', content: 'u' }], requestFields: { model: 'm' },
    apiConfig: { baseUrl: 'b', apiKey: 'k', model: 'm' }, signal: controller.signal
  });
  assert.equal(calls[0].signal, controller.signal);
});

test('B4-STOP non-streaming complete: user stop is caller abort, not timeout/network', async () => {
  const seen = [];
  const PS = loadStream(abortableFetch(seen));
  const controller = new AbortController();
  const p = PS.complete({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm',
    messages: [{ role: 'user', content: 'u' }], signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  const r = await p;
  assert.equal(seen[0].opts.signal, controller.signal, 'caller signal reaches fetch');
  assert.equal(JSON.parse(seen[0].opts.body).stream, false);
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, 'abort');
  assert.equal(r.error.reason, 'caller', 'chat-detail maps reason caller to 已停止生成, not 请求超时');
});

test('B4-STOP non-streaming complete: pre-aborted signal is caller abort', async () => {
  const PS = loadStream(abortableFetch([]));
  const controller = new AbortController(); controller.abort();
  const r = await PS.complete({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm',
    messages: [], signal: controller.signal });
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, 'abort');
  assert.equal(r.error.reason, 'caller');
});

test('B4-STOP non-streaming complete: network/http failures are not tagged caller', async () => {
  const netPS = loadStream(() => Promise.reject(new TypeError('Failed to fetch')));
  const net = await netPS.complete({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [] });
  assert.equal(net.error.kind, 'network');
  assert.equal(net.error.reason, undefined);
  const httpPS = loadStream(() => Promise.resolve({
    ok: false, status: 500, text: () => Promise.resolve('boom') }));
  const http = await httpPS.complete({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [] });
  assert.equal(http.error.kind, 'http');
  assert.equal(http.error.status, 500);
  assert.equal(http.error.reason, undefined);
  const okPS = loadStream(() => Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve({ choices: [{ message: { content: '好' } }] }) }));
  const ok = await okPS.complete({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [] });
  assert.equal(ok.ok, true);
  assert.equal(ok.fullText, '好');
});

test('B4-STOP non-streaming sendTurn chain: stop surfaces reason caller to the page', async () => {
  const window = { addEventListener() {}, removeEventListener() {} };
  const sandbox = { window, fetch: abortableFetch([]), AbortController, TextDecoder,
    setTimeout, clearTimeout, requestAnimationFrame: cb => setTimeout(cb, 0), console };
  runInNewContext(read('shared/js/phone/phone_stream.js'), sandbox);
  window.PhoneContext = { checkFinalMessages: () => ({ ok: true }) };
  runInNewContext(read('shared/js/phone/chat-service.js'), sandbox);
  const controller = new AbortController();
  const p = window.MAOMAOChatService.sendTurn({
    apiMessages: [{ role: 'user', content: 'u' }], requestFields: { model: 'm' },
    apiConfig: { baseUrl: 'https://x/v1', apiKey: 'k', model: 'm' }, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(r.streamResult.ok, false);
  assert.equal(r.streamResult.error.kind, 'abort');
  assert.equal(r.streamResult.error.reason, 'caller');
});

test('B4-STOP chat-detail stop wiring (static wiring): stop control, caller copy, no dead late check', () => {
  const src = read('chat/chat/chat-detail.html');
  assert.match(src, /activeGeneration/);
  assert.match(src, /signal: generation\.controller\.signal/);
  assert.match(src, /停止生成/);
  assert.match(src, /reason === 'caller'[\s\S]{0,120}已停止生成/);
  // The old late-conversation recheck compared a page-level const against
  // itself and could never fire; it must stay gone (streamAuthorized is
  // the real account/role recheck).
  assert.doesNotMatch(src, /generation\.conversationId/);
  assert.doesNotMatch(src, /会话已切换，迟到的回复未保存/);
  // A send turned away while generating must not clear a previous stop's
  // group-auto block: the first reset sits after the busy/empty returns.
  const busyAt = src.indexOf("preflightReason === 'busy'");
  const resetAt = src.indexOf('window.__groupAutoStopRequested = false;');
  assert.ok(busyAt >= 0 && resetAt > busyAt,
    'group stop reset must come after the busy rejection');
});

test('B4-STOP PhoneStream external abort: partial kept, ok=false, reader cancelled', async () => {
  let cancelled = false;
  const PS = loadStream(() => Promise.resolve(sseResponse([delta('半截')], () => { cancelled = true; })));
  const controller = new AbortController();
  const p = PS.chat({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [],
    signal: controller.signal, connectMs: 1000, watchdogMs: 5000, totalMs: 5000 });
  setTimeout(() => controller.abort(), 30);
  const r = await p;
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, 'abort');
  assert.equal(r.error.reason, 'caller');
  assert.equal(r.fullText, '半截');
  assert.equal(cancelled, true);
});

test('B4-STOP PhoneStream [DONE] cancels reader without waiting for socket close', async () => {
  let cancelled = false;
  const PS = loadStream(() => Promise.resolve(sseResponse([delta('完整'), 'data: [DONE]\n'], () => { cancelled = true; })));
  const r = await PS.chat({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [],
    connectMs: 1000, watchdogMs: 5000, totalMs: 5000 });
  assert.equal(r.ok, true);
  assert.equal(r.fullText, '完整');
  assert.equal(cancelled, true);
});

test('B4-LATE pre-aborted signal never dispatches fetch', async () => {
  let fetched = false;
  const PS = loadStream(() => { fetched = true; return Promise.resolve(sseResponse([])); });
  const controller = new AbortController(); controller.abort();
  const r = await PS.chat({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', messages: [], signal: controller.signal });
  assert.equal(r.ok, false);
  assert.equal(r.error.reason, 'caller');
  assert.equal(fetched, false);
});
