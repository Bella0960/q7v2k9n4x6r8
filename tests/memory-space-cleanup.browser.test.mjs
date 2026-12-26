import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { revealSettingsControl } from './reveal-settings-control.mjs';
import { preview } from 'vite';
import test from 'node:test';

test('memory-space browser storage isolation and UI at phone widths', async () => {
const previewServer = process.env.MEMORY_TEST_ORIGIN ? null : await preview({
    preview: { host: '127.0.0.1', port: 0 }
});
const base = process.env.MEMORY_TEST_ORIGIN || 'http://127.0.0.1:' + previewServer.httpServer.address().port;
let browser, checkpoint=375;
try {
    browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ['--no-sandbox']
    });
    for (const width of [375, 390, 430, 1100]) {
        const page = await browser.newPage({ viewport: { width, height: 820 }, isMobile: width < 500, hasTouch: width < 500 });
        page.setDefaultTimeout(25000);
        page.on('dialog', dialog => dialog.accept());
        await page.addInitScript(() => {
            if (localStorage.getItem('memory-browser-seeded')) return;
            localStorage.setItem('memory-browser-seeded', '1');
            localStorage.setItem('ai_custom_characters', JSON.stringify([
                { id: 'solo', name: '旧版角色' },
                { id: 'single', name: '单人角色', type: 'single' },
                { id: 'group', name: '群聊副本' },
                { id: 'g-tagged', name: '群聊类型', type: 'group' }
            ]));
            localStorage.setItem('phone_groups', JSON.stringify([{ id: 'group', name: '测试群', members: [{ id: 'solo', name: '测试角色' }] }]));
            const history = [{ id: 'one', role: 'sent', text: '待删除原文' }, { id: 'two', role: 'received', text: '保留原文' }];
            localStorage.setItem('chat_history_solo', JSON.stringify(history));
            localStorage.setItem('chat_memories_solo', JSON.stringify([
                { id: 'confirmed', content: '保留记忆', status: 'confirmed' },
                { id: 'fixed', content: '待删除记忆', status: 'fixed' }
            ]));
            localStorage.setItem('phone_data_v2', JSON.stringify({ group: { chat: { history }, memories: { items: [{ content: '群记忆' }] } } }));
        });
        checkpoint = width + 0;
        await page.goto(base + '/worldbook/memory/memory-legacy.html');
        await page.evaluate(() => document.fonts && document.fonts.ready);
        await page.locator('#charPicker .char-item').first().waitFor({ state: 'visible' });
        checkpoint = width + 1;
        assert.deepEqual(await page.locator('#charPicker .char-item').evaluateAll(items =>
            items.map(item => item.dataset.id)), ['solo', 'single']);
        checkpoint = width + 2;
        // The page enters at scale(.97); measure its resting geometry after the real transition.
        await page.waitForFunction(() => !document.documentElement.classList.contains('nf-enter'));
        const layout = await page.locator('#mem-list').evaluate(list => {
            const [first, second] = list.querySelectorAll('.memory-archive-entry');
            const search = document.querySelector('.memory-search-wrap');
            const [bookmark, remove] = first.querySelectorAll('button');
            const center = element => {
                const rect = element.getBoundingClientRect();
                return rect.top + rect.height / 2;
            };
            return {
                searchHeight: Math.round(search.getBoundingClientRect().height),
                searchFont: getComputedStyle(search.querySelector('input')).fontSize,
                alignment: Math.abs(center(bookmark) - center(remove)),
                actionFonts: [getComputedStyle(bookmark).fontSize, getComputedStyle(remove).fontSize],
                gap: Math.round(second.getBoundingClientRect().top - first.getBoundingClientRect().bottom),
                leftBorders: [first, document.querySelector('.memory-latest-card')].map(card => getComputedStyle(card).borderLeftWidth),
                bodyFont: getComputedStyle(first.querySelector('.memory-archive-text')).fontSize,
                timeColor: getComputedStyle(first.querySelector('.memory-archive-time')).color
            };
        });
        assert.deepEqual(layout, {
            searchHeight: 36, searchFont: '12px', alignment: 0, actionFonts: ['12px', '12px'],
            gap: 12, leftBorders: ['0px', '0px'], bodyFont: '14px', timeColor: 'rgb(153, 153, 153)'
        });
        checkpoint = width + 3;
        await page.locator('.memory-archive-entry').filter({ hasText: '待删除原文' }).getByRole('button', { name: '删除', exact: true }).click();
        await page.reload();
        assert.equal(await page.locator('.memory-archive-entry').count(), 1);
        checkpoint = width + 4;
        await page.getByRole('button', { name: '记忆库', exact: true }).click();
        await page.locator('.lib-item').filter({ hasText: '待删除记忆' }).getByRole('button', { name: '删除', exact: true }).click();
        assert.equal(await page.locator('.lib-item').count(), 1);
        assert.match(await page.locator('.lib-item').innerText(), /保留记忆/);
        await page.getByRole('button', { name: '清空当前记忆' }).click();
        assert.equal(await page.locator('.lib-item').count(), 0);
        assert.equal(await page.evaluate(() => PhoneStorage.getChatHistory('solo').length), 2);
        assert.equal(await page.evaluate(() => PhoneStorage.getMemoryArchiveEntries('solo').length), 0);
        assert.equal(await page.evaluate(() => PhoneStorage.getMemories('group').length), 1);
        checkpoint = width + 5;
        await page.getByRole('button', { name: '群聊', exact: true }).click();
        await page.locator('.group-memory-item').getByRole('button', { name: '删除', exact: true }).click();
        assert.equal(await page.locator('.group-memory-item').count(), 0);
        await page.getByRole('button', { name: '清空当前群记忆' }).click();
        assert.equal(await page.evaluate(() => PhoneStorage.getChatHistory('group').length), 2);
        assert.equal(await page.evaluate(() => PhoneStorage.getMemoryArchiveEntries('group').length), 0);
        await page.evaluate(() => PhoneStorage.saveMemories('group', [{ id: 'again', content: '群记忆' }]));
        await page.evaluate(() => PhoneStorage.saveMemories('solo', [{ id: 'again', content: '单聊记忆' }]));
        for (const [id, button] of [['solo', '#actionClear'], ['group', '#actionGpClearRecord']]) {
            checkpoint = width + (id === 'group' ? 7 : 6);
        const groupOptions = id === 'group' ? '&groupOptions=1' : '';
            await page.goto(base + '/chat/chat/chat-settings.html?roleId=' + id + groupOptions);
            await revealSettingsControl(page, button);
            await page.locator(button).click();
            assert.deepEqual(await page.evaluate(id => [PhoneStorage.getChatHistory(id).length, PhoneStorage.getMemories(id).length], id), [0, 0]);
        }
        console.log('Memory Space passed at ' + width + 'px');
        await page.close();
    }
} catch(error) {
    console.log('SEALED_MEMORY_CHECKPOINT:' + checkpoint);
    throw error;
} finally {
    await browser?.close();
    if (previewServer) await new Promise(resolve => previewServer.httpServer.close(resolve));
}
});
