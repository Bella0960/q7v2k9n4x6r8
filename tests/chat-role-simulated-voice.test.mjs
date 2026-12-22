import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../shared/js/chat-v21-chat-runtime.js',import.meta.url),'utf8');
const registry=source.match(/var ACTION_WIRE_TYPES = .*?;/)[0];
const f=source.indexOf('  function looseActionFromBlock(');
const end=source.indexOf('  function validatedFromPlan(',f);
const {extract,validate}=vm.runInNewContext(registry+source.slice(f,end)+';({extract:extractActionWires,validate:validateActionWire});');
const event={type:'voice',duration:8,transcript:'我先说一句。'};
test('strict standalone model voice payload validates only bounded simulated transcript',()=>{
 const extracted=extract('正文\n'+JSON.stringify(event));
 assert.equal(extracted.actions.length,1);
 assert.equal(validate(extracted.actions[0].wire).action.transcript,event.transcript);
 for(const patch of [{duration:61},{duration:0},{duration:'8'},{duration:1.5},{transcript:' '},{audioUrl:'https://invalid.test'}]){
   assert.equal(validate({...event,...patch}).ok,false);
 }
});
test('quoted or malformed voice protocol remains text, not an action',()=>{
 for(const text of ['例如“'+JSON.stringify(event)+'”','引用 '+JSON.stringify(event),'{"type":"voice","duration":8,"transcript":"a",}', '“发个语音”']){
   assert.equal(extract(text).actions.length,0);
 }
});
