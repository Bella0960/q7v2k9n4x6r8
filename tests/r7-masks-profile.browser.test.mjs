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
  const authRoute=async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});};
  await context.route(server.origin+'/chat/**/*.html*',authRoute);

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

  // 1. Canonical editor and genuine independent identity initialization.
  const openEditor=async()=>{await page.goto(server.origin+'/profile/edit-profile.html');await page.locator('#p-editRecord.active').waitFor({timeout:15000});};
  const choose=async(name)=>{await page.locator('#p-editRecord .record-mask:has-text("SWITCH MASK")').click();await page.locator('#recordMaskManager .record-mask-line',{hasText:name}).locator('.record-mask-select').click();await page.locator('#recordMaskSwitch').waitFor();};
  const confirm=async(id,first=false)=>{await page.locator(first?'#recordMaskSwitch [data-history-owner="0"]':'#recordMaskSwitch button:has-text("确认切换")').click();await page.waitForURL('**/chat/v21/home.html');await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.maskId===id&&window.__MAO_ACCOUNT_SCOPE__.ready,id);await openEditor();};
  const savePersona=async(text)=>{await page.locator('#recordPersonaEntry').click();await page.locator('#recordPersonaField').fill(text);await page.locator('#recordPersonaForm button:has-text("SAVE")').click();};
  const saveProfile=async()=>{await page.locator('#p-editRecord header button:has-text("SAVE")').click();await page.locator('#p-me.active').waitFor();};
  const read=()=>page.evaluate(()=>({raw:JSON.parse(localStorage.myProfile),masks:JSON.parse(localStorage.user_masks),id:localStorage.active_mask_id}));
  await openEditor();
  const baseline=await page.evaluate(()=>MaskSystem.getActiveIdentity());
  assert.equal(baseline.maskId,'mask_a');assert.equal(baseline.profile.nickname,'甲昵称');assert.equal(baseline.profile.persona,'USER_PERSONA_ALPHA');assert.equal(baseline.profile.age,'21');assert.equal(baseline.profile.wechatId,'wx_alpha');
  await choose('设定乙');await confirm('mask_b',true);
  const switched=await read();
  assert.equal(switched.id,'mask_b');
  for(const [key,value] of Object.entries({nickname:'乙昵称',about:'USER_PERSONA_BETA',persona:'USER_PERSONA_BETA',sign:'乙签名',signature:'乙签名',gender:'男',birthday:'1998-03-04',age:'33',hobbies:'乙爱好',likes:'乙喜欢',dislikes:'乙讨厌',wechatId:'wx_beta',avatar:''}))assert.equal(switched.raw[key],value,'identity field '+key);
  assert.equal(JSON.stringify(switched.raw).includes('甲'),false);
  assert.equal('avatarUrl' in switched.raw,false);assert.equal('portrait' in switched.raw,false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ai_custom_characters')),null);
  assert.equal(await page.evaluate(async()=>await MaskSystem.applyMask('missing')),false);
  assert.equal((await read()).id,'mask_b');
  await choose('设定甲');await confirm('mask_a');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.ai_custom_characters)[0].id),'A');

  // 2. Edit own persona via the one real management entry, then explicitly clear it.
  await savePersona('USER_PERSONA_ALPHA_EDITED');await page.locator('#record-name').fill('甲昵称改');await page.locator('#record-bio').fill('甲签名改');await saveProfile();
  let stored=await read();
  assert.equal(stored.raw.persona,'USER_PERSONA_ALPHA_EDITED');assert.equal(stored.raw.signature,'甲签名改');
  const savedA=stored.masks.find(m=>m.id==='mask_a');assert.equal(savedA.persona,'USER_PERSONA_ALPHA_EDITED');assert.equal(savedA.nickname,'甲昵称改');assert.equal(savedA.sign,'甲签名改');
  assert.equal(JSON.stringify(stored.masks.find(m=>m.id==='mask_b')).includes('ALPHA'),false);
  await openEditor();await page.locator('#recordPersonaEntry').click();assert.equal(await page.locator('#recordPersonaField').inputValue(),'USER_PERSONA_ALPHA_EDITED');await page.locator('#recordPersonaField').fill('');await page.locator('#recordPersonaForm button:has-text("SAVE")').click();await page.locator('#record-bio').fill('');await saveProfile();
  await openEditor();stored=await read();
  assert.equal(stored.raw.persona,'');assert.equal(stored.raw.signature,'');assert.equal(stored.raw.signatureText,'');
  const clearedA=stored.masks.find(m=>m.id==='mask_a');assert.equal(clearedA.persona,'');assert.equal(clearedA.about,'');assert.equal(clearedA.sign,'');
  const effective=await page.evaluate(()=>MaskSystem.getEffectiveProfile());assert.equal(effective.persona,'');assert.equal(effective.about,'');
  assert.equal(JSON.stringify(stored).includes('USER_PERSONA_ALPHA'),false);assert.equal(stored.masks.find(m=>m.id==='mask_b').persona,'USER_PERSONA_BETA');

  // 3. Old management URL redirects to the canonical centered panel.
  await page.goto(server.origin+'/worldbook/mask/mask.html');await page.locator('#recordMaskManager').waitFor();
  assert.equal(await page.locator('#recordMaskManager .record-mask-line').count(),2);
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'设定乙'}).locator('.record-mask-select').click();await confirm('mask_b');
  const afterUi=await read();assert.equal(afterUi.raw.nickname,'乙昵称');assert.equal(afterUi.raw.age,'33');assert.equal(afterUi.raw.persona,'USER_PERSONA_BETA');assert.equal(JSON.stringify(afterUi.raw).includes('甲'),false);
  await page.reload();await page.locator('#p-editRecord.active').waitFor();assert.equal((await read()).id,'mask_b');assert.equal(await page.evaluate(()=>MaskSystem.getEffectiveProfile().nickname),'乙昵称');

  // 4. Cancel a switch without touching formal records; then confirm a full switch.
  await choose('设定甲');await page.locator('#recordMaskSwitch button:has-text("取消")').click();
  assert.equal((await read()).id,'mask_b');assert.equal((await read()).raw.nickname,'乙昵称');
  await page.locator('#recordMaskManager .record-mask-actions button').first().click();await choose('设定甲');await confirm('mask_a');
  const after=await read();assert.equal(after.raw.nickname,'甲昵称改');assert.equal(after.raw.age,'21');assert.equal(after.raw.hobbies,'甲爱好');assert.equal(after.raw.wechatId,'wx_alpha');assert.equal(JSON.stringify(after.raw).includes('乙'),false);
  assert.equal(await page.evaluate(()=>MaskSystem.getEffectiveProfile().age),'21');await page.reload();await page.locator('#p-editRecord.active').waitFor();assert.equal((await read()).id,'mask_a');assert.equal(await page.evaluate(()=>MaskSystem.getEffectiveProfile().nickname),'甲昵称改');

  // 5. Legacy one-mask migration in an independent synthetic context: do not
  // delete the protected directory from the currently active test account.
  const legacyContext=await browser.newContext({serviceWorkers:'block'});
  await legacyContext.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await legacyContext.route(server.origin+'/chat/**/*.html*',authRoute);
  await legacyContext.addInitScript(()=>{if(localStorage.getItem('__legacy_seed'))return;localStorage.setItem('__legacy_seed','1');localStorage.setItem('myProfile',JSON.stringify({nickname:'旧用户',avatar:'AV',about:'旧人设',age:'30'}));localStorage.setItem('user_masks',JSON.stringify([{id:'old1',name:'日常小桃',nickname:'旧面具昵称',avatar:'',persona:'旧面具人设'}]));});
  const legacyPage=await legacyContext.newPage();await legacyPage.goto(server.origin+'/profile/edit-profile.html');await legacyPage.locator('#p-editRecord.active').waitFor();
  const migrated=await legacyPage.evaluate(()=>({masks:MaskSystem.ensureDefault(),active:MaskSystem.getActiveId()}));
  assert.equal(migrated.masks.length,1);assert.equal(migrated.masks[0].name,'旧用户');assert.equal(migrated.masks[0].age,'30');assert.equal(migrated.active,'old1');
  await legacyPage.evaluate(()=>localStorage.setItem('myProfile',JSON.stringify({nickname:'旧用户',about:'',persona:'旧面具人设'})));
  assert.equal((await legacyPage.evaluate(()=>MaskSystem.getEffectiveProfile())).persona,'');
  await legacyContext.close();
  assert.deepEqual(errors, []);
  console.log('PASS R7 masks/profile/persona isolation and existing-entry switching');
} finally {
  await browser?.close();
  await server.close();
}
});
