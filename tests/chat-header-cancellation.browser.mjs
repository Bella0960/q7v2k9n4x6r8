import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4379', '--strictPort'], {
    stdio: 'pipe'
});
const root = 'http://127.0.0.1:4379';
const browser = await chromium.launch();
try {
    for (let attempt = 0; ; attempt++) {
        if (await fetch(root).then(response => response.ok, () => false)) break;
        assert.ok(attempt < 50 && server.exitCode === null, 'Fixture server did not start');
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await context.route('**/*', route => new URL(route.request().url()).origin === root ? route.continue() : route.abort());
    await context.addInitScript(root => {
        localStorage.setItem('ai_custom_characters', JSON.stringify([
            { id: 'role-a', name: 'fixture role', persona: 'fixture' },
            { id: 'role-b', name: 'second role', persona: 'fixture' }
        ]));
        localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'fixture', model: 'fixture', baseUrl: root + '/v1' }));
    }, root);
    const page = await context.newPage();
    const chatUrl = role => root + '/chat/chat/chat-detail.html?id=' + role;
    await page.goto(chatUrl('role-a'));
    const status = page.locator('#chat-status-sub');
    const input = page.locator('#chat-input');
    assert.equal(await status.evaluate(node => getComputedStyle(node, '::before').backgroundColor), 'rgb(66, 185, 107)');
    assert.equal(await page.getByText('你好，我是聊天！很高兴和你聊天。').count(), 0);
    for (const width of [375, 390, 430]) {
        await page.setViewportSize({ width, height: 812 });
        assert.ok(await input.evaluate(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }), 'Composer must remain reachable at ' + width);
        assert.ok(await page.screenshot());
    }
    await page.evaluate(() => {
        window.fixtureCalls = 0;
        window.PhoneStream.chat = options => new Promise(resolve => {
            window.fixtureCalls++;
            window.fixtureFinish = result => {
                window.fixtureFinish = null;
                resolve(result);
            };
            window.fixtureSignal = options.signal;
            window.fixtureCheckpoint = options.onCheckpoint;
        });
    });
    const enter = async text => {
        await input.fill(text);
        await input.press('Enter');
        await status.filter({ hasText: '✦ 正在输入：fixture role' }).waitFor();
        await page.waitForFunction(() => typeof window.fixtureFinish === 'function');
    };
    const settle = async result => {
        await page.evaluate(result => window.fixtureFinish(result), result);
        await page.waitForFunction(() => document.querySelector('#chat-status-sub').dataset.presence === 'online');
    };
    await enter('success fixture');
    await settle({ ok: true, fullText: '本地测试回复。' });
    await enter('failure fixture');
    await settle({ ok: false, error: { kind: 'network' }, fullText: '' });
    await enter('explicit cancellation fixture');
    await page.evaluate(() => window.fixtureCheckpoint('explicitly cancelled partial'));
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith('chat_stream_checkpoint_role-a:')));
    await settle({ ok: false, error: { kind: 'abort', reason: 'caller' }, fullText: 'explicitly cancelled partial' });
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('chat_stream_checkpoint_role-a:'))), false);
    await enter('cancel fixture');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.ok(await page.evaluate(() => window.fixtureSignal.aborted));
    await settle({ ok: false, error: { kind: 'abort', reason: 'caller' }, fullText: 'stale reply fixture' });
    await page.waitForFunction(() => !window.aiSending);
    assert.equal(await page.getByText('stale reply fixture').count(), 0);
    assert.equal(await page.evaluate(() => window.fixtureCalls), 4);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a')).some(row => row.text === 'stale reply fixture')), false);
    await page.goto(chatUrl('role-b'));
    assert.equal(await page.locator('#chat-title').textContent(), 'second role');
    assert.equal(await status.getAttribute('data-presence'), 'online');
    console.log('PASS full chat: green dot, placeholder, 375/390/430px composer, success/failure/cancel, role switch');
} finally {
    await browser.close();
    server.kill();
}
