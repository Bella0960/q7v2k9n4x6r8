import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import config from '../vite.config.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const monitorSource = read('shared/js/phone/phone_api_monitor.js');
const streamSource = read('shared/js/phone/phone_stream.js');
const enabledKey = 'phone_api_monitor_enabled_v1';
const ledgerKey = 'phone_api_monitor_ledger_v1';
const chatRequest = {
    baseUrl: 'https://example.test', apiKey: 'fixture', model: 'test-model',
    messages: [{ role: 'user', content: 'hello' }]
};

function runtime(fetch) {
    const entries = new Map();
    const window = {
        location: { href: 'https://example.test/' },
        PhoneStorage: { getApiConfig: () => ({ apiKey: 'fixture', baseUrl: 'https://example.test' }), pushApiLog() {} },
        localStorage: {
            getItem: key => entries.get(key) ?? null,
            setItem: (key, value) => entries.set(key, value)
        }
    };
    const context = { window, URL, AbortController, TextDecoder, fetch, setTimeout, clearTimeout, requestAnimationFrame: queueMicrotask };
    runInNewContext(monitorSource, context);
    runInNewContext(streamSource, context);
    runInNewContext(read('shared/js/phone/phone_api.js'), context);
    return { window, entries };
}

test('monitor counts before activation and records every fallback attempt without logging contents', async () => {
    let attempts = 0;
    const success = () => new Response('data: {"choices":[{"delta":{"content":"secret reply"}}]}\n\ndata: {"usage":{"prompt_tokens":12,"completion_tokens":7}}\n\ndata: [DONE]\n');
    const { window, entries } = runtime(async () => ++attempts === 2
        ? new Response('No capacity available', { status: 503 })
        : success());
    const request = {
        baseUrl: 'https://user:password@example.test/private-token/v1',
        apiKey: 'api-secret',
        model: 'primary',
        fallbackModels: ['backup'],
        messages: [{ role: 'system', content: 'secret persona' }]
    };
    assert.equal((await window.PhoneStream.chat(request)).ok, true);
    assert.equal(JSON.parse(entries.get(ledgerKey)).requests, 1);
    entries.set(enabledKey, '1');
    assert.equal((await window.PhoneStream.chat(request)).ok, true);
    const raw = entries.get(ledgerKey);
    const data = JSON.parse(raw);
    assert.deepEqual([data.requests, data.input, data.output, data.estimated], [3, 24, 14, false]);
    assert.deepEqual(data.logs.map(log => log.code), ['OK', '503', 'OK']);
    assert.equal(data.logs[1].url, 'https://example.test/…/v1/chat/completions');
    assert.doesNotMatch(raw, /password|private-token|api-secret|secret persona|secret reply/);
});

test('shared non-stream completion collects usage before the ball is enabled', async () => {
    const { window, entries } = runtime(async () => Response.json({
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 8, completion_tokens: 2 }
    }));
    const result = await window.PhoneAPI.complete(chatRequest);
    assert.equal(result, 'hello');
    const data = JSON.parse(entries.get(ledgerKey));
    assert.deepEqual([data.requests, data.input, data.output], [1, 8, 2]);
});

test('latest 50 entries, sanitized connection and timeout errors, and cumulative totals', () => {
    const { window, entries } = runtime();
    entries.set(enabledKey, '1');
    const { begin, complete } = window.PhoneApiMonitor;
    for (let index = 0; index < 55; index++) {
        complete(begin('https://example.test/v1/chat/completions?token=hidden'), [{ content: '你好' }], '好', null);
    }
    complete(begin('https://example.test/'), [], '', { kind: 'network', detail: 'Failed to fetch private detail' });
    complete(begin('https://example.test/'), [], '', { kind: 'abort', reason: 'watchdog' });
    const raw = entries.get(ledgerKey);
    const data = JSON.parse(raw);
    assert.equal(data.logs.length, 50);
    assert.deepEqual(data.logs.slice(-2).map(log => log.code), ['连接失败', '响应超时']);
    assert.deepEqual([data.requests, data.input, data.output, data.estimated], [57, 275, 55, true]);
    assert.doesNotMatch(raw, /hidden|private detail/);
});

