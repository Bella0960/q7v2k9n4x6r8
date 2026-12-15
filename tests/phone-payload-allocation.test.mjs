import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const w={PhoneStorage:{}};
for(const p of ['phone_api.js','phone_context.js'])runInNewContext(readFileSync(new URL('../shared/js/phone/'+p,import.meta.url),'utf8'),{window:w});
test('actual wire snapshot and public budget agree for Unicode and images',()=>{
 const body={model:'m',temperature:0.8,stream:true,messages:[{role:'system',content:'😀世界'},{role:'user',content:[{type:'text',text:'hello'},{type:'image_url',image_url:{url:'data:image/png;base64,AAAA'}}]}]};
 const json=w.PhoneAPI.serializeChatRequest(body),result=w.PhoneAPI.validateMessages(body.messages,body);
 assert.equal(json,JSON.stringify(body));assert.equal(result.bytes,Buffer.byteLength(json));assert.equal(result.text,18);assert.equal(result.ok,true);
});
test('public validation cannot bypass byte or text ceilings with extra arguments',()=>{
 assert.equal(w.PhoneAPI.validateMessages([{role:'user',content:'😀'.repeat(24001)}],undefined,'{}').ok,false);
 assert.equal(w.PhoneAPI.validateMessages([{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,'+'A'.repeat(4*1024*1024)}}]}],undefined,'{}').ok,false);
});
test('required and optional sections retain original whole-entry and Unicode semantics',()=>{
 const x=w.PhoneContext.budgetPrompt('😀'.repeat(23999),['大大','小']);
 assert.equal(x.ok,true);assert.equal(x.budget.required,23999);assert.equal(x.budget.optional,1);assert.equal(x.budget.truncated,2);assert.ok(x.text.startsWith('小'));
 assert.equal(w.PhoneContext.budgetPrompt('😀'.repeat(24001),[]).ok,false);
 assert.equal(w.PhoneContext.budgetPrompt('😀'.repeat(23999),'甲乙').text,'甲'+'😀'.repeat(23999));
});
