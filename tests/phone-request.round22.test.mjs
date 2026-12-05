import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const load = n => readFileSync(new URL('../shared/js/phone/' + n + '.js', import.meta.url), 'utf8');
const sources = [load('phone_api'), load('phone_stream')];
const NEVER = () => new Promise(() => {});
const reply = text => ({choices:[{message:{content:text},finish_reason:'stop'}],usage:{prompt_tokens:3,completion_tokens:2}});
const line = text => 'data: ' + JSON.stringify({choices:[{delta:{content:text}}]}) + '\n\n';
const done = 'data: [DONE]\n\n';
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const bounded = async p => { let timer; try {return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture deadline: unresolved request')),180);})]);} finally {clearTimeout(timer);} };
function mount(t, implementation) {
    const logs=[], terminals=[], requests=[], listeners=new Map(), timers=new Set(), frames=[], diagnostics=[];
    const window={PhoneStorage:{getApiConfig:()=>({apiKey:'fixture-key-only',baseUrl:'https://example.invalid/v1',model:'fixture-model'}),pushApiLog:x=>logs.push(x)},PhoneApiMonitor:{begin:()=>({}),complete:(_r,_m,_text,error,usage)=>terminals.push({error,usage})},addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)};
    let n=0;
    const context={window,AbortController,TextDecoder,console,Date,Math,setTimeout:(fn,ms)=>{const id=setTimeout(()=>{timers.delete(id);fn();},ms);timers.add(id);return id;},clearTimeout:id=>{timers.delete(id);clearTimeout(id);},requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},fetch:(url,req)=>{requests.push({url,req});return implementation(url,req,n++);}};
    for(const s of sources)runInNewContext(s,context);
    t.after(()=>{for(const id of timers)clearTimeout(id);});
    const api=overrides=>window.PhoneAPI.complete({user:'synthetic prompt only',timeoutMs:35,...overrides});
    const json=overrides=>window.PhoneAPI.completeJSON({user:'synthetic prompt only',timeoutMs:35,onDiagnostic:x=>diagnostics.push(x),...overrides});
    const stream=overrides=>window.PhoneStream.chat({apiKey:'fixture-key-only',baseUrl:'https://example.invalid/v1',model:'fixture-model',messages:[{role:'system',content:'synthetic persona'}],connectMs:35,watchdogMs:35,totalMs:80,...overrides});
    return {api,json,stream,requests,logs,terminals,timers,diagnostics,listeners,hide:()=>[...(listeners.get('pagehide')||[])].forEach(fn=>fn()),flushFrames:()=>frames.splice(0).forEach(fn=>fn())};
}
function apiClean(f,count=1){assert.equal(f.requests.length,count);assert.equal(f.terminals.length,count);assert.equal(f.logs.length,count);assert.equal(f.timers.size,0);assert.equal(f.listeners.get('pagehide')?.size||0,0);}
function streamClean(f,count=1){assert.equal(f.requests.length,count);assert.equal(f.terminals.length,count);assert.equal(f.timers.size,0);assert.equal(f.listeners.get('pagehide')?.size||0,0);}
for(const status of [401,403,429])test(`API HTTP ${status}: single terminal, sanitized log and status`,async t=>{const f=mount(t,async()=>new Response('fixture-provider-secret',{status}));await assert.rejects(bounded(f.api()),e=>e.status===status);apiClean(f);assert.equal(f.logs[0].status,'error');assert.doesNotMatch(JSON.stringify(f.logs),/fixture-provider-secret|fixture-key-only|synthetic prompt/);});
for(const status of [401,403,429])test(`API HTTP ${status}: hanging body still resolves as HTTP failure`,async t=>{const f=mount(t,async()=>({ok:false,status,text:NEVER}));await assert.rejects(bounded(f.api()),e=>e.status===status);apiClean(f);});
test('API slow body hard deadline and late success suppressed',async t=>{let resolve;const f=mount(t,async()=>({ok:true,json:()=>new Promise(r=>resolve=r)}));const result=bounded(f.api());await assert.rejects(result,/超时/);resolve(reply('late'));await pause(5);apiClean(f);assert.equal(f.logs[0].status,'error');});
test('API pre-cancel never starts a paid request',async t=>{const c=new AbortController();c.abort();const f=mount(t,async()=>Response.json(reply('late')));await assert.rejects(bounded(f.api({signal:c.signal})),e=>e.name==='AbortError');assert.equal(f.requests.length,0);assert.equal(f.terminals.length,0);assert.equal(f.timers.size,0);});
test('API caller cancel even if fetch ignores abort, next request succeeds',async t=>{let resolve;const c=new AbortController();const f=mount(t,(_u,_r,n)=>n===0?new Promise(r=>resolve=r):Promise.resolve(Response.json(reply('fresh'))));const p=f.api({signal:c.signal});c.abort();await assert.rejects(bounded(p),e=>e.name==='AbortError');resolve(Response.json(reply('late')));assert.equal(await bounded(f.api()),'fresh');apiClean(f,2);assert.deepEqual(f.logs.map(x=>x.status),['error','success']);});
test('API pagehide cancels in-flight fetch',async t=>{const f=mount(t,NEVER);const p=f.api();f.hide();await assert.rejects(bounded(p),e=>e.name==='AbortError');apiClean(f);});
for(const text of ['', '   '])test(`API empty plain reply ${JSON.stringify(text)} is failure`,async t=>{const f=mount(t,async()=>Response.json(reply(text)));await assert.rejects(bounded(f.api()),/正文/);apiClean(f);assert.equal(f.logs[0].status,'error');});
test('API invalid structured reply is failure object and terminal error',async t=>{const f=mount(t,async()=>Response.json(reply('not-json')));const r=await bounded(f.json());assert.equal(r.ok,false);assert.equal(r.data,null);apiClean(f);assert.equal(f.logs[0].status,'error');assert.ok(f.terminals[0].error);});
test('API valid structured reply and usage retained',async t=>{const f=mount(t,async()=>Response.json(reply('```json\n{"ok":true}\n```')));const r=await bounded(f.json());assert.equal(r.ok,true);assert.equal(r.data.ok,true);apiClean(f);assert.equal(f.terminals[0].usage.prompt_tokens,3);});
test('API invalid HTTP JSON is a single failure, not a successful reply',async t=>{const f=mount(t,async()=>new Response('{broken'));await assert.rejects(bounded(f.api()));apiClean(f);assert.equal(f.logs[0].status,'error');});
test('API network reject and synchronous fetch throw both clean up',async t=>{const f=mount(t,(_u,_r,n)=>{if(n===0)return Promise.reject(Error('secret-transport'));throw Error('secret-sync');});await assert.rejects(bounded(f.api()));await assert.rejects(bounded(Promise.resolve().then(()=>f.api())));apiClean(f,2);assert.doesNotMatch(JSON.stringify(f.logs),/secret-transport|secret-sync/);});
for(const status of [401,403,429])test(`SSE HTTP ${status}: terminal error/no fallback even if body says capacity`,async t=>{const f=mount(t,async()=>new Response('No capacity available',{status}));const r=await bounded(f.stream({fallbackModels:['backup','last']}));assert.equal(r.ok,false);assert.equal(r.error.status,status);streamClean(f);});
for(const status of [401,403,429])test(`SSE HTTP ${status}: hung error body terminal within watchdog`,async t=>{const f=mount(t,async()=>({ok:false,status,text:NEVER}));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.error.status,status);streamClean(f);});
test('SSE pre-cancel avoids fetch and monitor',async t=>{const c=new AbortController();c.abort();const f=mount(t,async()=>new Response(line('late')+done));const r=await bounded(f.stream({signal:c.signal}));assert.equal(r.error.reason,'caller');streamClean(f,0);});
test('SSE cancel after partial content keeps partial, prevents late paint and cancels reader',async t=>{const c=new AbortController();let source,cancels=0;const paints=[], checkpoints=[];const f=mount(t,async()=>new Response(new ReadableStream({start(s){source=s;s.enqueue(new TextEncoder().encode(line('partial')));},cancel(){cancels++;}})));const r=await bounded(f.stream({signal:c.signal,onCheckpoint:x=>{checkpoints.push(x);c.abort();},onPaint:x=>paints.push(x)}));assert.equal(r.error.reason,'caller');assert.equal(r.fullText,'partial');f.flushFrames();assert.deepEqual(checkpoints,['partial']);assert.deepEqual(paints,[]);assert.equal(cancels,1);streamClean(f);});
test('SSE ignores late response after connection timeout and next request works',async t=>{let resolve;const paints=[];const f=mount(t,(_u,_r,n)=>n===0?new Promise(r=>resolve=r):Promise.resolve(new Response(line('fresh')+done)));const r=await bounded(f.stream({onPaint:x=>paints.push(x)}));assert.equal(r.error.reason,'connect');resolve(new Response(line('late')+done));await pause(5);f.flushFrames();assert.deepEqual(paints,[]);assert.equal((await bounded(f.stream())).fullText,'fresh');streamClean(f,2);});
test('SSE stalled read is cancelled at watchdog and keeps checkpoint',async t=>{let cancels=0;const f=mount(t,async()=>new Response(new ReadableStream({start(s){s.enqueue(new TextEncoder().encode(line('partial')));},cancel(){cancels++;}})));const r=await bounded(f.stream());assert.equal(r.error.reason,'watchdog');assert.equal(r.fullText,'partial');assert.equal(cancels,1);streamClean(f);});
test('SSE hard total includes connection and bounds slow body',async t=>{const f=mount(t,async()=>{await pause(20);return new Response(new ReadableStream({start(s){s.enqueue(new TextEncoder().encode(line('slow')));}}));});const r=await bounded(f.stream({connectMs:70,watchdogMs:120,totalMs:32}));assert.equal(r.error.reason,'total');assert.equal(r.fullText,'slow');streamClean(f);});
test('SSE pagehide cancels request',async t=>{const f=mount(t,NEVER);const p=f.stream();f.hide();const r=await bounded(p);assert.equal(r.error.reason,'caller');streamClean(f);});
test('SSE EOF without marker is failure preserving partial text',async t=>{const f=mount(t,async()=>new Response(line('partial')));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.error.kind,'stream');assert.equal(r.fullText,'partial');streamClean(f);});
test('SSE empty response is failure',async t=>{const f=mount(t,async()=>new Response(': heartbeat\n\n'+done));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.error.kind,'empty');assert.match(r.error.detail,/没有返回可用/);streamClean(f);});
test('SSE malformed data cannot be hidden by later DONE',async t=>{const f=mount(t,async()=>new Response(line('partial')+'data: {bad\n\n'+done));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.error.kind,'stream');assert.equal(r.fullText,'partial');streamClean(f);});
test('SSE DONE is terminal: same-chunk trailing data never appended',async t=>{const checkpoints=[];const f=mount(t,async()=>new Response(line('good')+done+line('late').trim()));const r=await bounded(f.stream({onCheckpoint:x=>checkpoints.push(x)}));assert.equal(r.ok,true);assert.equal(r.fullText,'good');assert.deepEqual(checkpoints,['good']);streamClean(f);});
test('SSE split UTF8 and final no-newline marker retained',async t=>{const bytes=new TextEncoder().encode(line('你好')+'data: [DONE]');const f=mount(t,async()=>new Response(new ReadableStream({start(s){for(const b of bytes)s.enqueue(Uint8Array.of(b));s.close();}})));const r=await bounded(f.stream());assert.equal(r.ok,true);assert.equal(r.fullText,'你好');streamClean(f);});
test('SSE length-limited response remains partial failure',async t=>{const f=mount(t,async()=>new Response(line('partial')+'data: {"choices":[{"finish_reason":"length"}]}\n\n'+done));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.fullText,'partial');streamClean(f);});
test('SSE explicit backup auth failure stops further requests',async t=>{const f=mount(t,async(_u,_r,n)=>n===0?new Response('capacity',{status:503}):new Response('denied',{status:403}));const r=await bounded(f.stream({fallbackModels:['backup','last']}));assert.equal(r.error.status,403);streamClean(f,2);});
test('SSE cancel during backup stops further requests, no provisional checkpoint',async t=>{const c=new AbortController(),checkpoints=[];const f=mount(t,(_u,_r,n)=>{if(n===0)return Promise.resolve(new Response('capacity',{status:503}));queueMicrotask(()=>c.abort());return NEVER();});const r=await bounded(f.stream({signal:c.signal,fallbackModels:['backup','last'],onCheckpoint:x=>checkpoints.push(x)}));assert.equal(r.error.reason,'caller');assert.deepEqual(checkpoints,[]);streamClean(f,2);});
test('SSE backup partial never leaks through checkpoint callback',async t=>{const checkpoints=[];const f=mount(t,async(_u,_r,n)=>n===0?new Response('capacity',{status:503}):n===1?new Response(line('partial')):new Response(line('fresh')+done));const r=await bounded(f.stream({fallbackModels:['backup','last'],onCheckpoint:x=>checkpoints.push(x)}));assert.equal(r.ok,true);assert.equal(r.fullText,'fresh');assert.deepEqual(checkpoints,[]);streamClean(f,3);});
test('SSE synchronous network throw cleans timers and settles monitor',async t=>{const f=mount(t,()=>{throw Error('offline');});const r=await bounded(f.stream());assert.equal(r.error.kind,'network');streamClean(f);});
test('SSE cancellation is recorded as cancellation, not timeout, and no listener remains',async t=>{const c=new AbortController();let listeners=new Set();const signal={get aborted(){return c.signal.aborted;},addEventListener(n,fn,o){listeners.add(fn);c.signal.addEventListener(n,fn,o);},removeEventListener(n,fn){listeners.delete(fn);c.signal.removeEventListener(n,fn);}};const f=mount(t,NEVER);const p=f.stream({signal});c.abort();const r=await bounded(p);assert.equal(r.error.reason,'caller');assert.equal(f.terminals[0].error.kind,'cancelled');assert.equal(listeners.size,0);streamClean(f);});
test('API cancellation during diagnostics cannot be reported as successful response',async t=>{const c=new AbortController();const f=mount(t,async()=>Response.json(reply('fresh')));await assert.rejects(bounded(f.api({signal:c.signal,onDiagnostic:d=>{if(d.stage==='response')c.abort();}})),e=>e.name==='AbortError');apiClean(f);assert.equal(f.logs[0].status,'error');assert.equal(f.terminals[0].error.kind,'cancelled');});
test('SSE status survives synchronous error-body read failure',async t=>{const f=mount(t,async()=>({ok:false,status:429,text(){throw Error('fixture body unavailable');}}));const r=await bounded(f.stream());assert.equal(r.error.kind,'http');assert.equal(r.error.status,429);streamClean(f);});
test('SSE HTTP success with no readable body is not a successful response',async t=>{const f=mount(t,async()=>({ok:true,status:200,body:null,text:async()=>''}));const r=await bounded(f.stream());assert.equal(r.ok,false);assert.equal(r.error.kind,'stream');streamClean(f);});
test('API optional signal listener is removed on success',async t=>{const c=new AbortController();let count=0;const signal={get aborted(){return c.signal.aborted;},addEventListener(n,fn,o){count++;c.signal.addEventListener(n,fn,o);},removeEventListener(n,fn){count--;c.signal.removeEventListener(n,fn);}};const f=mount(t,async()=>Response.json(reply('normal')));assert.equal(await bounded(f.api({signal})),'normal');assert.equal(count,0);c.abort();apiClean(f);assert.equal(f.logs[0].status,'success');});
test('SSE terminal DONE cancels open reader; existing message payload remains unchanged',async t=>{const messages=[{role:'system',content:'synthetic persona'},{role:'user',content:[{type:'text',text:'already sent'}]}];const original=structuredClone(messages);let cancels=0;const f=mount(t,async()=>new Response(new ReadableStream({start(s){s.enqueue(new TextEncoder().encode(line('new reply')+done));},cancel(){cancels++;}})));const r=await bounded(f.stream({messages}));assert.equal(r.ok,true);assert.equal(r.fullText,'new reply');assert.equal(cancels,1);assert.deepEqual(messages,original);assert.deepEqual(JSON.parse(f.requests[0].req.body).messages,original);streamClean(f);});

