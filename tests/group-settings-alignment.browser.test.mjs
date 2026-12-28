import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// V19-R21 群聊设置对齐回归：四分组结构、fallback 禁用、免打扰持久化、单聊隔离。
// 视觉标准为签收原件 offline-cinematic…无关，此处标准是 V19-R21 groupSettings 屏
// （存档 D:\MAOMAO\handoff\r21-groupsettings-extract.txt）。

// Self-serve the repo when no external origin is provided; hard-coding a
// dev-server port made this fail with ERR_CONNECTION_REFUSED in clean runs.
let B = process.env.MAOMAO_TEST_ORIGIN || '';
let localServer = null;
if (!B) {
    const repoRoot = fileURLToPath(new URL('..', import.meta.url));
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
    localServer = createServer(async (req, res) => {
        try {
            const path = normalize(join(repoRoot, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
            if (!path.startsWith(repoRoot)) { res.writeHead(403); res.end(); return; }
            const body = await readFile(path);
            res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
            res.end(body);
        } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => localServer.listen(0, '127.0.0.1', resolve));
    B = 'http://127.0.0.1:' + localServer.address().port + '/';
    localServer.unref(); // do not keep the test process alive after tests finish
}

const SEED = () => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
        { id: 'solo', name: '旧版角色' },
        { id: 'group', name: '群聊副本' }
    ]));
    localStorage.setItem('phone_groups', JSON.stringify([
        { id: 'group', name: '测试群', userMembership: 'joined', members: [{ id: 'solo', name: '测试角色' }], settings: {} }
    ]));
};

function dumpFolders(page) {
    return page.evaluate(() => {
        const idx = document.getElementById('archiveSettingsIndex');
        const folders = idx.querySelectorAll(':scope > .archive-settings-folder-body > details.archive-settings-folder');
        const visible = [], hidden = [];
        folders.forEach(f => {
            const title = f.querySelector('.archive-settings-folder-title')?.textContent.trim().replace(/\s+/g, ' ') || '?';
            const rows = Array.from(f.querySelectorAll(':scope > .archive-settings-folder-body > .settings-card'))
                .filter(cd => cd.style.display !== 'none')
                .map(cd => (cd.querySelector('.action-row')?.dataset.archiveIndex || '?') + ':' + (cd.querySelector('.action-title')?.textContent.trim() || ''));
            (f.style.display === 'none' ? hidden : visible).push(title + ' [' + rows.join(' | ') + ']');
        });
        return { visible, hidden };
    });
}

test('group chat settings aligns the four R21 groups and hides the legacy fallback', { timeout: 90000 }, async () => {
    let browser;
    try {
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
    await c.addInitScript(SEED);
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message.slice(0, 70)));
    await p.goto(B + 'chat/chat/chat-settings.html?roleId=group&groupOptions=1', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(700);

    assert.equal(await p.evaluate(() => document.getElementById('archiveSettingsTitle')?.textContent), '群聊设置', '群聊视图标题');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.status-bar').length), 0, '签收页无假状态栏');

    const { visible, hidden } = await dumpFolders(p);
    assert.equal(visible.filter(t => t.includes('更多设置')).length, 0, '「05 更多设置」兜底分组不得展示');
    assert.equal(visible.length, 5, '可见分组=四分组+MANAGE');

    assert.match(visible[0], /01群资料GROUP \[01:群聊名称 \| 02:群公告 \| 03:我在本群的昵称 \| 04:群二维码 \| 05:群成员管理\]/, '01 群资料五项与 R21 逐项一致');
    assert.match(visible[1], /02通知NOTIFY \[01:置顶聊天 \| 02:消息免打扰 \| 03:消息提示音\]/, '02 通知三项与 R21 一致（含群语境文案）');
    assert.match(visible[2], /03归档ARCHIVE \[01:查找聊天记录 \| 02:共享文件 \| 03:聊天背景 \| 04:群相册 \| 05:导出聊天记录 \| 06:清理群记录\]/, '03 归档六项与 R21 逐项一致');
    assert.match(visible[3], /04群聊玩法GROUP PLAY \[01:群聊机制 \| 02:群主与权限 \| 03:成员资料与发言 \| 04:成员关系与熟悉度\]/, '04 群聊玩法四项与 R21 逐项一致');
    assert.match(visible[4], /MANAGE \] \[01:拉黑 TA \| 02:删除会话 \| 03:解散群聊\]/, 'MANAGE 三项');
    assert.equal(errs.length, 0, '零页面 JS 错误: ' + errs.join('|'));

    // 免打扰真实持久化
    await p.evaluate(() => { const t = document.getElementById('gpDndToggle'); t.checked = true; t.dispatchEvent(new Event('change')); });
    assert.equal(await p.evaluate(() => localStorage.getItem('chat_group_dnd_group')), '1', '免打扰状态真实落盘');
    await p.reload();
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => document.getElementById('gpDndToggle')?.checked), true, '刷新后免打扰回显');

    // 二维码不造假：如实提示
    await p.evaluate(() => document.getElementById('actionGroupQr').click());
    await p.waitForTimeout(250);
    assert.match(await p.evaluate(() => document.querySelector('[class*="toast"]')?.textContent || ''), /尚未接入/, '二维码如实提示待接入，不伪装');

    // 群玩法入口跳既有领域页
    await p.evaluate(() => document.getElementById('gpPlayOwner').click());
    await p.waitForTimeout(500);
    assert.match(p.url(), /group-play\.html\?id=group/, '群玩法入口跳 group-play 领域页');
    } finally { await browser?.close(); }
});

test('single chat view keeps legacy cards hidden and R21 copy untouched', { timeout: 90000 }, async () => {
    let browser;
    try {
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
    await c.addInitScript(SEED);
    const p = await c.newPage();
    await p.goto(B + 'chat/chat/chat-settings.html', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => {
        const gs = document.getElementById('groupInfoSection');
        const idx = document.getElementById('archiveSettingsIndex');
        const folders = idx.querySelectorAll(':scope > .archive-settings-folder-body > details.archive-settings-folder');
        const notify = folders[1];
        const rows = Array.from(notify.querySelectorAll('.settings-card')).filter(cd => cd.style.display !== 'none')
            .map(cd => (cd.querySelector('.action-row')?.dataset.archiveIndex || '?') + ':' + (cd.querySelector('.action-title')?.textContent.trim() || ''));
        const groupLeak = Array.from(idx.querySelectorAll('.settings-card')).filter(cd => cd.style.display !== 'none' && cd.closest('#groupInfoSection')).length;
        const gpClear = document.getElementById('gpClearRecordCard');
        return { title: document.getElementById('archiveSettingsTitle')?.textContent, rows, groupLeak, gpClearHidden: gpClear ? gpClear.style.display === 'none' : null, groupSectionHidden: gs ? gs.style.display === 'none' : null };
    });
    assert.equal(r.title, '对话设置', '单聊标题');
    assert.deepEqual(r.rows, ['04:置顶对话', '05:时间感知', '06:挂载表情包', '08:消息音效'], '单聊通知分组保持 R21 单聊结构（置顶对话等单聊文案原样，回复气泡模式为独立结构卡不计入编号行）');
    assert.equal(r.groupLeak, 0, '群聊专属卡零泄漏进单聊归档目录');
    assert.equal(r.gpClearHidden, true, '单聊视图群聊置底卡隐藏');
    assert.equal(r.groupSectionHidden, true, '单聊视图群资料区块隐藏');
    } finally { await browser?.close(); }
});
