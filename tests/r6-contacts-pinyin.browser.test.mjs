import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

// 第六轮 P0-11：通讯录按拼音/英文字母首字母动态分类，只显示实际存在的分区。
const origin = 'http://127.0.0.1:4193';
const vite = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4193', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
    for (let i = 0; i < 120; i++) {
        if (vite.exitCode !== null) throw Error('Vite exited');
        try { if ((await fetch(origin + '/index.html')).ok) break; } catch {}
        if (i === 119) throw Error('Vite timeout');
        await delay(250);
    }
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const account = 'MAO-FOUNDER000001';
    await context.addInitScript(() => {
        if (localStorage.getItem('__r6_contacts_seed')) return;
        localStorage.setItem('__r6_contacts_seed', '1');
        localStorage.setItem('myProfile', JSON.stringify({ nickname: 'Mao' }));
        localStorage.setItem('ai_custom_characters', JSON.stringify([
            { id: 'r1', name: '苏北川', persona: 'A', createdAt: 1 },
            { id: 'r2', name: '夏景辞', persona: 'B', createdAt: 2 },
            { id: 'r3', name: 'Aki', persona: 'C', createdAt: 3 },
            { id: 'r4', name: '123 档案', persona: 'D', createdAt: 4 },
            { id: 'r5', name: 'zoe', persona: 'E', createdAt: 5 }
        ]));
        localStorage.setItem('phone_groups', JSON.stringify([{ id: 'g1', groupName: '测试群聊', members: [] }]));
    });
    await context.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await context.route(origin + '/api/accounts/me', (route) => route.fulfill({ json: { ok: true, account: { id: account, role: 'super_admin', status: 'active' } } }));
    await context.route(origin + '/chat/**/*.html*', async (route) => {
        const response = await route.fetch();
        const tags = '<meta name="mao-account-id" content="' + account + '"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>';
        const body = (await response.text()).replace(/<head[^>]*>/i, (head) => head + tags);
        return route.fulfill({ response, body });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin + '/chat/v21/r21.html?page=contacts');
    await page.locator('#p-contacts.active').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#p-contacts .contacts > .contact').length >= 5);

    async function snapshot() {
        return page.evaluate(() => {
            const root = document.querySelector('#p-contacts .contacts');
            const out = [];
            let current = '';
            Array.from(root.children).forEach((node) => {
                if (node.classList.contains('letter')) {
                    current = node.textContent.trim();
                    out.push({ letter: current, names: [] });
                } else if (node.classList.contains('contact')) {
                    if (!out.length) out.push({ letter: '', names: [] });
                    out[out.length - 1].names.push(node.querySelector('.name')?.textContent.trim() || '');
                }
            });
            return out;
        });
    }
    const first = await snapshot();
    assert.deepEqual(first.map((g) => g.letter), ['A', 'C', 'S', 'X', 'Z', '#'], '只显示实际存在的首字母分区并按 A-Z 排序，未知归 #');
    const byLetter = Object.fromEntries(first.map((g) => [g.letter, g.names]));
    assert.deepEqual(byLetter.A, ['Aki']);
    assert.deepEqual(byLetter.C, ['测试群聊']);
    assert.deepEqual(byLetter.S, ['苏北川']);
    assert.deepEqual(byLetter.X, ['夏景辞']);
    assert.deepEqual(byLetter.Z, ['zoe']);
    assert.deepEqual(byLetter['#'], ['123 档案']);
    assert.equal(first.some((g) => g.letter === 'B' || g.letter === 'T'), false, '没有联系人的字母分区不显示');

    // 新增联系人、改联系人名称、改群名称、删除联系人后，索引应随正式数据更新。
    await page.evaluate(() => {
        const roles = JSON.parse(localStorage.getItem('ai_custom_characters'));
        roles.push({ id: 'r6', name: '白露', persona: 'F', createdAt: 6 });
        roles.find((r) => r.id === 'r2').name = '安然';
        localStorage.setItem('ai_custom_characters', JSON.stringify(roles.filter((r) => r.id !== 'r3')));
        const groups = JSON.parse(localStorage.getItem('phone_groups'));
        groups[0].groupName = '夜色电台';
        localStorage.setItem('phone_groups', JSON.stringify(groups));
    });
    await page.locator('#p-contacts .rootnav button[onclick="go(\'me\',true)"]').click();
    await page.locator('#p-me.active').waitFor();
    await page.locator('#p-me .rootnav button[onclick="go(\'contacts\',true)"]').click();
    await page.locator('#p-contacts.active').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#p-contacts .contacts > .contact').length === 6 &&
        Array.from(document.querySelectorAll('#p-contacts .contacts > .contact .name')).some((n) => n.textContent.trim() === '白露'));
    const updated = await snapshot();
    assert.deepEqual(updated.map((g) => g.letter), ['A', 'B', 'S', 'Y', 'Z', '#']);
    const updatedMap = Object.fromEntries(updated.map((g) => [g.letter, g.names]));
    assert.deepEqual(updatedMap.A, ['安然']);
    assert.deepEqual(updatedMap.B, ['白露']);
    assert.deepEqual(updatedMap.S, ['苏北川']);
    assert.deepEqual(updatedMap.Y, ['夜色电台']);
    assert.deepEqual(updatedMap.Z, ['zoe']);
    assert.equal(JSON.stringify(updated).includes('Aki'), false);
    // 刷新后排序保持一致。
    await page.reload();
    await page.locator('#p-contacts.active').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#p-contacts .contacts > .contact').length === 6 &&
        Array.from(document.querySelectorAll('#p-contacts .contacts > .contact .name')).some((n) => n.textContent.trim() === '白露'));
    const reloaded = await snapshot();
    assert.deepEqual(reloaded, updated, '刷新后通讯录首字母分区一致');
    // 不允许新增侧边字母导航栏，不改变联系人条目结构。
    assert.equal(await page.locator('#p-contacts [class*="alphabet"], #p-contacts [class*="index-bar"]').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS R6 contacts pinyin initials + dynamic updates');
    await context.close();
} catch (error) {
    console.error('FAIL R6 contacts:', error && error.message ? error.message.split('\n')[0] : error);
    throw error;
} finally {
    if (browser) await browser.close();
    vite.kill('SIGTERM');
}