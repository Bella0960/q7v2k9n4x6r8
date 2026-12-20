import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

async function openEditor(page) {
  await page.evaluate(()=>window.go('chatSettings'));
  const pane=page.locator('#p-chatSettings.active');
  await pane.waitFor();
  const mask=pane.locator('.setting-row').filter({hasText:/^面具/});
  const head=pane.locator('.folder-head').filter({hasText:'聊天工具'});
  if (!await head.evaluate(el=>el.parentElement.classList.contains('open'))) await head.tap();
  await mask.tap();
  await page.locator('#r21MaskEditor').waitFor();
}
async function save(page, text) {
  await page.locator('#r21SelfPersona').fill(text);
  await page.locator('#r21MaskEditor button').filter({hasText:'保存人设'}).tap();
  await page.getByText('人设已保存。',{exact:true}).waitFor();
}
async function switchTo(page, name) {
  await page.locator('#r21MaskEditor .setting-row').filter({hasText:name}).tap();
  await page.getByText('已切换面具。',{exact:true}).waitFor();
}
const storage=page=>page.evaluate(()=>({
  persona: JSON.parse(localStorage.myProfile).about,
  masks: JSON.parse(localStorage.user_masks),
  active: localStorage.active_mask_id,
  role: JSON.parse(localStorage.ai_custom_characters)[0]
}));

await withChatExt({viewport:{width:360,height:700},
 responses:['我看到你现在的设定了。','我看到另一个设定了。','现在只聊这句。']},async({page,send,requests})=>{
  const original=await storage(page);
  await openEditor(page);
  assert.match(await page.locator('#r21MaskEditor').innerText(),/当前身份：设定甲/);
  assert.equal(await page.locator('#r21SelfPersona').inputValue(),'USER_PERSONA_ALPHA_UNIQUE');
  await page.locator('#r21SelfPersona').fill('PERSONA_ALPHA_NEW');
  await page.locator('#r21MaskEditor .setting-row').filter({hasText:'设定乙'}).tap();
  await page.getByText('先保存这份人设，或关闭放弃未保存的修改。',{exact:true}).waitFor();
  assert.deepEqual(await storage(page),original);
  await save(page,'PERSONA_ALPHA_NEW');
  let changed=await storage(page);
  assert.deepEqual(changed.masks[1],original.masks[1]);
  assert.deepEqual(changed.role,original.role);
  assert.equal(changed.masks[0].about,'PERSONA_ALPHA_NEW');
  await page.locator('#r21MaskEditor .actions button').filter({hasText:'CLOSE'}).tap();
  await page.evaluate(()=>window.go('chat'));
  await send('这里用面具甲');
  await page.getByText('我看到你现在的设定了。',{exact:true}).waitFor();
  assert.match(requests[0].body.messages[0].content,/PERSONA_ALPHA_NEW/);
  assert.doesNotMatch(requests[0].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE/);

  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await openEditor(page);
  assert.equal(await page.locator('#r21SelfPersona').inputValue(),'PERSONA_ALPHA_NEW');
  await switchTo(page,'设定乙');
  assert.equal((await storage(page)).active,'mask_b');
  await page.locator('#r21MaskEditor .actions button').filter({hasText:'CLOSE'}).tap();
  await page.evaluate(()=>window.go('chat'));
  await send('这里用面具乙');
  await page.getByText('我看到另一个设定了。',{exact:true}).waitFor();
  assert.match(requests[1].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE/);
  assert.doesNotMatch(requests[1].body.messages[0].content,/PERSONA_ALPHA_NEW/);

  await openEditor(page);
  await save(page,'');
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await openEditor(page);
  assert.equal(await page.locator('#r21SelfPersona').inputValue(),'');
  await page.locator('#r21MaskEditor .actions button').filter({hasText:'CLOSE'}).tap();
  await page.evaluate(()=>window.go('chat'));
  await send('已清空人设');
  await page.getByText('现在只聊这句。',{exact:true}).waitFor();
  assert.doesNotMatch(requests[2].body.messages[0].content,/USER_PERSONA_BETA_UNIQUE|PERSONA_ALPHA_NEW/);
});
await withChatExt({extraSeed:{user_masks:[],active_mask_id:'',myProfile:{name:'我',about:''}},responses:['收到。']},async({page,send,requests})=>{
  await openEditor(page);
  await page.getByText('当前使用本人资料，还没有可切换的面具。',{exact:true}).waitFor();
  await save(page,'PERSONA_WITHOUT_MASK');
  assert.deepEqual((await storage(page)).masks,[]);
  await page.locator('#r21MaskEditor .actions button').filter({hasText:'CLOSE'}).tap();
  await page.evaluate(()=>window.go('chat'));
  await send('没有面具也能用本人设定');
  await page.getByText('收到。',{exact:true}).waitFor();
  assert.match(requests[0].body.messages[0].content,/PERSONA_WITHOUT_MASK/);
});
