import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

// 第六轮 P0-08 / P0-09 / P0-10：朋友圈图片正式仓储、评论点击回复/长按删除、角色真实生成链路。
// 服务商由本机 mock 路由模拟（SSE），真实服务商调用仍需用户在有凭据环境验证。
const origin = 'http://127.0.0.1:4193';
const MOCK_BASE = 'https://mock-moments.test/v1';
const ROLE_A = { id: 'roleA', name: '林晚', persona: '你是林晚，一个安静的花店店主，喜欢在雨天写朋友圈。', createdAt: 1 };
const ROLE_B = { id: 'roleB', name: '周叙', persona: '你是周叙，一名夜班电台主持人，说话克制而温柔。', createdAt: 2 };
const GENERATED = '今天花店的雨停了，我把门口那盆白桔梗搬回了窗边。ROLE_MOMENT_R6';
const vite = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4193', '--strictPort'], { stdio: 'ignore' });
let browser;

function sseFor(text) {
    return String(text).match(/[\s\S]{1,6}/g).map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
}

async function makeContext(accountId, seed) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await context.addInitScript((payload) => {
        if (localStorage.getItem('__r6_moments_seed')) return;
        localStorage.setItem('__r6_moments_seed', '1');
        localStorage.setItem('myProfile', JSON.stringify({ nickname: 'Mao', cover: '' }));
        localStorage.setItem('ai_custom_characters', JSON.stringify(payload.roles));
        localStorage.setItem('api_profiles_v1', JSON.stringify([payload.profile]));
        localStorage.setItem('api_active_profile', payload.profile.id);
        localStorage.setItem('api_settings', JSON.stringify(payload.profile));
        if (payload.moments) localStorage.setItem('moments', JSON.stringify(payload.moments));
        localStorage.setItem('chat_prefs', JSON.stringify({ stream: true }));
    }, seed);
    await context.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await context.route(origin + '/api/accounts/me', (route) => route.fulfill({ json: { ok: true, account: { id: accountId, role: 'super_admin', status: 'active' } } }));
    await context.route(origin + '/chat/**/*.html*', async (route) => {
        const response = await route.fetch();
        const tags = '<meta name="mao-account-id" content="' + accountId + '"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>';
        const body = (await response.text()).replace(/<head[^>]*>/i, (head) => head + tags);
        return route.fulfill({ response, body });
    });
    return context;
}

