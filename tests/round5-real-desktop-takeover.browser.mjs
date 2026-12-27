import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// ROUND5 takeover acceptance: drives the real local desktop (default http://127.0.0.1:43639/index.html)
// in a real Chromium-based browser with a fresh isolated profile. No mock pages, no route interception.
// Prereq: local preview already serving the workspace dist (node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 43639 --strictPort).
// Output: qa-results/doubao-takeover-1218/acceptance-result.json and shots/.
// Real-desktop acceptance for MAOMAO local project.
// Target: existing local service http://127.0.0.1:43639/index.html (vite preview of worktree dist).
// Uses a fresh, isolated Edge profile; no mock pages, no route interception, no API mocking.
const ORIGIN = process.env.MAO_ORIGIN || 'http://127.0.0.1:43639';
const HOME = ORIGIN + '/index.html';
const OUT = path.resolve('qa-results/doubao-takeover-1218');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PROFILE = path.join(OUT, 'profile-acceptance');
fs.rmSync(PROFILE, { recursive: true, force: true });

const ROLE_NAME = '林夏';
const ROLE_PERSONA = '在旧书店工作的店主，说话温和克制，喜欢在雨天整理书架。';
const ROLE_TONE = '说话简短自然，用句号收尾。';
const ROLE_APPEARANCE = '黑色长发，浅灰针织衫。';
const COUPLE_NAME_A = '小雨';
const COUPLE_DATE = '2025-12-18';
const WISH_TEXT = '一起去看海';
const NOVEL_TITLE = '雨夜书店';
const NOVEL_TEXT = '雨落在旧书店的玻璃窗上，她把最后一盏灯留着。';
const CHAT_TEXT = '今晚书店几点关门？';

const results = [];
const runtime = { pageErrors: [], consoleErrors: [], httpErrors: [], failedRequests: [], dialogs: [], stepIssues: [] };
const ctx = await chromium.launchPersistentContext(PROFILE, {
  channel: process.env.MAO_CHANNEL || 'msedge',
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  serviceWorkers: 'allow',
  locale: 'zh-CN',
});
const page = ctx.pages()[0] || await ctx.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', e => runtime.stepIssues.push('PAGEERROR ' + e.message));
const localApiCalls = new Set();
page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) runtime.stepIssues.push('CONSOLE ' + m.text().slice(0, 240)); });
page.on('response', r => {
  if (r.status() < 400) return;
  // Local vite preview has no Worker/API backend: record account API probes separately.
  if (new URL(r.url()).pathname.startsWith('/api/')) { localApiCalls.add(r.status() + ' ' + new URL(r.url()).pathname); return; }
  runtime.stepIssues.push('HTTP ' + r.status() + ' ' + r.url().slice(0, 200));
});
page.on('requestfailed', r => runtime.stepIssues.push('REQFAIL ' + r.url().slice(0, 160) + ' ' + (r.failure()?.errorText || '')));
page.on('dialog', async d => { runtime.dialogs.push(d.type() + ': ' + d.message()); await d.dismiss().catch(() => {}); });

