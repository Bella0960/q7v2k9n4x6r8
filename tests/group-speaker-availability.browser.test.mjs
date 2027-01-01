// Real signed R21 page, synthetic characters and mock provider only.
// Missing/blocked members must not consume a request, and a stale in-flight
// turn must not publish text, private receipts or moderation actions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {withChatExt} from './helpers/r8-chat-ext.mjs';

const roles=[{id:'A',name:'林深',persona:'A_ROLE_ONLY'},{id:'B',name:'苏白',persona:'B_ROLE_ONLY'}];
const group={id:'G',name:'资格验收群',type:'group',owner:'me',members:[{id:'A',name:'林深'},{id:'B',name:'苏白'},{id:'missing',name:'已删除角色'}],
 settings:{autoTalkEnabled:true,autoTalkTotalRounds:3,autoTalkDelayMs:80,allowPrivateMessages:true,allowRoleActions:true}};
const rows=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_G')||'[]'));
const idle=async p=>p.waitForFunction(()=>window.MaoV21Chat&&!window.MaoV21Chat.isBusy('G'));
const dismiss=async p=>{await p.locator('#overlayContent').getByText(/不可发言|无法发言|回复已停止/).waitFor({timeout:8000});await p.locator('#overlayContent').getByRole('button',{name:/知道了|稍后/}).click();};
function deferred(){let release;const promise=new Promise(r=>release=r);return {promise,release};}
for(const engine of ['chromium','webkit']){
 if(process.env.MAO_TEST_ENGINE&&process.env.MAO_TEST_ENGINE!==engine)continue;
 test('group generation excludes blocked/deleted actors and suppresses stale replies: '+engine,{timeout:120000},async()=>{
  await withChatExt({engine,authenticatedFixture:true,characters:roles,groups:[group],chatId:'G',chatName:group.name,chatType:'group',
   extraSeed:{v21_chat_settings_A:{blocked:true}},responses:['只有苏白可以发言。'],defaultTextSnow:false},async({page,send,requests})=>{
    await send('@林深 你在吗');await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G||'[]').some(m=>m.role==='user'&&m.text.includes('你在吗')));await idle(page);
    assert.equal(requests.length,0,'explicitly addressing an unavailable role cannot dispatch another character');await dismiss(page);
    await send('@已删除角色 出来聊聊');await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G||'[]').some(m=>m.role==='user'&&m.text.includes('出来聊聊')));await idle(page);
    assert.equal(requests.length,0,'missing role must not trigger a provider call');await dismiss(page);
    const rejected=(await rows(page)).filter(m=>m.role==='user');
    assert.deepEqual(rejected[0].mentionIds,['A']);
    assert.deepEqual(rejected[1].mentionIds,['missing']);
    await send('@林深 @苏白 都来聊聊');
    await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G||'[]').some(m=>m.role==='user'&&m.text.includes('都来聊聊')));
    await idle(page);
    assert.equal(requests.length,0,'a mixed eligible/unavailable explicit mention must not partially dispatch');
    assert.deepEqual((await rows(page)).filter(m=>m.role==='user').at(-1).mentionIds,['A','B']);
    await dismiss(page);
    await send('大家早上好');await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G||'[]').some(m=>m.text==='只有苏白可以发言。'));await idle(page);
    assert.equal(requests.length,1,'only available actor may speak, no speculative auto-turn');
    assert.deepEqual((await rows(page)).filter(m=>m.role==='assistant').map(m=>m.memberId),['B']);
    assert.match(JSON.stringify(requests[0].body),/B_ROLE_ONLY/);assert.doesNotMatch(JSON.stringify(requests[0].body),/A_ROLE_ONLY/);
   });
  const delayed1=deferred(),delayed2=deferred();
  await withChatExt({engine,authenticatedFixture:true,characters:roles,groups:[{...group,settings:{...group.settings,autoTalkEnabled:false}}],
   chatId:'G',chatName:group.name,chatType:'group',responses:[async()=>{await delayed1.promise;return '禁止落库一。[群私聊:A:禁止私聊一][群动作:改名:禁止改名一]';},async()=>{await delayed2.promise;return '禁止落库二。[群私聊:A:禁止私聊二][群动作:改名:禁止改名二]';}],defaultTextSnow:false},async({page,send,requests})=>{
    const waitReq=async n=>{for(let i=0;i<160&&requests.length<n;i++)await new Promise(r=>setTimeout(r,50));assert.equal(requests.length,n);};
    await send('@林深 第一条');await waitReq(1);
    await page.evaluate(()=>{localStorage.setItem('chat_blocked_ids','["A"]');});delayed1.release();await idle(page);
    assert.ok(!(await rows(page)).some(m=>m.role==='assistant'));
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').length),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.phone_groups)[0].name),group.name);await dismiss(page);
    await page.evaluate(()=>localStorage.setItem('chat_blocked_ids','[]'));
    await send('@林深 第二条');await waitReq(2);
    await page.evaluate(()=>localStorage.setItem('ai_custom_characters',JSON.stringify(JSON.parse(localStorage.ai_custom_characters).filter(r=>r.id!=='A'))));
    delayed2.release();await idle(page);
    assert.ok(!(await rows(page)).some(m=>m.role==='assistant'),'deleted actor reply cannot commit');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').length),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.phone_groups)[0].name),group.name);await dismiss(page);
    await page.evaluate(()=>localStorage.setItem('chat_blocked_ids','["B"]'));
    await send('现在无人可回复');await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_G||'[]').some(m=>m.role==='user'&&m.text.includes('无人可回复')));await idle(page);
    assert.equal(requests.length,2,'all roles unavailable, no paid request');
    console.log(engine,'exact unavailable @, valid speaker, blocked/deleted in-flight reply and side effects, empty eligible roster PASS');
   });
 });
}