test('storage failure does not change a successful chat result', async () => {
    const { window, entries } = runtime(async () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n'));
    entries.set(enabledKey, '1');
    window.localStorage.setItem = () => { throw new Error('storage full'); };
    const result = await window.PhoneStream.chat(chatRequest);
    assert.equal(result.ok, true);
    assert.equal(result.fullText, 'ok');
});

test('the global build hook injects both assets at root and nested routes', () => {
    const hook = config.plugins.find(plugin => plugin.name === 'phone-api-monitor-shell').transformIndexHtml.handler;
    for (const [route, prefix] of [['index.html', './'], ['chat/v21/r21.html', '../../'], ['settings/settings.html', '../']]) {
        const filename = fileURLToPath(new URL('../' + route, import.meta.url));
        const [css, script] = hook('', { filename });
        assert.equal(css.attrs.href, prefix + 'shared/css/phone-api-monitor.css');
        assert.match(script.attrs.src, /phone_api_monitor\.js/);
        assert.ok(script.attrs.src.startsWith(prefix + 'shared/'));
        const windows = hook('', { filename: filename.replaceAll('/', '\\') });
        assert.equal(windows[0].attrs.href, css.attrs.href);
        assert.equal(windows[1].attrs.src, script.attrs.src);
    }
    // Legacy chat routes are redirect-only and must not load a second runtime.
    for (const route of ['chat/chat/chat.html', 'chat/chat/chat-detail.html']) {
        const filename = fileURLToPath(new URL('../' + route, import.meta.url));
        assert.equal(hook('', { filename }), undefined, route);
    }
});

test('request is persisted as pending before response and updates after it settles', async () => {
    let respond;
    const { window, entries } = runtime(() => new Promise(resolve => { respond = resolve; }));
    const send = window.PhoneStream.chat(chatRequest);
    assert.deepEqual(JSON.parse(entries.get(ledgerKey)).logs.map(log => log.code), ['请求中']);
    respond(new Response('unavailable', { status: 503 }));
    await send;
    assert.deepEqual(JSON.parse(entries.get(ledgerKey)).logs.map(log => log.code), ['503']);
});

test('mobile monitor supports switch, drag, copy, clear, and close', async () => {
    const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    try {
        const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
        await page.route('https://monitor.test/', route => route.fulfill({
            contentType: 'text/html',
            body: '<meta name="viewport" content="width=device-width, initial-scale=1"><label>显示系统监控悬浮球<input id="phone-api-monitor-toggle" role="switch" type="checkbox"></label>'
        }));
        await page.addInitScript(() => {
            window.monitorFormatterCalls = 0;
            Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
                construct(target, args, newTarget) {
                    if (args[0] === 'zh-CN' && args[1]?.second === '2-digit') window.monitorFormatterCalls++;
                    return Reflect.construct(target, args, newTarget);
                },
            });
        });
        await page.goto('https://monitor.test/');
        await page.addStyleTag({ content: read('shared/css/phone-api-monitor.css') });
        await page.addScriptTag({ content: monitorSource });
        const ball = page.getByRole('button', { name: '打开 Token 与 API 监控' });
        assert.equal(await ball.isVisible(), false);
        await page.getByRole('switch').check();
        const rect = await ball.boundingBox();
        await page.mouse.move(rect.x + 15, rect.y + 15);
        await page.mouse.down();
        await page.mouse.move(rect.x - 90, rect.y + 55, { steps: 4 });
        await page.mouse.up();
        const dialog = page.getByRole('dialog');
        assert.equal(await dialog.isVisible(), false);
        assert.ok((await ball.boundingBox()).x < rect.x - 50);
        await page.evaluate(() => {
            Object.defineProperty(navigator, 'clipboard', { value: { writeText: value => { window.copied = value; } } });
            const monitor = window.PhoneApiMonitor;
            monitor.complete(monitor.begin('https://example.test/v1/chat/completions'), [], '', { kind: 'http', status: 503 });
        });
        assert.equal(await page.evaluate(() => window.monitorFormatterCalls), 0);
        await ball.tap();
        assert.equal(await dialog.isVisible(), true);
        assert.equal(await page.evaluate(() => window.monitorFormatterCalls), 1);
        assert.match(await dialog.locator('li.is-error').innerText(), /503 - https:\/\/example\.test/);
        await dialog.getByRole('button', { name: '复制全部报错日志' }).tap();
        assert.match(await page.evaluate(() => window.copied), /503 - https:\/\/example\.test/);
        await dialog.getByRole('button', { name: '清空日志' }).tap();
        assert.equal(await dialog.locator('[data-count="requests"]').innerText(), '0');
        await dialog.getByRole('button', { name: '关闭', exact: true }).tap();
        assert.equal(await dialog.isVisible(), false);
    } finally {
        await browser.close();
    }
});
