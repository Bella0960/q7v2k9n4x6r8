import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const c=vm.createContext({}); c.window=c;
for(const s of ['worldbook-trigger-policy','chat-context-policy','phone_context'])vm.runInContext(readFileSync(new URL('../shared/js/phone/'+s+'.js',import.meta.url),'utf8'),c);
test('shared worldbook triggers reject dangerous syntax and support bounded useful patterns',()=>{
 const p=c.WorldbookTriggerPolicy;
 for(const s of ['魔法.{1,3}学院','(魔法|学院)','你好.*','[甲乙]+','^hello$','foo\\.bar']) assert.ok(p.compile(s),s);
 for(const s of ['[','(a+)+','(a|aa)+','.*.*','(a)\\1','(?=a)','a{100}','a'.repeat(101)]) assert.equal(p.compile(s),null,s);
 assert.ok(p.matches('魔法.{1,3}学院',['魔法之学院']));
 assert.ok(p.matches('HELLO',['hello']));
 assert.ok(!p.matches('魔法.{1,3}学院',['魔法.{1,3}学院']));
});
test('both real consumers match regex vs literal, order and limits',()=>{
 const entries=[
  {name:'regular',type:'regex',position:'front',content:'REGEXP PASS',injectMode:'keyword',keywords:['魔法.{1,3}学院']},
  {name:'literal',type:'text',position:'middle',content:'LITERAL FAIL',injectMode:'keyword',keywords:['魔法.{1,3}学院']},
  {name:'always',type:'regex',position:'middle',content:'ALWAYS PASS',injectMode:'always'},
  {name:'off',type:'regex',content:'OFF FAIL',enabled:false,injectMode:'always'},
  {name:'invalid',type:'regex',content:'INVALID FAIL',injectMode:'keyword',keywords:['[']},
  {name:'never',content:'NEVER FAIL',type:'regex',injectMode:'probability',probability:0},
  {name:'certain',content:'CERTAIN PASS',type:'regex',injectMode:'probability',probability:100,position:'back'}
 ];
 for(const engine of [c.ChatContextPolicy,c.PhoneContext]){
 const result=engine.buildWorldbookInjectionText([{title:'Synthetic',entries}],{currentText:'魔法之学院'});
 assert.match(result,/REGEXP PASS[\s\S]*ALWAYS PASS[\s\S]*CERTAIN PASS/);
 assert.doesNotMatch(result,/FAIL/);
 }
});