test('SSE tolerates legacy data keepalives and an explicit stop without DONE', async t => {
    const response = 'event: ping\r\ndata: ping\r\n\r\ndata: null\n\n' +
        line('兼容回复') + 'data: {"choices":[{"finish_reason":"stop"}]}';
    const fixture = mount(t, async () => new Response(response));
    const result = await bounded(fixture.stream());
    assert.equal(result.ok, true);
    assert.equal(result.fullText, '兼容回复');
    streamClean(fixture);
});

test('stream correlates configured attempts with exactly one sanitized logical terminal', async t => {
    const events = [];
    const fixture = mount(t, async (_url, _request, index) =>
        index === 0 ? new Response('fixture-secret', { status: 503 }) : new Response(line('reply') + done));
    const result = await bounded(fixture.stream({ fallbackModels: ['backup'], onDiagnostic: event => events.push(event) }));
    assert.equal(result.ok, true);
    streamClean(fixture, 2);
    const attempts = events.filter(event => event.stage === 'attempt-terminal');
    const terminals = events.filter(event => event.stage === 'request-terminal');
    assert.equal(attempts.length, 2);
    assert.equal(new Set(attempts.map(event => event.attemptId)).size, 2);
    assert.equal(terminals.length, 1);
    assert.ok(attempts.every(event => event.requestId === terminals[0].requestId));
    assert.doesNotMatch(JSON.stringify(events), /fixture-secret|synthetic persona/);
});

test('a disconnected backup does not start another network attempt', async t => {
    const fixture = mount(t, async (_url, _request, index) => {
        if (index === 0) return new Response('capacity', { status: 503 });
        throw new Error('fixture disconnect');
    });
    const result = await bounded(fixture.stream({ fallbackModels: ['backup', 'last'] }));
    assert.equal(result.error.kind, 'network');
    streamClean(fixture, 2);
});

test('nonstream logs correlate with the sanitized request terminal', async t => {
    const events = [];
    const fixture = mount(t, async () => new Response('fixture-secret', { status: 403 }));
    await assert.rejects(fixture.api({ onDiagnostic: event => events.push(event) }));
    const terminals = events.filter(event => event.stage === 'request-terminal');
    assert.equal(terminals.length, 1);
    assert.equal(terminals[0].requestId, fixture.logs[0].requestId);
    assert.equal(terminals[0].attemptId, fixture.logs[0].attemptId);
    assert.ok(terminals[0].attemptId);
    assert.doesNotMatch(JSON.stringify(terminals), /fixture-secret/);
});
