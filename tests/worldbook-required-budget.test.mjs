import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const w={};
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
vm.runInNewContext(load('shared/js/phone/chat-context-policy.js'),{window:w});
vm.runInNewContext(load('shared/js/phone/chat-role-context.js'),{window:w});
const build=w.ChatContextPolicy.buildWorldbookInjectionText;
const mk=(n,mode='always')=>({title:'book',entries:[{name:'entry',content:'字'.repeat(n),injectMode:mode,keywords:['命中']}]});
const opts={completeEntries:true,rejectOverflow:true,maxEntries:10,maxChars:24000,currentText:'命中'};
test('required worldbook is retained whole or rejects the request, not silently clipped',()=>{
 assert.ok(build([mk(23000)],opts).includes('字'.repeat(23000)));
 for(const books of [[mk(25000)],[mk(15000),{title:'other',entries:[{name:'entry',content:'字'.repeat(15000)}]}]])
  assert.throws(()=>build(books,opts),e=>e.code==='WORLDBOOK_BUDGET_EXCEEDED');
 assert.equal(build([mk(25000,'keyword')],{...opts,currentText:'无关'}),'');
 assert.equal(build([mk(25000)],{...opts,rejectOverflow:false}),'');
});
test('production role context reports the distinct budget failure',()=>{
 const role={id:'r'};
 const bridge={filterBooks:()=>({ok:true,books:[mk(100000)]})};
 const result=w.MAOMAOChatRoleContext.buildWorldbookContext({role,storage:{getItem:()=>null},bindingBridge:bridge,contextPolicy:w.ChatContextPolicy});
 assert.equal(result.ok,false);assert.equal(result.code,'worldbook-budget');
});