let shotSeq = 1;
async function shot(name) {
  const file = path.join(SHOTS, String(shotSeq++).padStart(2, '0') + '-' + name + '.png');
  await page.screenshot({ path: file });
  return path.basename(file);
}
async function step(name, fn) {
  runtime.stepIssues = [];
  const started = Date.now();
  try {
    const detail = await fn();
    const issues = runtime.stepIssues.slice();
    results.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? null, issues });
    console.log('PASS | ' + name + ' | ' + (Date.now() - started) + 'ms' + (detail ? ' | ' + detail : '') + (issues.length ? ' | issues=' + JSON.stringify(issues) : ''));
  } catch (e) {
    const issues = runtime.stepIssues.slice();
    results.push({ name, ok: false, ms: Date.now() - started, error: String(e && e.stack || e).slice(0, 1800), issues });
    await shot('FAIL-' + name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')).catch(() => {});
    console.log('FAIL | ' + name + ' | ' + String(e && e.message || e).slice(0, 500));
    console.log('  issues=' + JSON.stringify(issues.slice(0, 8)));
    try { console.log('  url=' + page.url() + ' text=' + (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ').slice(0, 400)); } catch {}
    throw e;
  }
}
async function gotoDesktop(dot = null) {
  if (!/\/index\.html$/.test(new URL(page.url()).pathname)) {
    await page.goto(HOME, { waitUntil: 'load' });
  }
  await page.waitForSelector('.app-tile', { state: 'visible' });
  await page.waitForTimeout(900);
  if (dot !== null) { await page.locator('.page-dots .dot').nth(dot).click(); await page.waitForTimeout(500); }
}
async function clickTile(id, href, dot) {
  await gotoDesktop(dot);
  const tile = page.locator('[data-drag="app_' + id + '"]').first();
  assert.equal(await tile.getAttribute('data-href'), href, id + ' tile href');
  await tile.click();
  await page.waitForURL(u => u.pathname === '/' + href, { timeout: 12000 });
  await page.waitForLoadState('load');
  await page.waitForTimeout(1200);
}

let roleId = '';
try {
  // ---------- 1. Real desktop ----------
  await step('01 首页：本地服务真实桌面与最新构建', async () => {
    await page.goto(HOME, { waitUntil: 'load' });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForFunction(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return !!(r && r.active && r.active.state === 'activated');
    }, null, { timeout: 45000 });
    if (!(await page.evaluate(() => navigator.serviceWorker.controller?.state === 'activated'))) {
      await page.reload({ waitUntil: 'load' });
    }
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', null, { timeout: 45000 });
    await page.waitForTimeout(800);
    const info = await page.evaluate(() => ({
      build: window.__MAOMAO_BUILD_INFO__ || null,
      title: document.title,
      tiles: document.querySelectorAll('.app-tile').length,
      dots: document.querySelectorAll('.page-dots .dot').length,
      sw: navigator.serviceWorker.controller?.state,
      contact: localStorage.getItem('phone_current_contact'),
    }));
    assert.ok(info.build && info.build.git, 'build info present');
    assert.equal(info.sw, 'activated');
    assert.ok(info.tiles >= 30, 'desktop tiles rendered: ' + info.tiles);
    assert.equal(info.title, 'MAO');
    await shot('desktop-first-open');
    return `git=${info.build.gitShort} release=${info.build.release} tiles=${info.tiles} dots=${info.dots} title=${info.title}`;
  });

  // ---------- 2. Role via real character archive UI ----------
  await step('02 角色库：通过真实界面新建角色并选用', async () => {
    await clickTile('characters', 'worldbook/characters/characters.html', 0);
    await page.locator('#btnAddRole').waitFor({ state: 'visible' });
    await page.locator('#btnAddRole').click();
    await page.locator('#editRoleName').waitFor({ state: 'visible' });
    await page.fill('#editRoleName', ROLE_NAME);
    await page.fill('#editRolePersona', ROLE_PERSONA);
    await page.fill('#editRoleTone', ROLE_TONE);
    await page.fill('#editRoleAppearance', ROLE_APPEARANCE);
    await page.locator('#btnSaveRole').click();
    await page.waitForFunction(name => {
      try { return JSON.parse(localStorage.getItem('ai_custom_characters') || '[]').some(r => r && r.name === name && r.id); } catch { return false; }
    }, ROLE_NAME, { timeout: 10000 });
    roleId = await page.evaluate(name => JSON.parse(localStorage.getItem('ai_custom_characters')).find(r => r.name === name).id, ROLE_NAME);
    await page.locator('#btnCancelEdit').click();
    await page.waitForTimeout(900);
    const useBtn = page.locator('button', { hasText: /^使用$/ }).first();
    await useBtn.waitFor({ state: 'visible' });
    const listText = (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ');
    assert.ok(listText.includes(ROLE_NAME), 'role card visible in list');
    await useBtn.click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(800);
    const cur = await page.evaluate(() => localStorage.getItem('phone_current_contact'));
    assert.equal(cur, roleId);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('ai_custom_characters')));
    assert.equal(stored[0].name, ROLE_NAME);
    assert.equal(stored[0].tone, ROLE_TONE);
    await shot('desktop-after-role');
    return `roleId=${roleId} name=${ROLE_NAME} currentContact=${cur}`;
  });

  // ---------- 3. Settings ----------
  await step('03 设置：从桌面进入 SYSTEM TERMINAL，13 个节点逐一打开返回', async () => {
    await clickTile('settings', 'settings/settings.html', 1);
    const title = page.locator('.lp-title');
    await title.waitFor({ state: 'visible' });
    assert.equal((await title.innerText()).trim(), 'SYSTEM TERMINAL');
    assert.equal(await title.getAttribute('href'), '../index.html');
    assert.equal(await page.locator('.lp-item').count(), 13);
    for (let i = 0; i < 13; i++) {
      await page.locator('.lp-item').nth(i).click();
      const key = String(i + 1).padStart(2, '0');
      await page.locator('[data-v9-page="' + key + '"] style').first().waitFor({ state: 'attached', timeout: 9000 });
      await page.waitForTimeout(1250);
      await page.locator('#deckUi > #backBtn').click();
      await page.waitForTimeout(1250);
    }
    assert.equal(await page.locator('.lp-list').isVisible(), true);
    await shot('settings-launchpad');
    return 'lp-title -> ../index.html; 13/13 nodes opened and returned';
  });

  await step('04 设置：修改字号并保存，刷新后仍恢复', async () => {
    await page.locator('.lp-item').nth(4).click();
    await page.locator('[data-v9-page="05"] style').first().waitFor({ state: 'attached', timeout: 9000 });
    await page.waitForTimeout(1300);
    const page05 = page.locator('[data-v9-page="05"]');
    await page05.locator('[data-open="fontsPage"]').click();
    const fsInput = page05.locator('#fontsPage.active input#fontSize');
    await fsInput.waitFor({ state: 'visible' });
    const before = await fsInput.inputValue();
    await fsInput.fill('17');
    await fsInput.dispatchEvent('input');
    await page.waitForTimeout(250);
    await page05.locator('#fontsPage [data-save-close]').click();
    await page.waitForTimeout(900);
    const saved = await page.evaluate(() => ({ a: localStorage.getItem('appearance_settings'), f: localStorage.getItem('font_size_global') }));
    assert.match(saved.a || '', /"fontSize"\s*:\s*"17"/);
    assert.equal(saved.f, '17');
    await shot('settings-appearance-saved');
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.lp-item', { state: 'visible' });
    await page.waitForTimeout(900);
    await page.locator('.lp-item').nth(4).click();
    await page.locator('[data-v9-page="05"] style').first().waitFor({ state: 'attached', timeout: 9000 });
    await page.waitForTimeout(1300);
    await page05.locator('[data-open="fontsPage"]').click();
    const after = await page05.locator('#fontsPage.active input#fontSize').inputValue();
    assert.equal(after, '17', 'fontSize restored after reload');
    await shot('settings-appearance-restored');
    await page05.locator('#fontsPage [data-close]').click();
    await page.locator('#deckUi > #backBtn').click();
    await page.waitForTimeout(1300);
    return `fontSize ${before} -> 17, saved (appearance_settings + font_size_global), restored=${after}`;
  });

  await step('05 设置：点击 SYSTEM TERMINAL 返回真实桌面', async () => {
    const back = page.locator('.lp-title');
    await back.waitFor({ state: 'visible' });
    await back.click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(700);
    assert.equal(new URL(page.url()).pathname, '/index.html');
    return 'landed ' + page.url();
  });

  // ---------- 聊天美化：桌面独立入口 ----------
  await step('05B 聊天美化：桌面独立入口保存并返回真实桌面', async () => {
    await gotoDesktop();
    const tile = page.locator('[data-drag="app_theme_studio"]').first();
    assert.equal(await tile.getAttribute('data-href'), 'theme-studio/workbench.html');
    await tile.click();
    await page.waitForURL(u => u.pathname === '/theme-studio/workbench.html', { timeout: 12000 });
    await page.locator('[data-workbench-panel="bubble"]').click();
    await page.waitForURL(u => u.pathname === '/beauty/beauty.html', { timeout: 12000 });
    await page.waitForFunction(() => document.querySelectorAll('#vbScope option').length > 0 && !!document.getElementById('btnRight'));
    const apply = (sel, value) => page.locator(sel).evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    await apply('#vbMyBg', '#1c1c1e');
    await apply('#vbMyColor', '#ffffff');
    await apply('#vbSideRadiusTL', '20');
    await page.locator('#btnRight').click();
    await page.waitForFunction(() => {
      try { return String(window.MaoBubbleStyle?.selected('global')?.myBubbleBg || '').toLowerCase() === '#1c1c1e'; }
      catch (_) { return false; }
    });
    const saved = await page.evaluate(() => window.MaoBubbleStyle.selected('global'));
    assert.equal(saved.myBubbleBg.toLowerCase(), '#1c1c1e');
    assert.equal(saved.myBubbleColor.toLowerCase(), '#ffffff');
    assert.equal(saved.myBubbleRadiusTL, 20);
    await shot('beauty-saved');
    await page.locator('.back-btn').click();
    await page.waitForURL(u => u.pathname === '/theme-studio/workbench.html', { timeout: 12000 });
    await page.locator('a[href="../index.html"]').click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(600);
    return 'entry=beauty/beauty.html; saved myBubbleBg=#1c1c1e; returned ' + page.url();
  });

  // ---------- 4. Couple space ----------
  await step('06 情侣空间：从桌面进入最终原稿，保存本地资料，未接入邀请时不发送', async () => {
    await clickTile('couple', 'couple/couple.html', 1);
    await page.locator('.poster-stage').waitFor({ state: 'visible' });
    assert.equal(await page.title(), 'Modern Luxury Invitation');
    if (await page.evaluate(() => document.getElementById('inviteOverlay').classList.contains('active'))) {
      await page.locator('.invite-close').click();
      await page.waitForTimeout(600);
    }
    await page.locator('.nav button:last-child').click(); // [ EDIT ]
    await page.waitForFunction(() => document.getElementById('editOverlay').classList.contains('active'));
    await page.fill('#profileNameA', COUPLE_NAME_A);
    await page.fill('#profileNameB', ROLE_NAME);
    await page.fill('#profileStartDate', COUPLE_DATE);
    await shot('couple-edit-sheet');
    await page.locator('#profileSave').click();
    await page.waitForFunction(() => !document.getElementById('editOverlay').classList.contains('active'));
    await page.waitForFunction(() => (document.getElementById('coupleToast')?.textContent || '').includes('资料已保存'));
    await page.waitForTimeout(500);
    const data = await page.evaluate(id => ({
      profile: JSON.parse(localStorage.getItem('maoer_couple_profile_' + id) || 'null'),
      history: JSON.parse(localStorage.getItem('chat_history_' + id) || 'null'),
    }), roleId);
    assert.equal(data.profile.nameA, COUPLE_NAME_A);
    assert.equal(data.profile.nameB, ROLE_NAME);
    assert.equal(data.profile.startDate, COUPLE_DATE);
    assert.equal(data.profile.partnerId, undefined, '保存资料不应写入绑定');
    assert.equal((await page.locator('.name-aki').innerText()).trim(), COUPLE_NAME_A);
    assert.equal((await page.locator('.name-una').innerText()).trim(), '未绑定');
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    await page.locator('#transmitBtn').click();
    await page.waitForFunction(() => (document.getElementById('inviteStatus')?.textContent || '').includes('邀请暂不可用，未发送'));
    await page.waitForTimeout(500);
    const history = await page.evaluate(id => JSON.parse(localStorage.getItem('chat_history_' + id) || '[]'), roleId);
    assert.deepEqual(history,data.history||[], '不可发送时聊天历史不变');
    await shot('couple-saved');
    await page.locator('.invite-close').click();
    await page.waitForFunction(() => !document.getElementById('inviteOverlay').classList.contains('active'));
    return `profile nameA=${data.profile.nameA} nameB=${data.profile.nameB} date=${data.profile.startDate}; chat_history_${roleId} unchanged=${history.length} msg`;
  });

  await step('07 情侣空间：新增共同心愿，刷新后资料与心愿恢复', async () => {
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').waitFor({ state: 'visible' });
    await page.fill('#newWishText', WISH_TEXT);
    await page.locator('#saveNewWish').click();
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('maoer_couple_bucket_' + id) || '[]').length === 1, roleId);
    const bucket = await page.evaluate(id => JSON.parse(localStorage.getItem('maoer_couple_bucket_' + id) || '[]'), roleId);
    assert.equal(bucket.length, 1);
    assert.equal(bucket[0].text, WISH_TEXT);
    await page.reload({ waitUntil: 'load' });
    await page.locator('.poster-stage').waitFor({ state: 'visible' });
    await page.waitForTimeout(900);
    assert.equal((await page.locator('.name-aki').innerText()).trim(), COUPLE_NAME_A);
    assert.equal((await page.locator('.name-una').innerText()).trim(), '未绑定');
    assert.match(await page.locator('.p-aki .card-meta').innerText(), /2025/);
    const since = (await page.locator('.days-left strong').innerText()).trim();
    assert.match(since, /^\d+\s*DAYS?/);
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.waitForTimeout(350);
    const wishText = await page.locator('.todo-item', { hasText: WISH_TEXT }).innerText();
    assert.ok(wishText.includes(WISH_TEXT), 'wish restored in drawer: ' + wishText.slice(0, 80));
    await shot('couple-refreshed-restored');
    await page.locator('.drawer-header span').click();
    await page.waitForFunction(() => !document.getElementById('drawer').classList.contains('open'));
    await page.waitForTimeout(400);
    return `wish=${bucket[0].text}; refreshed names=${COUPLE_NAME_A}/${ROLE_NAME}, since="${since}", wishVisible=true`;
  });

  await step('08 情侣空间：点击返回回到真实桌面', async () => {
    await page.locator('.nav button:first-child').click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(700);
    return 'landed ' + page.url();
  });

  await step('09 聊天：从真实桌面进入聊天，确认情侣邀请已写入', async () => {
    await gotoDesktop();
    const tile = page.locator('[data-drag="app_chat"]').first();
    assert.equal(await tile.getAttribute('data-href'), 'chat/v21/home.html');
    await tile.click();
    await page.waitForURL(u => u.pathname === '/chat/v21/home.html', { timeout: 12000 });
    await page.waitForLoadState('load');
    const row = page.locator('.archive-swipe[data-conversation="' + roleId + '"]');
    await row.waitFor({ state: 'visible', timeout: 10000 });
    await row.locator('button.conversation').click();
    await page.waitForURL(u => u.pathname === '/chat/v21/r21.html' && u.searchParams.get('chat') === roleId, { timeout: 12000 });
    await page.locator('#chatName').waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
    assert.equal((await page.locator('#chatName').innerText()).trim(), ROLE_NAME);
    const stream = await page.locator('#chatStream').innerText();
    assert.ok(stream.includes('邀请你绑定我们的情侣空间'), 'couple invitation visible in chat stream');
    await shot('chat-from-couple');
    await page.locator('#p-chat .chat-head button').first().click();
    await page.waitForURL(u => /\/chat\/v21\/home\.html$/.test(u.pathname), { timeout: 12000 });
    await page.locator('[aria-label="返回桌面"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(800);
    await page.locator('[aria-label="返回桌面"]').click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(700);
    return 'invitation visible in stream; landed ' + page.url();
  });

  // ---------- 5. Novel workshop ----------
  await step('10 小说工坊：从桌面进入，新建作品并写入正文', async () => {
    await clickTile('novelstudio', 'novel/workshop.html', 2);
    await page.locator('.global-nav').waitFor({ state: 'visible' });
    await page.waitForTimeout(1400);
    assert.equal(await page.locator('.page-library.active').count(), 1, 'library page active');
    await page.locator('.page-library .action-bar > .tool-text').click();
    await page.locator('#newBookTitle').waitFor({ state: 'visible' });
    await page.fill('#newBookTitle', NOVEL_TITLE);
    await page.fill('#newBookDesc', '旧书店里的一夜。');
    await page.locator('[data-modal-ok]').click();
    await page.locator('.page-view.active.page-studio').waitFor({ state: 'visible', timeout: 9000 });
    await page.waitForTimeout(900);
    const area = page.locator('.page-studio #scrollArea .text-content').first();
    await area.waitFor({ state: 'visible' });
    await area.fill(NOVEL_TEXT);
    await page.waitForTimeout(300);
    await page.locator('.page-studio .header-status .clickable-text').click();
    await page.locator('.novel-modal-shade.open').waitFor({ state: 'visible', timeout: 7000 });
    const modalTitle = (await page.locator('.novel-modal-shade.open .novel-modal-title').innerText()).trim();
    await page.locator('.novel-modal-shade.open [data-modal-ok]').click();
    await page.waitForTimeout(500);
    const work = await page.evaluate(title => {
      const s = JSON.parse(localStorage.getItem('maomao_novel_author_v1') || 'null');
      const list = s && (s.works || s.books || []);
      const w = Array.isArray(list) ? list.find(x => x && x.title === title) : null;
      return w ? { id: w.id, json: JSON.stringify(w) } : { raw: JSON.stringify(s).slice(0, 300) };
    }, NOVEL_TITLE);
    assert.ok(work.id, 'work persisted in maomao_novel_author_v1: ' + work.raw);
    const flat = work.json.replace(/\\n/g, '');
    assert.ok(flat.includes(NOVEL_TEXT.slice(0, 10)), 'manuscript text persisted');
    await shot('novel-studio-saved');
    return `modal="${modalTitle}" workId=${work.id} title=${NOVEL_TITLE} stored=true`;
  });

  await step('11 小说工坊：刷新后作品与正文恢复，四模块可切换', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.locator('.global-nav').waitFor({ state: 'visible' });
    await page.waitForTimeout(1600);
    const title = page.locator('.book-title', { hasText: NOVEL_TITLE }).first();
    await title.waitFor({ state: 'visible', timeout: 9000 });
    assert.ok((await title.innerText()).includes(NOVEL_TITLE));
    const tabs = [];
    for (const tab of ['studio', 'readers', 'author', 'library']) {
      await page.locator('.global-nav button[data-target="' + tab + '"]').click();
      await page.locator('.page-view.active.page-' + tab).waitFor({ state: 'visible', timeout: 6000 });
      await page.waitForTimeout(350);
      tabs.push(tab);
    }
    await page.locator('.page-library .book-item .book-desc').first().click();
    await page.locator('.page-view.active.page-studio').waitFor({ state: 'visible', timeout: 9000 });
    await page.waitForTimeout(900);
    const restored = await page.locator('.page-studio #scrollArea').innerText();
    assert.ok(restored.includes(NOVEL_TEXT.slice(0, 12)), 'manuscript restored in editor after reload');
    await shot('novel-refreshed-restored');
    return 'book visible; tabs=' + tabs.join(',') + '; manuscript restored=true';
  });

  await step('12 小说工坊：点击 BACK TO DESKTOP 返回真实桌面', async () => {
    await page.locator('.global-nav button[data-target="library"]').click();
    await page.locator('.page-view.active.page-library').waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    await page.locator('#novelDesktopReturn').click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(700);
    return 'landed ' + page.url();
  });

  // ---------- 6. Chat from desktop ----------
  await step('13 聊天：从真实桌面底部图标进入聊天首页，看到角色会话', async () => {
    await gotoDesktop();
    const tile = page.locator('[data-drag="app_chat"]').first();
    assert.equal(await tile.getAttribute('data-href'), 'chat/v21/home.html');
    await tile.click();
    await page.waitForURL(u => u.pathname === '/chat/v21/home.html', { timeout: 12000 });
    await page.waitForLoadState('load');
    await page.locator('#p-home').waitFor({ state: 'attached' });
    const row = page.locator('.archive-swipe[data-conversation="' + roleId + '"]');
    await row.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(1200);
    const rowText = (await row.innerText()).replace(/\n+/g, ' | ');
    assert.ok(rowText.includes(ROLE_NAME), 'conversation shows role name');
    const avatar = await row.locator('.portrait .photo').evaluate(el => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return { bg: style.backgroundColor, bgImage: style.backgroundImage, text: el.textContent.trim(),
        width: rect.width, height: rect.height };
    });
    assert.equal(avatar.bg, 'rgb(222, 222, 222)', 'default role avatar is plain gray');
    assert.equal(avatar.bgImage, 'none');
    assert.equal(avatar.text, '');
    assert.ok(avatar.width > 0 && avatar.height > 0, 'default avatar visible');
    await shot('chat-home');
    return 'conversation=' + rowText.slice(0, 120) + '; avatar=#dedede';
  });

  await step('14 聊天：点开角色会话，历史消息与邀请可见，发送一条文字并写入本地记录', async () => {
    await page.locator('.archive-swipe[data-conversation="' + roleId + '"] button.conversation').click();
    await page.waitForURL(u => u.pathname === '/chat/v21/r21.html' && u.searchParams.get('chat') === roleId, { timeout: 12000 });
    await page.locator('#chatName').waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
    assert.equal((await page.locator('#chatName').innerText()).trim(), ROLE_NAME);
    const streamBefore = await page.locator('#chatStream').innerText();
    assert.ok(streamBefore.includes('邀请你绑定我们的情侣空间'), 'couple invitation visible as chat history');
    await page.locator('#messageInput').fill(CHAT_TEXT);
    await page.locator('button.send').click();
    await page.waitForFunction(({ id, text }) => {
      try { const l = JSON.parse(localStorage.getItem('chat_history_' + id) || '[]'); return Array.isArray(l) && l.some(m => m && String(m.text || m.content || '').includes(text)); } catch { return false; }
    }, { id: roleId, text: CHAT_TEXT }, { timeout: 10000 });
    await page.waitForTimeout(1200);
    const history = await page.evaluate(id => JSON.parse(localStorage.getItem('chat_history_' + id) || '[]'), roleId);
    const overlayText = await page.evaluate(() => {
      const ov = document.getElementById('overlay');
      return ov && ov.classList.contains('active') ? (document.getElementById('overlayContent')?.innerText || '').replace(/\n+/g, ' | ').slice(0, 260) : '';
    });
    await shot('chat-sent');
    const streamAfter = await page.locator('#chatStream').innerText();
    assert.ok(streamAfter.includes(CHAT_TEXT), 'sent text visible in stream');
    const bubble = await page.evaluate(() => {
      const el = document.querySelector('#chatStream .msg.me .msg-body');
      if (!el) return null;
      const style = getComputedStyle(el);
      return { background: style.backgroundColor, color: style.color, radius: style.borderRadius };
    });
    assert.ok(bubble, 'sent bubble rendered');
    assert.equal(bubble.background, 'rgb(28, 28, 30)', 'standalone beauty myBubbleBg applied');
    assert.equal(bubble.color, 'rgb(255, 255, 255)', 'standalone beauty myBubbleColor applied');
    assert.match(bubble.radius, /^20px/, 'standalone beauty radius applied');
    if (overlayText) {
      const ack = page.locator('#overlayContent button.primary, #overlayContent button', { hasText: '知道了' }).first();
      if (await ack.isVisible().catch(() => false)) { await ack.click(); await page.waitForTimeout(600); }
    }
    return `history=${history.length} msgs; sent persisted=true; overlay=${overlayText || '(none)'}`;
  });

  await step('15 聊天：刷新会话恢复消息，返回聊天首页并回到真实桌面', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.locator('#chatName').waitFor({ state: 'visible' });
    await page.waitForTimeout(1500);
    assert.equal((await page.locator('#chatName').innerText()).trim(), ROLE_NAME);
    const stream = await page.locator('#chatStream').innerText();
    assert.ok(stream.includes(CHAT_TEXT), 'sent message restored after reload');
    assert.ok(stream.includes('邀请你绑定我们的情侣空间'), 'invitation restored after reload');
    await shot('chat-refreshed-restored');
    await page.locator('#p-chat .chat-head button').first().click();
    await page.waitForURL(u => /\/chat\/v21\/home\.html$/.test(u.pathname), { timeout: 12000 });
    await page.locator('[aria-label="返回桌面"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(800);
    await page.locator('[aria-label="返回桌面"]').click();
    await page.waitForURL(u => u.pathname === '/index.html', { timeout: 12000 });
    await page.waitForSelector('.app-tile', { state: 'visible' });
    await page.waitForTimeout(700);
    await shot('desktop-final');
    return 'reload restored message+invitation; landed ' + page.url();
  });

  const summary = {
    finishedAt: new Date().toISOString(),
    origin: ORIGIN,
    profile: PROFILE,
    roleId,
    passed: results.filter(r => r.ok).length,
    failed: results.filter(r => !r.ok).length,
    dialogs: runtime.dialogs,
    localPreviewApiCalls: [...localApiCalls],
    results,
  };
  fs.writeFileSync(path.join(OUT, 'acceptance-result.json'), JSON.stringify(summary, null, 2));
  console.log('\nACCEPTANCE_RESULT ' + summary.passed + ' passed / ' + summary.failed + ' failed; dialogs=' + JSON.stringify(runtime.dialogs));
} finally {
  await ctx.close();
}