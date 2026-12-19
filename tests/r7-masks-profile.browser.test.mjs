// 第七轮 P0-03 / P0-04：面具独立身份、切换清理旧字段、现有入口编辑与清空、刷新恢复。
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const A = {
  id: 'mask_a', name: '设定甲', nickname: '甲昵称', avatar: 'data:image/png;base64,AAA_A', persona: 'USER_PERSONA_ALPHA',
  sign: '甲签名', gender: '女', birthday: '2001-01-02', cover: 'data:image/png;base64,COVER_A', age: '21',
  hobbies: '甲爱好', likes: '甲喜欢', dislikes: '甲讨厌', wechatId: 'wx_alpha'
};
const B = {
  id: 'mask_b', name: '设定乙', nickname: '乙昵称', avatar: '', persona: 'USER_PERSONA_BETA',
  sign: '乙签名', gender: '男', birthday: '1998-03-04', cover: '', age: '33',
  hobbies: '乙爱好', likes: '乙喜欢', dislikes: '乙讨厌', wechatId: 'wx_beta'
};
const seedBase = () => ({
  myProfile: JSON.stringify({ ...A, about: A.persona, avatarUrl: A.avatar, portrait: A.avatar, signature: A.sign, signatureText: A.sign }),
  user_masks: JSON.stringify([A, B]),
  active_mask_id: 'mask_a'
});

