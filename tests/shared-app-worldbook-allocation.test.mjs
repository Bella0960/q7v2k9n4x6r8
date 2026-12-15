import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={PhoneStorage:{}};
runInNewContext(readFileSync(new URL('../shared/js/phone/phone_context.js',import.meta.url),'utf8'),{window});
const build=window.PhoneContext.buildWorldbookInjectionText;
test('shared application worldbook skips oversized optional entries and preserves Unicode, position, activation and deduplication',()=>{
 const huge='巨'.repeat(100000);
 const books=[{title:'书',entries:[
  {name:'末尾',position:'back',content:'第三'},
  {name:'超大',position:'front',content:huge},
  {name:'前',position:'front',content:'😀第一'},
  {name:'命中',injectMode:'keyword',keywords:['地铁'],content:'第二'},
  {name:'前',position:'front',content:'😀第一'},
  {name:'未命中',injectMode:'keyword',keywords:['火星'],content:'禁止注入'},
  {name:'停用',enabled:false,content:'禁止注入'}
 ]}];
 const result=build(books,{currentText:'地铁',maxChars:80,maxEntries:3});
 assert.equal(result,'【书 · 前】\n😀第一\n\n【书 · 命中】\n第二\n\n【书 · 末尾】\n第三');
 assert.doesNotMatch(result,/巨|禁止注入/);
 assert.equal(books[0].entries[1].content,huge);
});
test('Unicode whole-entry boundary remains exact',()=>{
 const book={title:'书',entries:[{name:'甲',content:'😀'.repeat(3)}]};
 const expected='【书 · 甲】\n😀😀😀';
 const size=Array.from(expected).length;
 assert.equal(build([book],{maxChars:size}),expected);
 assert.equal(build([book],{maxChars:size-1}),'');
});
