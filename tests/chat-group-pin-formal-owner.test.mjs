import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../chat/v21/r21.html',import.meta.url),'utf8');
const formal=fs.readFileSync(new URL('../shared/js/chat-v21-p0.js',import.meta.url),'utf8');
const sync=html.split('\n').find(line=>line.includes('function sync(){const root=')&&line.includes('const gpin='));
const renderer=formal.slice(formal.indexOf('function renderGroupSettings() {'));
const rowSrc=renderer.match(/var row = function \(i, label, value, onclick\) \{[\s\S]*?\n      \};/)[0];
test('real formal R21 group settings row carries ownership and initial accessible state',()=>{
 const ctx=vm.createContext({esc:String});vm.runInContext(rowSrc,ctx);
 assert.match(ctx.row('01','置顶聊天','[ ON ]','window.r4GroupToggle()'),/data-v21-formal-group-pin aria-pressed="true"/);
 assert.match(ctx.row('01','置顶聊天','[ OFF ]','window.r4GroupToggle()'),/data-v21-formal-group-pin aria-pressed="false"/);
 assert.match(ctx.row('01','置顶聊天','[ 开 ]','window.r4GroupToggle()'),/data-v21-formal-group-pin aria-pressed="true"/);
 assert.match(ctx.row('01','置顶聊天','[ 关 ]','window.r4GroupToggle()'),/data-v21-formal-group-pin aria-pressed="false"/);
 assert.doesNotMatch(ctx.row('02','消息免打扰','[ OFF ]','window.r4GroupToggle()'),/data-v21-formal-group-pin/);
});
test('actual demo sync never overrides a formal group pin row, including another sample group state',()=>{
 const gp={text:'[ ON ]',formal:true,hasAttribute(k){return k==='data-v21-formal-group-pin'&&this.formal;}};
 const root={},groot={},context=vm.createContext({
   $:q=>q==='#p-chatSettings'?root:groot,r18SyncSelf:()=>{},defaults:{},findRow:(node,name)=>node===groot&&name==='置顶聊天'?gp:null,
   mark:(b,v)=>{b.text=v?'[ ON ]':'[ OFF ]'},conversationFlags:{'静寂观测站':{pinned:false}},state:{contact:'actual-group'},syncSnowOnline:()=>{},chatSnowEnabled:()=>false
 });
 vm.runInContext(sync,context);context.sync();assert.equal(gp.text,'[ ON ]');
 gp.text='[ OFF ]';context.conversationFlags['静寂观测站'].pinned=true;context.sync();assert.equal(gp.text,'[ OFF ]');
 gp.formal=false;context.sync();assert.equal(gp.text,'[ ON ]','sample design still works without a formal runtime row');
});