test('R7 masks/profile/persona isolation and existing-entry switching', async () => {
  const server = await startPwaBuiltServer({ root: 'dist' });
  let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(({ seed }) => {
    if (localStorage.getItem('__r7_mask_seeded')) return;
    localStorage.setItem('__r7_mask_seeded', '1');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '角色甲设定', createdAt: 1 }]));
    localStorage.setItem('phone_groups', JSON.stringify([{ id: 'G', name: '测试群', groupName: '测试群', type: 'group', owner: 'me', members: [{ id: 'A', name: '林深' }], settings: {} }]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{ id: 'p1', name: 'mock', provider: 'custom', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'synthetic-key-r7', model: 'mock-model' }]));
    localStorage.setItem('api_active_profile', 'p1');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'synthetic-key-r7', model: 'mock-model', baseUrl: 'https://mock-maomao.test/v1' }));
    localStorage.setItem('sticker_libraries', '[]');
  }, { seed: seedBase() });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 180)));

  // 1. API 身份隔离：切换写入完整身份，清理上一面具遗留字段；无效 ID 不改状态
  await page.goto(server.origin + '/profile/edit-profile.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.MaskSystem && typeof MaskSystem.getActiveIdentity === 'function');
  const baseline = await page.evaluate(() => MaskSystem.getActiveIdentity());
  assert.equal(baseline.maskId, 'mask_a');
  assert.equal(baseline.profile.nickname, '甲昵称');
  assert.equal(baseline.profile.persona, 'USER_PERSONA_ALPHA');
  assert.equal(baseline.profile.age, '21');
  assert.equal(baseline.profile.wechatId, 'wx_alpha');
  const switched = await page.evaluate(() => {
    const ok = MaskSystem.applyMask('mask_b');
    return { ok, id: MaskSystem.getActiveId(), raw: JSON.parse(localStorage.getItem('myProfile')) };
  });
  assert.equal(switched.ok, true);
  assert.equal(switched.id, 'mask_b');
  for (const [key, value] of Object.entries({ nickname: '乙昵称', about: 'USER_PERSONA_BETA', persona: 'USER_PERSONA_BETA', sign: '乙签名', signature: '乙签名', gender: '男', birthday: '1998-03-04', age: '33', hobbies: '乙爱好', likes: '乙喜欢', dislikes: '乙讨厌', wechatId: 'wx_beta', avatar: '' })) {
    assert.equal(switched.raw[key], value, '切换到乙后 myProfile.' + key + ' 应为乙的资料');
  }
  assert.equal(JSON.stringify(switched.raw).includes('甲'), false, '切到乙后 myProfile 不得残留甲的资料');
  assert.equal('avatarUrl' in switched.raw, false);
  assert.equal('portrait' in switched.raw, false);
  const invalid = await page.evaluate(() => ({ ok: MaskSystem.applyMask('missing'), id: MaskSystem.getActiveId() }));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.id, 'mask_b');
  // 恢复甲并验证多面具隔离
  await page.evaluate(() => MaskSystem.applyMask('mask_a'));

  // 2. 已有入口 EDIT PROFILE：编辑并保存当前面具，清空本人设定后不被旧别名复活
  await page.goto(server.origin + '/profile/profile.html', { waitUntil: 'domcontentloaded' });
  await page.locator('a[href="edit-profile.html"]').click();
  await page.waitForSelector('#f-about', { timeout: 15000 });
  assert.equal(await page.inputValue('#f-about'), 'USER_PERSONA_ALPHA');
  await page.fill('#f-about', 'USER_PERSONA_ALPHA_EDITED');
  await page.fill('#f-nickname', '甲昵称改');
  await page.fill('#f-sign', '甲签名改');
  await page.click('#btnSave');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('myProfile') || '{}').about === 'USER_PERSONA_ALPHA_EDITED');
  await page.waitForFunction(() => location.pathname.endsWith('/profile/profile.html'), null, { timeout: 15000 });
  let stored = await page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('myProfile')), masks: JSON.parse(localStorage.getItem('user_masks')) }));
  assert.equal(stored.profile.persona, 'USER_PERSONA_ALPHA_EDITED');
  assert.equal(stored.profile.signature, '甲签名改');
  const savedA = stored.masks.find(m => m.id === 'mask_a');
  assert.equal(savedA.persona, 'USER_PERSONA_ALPHA_EDITED');
  assert.equal(savedA.nickname, '甲昵称改');
  assert.equal(savedA.sign, '甲签名改');
  assert.equal(JSON.stringify(stored.masks.find(m => m.id === 'mask_b')).includes('ALPHA'), false, '编辑甲不得覆盖乙');

  await page.locator('a[href="edit-profile.html"]').click();
  await page.waitForSelector('#f-about');
  assert.equal(await page.inputValue('#f-about'), 'USER_PERSONA_ALPHA_EDITED');
  await page.fill('#f-about', '');
  await page.fill('#f-sign', '');
  await page.click('#btnSave');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('myProfile') || '{}').about === '');
  await page.waitForFunction(() => location.pathname.endsWith('/profile/profile.html'), null, { timeout: 15000 });
  await page.goto(server.origin + '/profile/edit-profile.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.MaskSystem && typeof MaskSystem.getEffectiveProfile === 'function');
  stored = await page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('myProfile')), masks: JSON.parse(localStorage.getItem('user_masks')), effective: MaskSystem.getEffectiveProfile() }));
  assert.equal(stored.profile.persona, '');
  assert.equal(stored.profile.signature, '');
  assert.equal(stored.profile.signatureText, '');
  const clearedA = stored.masks.find(m => m.id === 'mask_a');
  assert.equal(clearedA.persona, '');
  assert.equal(clearedA.about, '');
  assert.equal(clearedA.sign, '');
  assert.equal(stored.effective.persona, '');
  assert.equal(stored.effective.about, '');
  assert.equal(JSON.stringify(stored).includes('USER_PERSONA_ALPHA'), false, '清空后旧本人设定不得残留');
  // 乙保持独立
  assert.equal(stored.masks.find(m => m.id === 'mask_b').persona, 'USER_PERSONA_BETA');

  // 3. 已有面具管理页：切换后刷新保持；编辑当前面具同步
  await page.evaluate(() => MaskSystem.applyMask('mask_a'));
  await page.goto(server.origin + '/worldbook/mask/mask.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mask-row', { timeout: 15000 });
  assert.equal(await page.locator('.mask-row').count(), 2);
  await page.locator('.mask-row').filter({ hasText: '设定乙' }).click();
  await page.waitForFunction(() => localStorage.getItem('active_mask_id') === 'mask_b');
  const afterUiSwitch = await page.evaluate(() => JSON.parse(localStorage.getItem('myProfile')));
  assert.equal(afterUiSwitch.nickname, '乙昵称');
  assert.equal(afterUiSwitch.age, '33');
  assert.equal(afterUiSwitch.persona, 'USER_PERSONA_BETA');
  assert.equal(JSON.stringify(afterUiSwitch).includes('甲'), false);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mask-row');
  assert.equal(await page.evaluate(() => MaskSystem.getActiveId()), 'mask_b');
  assert.equal(await page.evaluate(() => MaskSystem.getEffectiveProfile().nickname), '乙昵称');

  // 4. r21 ME → EDIT RECORD → SWITCH MASK：取消不改正式数据；保存后完整切换（含非表单字段）且不串账号
  await page.goto(server.origin + '/chat/v21/r21.html?chat=A&name=' + encodeURIComponent('林深') + '&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 15000 });
  await page.evaluate(() => window.go('me'));
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  await page.evaluate(() => window.editProfile());
  await page.locator('#p-editRecord.active').waitFor({ timeout: 15000 });
  assert.equal(await page.inputValue('#record-name'), '乙昵称');
  await page.locator('#p-editRecord .record-mask:has-text("SWITCH MASK")').click();
  await page.locator('#overlay.active [onclick*="saveRecordMask"]').first().waitFor({ state: 'visible', timeout: 15000 });
  const rowsText = await page.locator('#overlay').innerText();
  assert.match(rowsText, /设定甲/);
  assert.match(rowsText, /设定乙/);
  assert.match(rowsText, /CURRENT/);
  // 选甲后取消（直接关闭浮层，不保存）
  await page.locator('#overlay .list-row, #overlay [onclick*="saveRecordMask"]').filter({ hasText: '设定甲' }).click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => MaskSystem.getActiveId()), 'mask_b', '未保存的面具选择不得立即切换正式身份');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('myProfile')).nickname), '乙昵称');
  // 再选甲并保存
  await page.locator('#p-editRecord .record-mask:has-text("SWITCH MASK")').click();
  await page.locator('#overlay.active [onclick*="saveRecordMask"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#overlay [onclick*="saveRecordMask"]').filter({ hasText: '设定甲' }).click();
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => MaskSystem.getActiveId()), 'mask_b', '点选自身仍只是草稿');
  await page.locator('#p-editRecord header button', { hasText: 'SAVE' }).click();
  await page.waitForFunction(() => localStorage.getItem('active_mask_id') === 'mask_a');
  const afterR21 = await page.evaluate(() => ({ raw: JSON.parse(localStorage.getItem('myProfile')), eff: MaskSystem.getEffectiveProfile(), active: MaskSystem.getActiveId() }));
  assert.equal(afterR21.active, 'mask_a');
  assert.equal(afterR21.raw.nickname, '甲昵称改');
  assert.equal(afterR21.raw.age, '21');
  assert.equal(afterR21.raw.hobbies, '甲爱好');
  assert.equal(afterR21.raw.wechatId, 'wx_alpha');
  assert.equal('乙爱好' in afterR21.raw, false, 'EDIT RECORD 切换后不得残留乙的年龄/爱好等资料');
  assert.equal(JSON.stringify(afterR21.raw).includes('乙'), false);
  assert.equal(afterR21.eff.age, '21');
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-chat.active').waitFor({ timeout: 15000 });
  await page.evaluate(() => window.go('me'));
  await page.locator('#p-me.active').waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => MaskSystem.getActiveId()), 'mask_a', '刷新后保持激活面具');
  assert.equal(await page.evaluate(() => MaskSystem.getEffectiveProfile().nickname), '甲昵称改');

  // 5. 旧版数据迁移：旧默认面具名迁移且不丢已保存资料；单面具可清空 about 且不回退旧人设
  const legacyPage = await context.newPage();
  await legacyPage.goto(server.origin + '/profile/edit-profile.html', { waitUntil: 'domcontentloaded' });
  const migrated = await legacyPage.evaluate(() => {
    localStorage.removeItem('user_masks'); localStorage.removeItem('active_mask_id');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '旧用户', avatar: 'AV', about: '旧人设', age: '30' }));
    localStorage.setItem('user_masks', JSON.stringify([{ id: 'old1', name: '日常小桃', nickname: '旧面具昵称', avatar: '', persona: '旧面具人设' }]));
    const masks = MaskSystem.ensureDefault();
    return { masks, active: MaskSystem.getActiveId() };
  });
  assert.equal(migrated.masks.length, 1);
  assert.equal(migrated.masks[0].name, '旧用户');
  assert.equal(migrated.masks[0].age, '30');
  assert.equal(migrated.active, 'old1');
  await legacyPage.evaluate(() => { localStorage.setItem('myProfile', JSON.stringify({ nickname: '旧用户', about: '', persona: '旧面具人设' })); });
  const singleEff = await legacyPage.evaluate(() => MaskSystem.getEffectiveProfile());
  assert.equal(singleEff.persona, '', '单面具时显式清空 about 不得回退旧 persona');
  await legacyPage.close();

  assert.deepEqual(errors, []);
  console.log('PASS R7 masks/profile/persona isolation and existing-entry switching');
} finally {
  await browser?.close();
  await server.close();
}
});
