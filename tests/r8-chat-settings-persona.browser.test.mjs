import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

async function openEditor(page) {
  await page.evaluate(()=>window.go('chatSettings'));
  const pane=page.locator('#p-chatSettings.active');await pane.waitFor();
  const mask=pane.locator('.setting-row').filter({hasText:/^面具/});
  const head=pane.locator('.folder-head').filter({hasText:'聊天工具'});
  if(!await head.evaluate(el=>el.parentElement.classList.contains('open')))await head.tap();
  await mask.tap();
  await page.locator('#recordMaskManager').waitFor();
  await page.locator('#recordMaskManager .record-mask-actions button').first().tap();
  await page.locator('#p-editRecord.active').waitFor();
  await page.locator('#recordPersonaEntry').tap();await page.locator('#recordPersonaField').waitFor();
}
async function saveDraft(page,text){
 await page.locator('#recordPersonaField').fill(text);await page.locator('#recordPersonaForm button:has-text("SAVE")').tap();
}
async function save(page,text){
 await saveDraft(page,text);await page.locator('#p-editRecord header button:has-text("SAVE")').tap();await page.locator('#p-me.active').waitFor();
}
async function enterRecord(page,server){
 await page.goto(server.origin+'/chat/v21/r21.html?page=editRecord&fromRoot=me');await page.locator('#p-editRecord.active').waitFor();
}
async function openChat(page,server){
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('林深')+'&type=role');await page.locator('#p-chat.active').waitFor();
}
const storage=page=>page.evaluate(()=>({persona:JSON.parse(localStorage.myProfile).about,masks:JSON.parse(localStorage.user_masks),active:localStorage.active_mask_id,role:JSON.parse(localStorage.ai_custom_characters||'[]')[0]||null}));

await withChatExt({viewport:{width:360,height:700},authenticatedFixture:true,
 responses:['我看到你现在的设定了。','我看到另一个设定了。','现在只聊这句。']},async({page,send,requests,server})=>{
  const original=await storage(page);
  await openEditor(page);
  assert.equal(await page.locator('#recordPersonaField').inputValue(),'USER_PERSONA_ALPHA_UNIQUE');
  await saveDraft(page,'PERSONA_ALPHA_NEW');
  await page.locator('#p-editRecord .record-mask:has-text("SWITCH MASK")').tap();
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'设定乙'}).locator('.record-mask-select').tap();
  await page.getByText('请先保存当前资料，或返回放弃未保存的修改。',{exact:true}).waitFor();
  assert.deepEqual(await storage(page),original);
  await page.locator('#recordMaskManager .record-mask-actions button').first().tap();
  await page.locator('#p-editRecord header button:has-text("SAVE")').tap();await page.locator('#p-me.active').waitFor();
  let changed=await storage(page);
  assert.deepEqual(changed.masks[1],original.masks[1]);assert.deepEqual(changed.role,original.role);assert.equal(changed.masks[0].about,'PERSONA_ALPHA_NEW');
  await openChat(page,server);await send('这里用面具甲');await page.getByText('我看到你现在的设定了。',{exact:true}).waitFor();
  assert.match(requests[0].body.messages[0].content,/PERSONA_ALPHA_NEW/);assert.doesNotMatch(requests[0].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE/);
  await page.reload();await page.locator('#p-chat.active').waitFor();await openEditor(page);
  assert.equal(await page.locator('#recordPersonaField').inputValue(),'PERSONA_ALPHA_NEW');
  await page.locator('#recordPersonaForm button:has-text("CANCEL")').tap();
  await page.locator('#p-editRecord .record-mask:has-text("SWITCH MASK")').tap();
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'设定乙'}).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch [data-history-owner="0"]').tap();
  await page.waitForURL('**/chat/v21/home.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.maskId==='mask_b'&&window.__MAO_ACCOUNT_SCOPE__.ready);
  assert.equal((await storage(page)).active,'mask_b');assert.equal((await storage(page)).role,null);
  // Create an independent role with the same test ID and configure only the
  // synthetic model endpoint in this new identity, not the previous history.
  await page.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'林深',persona:'CHARACTER_PERSONA_BETA',createdAt:1}]));const p={id:'p1',name:'mock',provider:'custom',baseUrl:'https://mock-maomao.test/v1',apiKey:'synthetic-key-r7-ai',model:'mock-model'};localStorage.setItem('api_profiles_v1',JSON.stringify([p]));localStorage.setItem('api_active_profile','p1');localStorage.setItem('api_settings',JSON.stringify(p));});
  await openChat(page,server);await send('这里用面具乙');await page.getByText('我看到另一个设定了。',{exact:true}).waitFor();
  assert.match(requests[1].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE/);assert.doesNotMatch(requests[1].body.messages[0].content,/PERSONA_ALPHA_NEW/);
  assert.doesNotMatch(JSON.stringify(requests[1].body.messages),/这里用面具甲/);
  await openEditor(page);await save(page,'');await openChat(page,server);await page.reload();await page.locator('#p-chat.active').waitFor();await openEditor(page);
  assert.equal(await page.locator('#recordPersonaField').inputValue(),'');
  await page.locator('#recordPersonaForm button:has-text("CANCEL")').tap();await openChat(page,server);
  await send('已清空人设');await page.getByText('现在只聊这句。',{exact:true}).waitFor();
  assert.doesNotMatch(requests[2].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE|PERSONA_ALPHA_NEW/);
});
await withChatExt({authenticatedFixture:true,extraSeed:{user_masks:[],active_mask_id:'',myProfile:{name:'我',about:''}},responses:['收到。']},async({page,send,requests,server})=>{
  await openEditor(page);assert.equal(await page.locator('#recordPersonaField').inputValue(),'');
  await save(page,'PERSONA_WITHOUT_MASK');
  const state=await storage(page);assert.equal(state.masks.length,1);assert.equal(state.masks[0].persona,'PERSONA_WITHOUT_MASK');
  await openChat(page,server);await send('没有面具也能用本人设定');await page.getByText('收到。',{exact:true}).waitFor();
  assert.match(requests[0].body.messages[0].content,/PERSONA_WITHOUT_MASK/);
});
