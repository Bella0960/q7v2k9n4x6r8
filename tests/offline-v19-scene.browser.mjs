import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8791';
const OUT = process.env.OUT || '/tmp/mao-v19-offline-shots';
mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 }
];

const browser = await chromium.launch();
const report = [];

for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
    isMobile: vp.width < 500,
    hasTouch: vp.width < 500
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await ctx.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'scene-test', name: '测试角色' }]));
    localStorage.setItem('chat_history_scene-test', JSON.stringify(Array.from({ length: 36 }, (_, i) => ({
      mid: 'scene-' + i, mode: 'date', time: Date.now() - 60000 + i,
      role: i % 2 ? 'user' : 'assistant',
      text: i % 2 ? '我推开窗。' : '窗外的雨停了。\n\n“出发吗？”'
    }))));
  });
  await page.goto(BASE + '/chat/date/date.html?id=scene-test', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  const probe = await page.evaluate(() => {
    const q = s => document.querySelector(s);
    const scroll = q('#story');
    const blocks = document.querySelectorAll('#story .scene-block');
    const kinds = {};
    document.querySelectorAll('#story .scene-block').forEach(el => {
      const k = el.classList.contains('scene-dialogue') ? 'dialogue'
        : el.classList.contains('scene-action') ? 'action' : 'narration';
      kinds[k] = (kinds[k] || 0) + 1;
    });
    const shell = window.MAOAppShell || null;
    return {
      shellReady: !!(shell && shell.ready),
      shellVh: getComputedStyle(document.documentElement).getPropertyValue('--sys-shell-vh').trim(),
      scrollOwners: shell ? shell.scrollOwners : null,
      navText: (q('#backLink') || {}).textContent,
      menuText: (q('#writingBtn') || {}).textContent,
      sendText: (q('#dateSend') || {}).textContent,
      genVisible: !!q('#replyOptionsBtn'),
      sceneBlocks: blocks.length,
      kinds,
      composerBorder: getComputedStyle(q('#dateInput')).borderBottomWidth,
      bodyOverflow: getComputedStyle(document.body).overflow,
      storyOverflow: getComputedStyle(scroll).overflowY,
      storyScrollable: scroll.scrollHeight > scroll.clientHeight,
      bylineBg: getComputedStyle(q('#byline')).backgroundColor,
      bylineRadius: getComputedStyle(q('#byline')).borderRadius
    };
  });

  await page.screenshot({ path: `${OUT}/offline-${vp.name}.png`, fullPage: false });

  // sheet: open via [ MENU ]
  await page.click('#writingBtn');
  await page.waitForTimeout(320);
  const sheet = await page.evaluate(() => {
    const pop = document.querySelector('#writingPop');
    const r = pop.getBoundingClientRect();
    const cs = getComputedStyle(pop);
    return {
      shown: pop.classList.contains('show'),
      left: Math.round(r.left), width: Math.round(r.width),
      centered: Math.abs(r.top + r.height / 2 - innerHeight / 2) < 3 && Math.abs((r.left + r.width / 2) - window.innerWidth / 2) < 3,
      position: cs.position, bg: cs.backgroundColor,
      layer: pop.getAttribute('data-sys-layer'),
      stack: (window.MAOAppShell || {}).layers ? window.MAOAppShell.layers.length : null
    };
  });
  await page.screenshot({ path: `${OUT}/offline-${vp.name}-sheet.png` });

  // Escape closes only the top layer
  await page.keyboard.press('Escape');
  await page.waitForTimeout(320);
  const afterEsc = await page.evaluate(() => ({
    shown: document.querySelector('#writingPop').classList.contains('show'),
    stack: (window.MAOAppShell || {}).layers ? window.MAOAppShell.layers.length : null,
    focus: document.activeElement && document.activeElement.id
  }));

  assert.ok(probe.shellReady && probe.sceneBlocks && probe.genVisible, JSON.stringify(probe));
  assert.ok(probe.kinds.dialogue && probe.kinds.narration && probe.kinds.action);
  assert.match(probe.navText, /BACK/);
  assert.match(probe.menuText, /MENU/);
  assert.match(probe.sendText, /SEND/);
  assert.equal(probe.scrollOwners, 1);
  assert.ok(sheet.shown && sheet.centered && sheet.stack === 1 && sheet.layer === 'open');
  assert.match(sheet.bg, /rgba.*0[.]\d+\)/);
  assert.deepEqual(afterEsc, { shown: false, stack: 0, focus: 'writingBtn' });
  const url = page.url();
  await page.click('#writingBtn');
  await page.waitForFunction(() => MAOAppShell.layers.length === 1);
  const depth = await page.evaluate(() => history.length);
  await page.reload();
  await page.waitForSelector('#writingPop.show');
  assert.deepEqual(await page.evaluate(() => [
    history.length, MAOAppShell.layers.length, document.activeElement.id,
    document.querySelector('#writingBtn').getAttribute('aria-expanded')
  ]), [depth, 1, 'closeWritingPop', 'true']);
  await page.goBack();
  await page.waitForFunction(() => !MAOAppShell.layers.length);
  assert.equal(page.url(), url);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'writingBtn');
  assert.equal(await page.locator('#writingPop.show').count(), 0);
  await page.reload();
  await page.waitForSelector('[data-shell-ready]');
  assert.equal(await page.locator('#writingPop.show').count(), 0);
  await page.goForward();
  await page.waitForSelector('#writingPop.show');
  await page.goBack();
  await page.waitForSelector('#writingPop.show', { state: 'hidden' });
  await page.click('#writingBtn');
  await page.click('#closeWritingPop');
  await page.waitForFunction(() => !MAOAppShell.layers.length);
  await page.click('#replyOptionsBtn');
  await page.waitForSelector('#replySuggestionsPanel');
  assert.match(await page.innerText('#replySuggestionsStatus'), /配置 API Key/);
  await page.click('#closeReplyOptions');
  await page.waitForSelector('#replySuggestionsPanel', { state: 'hidden' });

  const action = '我收好雨伞，走向门口。';
  await page.fill('#dateInput', action);
  await page.click('#dateSend');
  await page.locator('#story .scene-action').filter({ hasText: action }).waitFor();
  assert.equal(await page.inputValue('#dateInput'), '');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_scene-test')));
  assert.equal(saved.length, 37);
  assert.equal(saved.at(-1).text, action);
  assert.equal(saved.at(-1).mode, 'date');
  report.push({ viewport: vp.name, probe, sheet, afterEsc, errors });
  assert.deepEqual(errors, []);
  await ctx.close();
}

