// 第六轮 P0-07：ME → EDIT RECORD 正式资料回填、编辑、头像/封面、面具切换、保存与刷新恢复
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const svg = label => `data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Ctext%3E${label}%3C/text%3E%3Csvg%3E`;
const OLD_AVATAR = svg('OLD_AVATAR'), OLD_COVER = svg('OLD_COVER');
const WORK_AVATAR = svg('WORK_AVATAR'), WORK_COVER = svg('WORK_COVER');
const MASK1 = { id: 'm1', name: '日常设定', nickname: '旧昵称', avatar: OLD_AVATAR, persona: '人设一', sign: '旧简介', gender: '女', birthday: '2000-01-02', cover: OLD_COVER };
const MASK2 = { id: 'm2', name: '工作设定', nickname: '工作昵称', avatar: WORK_AVATAR, persona: '人设二', sign: '工作简介', gender: '男', birthday: '1999-09-09', cover: WORK_COVER };
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  const ios = process.env.PROFILE_ENGINE === 'webkit';
  browser = ios ? await webkit.launch() : await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  let context = await browser.newContext({ ...(ios ? devices['iPhone 13'] : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.route(server.origin+'/chat/**/*.html*',async route=>{const response=await route.fetch();const tags='<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>';await route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});});
  await context.addInitScript(({ m1, m2, oldAvatar, oldCover }) => {
    if (!localStorage.getItem('__r6_me_seed')) {
      localStorage.setItem('__r6_me_seed', '1');
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '角色A', persona: '角色人设', avatar: 'role-avatar.png' }]));
      localStorage.setItem('myProfile', JSON.stringify({
        nickname: '旧昵称', name: '旧昵称', sign: '旧简介', signature: '旧简介', signatureText: '旧简介',
        about: '人设一', gender: '女', birthday: '2000-01-02', avatar: oldAvatar, avatarUrl: oldAvatar, cover: oldCover,
        wechatId: '@old_me', age: '25'
      }));
      localStorage.setItem('user_masks', JSON.stringify([m1, m2]));
      localStorage.setItem('active_mask_id', 'm1');
    }
  }, { m1: MASK1, m2: MASK2, oldAvatar: OLD_AVATAR, oldCover: OLD_COVER });
  let page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const json = key => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);

  await page.goto(server.origin + '/chat/v21/r21.html?page=me', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#p-me .me-portrait .name').innerText(), '旧昵称');
  // The real archive keeps the Chinese labels and both visual indices on one row center at phone/tablet widths.
  for (const width of [360, 390, 412, 600, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const rows = await page.locator('#p-me .timeline > .archive-link, #p-me .timeline > .folder > .folder-head').evaluateAll(items => items.map(el => {
      const group = el.matches('.folder-head');
      const label = el.querySelector(group ? '.folder-title' : '.label');
      const english = el.querySelector(group ? '.folder-title small:last-child' : 'span:first-child > .mono');
      const number = el.querySelector(group ? '.folder-title small:first-child' : ':scope > .mono');
      const mid = node => node.getBoundingClientRect().top + node.getBoundingClientRect().height / 2;
      const dot = getComputedStyle(group ? el.parentElement : el, '::before');
      const dotMid = el.getBoundingClientRect().top + parseFloat(dot.top) + parseFloat(dot.height) / 2;
      return [mid(label), mid(english), mid(number), dotMid];
    }));
    assert.equal(rows.length, 5);
    for (const row of rows) assert.ok(Math.max(...row) - Math.min(...row) <= 2, `unaligned archive row at ${width}: ${row}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const personal = page.locator('#p-me .timeline > .folder').filter({ hasText: '个人功能' });
  assert.equal(await personal.locator('.folder-sign').count(), 0);
  assert.equal(await personal.locator('.folder-title small').first().innerText(), '07');
  await personal.locator('.folder-head').tap();
  await personal.locator('.drawer .setting-row').first().waitFor({ state: 'visible' });
  await personal.locator('.folder-head').tap();
  assert.equal(await personal.evaluate(el => el.classList.contains('open')), false);
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await page.locator('#p-editRecord.active').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#record-name').inputValue(), '旧昵称');
  assert.equal(await page.locator('#record-bio').inputValue(), '旧简介');
  assert.equal(await page.locator('#record-sex').inputValue(), '女');
  assert.equal(await page.locator('#record-dob').inputValue(), '2000-01-02');
  const portraitBg = () => page.locator('#recordPortrait').evaluate(el => el.style.backgroundImage);
  const coverBg = () => page.locator('#recordCover').evaluate(el => el.style.backgroundImage);
  assert.ok((await portraitBg()).includes('OLD_AVATAR'), '头像必须回填正式 myProfile 头像');
  assert.ok((await coverBg()).includes('OLD_COVER'), '封面必须回填正式 myProfile 封面');

  // 取消修改不落盘；重新进入恢复正式值
  await page.locator('#record-name').fill('临时草稿名称');
  await page.locator('#record-bio').fill('临时草稿简介');
  await page.locator('#p-editRecord header.nav button', { hasText: 'BACK' }).tap();
  await page.locator('#p-me.active').waitFor({ timeout: 5000 });
  assert.equal((await json('myProfile')).nickname, '旧昵称');
  assert.equal((await json('myProfile')).sign, '旧简介');
  assert.deepEqual(await json('user_masks'), [MASK1, MASK2]);
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await page.locator('#p-editRecord.active').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#record-name').inputValue(), '旧昵称');
  assert.equal(await page.locator('#record-bio').inputValue(), '旧简介');

  // [ SWITCH MASK ] 显示真实面具，不显示旧样机占位项；切换确认取消不修改任何正式数据
  await page.locator('#p-editRecord button.record-mask', { hasText: 'SWITCH MASK' }).tap();
  await page.locator('#overlay.active').waitFor({ timeout: 5000 });
  const maskOverlay = await page.locator('#overlayContent').innerText();
  const overlayPaint = () => page.locator('#overlay').evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.backdropFilter || s.webkitBackdropFilter]; });
  const maskPaint = await overlayPaint();
  assert.match(maskPaint[1], /blur/);
  assert.ok(maskOverlay.includes('日常设定') && maskOverlay.includes('工作设定'), '面具浮层应列出真实 user_masks');
  for (const fake of ['默认身份', '观测站档案', '无面具', '样机']) assert.equal(maskOverlay.includes(fake), false, '不得出现旧占位 ' + fake);
  await page.locator('#recordMaskManager .record-mask-line', { hasText: '工作设定' }).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch').waitFor();
  await page.locator('#recordMaskSwitch button', {hasText:'取消'}).tap();
  await page.locator('#recordMaskManager').waitFor();
  await page.locator('#recordMaskManager .record-mask-actions button').first().tap();
  await page.locator('#overlay').waitFor({ state:'hidden' });
  assert.equal(await page.locator('#record-name').inputValue(), '旧昵称');
  assert.equal(await page.locator('#record-bio').inputValue(), '旧简介');
  await page.locator('#p-editRecord header.nav button', { hasText: 'BACK' }).tap();
  await page.locator('#p-me.active').waitFor({ timeout: 5000 });
  assert.equal((await json('myProfile')).nickname, '旧昵称');
  assert.equal(await page.evaluate(() => localStorage.getItem('active_mask_id')), 'm1');
  assert.deepEqual(await json('user_masks'), [MASK1, MASK2]);

  // 编辑当前面具资料 + 头像 + 封面并保存
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await page.locator('#p-editRecord.active').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#record-name').inputValue(), '旧昵称');
  await page.locator('#record-name').fill('日常新昵称');
  await page.locator('#record-bio').fill('日常新简介');
  await page.locator('#record-sex').fill('女');
  await page.locator('#record-dob').fill('2004-08-01');
  const personaEntry = page.locator('#recordPersonaEntry');
  const personaField = page.locator('#recordPersonaField');
  const before = await page.locator('#recordCover').boundingBox();
  await personaEntry.tap();
  await personaField.waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'recordPersonaField', null, { timeout: 4500 });
  assert.deepEqual(await overlayPaint(), maskPaint, 'personas use the same background treatment as the mask chooser');
  const during = await page.locator('#recordCover').boundingBox();
  assert.equal(during.height, before.height, 'persona editor must not resize the existing cover or accordion');
  assert.equal(await personaField.inputValue(), '人设一');
  await personaField.fill('不保存的人设');
  await page.locator('#recordPersonaForm button', { hasText: 'CANCEL' }).tap();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal((await json('myProfile')).about, '人设一');
  await personaEntry.tap();
  assert.equal(await personaField.inputValue(), '人设一');
  await personaField.fill('日常新设定');
  await page.locator('#recordPersonaForm button', { hasText: 'SAVE' }).tap();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal((await json('myProfile')).about, '人设一', 'saving overlay must not save the EDIT RECORD draft early');
  const [avatarChooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#recordPortrait').tap()]);
  await avatarChooser.setFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => /^url\("?data:image\/jpeg/.test(document.getElementById('recordPortrait').style.backgroundImage), null, { timeout: 5000 });
  const [coverChooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#p-editRecord .record-cover-actions .record-mask').tap()]);
  await coverChooser.setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => /^url\("?data:image\/jpeg/.test(document.getElementById('recordCover').style.backgroundImage), null, { timeout: 5000 });
  await page.locator('#p-editRecord header.nav button', { hasText: '[ SAVE ]' }).tap();
  await page.locator('#p-me.active').waitFor({ timeout: 5000 });
  await page.waitForTimeout(350);
  assert.equal(await page.locator('#p-me .me-portrait .name').innerText(), '日常新昵称');
  assert.equal(await page.locator('#p-me .me-portrait .bio').innerText(), '日常新简介');
  assert.match(await page.locator('#p-me .me-portrait .sheet-photo').evaluate(el => el.style.backgroundImage), /data:image\/jpeg/);

  const p1 = await json('myProfile');
  assert.equal(p1.nickname, '日常新昵称');
  assert.equal(p1.name, '日常新昵称');
  assert.equal(p1.sign, '日常新简介');
  assert.equal(p1.signature, '日常新简介');
  assert.equal(p1.signatureText, '日常新简介');
  assert.equal(p1.gender, '女');
  assert.equal(p1.sex, '女');
  assert.equal(p1.birthday, '2004-08-01');
  assert.equal(p1.dob, '2004-08-01');
  assert.equal(p1.about, '日常新设定');
  assert.equal(p1.persona, '日常新设定');
  assert.equal(p1.wechatId, '@old_me');
  assert.equal(p1.age, '25');
  assert.match(p1.avatar, /^data:image\/jpeg/);
  assert.equal(p1.avatarUrl, p1.avatar);
  assert.match(p1.cover, /^data:image\/jpeg/);
  const masks1 = await json('user_masks');
  assert.equal(masks1[0].nickname, '日常新昵称');
  assert.equal(masks1[0].sign, '日常新简介');
  assert.equal(masks1[0].gender, '女');
  assert.equal(masks1[0].birthday, '2004-08-01');
  assert.equal(masks1[0].avatar, p1.avatar);
  assert.equal(masks1[0].cover, p1.cover);
  assert.equal(masks1[0].persona, '日常新设定');
  assert.deepEqual(masks1[1], MASK2, '保存当前面具不得改写其他面具');
  assert.equal(await page.evaluate(() => localStorage.getItem('active_mask_id')), 'm1');
  assert.deepEqual(await json('ai_custom_characters'), [{ id: 'A', name: '角色A', persona: '角色人设', avatar: 'role-avatar.png' }], '不得误写聊天角色数据');

  // 刷新后 ME 与 EDIT RECORD 仍显示正式资料
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#p-me .me-portrait .name').innerText(), '日常新昵称');
  assert.equal(await page.locator('#p-me .me-portrait .bio').innerText(), '日常新简介');
  assert.match(await page.locator('#p-me .me-portrait .sheet-photo').evaluate(el => el.style.backgroundImage), /data:image\/jpeg/);
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await page.locator('#p-editRecord.active').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#record-name').inputValue(), '日常新昵称');
  assert.equal(await page.locator('#record-bio').inputValue(), '日常新简介');
  assert.equal(await page.locator('#record-sex').inputValue(), '女');
  assert.equal(await page.locator('#record-dob').inputValue(), '2004-08-01');
  assert.match(await portraitBg(), /^url\("?data:image\/jpeg/);
  assert.match(await coverBg(), /^url\("?data:image\/jpeg/);

  await personaEntry.tap();
  assert.equal(await personaField.inputValue(), '日常新设定', 'persona must survive reload');
  await page.locator('#recordPersonaForm button', { hasText: 'CANCEL' }).tap();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  // 切换到第二个面具并保存：只更新第二个面具及当前正式资料，第一个保持不变
  await page.locator('#p-editRecord button.record-mask', { hasText: 'SWITCH MASK' }).tap();
  await page.locator('#overlay.active').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#recordMaskManager .record-mask-actions button').first().innerText(), '[ 关闭 ]');
  assert.equal(await page.locator('#recordMaskManager .record-mask-line', { hasText: '日常设定' }).locator('.record-mask-select').innerText(), '[ CURRENT ]');
  const openAfterSwitch=async id=>{
    await page.waitForURL('**/chat/v21/home.html');
    await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.maskId===id,id);
    await page.locator('#p-home.active .tabs button',{hasText:/^ME$/}).tap();
    await page.locator('#p-me.active [data-personal-record-entry]').tap();
    await page.locator('#p-editRecord.active').waitFor();
  };
  await page.locator('#recordMaskManager .record-mask-line', { hasText: '工作设定' }).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch [data-history-owner="0"]').tap();
  await openAfterSwitch('m2');
  assert.equal(await page.locator('#record-name').inputValue(), '工作昵称');
  assert.equal(await page.locator('#record-bio').inputValue(), '工作简介');
  assert.ok((await portraitBg()).includes('WORK_AVATAR'));
  assert.ok((await coverBg()).includes('WORK_COVER'));
  await page.locator('#record-name').fill('工作新昵称');
  await page.locator('#record-bio').fill('工作新简介');
  await page.locator('#record-sex').fill('男');
  await page.locator('#record-dob').fill('1998-08-08');
  await page.locator('#p-editRecord header.nav button', { hasText: '[ SAVE ]' }).tap();
  await page.locator('#p-me.active').waitFor({ timeout: 5000 });
  await page.waitForTimeout(350);
  assert.equal(await page.locator('#p-me .me-portrait .name').innerText(), '工作新昵称');
  assert.equal(await page.locator('#p-me .me-portrait .bio').innerText(), '工作新简介');
  assert.equal(await page.evaluate(() => localStorage.getItem('active_mask_id')), 'm2');
  const p2 = await json('myProfile');
  assert.equal(p2.nickname, '工作新昵称');
  assert.equal(p2.sign, '工作新简介');
  assert.equal(p2.gender, '男');
  assert.equal(p2.birthday, '1998-08-08');
  assert.equal(p2.about, '人设二');
  assert.equal(p2.avatar, WORK_AVATAR);
  assert.equal(p2.cover, WORK_COVER);
  const masks2 = await json('user_masks');
  assert.equal(masks2[1].nickname, '工作新昵称');
  assert.equal(masks2[1].sign, '工作新简介');
  assert.equal(masks2[1].gender, '男');
  assert.equal(masks2[1].birthday, '1998-08-08');
  assert.equal(masks2[1].persona, '人设二');
  assert.equal(masks2[0].nickname, '日常新昵称');
  assert.equal(masks2[0].sign, '日常新简介');
  assert.equal(masks2[0].gender, '女');
  assert.equal(masks2[0].birthday, '2004-08-01');
  assert.equal(masks2[0].avatar, p1.avatar);
  assert.equal(masks2[0].cover, p1.cover);
  assert.equal(await json('ai_custom_characters'),null,'第二面具不能看到原角色');
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await page.locator('#p-editRecord button.record-mask', { hasText: 'SWITCH MASK' }).tap();
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'日常设定'}).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch button',{hasText:'确认切换'}).tap();
  await openAfterSwitch('m1');
  assert.deepEqual(await json('ai_custom_characters'),[{id:'A',name:'角色A',persona:'角色人设',avatar:'role-avatar.png'}]);
  assert.equal((await json('myProfile')).nickname,'日常新昵称');
  // Independently reproduce the one-mask starting state in a fresh synthetic
  // browser context rather than deleting an existing history owner's directory.
  await context.close();
  context=await browser.newContext({...(ios?devices['iPhone 13']:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}),serviceWorkers:'block'});
  await context.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await context.route(server.origin+'/chat/**/*.html*',async route=>{const response=await route.fetch();const tags='<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>';await route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});});
  await context.addInitScript(({m})=>{if(localStorage.getItem('__r6_single_seed'))return;localStorage.setItem('__r6_single_seed','1');localStorage.setItem('user_masks',JSON.stringify([m]));localStorage.setItem('active_mask_id',m.id);localStorage.setItem('myProfile',JSON.stringify({...m,about:m.persona}));},{m:masks2[1]});
  page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.origin+'/chat/v21/r21.html?page=me');
  await page.locator('#p-me.active').getByRole('button',{name:'[ 个人资料 ]',exact:true}).tap();
  await page.locator('#p-editRecord.active').waitFor();
  const maskEntry = page.locator('#p-editRecord button.record-mask', { hasText: 'SWITCH MASK' });
  const addMask = page.getByRole('button', { name: '新增面具' });
  await maskEntry.tap();
  assert.equal(await page.locator('#recordMaskManager .record-mask-line').count(), 1);
  await addMask.tap();
  await page.locator('#recordMaskName').fill('不保存的身份');
  await page.locator('#recordMaskForm button', { hasText: 'CANCEL' }).tap();
  assert.equal((await json('user_masks')).length, 1);
  await addMask.tap();
  await page.locator('#recordMaskName').fill('新面具');
  await page.locator('#recordMaskForm button', { hasText: 'SAVE' }).tap();
  assert.equal(await page.locator('#recordMaskManager .record-mask-line').count(), 2);
  const newMask = (await json('user_masks')).find(mask => mask.name === '新面具');
  assert.ok(newMask.id && newMask.id !== 'm2');
  assert.equal(await page.evaluate(() => MaskSystem.getActiveId()), 'm2', 'creation must not override active identity');
  await page.locator('#recordMaskManager .record-mask-line', { hasText: '新面具' }).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch [data-history-owner="0"]').tap();
  await openAfterSwitch(newMask.id);
  assert.equal(await page.locator('#record-name').inputValue(), '新面具');
  assert.equal(await portraitBg(), 'none');
  await page.locator('#p-editRecord header.nav button', { hasText: '[ SAVE ]' }).tap();
  await page.locator('#p-me.active').waitFor({ timeout: 5000 });
  assert.equal((await json('myProfile')).avatar, '');
  assert.equal((await json('myProfile')).cover, '');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => [window.__MAO_ACCOUNT_SCOPE__.maskId,localStorage.getItem('active_mask_id')]), [newMask.id,newMask.id]);
  await page.locator('#p-me').getByRole('button', { name: '[ 个人资料 ]', exact: true }).tap();
  await maskEntry.tap();
  await page.locator('#recordMaskManager .record-mask-line', { hasText: '工作设定' }).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch button',{hasText:'确认切换'}).tap();
  await openAfterSwitch('m2');
  assert.ok((await portraitBg()).includes('WORK_AVATAR'));
  assert.equal(await page.locator('#record-name').inputValue(), '工作新昵称');
  assert.deepEqual(errors, []);
  console.log('PASS R6 ME profile formal backfill/edit/mask/save/persist');
} finally {
  await browser?.close();
  await server.close();
}