try {
    for (let i = 0; i < 120; i++) {
        if (vite.exitCode !== null) throw Error('Vite exited');
        try { if ((await fetch(origin + '/index.html')).ok) break; } catch {}
        if (i === 119) throw Error('Vite timeout');
        await delay(250);
    }
    browser = await chromium.launch({ headless: true, executablePath:process.env.CHROMIUM_PATH || undefined });
    const mock = { mode: 'success', requests: [], release: null };
    const mainContext = await makeContext('MAO-FOUNDER000001', {
        roles: [ROLE_A, ROLE_B],
        profile: { id: 'p1', name: '主方案', provider: 'custom', baseUrl: MOCK_BASE, apiKey: 'synthetic-key-r6', model: 'mock-moment', temperature: 0.7, maxTokens: 1024 },
        moments: []
    });
    await mainContext.route(MOCK_BASE + '/**', async (route) => {
        const req = route.request();
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
        let payload = {};
        try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
        mock.requests.push({ model: payload.model, stream: payload.stream, messages: payload.messages || [], authorization: req.headers()['authorization'] || '' });
        if (mock.mode === 'defer') await new Promise((resolveDeferred) => { mock.release = resolveDeferred; });
        if (mock.mode === '401') return route.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ error: { message: 'mock unauthorized' } }) });
        if (mock.mode === 'empty') return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: 'data: [DONE]\n\n' });
        return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: sseFor(GENERATED) });
    });
    const page = await mainContext.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(origin + '/chat/v21/r21.html?page=moments');
    await page.locator('#p-moments.active').waitFor();

    // ---------- P0-08：图片发布 -> IndexedDB 正式 assetId -> 立即/刷新/切换读取 ----------
    const imageData = await page.evaluate(() => {
        const make = (seed) => {
            const canvas = document.createElement('canvas');
            canvas.width = 24; canvas.height = 24;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = seed === 1 ? '#d0d0d0' : '#888888';
            ctx.fillRect(0, 0, 24, 24);
            return canvas.toDataURL('image/png').split(',')[1];
        };
        return [make(1), make(2)];
    });
    const imageFiles = imageData.map((base64, index) => ({ name: `moment-${index + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }));
    await page.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
    await page.locator('#p-composeMoment.active').waitFor();
    for (let i = 0; i < 2; i++) {
        const chooserPromise = page.waitForEvent('filechooser');
        await page.locator('#mediaGrid .media-tile').last().click();
        const chooser = await chooserPromise;
        await chooser.setFiles(imageFiles[i]);
        await page.waitForFunction((count) => document.querySelectorAll('#mediaGrid .media-tile.filled').length === count, i + 1);
    }
    await page.locator('#postText').fill('带两张正式图片的朋友圈');
    await page.locator('#p-composeMoment header button').last().click();
    await page.locator('#p-moments.active').waitFor();
    const imagePostText = '带两张正式图片的朋友圈';
    await page.waitForFunction((text) => {
        const list = JSON.parse(localStorage.getItem('moments') || '[]');
        return list.some((post) => post && post.content === text && Array.isArray(post.imageAssetIds) && post.imageAssetIds.length === 2);
    }, imagePostText);
    const storedImagePost = await page.evaluate((text) => JSON.parse(localStorage.getItem('moments')).find((post) => post && post.content === text), imagePostText);
    assert.equal(storedImagePost.images.length, 0, '新帖不把 blob/data URL 存进 moments.images');
    assert.equal(storedImagePost.image, '', '新帖不把临时预览地址存进 moments.image');
    assert.ok(storedImagePost.imageAssetIds.every((id) => /^as_[A-Z2-7]{32}$/.test(id)), '新帖只存正式 assetId');
    assert.equal(JSON.stringify(storedImagePost).includes('blob:'), false, '持久化数据不含 blob 地址');
    const repoCheck = await page.evaluate(async (ids) => {
        const repo = new PhoneStorage.MediaRepository();
        return Promise.all(ids.map(async (id) => {
            const result = await repo.getBlob(id);
            return { ok: result.ok, type: result.ok ? result.value.type : '' };
        }));
    }, storedImagePost.imageAssetIds);
    assert.ok(repoCheck.every((item) => item.ok && item.type.startsWith('image/')), '图片二进制已写入正式 MediaRepository（IndexedDB maomao-assets）');
    const imageItem = page.locator('#postList .timeline-item').filter({ hasText: imagePostText });
    await page.waitForFunction((text) => {
        const item = Array.from(document.querySelectorAll('#postList .timeline-item')).find((node) => node.textContent.includes(text));
        const photos = item ? Array.from(item.querySelectorAll('.paperpic .photo')) : [];
        return photos.length === 2 && photos.every((node) => /blob:/.test(node.style.backgroundImage || ''));
    }, imagePostText);
    await imageItem.locator('.paperpic').first().click();
    await page.locator('#overlay.active .fullphoto').waitFor();
    assert.match(await page.locator('#overlay.active .fullphoto').evaluate((node) => node.style.backgroundImage), /blob:/, '点击查看大图使用正式资源');
    await page.locator('#overlay.active button').last().click();
    // 切换栏目后返回，两张图片仍可读取。
    await page.locator('#p-moments .rootnav button[onclick="go(\'contacts\',true)"]').click();
    await page.locator('#p-contacts.active').waitFor();
    await page.locator('#p-contacts .rootnav button[onclick="go(\'moments\',true)"]').click();
    await page.locator('#p-moments.active').waitFor();
    await page.waitForFunction((text) => {
        const item = Array.from(document.querySelectorAll('#postList .timeline-item')).find((node) => node.textContent.includes(text));
        const photos = item ? Array.from(item.querySelectorAll('.paperpic .photo')) : [];
        return photos.length === 2 && photos.every((node) => /blob:/.test(node.style.backgroundImage || ''));
    }, imagePostText);
    // 刷新后仍从 IndexedDB 读取两张图片；历史动态不丢失。
    await page.reload();
    await page.locator('#p-moments.active').waitFor();
    await page.waitForFunction((text) => {
        const item = Array.from(document.querySelectorAll('#postList .timeline-item')).find((node) => node.textContent.includes(text));
        const photos = item ? Array.from(item.querySelectorAll('.paperpic .photo')) : [];
        return photos.length === 2 && photos.every((node) => /blob:/.test(node.style.backgroundImage || ''));
    }, imagePostText);
    await page.waitForTimeout(500);
    await page.waitForFunction((text) => {
        const item = Array.from(document.querySelectorAll('#postList .timeline-item')).find((node) => node.textContent.includes(text));
        const photos = item ? Array.from(item.querySelectorAll('.paperpic .photo')) : [];
        return photos.length === 2 && photos.every((node) => /blob:/.test(node.style.backgroundImage || ''));
    }, imagePostText);

    // ---------- P0-09：评论点击回复、无常驻 REPLY/DELETE、长按删除评论且不删动态 ----------
    const commentItem = page.locator('#postList .timeline-item').filter({ hasText: imagePostText });
    await commentItem.locator('[data-fold]').click();
    await commentItem.locator('.comment-form input').fill('第一条评论');
    await commentItem.locator('.comment-form button.text-action').click();
    await page.waitForFunction((text) => {
        const post = JSON.parse(localStorage.getItem('moments') || '[]').find((p) => p && p.content === text);
        return post && Array.isArray(post.commentList) && post.commentList.length === 1;
    }, imagePostText);
    assert.equal(await commentItem.locator('.comments').getByText('[ REPLY ]', { exact: true }).count(), 0, '评论后不常驻 REPLY');
    assert.equal(await commentItem.locator('.comments').getByText('[ DELETE ]', { exact: true }).count(), 0, '评论后不常驻 DELETE');
    await commentItem.locator('.comments .b3-comment').first().click();
    await commentItem.locator('.b3-reply-draft').waitFor();
    assert.match(await commentItem.locator('.b3-reply-draft').innerText(), /回复 Mao/);
    assert.equal(await commentItem.locator('.comment-form input').evaluate((node) => document.activeElement === node), true, '点击评论后输入框获得焦点');
    await commentItem.locator('.comment-form input').fill('回复第一条');
    await commentItem.locator('.comment-form button.text-action').click();
    await page.waitForFunction((text) => {
        const post = JSON.parse(localStorage.getItem('moments') || '[]').find((p) => p && p.content === text);
        return post && post.commentList.length === 2 && post.commentList[1].replyToId === post.commentList[0].id && post.commentList[1].replyToName === 'Mao';
    }, imagePostText);
    await page.reload();
    await page.locator('#p-moments.active').waitFor();
    const reloadedCommentItem = page.locator('#postList .timeline-item').filter({ hasText: imagePostText });
    await reloadedCommentItem.locator('[data-fold]').click();
    await reloadedCommentItem.locator('.comments .b3-comment').filter({ hasText: '回复第一条' }).waitFor();
    assert.match(await reloadedCommentItem.locator('.comments').innerText(), /回复 Mao/, '刷新后保留回复双方身份');
    assert.equal(await reloadedCommentItem.locator('.comments').getByText('[ REPLY ]', { exact: true }).count(), 0);
    assert.equal(await reloadedCommentItem.locator('.comments').getByText('[ DELETE ]', { exact: true }).count(), 0);
    // 长按自己刚才的回复评论（第二条），出现隐藏操作菜单，再删除该评论。
    const ownReply = reloadedCommentItem.locator('.comments .b3-comment').filter({ hasText: '回复第一条' });
    await ownReply.scrollIntoViewIfNeeded();
    const box = await ownReply.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 12);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.locator('#overlay.active').getByText('删除这条评论').waitFor();
    await page.locator('#overlay.active [onclick^="b3ConfirmDeleteComment"]').click();
    await page.waitForFunction((text) => {
        const post = JSON.parse(localStorage.getItem('moments') || '[]').find((p) => p && p.content === text);
        return post && post.commentList.length === 1 && post.commentList[0].content === '第一条评论';
    }, imagePostText);
    await reloadedCommentItem.locator('.comments .b3-comment').filter({ hasText: '第一条评论' }).waitFor();
    assert.equal(await reloadedCommentItem.locator('.comments .b3-comment').filter({ hasText: '回复第一条' }).count(), 0, '长按删除只删目标评论');
    assert.equal(await page.locator('#postList .timeline-item').filter({ hasText: imagePostText }).count(), 1, '删除评论不删除整条朋友圈');
    // 他人评论不可删除：直接调用确认删除应返回失败且保留记录。
    const foreignProtected = await page.evaluate(async (text) => {
        const list = JSON.parse(localStorage.getItem('moments'));
        const post = list.find((p) => p.content === text);
        post.commentList.push({ id: 'comment_foreign_1', authorId: 'roleA', authorName: '林晚', content: '角色评论', time: Date.now() });
        localStorage.setItem('moments', JSON.stringify(list));
        return window.__MAO_V21_DELETE_COMMENT__(post.id, { id: 'comment_foreign_1' });
    }, imagePostText);
    assert.equal(foreignProtected.ok, false, '只允许评论作者本人删除评论');
    assert.equal(foreignProtected.code, 'FORBIDDEN');

    // ---------- P0-10：角色朋友圈真实 AI 请求、回填、发布归属、错误处理与切换保护 ----------
    await page.reload();
    await page.locator('#p-moments.active').waitFor();
    await page.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
    await page.locator('#p-composeMoment.active').waitFor();
    assert.equal(await page.locator('.b4-generate').getByText('样机使用本地示例，不调用 AI。').count(), 0, '移除样机本地示例提示');
    const roleButtons = page.locator('#composeRoleIndex .role-item');
    assert.equal(await roleButtons.count(), 3, '正式发布者：本人 + 两个角色');
    await roleButtons.nth(1).click();
    if (!(await page.locator('#b4GenTopic').isVisible())) await page.locator('.b4-generate .folder-head').click();
    await page.locator('#b4GenTopic').fill('雨停后的花店');
    mock.requests = [];
    await page.locator('#b4GenBtn').click();
    await page.waitForFunction((expected) => document.querySelector('#postText').value === expected, GENERATED);
    assert.equal(mock.requests.length, 1, 'GEN 发起一次正式 API 请求');
    const firstReq = mock.requests[0];
    assert.equal(firstReq.model, 'mock-moment');
    assert.ok(firstReq.authorization.includes('synthetic-key-r6'), '使用当前有效 API 配置鉴权');
    const requestText = JSON.stringify(firstReq.messages);
    assert.ok(requestText.includes('花店店主'), '请求读取角色人设');
    assert.ok(requestText.includes('雨停后的花店'), '请求包含用户输入主题');
    assert.equal(requestText.includes('样机'), false);
    assert.equal(await page.locator('#b4GenResult').innerText(), '已生成，可在正文中编辑后发布。');
    await page.locator('#postText').fill(GENERATED + '（已编辑）');
    await page.locator('#p-composeMoment header button').last().click();
    await page.locator('#p-moments.active').waitFor();
    const rolePublishedText = GENERATED + '（已编辑）';
    await page.waitForFunction((text) => JSON.parse(localStorage.getItem('moments') || '[]').some((post) => post && post.content === text), rolePublishedText);
    const storedRolePost = await page.evaluate((text) => JSON.parse(localStorage.getItem('moments')).find((post) => post && post.content === text), rolePublishedText);
    assert.equal(storedRolePost.authorId, 'roleA');
    assert.equal(storedRolePost.author, '林晚');
    assert.equal(storedRolePost.byAI, true);
    await page.locator('#postList .timeline-item').filter({ hasText: rolePublishedText }).waitFor();
    await page.reload();
    await page.locator('#p-moments.active').waitFor();
    await page.locator('#postList .timeline-item').filter({ hasText: '林晚' }).filter({ hasText: rolePublishedText }).waitFor();

    // 错误场景 1：服务商 401，真实失败反馈且不写入假内容。
    await page.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
    await page.locator('#p-composeMoment.active').waitFor();
    await page.locator('#composeRoleIndex .role-item').nth(1).click();
    if (!(await page.locator('#b4GenTopic').isVisible())) await page.locator('.b4-generate .folder-head').click();
    await page.locator('#b4GenTopic').fill('测试失败反馈');
    mock.mode = '401';
    const before401 = await page.evaluate(() => localStorage.getItem('moments'));
    await page.locator('#b4GenBtn').click();
    await page.waitForFunction(() => /失败|鉴权/.test(document.querySelector('#b4GenResult').textContent));
    assert.equal(await page.locator('#postText').inputValue(), '', 'API 失败不填入本地示例内容');
    assert.equal(await page.evaluate(() => localStorage.getItem('moments')), before401);
    // 错误场景 2：返回空内容。
    mock.mode = 'empty';
    await page.locator('#b4GenBtn').click();
    await page.waitForFunction(() => /为空/.test(document.querySelector('#b4GenResult').textContent));
    assert.equal(await page.locator('#postText').inputValue(), '');
    // 错误场景 3：缺失 API 配置不发起请求。
    mock.mode = 'success';
    const requestCountBeforeMissing = mock.requests.length;
    await page.evaluate(() => { localStorage.setItem('api_profiles_v1', JSON.stringify([])); localStorage.setItem('api_settings', JSON.stringify({ apiKey: '', model: 'mock-moment' })); });
    await page.locator('#b4GenBtn').click();
    await page.waitForFunction(() => /未配置有效 API/.test(document.querySelector('#b4GenResult').textContent));
    assert.equal(mock.requests.length, requestCountBeforeMissing, '缺失 API 配置不发起请求');
    assert.equal(await page.locator('#postText').inputValue(), '');
    // 恢复配置，测试生成期间切换角色与连续点击 GEN。
    await page.evaluate(() => {
        const profile = { id: 'p1', name: '主方案', provider: 'custom', baseUrl: 'https://mock-moments.test/v1', apiKey: 'synthetic-key-r6', model: 'mock-moment', temperature: 0.7, maxTokens: 1024 };
        localStorage.setItem('api_profiles_v1', JSON.stringify([profile]));
        localStorage.setItem('api_active_profile', 'p1');
        localStorage.setItem('api_settings', JSON.stringify(profile));
    });
    mock.requests = [];
    mock.mode = 'defer';
    if (!(await page.locator('#b4GenTopic').isVisible())) await page.locator('.b4-generate .folder-head').click();
    await page.locator('#b4GenTopic').fill('切换角色测试');
    await page.locator('#composeRoleIndex .role-item').nth(1).click();
    await page.locator('#b4GenBtn').click();
    await page.waitForFunction(() => document.querySelector('#b4GenBtn').disabled === true && /正在生成/.test(document.querySelector('#b4GenResult').textContent));
    // 连续点击 / 直接调用生成入口不应发出第二次请求。
    await page.evaluate(() => window.b4Generate());
    assert.equal(mock.requests.length, 1, '连续点击 GEN 只发起一次请求');
    await page.locator('#composeRoleIndex .role-item').nth(2).click();
    if (mock.release) mock.release();
    await page.waitForFunction(() => /生成期间已切换角色/.test(document.querySelector('#b4GenResult').textContent));
    assert.equal(await page.locator('#postText').inputValue(), '', '生成期间切换角色丢弃旧角色结果');
    mock.mode = 'success';
    await delay(50);
    assert.deepEqual(pageErrors, []);

    // 账号隔离沿用正式 mao-account-scope：normal 账号使用独立 localStorage/IndexedDB 命名空间；
    // 本测试账号为 super_admin，仅验证当前账号内正式仓储读取。
    await mainContext.close();
    console.log('PASS R6 moments: P0-08 images + P0-09 comments + P0-10 role AI generation');
} catch (error) {
    console.error('FAIL R6 moments:', error && error.message ? error.message.split('\n')[0] : error);
    throw error;
} finally {
    if (browser) await browser.close();
    vite.kill('SIGTERM');
}