// A rewrite must never consume the last online message or delete its target
// while the replacement is still pending.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const key = 'chat_history_rewrite';
  const rows = [
    { mid: 'q', role: 'user', mode: 'date', text: '几点见？', time: 1 },
    { mid: 'a', role: 'assistant', mode: 'date', text: '桥头见。', time: 2 },
    { mid: 'online', role: 'assistant', text: '线上消息', time: 3 }
  ];
  await page.goto(BASE + '/chat/chat/chat-search.html?roleId=rewrite');
  await page.evaluate(({ key, rows }) => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'rewrite', name: '测试角色', persona: '喜欢散步。' }]));
    localStorage.setItem(key, JSON.stringify(rows));
  }, { key, rows });
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  const rewrite = async () => {
    await page.click('#writingBtn');
    const folder = page.locator('#writingPop details').filter({ has: page.locator('#actReroll') }).last();
    if (!await folder.evaluate(el => el.open)) await folder.locator('summary').first().click();
    await page.click('#actReroll');
    await page.waitForSelector('#dateSend:enabled');
  };
  await page.goto(BASE + '/chat/date/date.html?id=rewrite');
  await rewrite();
  assert.deepEqual(await read(), rows);
  await page.evaluate(() => {
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'fixture', model: 'fixture', baseUrl: 'https://scene.invalid/v1' }));
    localStorage.setItem('chat_worldbooks_rewrite', '{broken');
  });
  await rewrite();
  assert.deepEqual(await read(), rows);
  await page.evaluate(() => localStorage.removeItem('chat_worldbooks_rewrite'));
  let reply = '[记住:测试]';
  const calls = [];
  await page.route('https://scene.invalid/**', async route => {
    calls.push({ messages: route.request().postDataJSON().messages, pending: await read() });
    await route.fulfill({
      contentType: 'text/event-stream', headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + '\n\ndata: [DONE]\n\n'
    });
  });
  await rewrite();
  assert.deepEqual(await read(), rows);
  reply = '五点见。';
  await rewrite();
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.deepEqual(call.pending, rows);
    assert.doesNotMatch(JSON.stringify(call.messages), /桥头见|线上消息/);
  }
  await page.reload();
  assert.deepEqual(await read(), [rows[0], { ...rows[1], text: reply }, rows[2]]);
  await page.close();
}

// Another document can change the same history while this scene is cached
// or while an inline edit is still open.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const writer = await ctx.newPage();
  const page = await ctx.newPage();
  const key = 'chat_history_scene-return';
  const url = BASE + '/chat/date/date.html?id=scene-return';
  await writer.goto(BASE + '/chat/chat/chat-search.html?roleId=scene-return');
  const write = text => writer.evaluate(({key, text}) => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'scene-return', name: '测试角色' }]));
    localStorage.setItem(key, JSON.stringify([{mid: 'one', mode: 'date', role: 'assistant', time: 1, text}]));
  }, {key, text});
  await write('原始场景');
  await page.goto(url);
  await page.fill('#dateInput', '未发送的输入');
  await write('其他页面的更新');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
  assert.match(await page.innerText('#story'), /其他页面的更新/);
  assert.equal(await page.inputValue('#dateInput'), '未发送的输入');
  const edit = async text => {
    await page.locator('#story .p-ai').click({button: 'right'});
    await page.locator('.msg-ops').getByText('编辑').click();
    await page.fill('.edit-box textarea', text);
  };
  await edit('本页编辑');
  await write('另一页已保存');
  await page.click('.edit-box button:first-child');
  await page.waitForFunction(() => document.activeElement.matches('.edit-box textarea'));
  assert.equal(await page.inputValue('.edit-box textarea'), '本页编辑');
  assert.ok(await page.evaluate(() => {
    const toast = getComputedStyle(document.querySelector('#dateToast'));
    return toast.position === 'fixed' &&
      Number(toast.zIndex) > Number(getComputedStyle(document.querySelector('#dateForm')).zIndex);
  }), 'conflict feedback must remain visible above the composer');
  assert.equal(await writer.evaluate(key => JSON.parse(localStorage.getItem(key))[0].text, key), '另一页已保存');
  await page.click('.edit-box button:last-child');
  assert.match(await page.innerText('#story'), /另一页已保存/);
  await edit('确认后的编辑');
  await page.click('.edit-box button:first-child');
  await page.getByText('确认后的编辑', {exact:true}).waitFor();
  await page.reload();
  assert.match(await page.innerText('#story'), /确认后的编辑/);
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
