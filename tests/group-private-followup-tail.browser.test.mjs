// Same-turn DM receipts must not interrupt the next speaker or leak private text to them.
// A different history tail during the configured pause must still cancel the continuation.
import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const characters=[{id:'A', name:'林深', persona:'甲'},{id:'B', name:'苏白', persona:'乙'}];
const group={id:'P',name:'回执群',type:'group',owner:'me',members:characters.map(({id,name})=>({id,name})),
  settings:{autoTalkEnabled:true,autoTalkTotalRounds:3,autoTalkDelayMs:100,allowPrivateMessages:true}};
const secretA='单聊甲密文',secretB='单聊乙密文';
const responses=['公开一。[群私聊:A:'+secretA+']','公开二。[群私聊:B:'+secretB+']','公开三。'];
await withChatExt({authenticatedFixture:true,engine:process.env.ENGINE,characters,groups:[group],
  chatId:'P',chatName:group.name,chatType:'group',responses,defaultTextSnow:false},async ({page,send,requests})=>{
  await send('@林深 今天大家还好吗');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_P||'[]').some(x=>x.text==='公开三。'),null,{timeout:9000});
  const h=await page.evaluate(()=>JSON.parse(localStorage.chat_history_P));
  assert.deepEqual(h.filter(m=>m.role==='assistant'&&(!m.type||m.type==='text')).map(m=>m.memberId),['A','B','A']);
  assert.deepEqual(h.filter(m=>m.type==='group_private').map(m=>m.privateRoleId),['A','B']);
  assert.equal(requests.length,3);
  assert.ok(!JSON.stringify(h).includes(secretA)&&!JSON.stringify(h).includes(secretB));
  assert.ok(!JSON.stringify(requests.slice(1).map(r=>r.body)).includes(secretA));
  assert.ok(!JSON.stringify(requests.at(-1).body).includes(secretB));
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.privateFromGroup).length),1);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_B).filter(m=>m.privateFromGroup).length),1);
  console.log('PASS same-turn DM receipt admits exactly the next authorized speakers');
});

await withChatExt({authenticatedFixture:true,engine:process.env.ENGINE,characters,
  groups:[{...group,settings:{...group.settings,autoTalkDelayMs:1100}}],
  chatId:'P',chatName:group.name,chatType:'group',responses:['原来的消息。[群私聊:A:另一个秘密]'],defaultTextSnow:false},
async ({page,send,requests})=>{
  await send('@林深 说说看');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_P||'[]').some(x=>x.type==='group_private'));
  await page.evaluate(()=>{
    const key='chat_history_P',rows=JSON.parse(localStorage.getItem(key)), legitimate=rows.at(-1);
    // A newer genuine-looking DM receipt does not belong to the generating call.
    rows.push({...legitimate,mid:'externally-delivered-receipt',privateMessageId:'other-message'});
    localStorage.setItem(key,JSON.stringify(rows));
  });
  await page.waitForTimeout(1350);
  assert.equal(requests.length,1);
  console.log('PASS unrelated tail cancels followup');
});

await withChatExt({engine:process.env.ENGINE,characters,groups:[group],chatId:'P',chatName:group.name,
  chatType:'group',responses:['只回应首次。'],defaultTextSnow:false},async ({page,send,requests})=>{
  assert.equal(await page.locator('meta[name="mao-account-id"]').count(),0);
  await send('@林深 @苏白 大家好');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_P||'[]').some(m=>m.text==='只回应首次。'));
  await page.waitForTimeout(450);
  assert.equal(requests.length,1);
  console.log('PASS missing page identity never starts automatic or named followup');
});
