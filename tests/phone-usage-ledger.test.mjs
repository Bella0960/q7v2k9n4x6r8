import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src=fs.readFileSync(new URL('../shared/js/phone/phone_api.js',import.meta.url),'utf8');
const first=src.slice(0,src.indexOf('/* ============================================================'));
function sandbox(account=null,declared=null) {
  const window={__MAO_ACCOUNT_SCOPE__:account||undefined,document:{querySelector(){return declared===null?null:{getAttribute(){return declared;}}}}};
  vm.runInNewContext(first,{window,console,Date,Set,Map,Number,Object,Array,Promise,Error});
  return window;
}
test('ledger loads without starting network or storage and fails closed when unavailable',async()=>{
  const w=sandbox(); const l=w.PhoneUsageLedger;
  assert.ok(l); assert.equal(l.begin({requestId:'bad id',attemptId:'a'}),null);
  const token=l.begin({requestId:'r',attemptId:'r:1',feature:'chat',messages:['private'],model:'sk-secret'});
  assert.ok(token); assert.equal(await token.ready,false);
  assert.equal(await l.finish(token,{state:'success',usage:{total_tokens:12}}),false);
  assert.equal((await l.query()).available,false);
});
test('declared protected account must be present and ready',async()=>{
  for(const w of [sandbox(null,'A'),sandbox({ready:false,accountId:'A'},'A'),sandbox({ready:true,accountId:'B'},'A')]){
    assert.equal(w.PhoneUsageLedger.begin({requestId:'r',attemptId:'r:1'}),null);
    assert.equal((await w.PhoneUsageLedger.query()).reason,'ACCOUNT_SCOPE_UNAVAILABLE');
  }
});
test('late finish from replaced scope cannot be recorded under new session',async()=>{
  const w=sandbox({ready:true,accountId:'A'},'A');
  const token=w.PhoneUsageLedger.begin({requestId:'r',attemptId:'r:1'});
  w.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'A'};
  assert.equal(await w.PhoneUsageLedger.finish(token,{state:'success',usage:{total_tokens:1}}),false);
});


test('exact official OpenAI SSE requests usage without changing other providers or adding a second request',async()=>{
  const stream=fs.readFileSync(new URL('../shared/js/phone/phone_stream.js',import.meta.url),'utf8');
  const wire=[], observed=[];const window={PhoneUsageLedger:{start(){return {};},finish(token,value){observed.push(value);}}};
  vm.runInNewContext(stream,{window,fetch:async(url,init)=>{wire.push({url,body:JSON.parse(init.body)});return new Response('data: {"choices":[{"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}\n\ndata: [DONE]\n\n',{status:200,headers:{'Content-Type':'text/event-stream'}});},AbortController,TextDecoder,setTimeout,clearTimeout,requestAnimationFrame:cb=>setTimeout(cb,0)});
  const run=baseUrl=>window.PhoneStream.chat({apiKey:'synthetic',baseUrl,model:'fixture',messages:[{role:'user',content:'fixture'}]});
  assert.equal((await run('https://api.openai.com/v1')).ok,true);assert.equal((await run('https://compatible.invalid/v1')).ok,true);
  assert.equal(wire.length,2);assert.deepEqual(wire[0].body.stream_options,{include_usage:true});assert.equal(wire[1].body.stream_options,undefined);
  assert.equal(observed.length,2);assert.equal(observed[0].usage.total_tokens,10);assert.equal(observed[1].usage.total_tokens,10);
});
