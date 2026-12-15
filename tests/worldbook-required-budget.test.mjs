import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const w={};
for(const p of ['chat-context-policy.js','chat-role-context.js'])vm.runInNewContext(fs.readFileSync(new URL('../shared/js/phone/'+p,import.meta.url),'utf8'),{window:w});
const build=w.ChatContextPolicy.buildWorldbookInjectionText;
const opts={completeEntries:true,requireAll:true,maxChars:60,maxEntries:20,currentText:'地铁'};
const entry=(name,content,extra={})=>({name,content,...extra});
test('required activated entries are atomic: oversized individual and cumulative lore fails instead of disappearing',()=>{
 for(const entries of [[entry('大','巨'.repeat(61))],[entry('甲','甲'.repeat(28)),entry('乙','乙'.repeat(28))]])
  assert.throws(()=>build([{title:'书',entries}],opts),e=>e.code==='worldbook-too-long');
});
test('required lore preserves position, trigger and duplicate semantics, including Unicode',()=>{
 const entries=[entry('后','后',{position:'back'}),entry('前','前',{position:'front'}),entry('关键词','未触发',{injectMode:'keyword',keywords:['火星']})];
 const result=build([{title:'书',entries}],opts);
 assert.ok(result.startsWith('【书 · 前】'));assert.doesNotMatch(result,/未触发/);
 const d=entry('同','😀'.repeat(20));
 assert.equal((build([{title:'书',entries:[d,d]}],opts).match(/【书 · 同】/g)||[]).length,1);
 assert.match(build([{title:'书',entries:[entry('大','巨'.repeat(61)),entry('小','正常')]}],{...opts,requireAll:false}),/正常/);
});
test('actual chat role worldbook reader refuses huge required activation before building the full prompt',()=>{
 const book={id:'b',title:'书',entries:[entry('大','巨'.repeat(100000))]};
 const result=w.MAOMAOChatRoleContext.buildWorldbookContext({storage:{getItem:()=>null},rawBooks:JSON.stringify([book]),role:{id:'r'},bindingBridge:{filterBooks:()=>({ok:true,books:[book]})},contextPolicy:w.ChatContextPolicy});
 assert.equal(result.ok,false);assert.equal(result.code,'worldbook-too-long');
});
