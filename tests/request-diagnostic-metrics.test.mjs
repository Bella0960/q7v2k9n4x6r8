import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const src=p=>readFileSync(new URL('../shared/js/phone/'+p,import.meta.url),'utf8');
function setup(){
 let enabled=true;
 const w={location:{hostname:'preview.mao520.com'},sessionStorage:{getItem:()=>enabled?'1':'0'},
 __MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'A'},addEventListener:(k,fn)=>{w[k]=fn}};
 runInNewContext(src('prompt-diagnostic.js'),{window:w});
 return {w,d:w.MAOMAOPromptDiagnostic,disable:()=>{enabled=false;}};
}
test('metadata-only actual usage, bounded buffer, invalid usage is unknown',()=>{
 const {d}=setup();
 const c=d.beginTrace('stream');
 c({stage:'attempt-terminal',model:'test-model',kind:'success',elapsedMs:12.5,usage:{prompt_tokens:123,completion_tokens:4,secret:'private'},content:'secret',apiKey:'secret'});
 const r=d.readTrace()[0];
 assert.equal(r.usage.prompt_tokens,123);assert.equal(r.elapsedMs,13);
 assert.doesNotMatch(JSON.stringify(r),/secret|private/);
 for(let i=0;i<20;i++)d.beginTrace('completion')({stage:'request-terminal',usage:{prompt_tokens:'12',completion_tokens:-1}});
 assert.equal(d.readTrace().length,12);assert.equal(d.readTrace().at(-1).usage,null);
});
test('account change, pagehide and opt-out invalidate queued events',()=>{
 const {w,d,disable}=setup();const c=d.beginTrace('stream');
 c({stage:'attempt-terminal',kind:'success'});assert.equal(d.readTrace().length,1);
 w.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'B'};
 assert.equal(d.readTrace().length,0);c({stage:'attempt-terminal'});assert.equal(d.readTrace().length,0);
 const b=d.beginTrace('completion');b({stage:'request-terminal'});w.pagehide();
 b({stage:'request-terminal'});assert.equal(d.readTrace().length,0);
 const current=d.beginTrace('stream');current({stage:'attempt-terminal'});
 w.__MAO_ACCOUNT_SCOPE__.accountId='C';
 assert.equal(d.readTrace().length,0);current({stage:'attempt-terminal'});assert.equal(d.readTrace().length,0);
 disable();assert.equal(d.beginTrace('stream'),null);
});
test('both actual transports attach diagnostic metrics without asking for extra requests',()=>{
 assert.match(src('phone_stream.js'),/\(monitor \|\| captureUsage\) && json\.usage/);
 assert.match(src('phone_stream.js'),/reportAttempt\?\.\(err, usage\)/);
 assert.match(src('phone_api.js'),/beginTrace\?\.\('completion'\)/);
});
