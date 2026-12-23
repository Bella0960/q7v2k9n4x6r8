import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';

// A newly isolated browser origin with only synthetic account IDs, requests and
// provider responses. Never accesses provider API, user storage, or credentials.
const api=readFileSync(new URL('../shared/js/phone/phone_api.js',import.meta.url),'utf8');
const stream=readFileSync(new URL('../shared/js/phone/phone_stream.js',import.meta.url),'utf8');
const service=readFileSync(new URL('../shared/js/phone/chat-service.js',import.meta.url),'utf8');
// Valid one-pixel RGBA PNG with verified chunk CRCs; WebKit correctly rejects malformed PNGs.
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNYtfvMfwAHdQMxTAUe1QAAAABJRU5ErkJggg==';
const requests=[];
let late, lateSeen;
const seen=new Promise(resolve=>lateSeen=resolve);
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/fixture'||url.pathname==='/chat/date/date.html'){
    const account=url.searchParams.get('a')||'A';
    assert.match(account,/^[ABC]$/);
    res.setHeader('Content-Type','text/html;charset=utf-8');
    res.end('<meta name="mao-account-id" content="'+account+'"><body><script>window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:"'+account+'"};window.PhoneStorage={getApiConfig(){return {apiKey:"fixture-secret",baseUrl:location.origin+"/mock",model:"primary",imageModel:"image-fixture"}},pushApiLog(){},getActiveProfileId(){return "preset-fixture"},getApiProfiles(){return [{id:"preset-fixture",apiKey:"fixture-secret",baseUrl:location.origin+"/mock",model:"primary",imageModel:"image-fixture",fallbackModels:["backup"]}]}};window.PhoneContext={checkFinalMessages(){return {ok:true}}};</script><script src="/phone-api.js"></script><script src="/phone-stream.js"></script><script src="/service.js"></script></body>');return;
  }
  const scripts={'/phone-api.js':api,'/phone-stream.js':stream,'/service.js':service};
  if(scripts[url.pathname]){res.setHeader('Content-Type','text/javascript');res.end(scripts[url.pathname]);return;}
  if(req.method==='POST'&&/^\/mock\/(?:chat\/completions|images\/generations)$/.test(url.pathname)){
    const chunks=[];for await (const b of req)chunks.push(b);
    const body=JSON.parse(Buffer.concat(chunks));requests.push({model:body.model,stream:body.stream,path:url.pathname});
    function json(code,data){res.statusCode=code;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));}
    if(body.model==='primary-capacity'){json(503,{error:{message:'No capacity available'},usage:{prompt_tokens:2,completion_tokens:0}});return;}
    if(body.model==='error-fixture'){json(400,{error:{message:'provider secret error'},usage:{input_tokens:4,output_tokens:0}});return;}
    if(url.pathname.includes('images/')){json(200,{data:[{b64_json:png}],usage:{input_tokens:3,output_tokens:6}});return;}
    if(body.model==='late-fixture'){late=()=>json(200,{choices:[{message:{content:'late secret reply'}}],usage:{total_tokens:100}});lateSeen();return;}
    if(body.stream){res.setHeader('Content-Type','text/event-stream');res.end('data: '+JSON.stringify({choices:[{delta:{content:'stream secret reply'}}]})+'\n\ndata: '+JSON.stringify({usage:{prompt_tokens:7,completion_tokens:3,prompt_tokens_details:{cached_tokens:2}}})+'\n\ndata: [DONE]\n');return;}
    json(200,{choices:[{message:{content:'normal secret reply'}}],...(body.model==='unknown-fixture'?{}:{usage:body.model==='primary'?{prompt_tokens:10,completion_tokens:5}:{input_tokens:5,output_tokens:4}})});return;
  }
  res.statusCode=404;res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const apple=process.env.ENGINE==='webkit';
let browser;
try {
  browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']}));
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7']});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const a=await ctx.newPage(), b=await ctx.newPage(), a2=await ctx.newPage(), c=await ctx.newPage();
  await Promise.all([a.goto(origin+'/fixture?a=A'),b.goto(origin+'/fixture?a=B'),a2.goto(origin+'/fixture?a=A'),c.goto(origin+'/chat/date/date.html?a=C')]);
  const base=origin+'/mock';
  await a.evaluate(()=>localStorage.setItem('api_call_logs','fixture-old-log'));
  const returned=await a.evaluate(async base=>{
    const message=[{role:'system',content:'secret prompt'}];
    const config={apiKey:'fixture-secret',baseUrl:base,model:'primary'};
    const context={feature:'chat',roleId:'role-1',conversationId:'conversation-1'};
    const out=[];
    out.push(await PhoneAPI.complete({apiConfig:config,messages:message,usageContext:context}));
    try{await PhoneAPI.complete({apiConfig:{...config,model:'error-fixture'},messages:message,usageContext:{feature:'memory'}});}catch(_){out.push('failed');}
    out.push((await PhoneStream.chat({...config,model:'primary-capacity',fallbackModels:['backup-capacity'],messages:message,usageContext:{feature:'group-chat',roleId:'role-2',conversationId:'group-1'}})).ok);
    out.push((await PhoneStream.complete({apiConfig:{...config,model:'unknown-fixture'},messages:message})).ok);
    out.push((await PhoneAPI.generateImage({prompt:'secret image input',usageContext:{feature:'image'}})).blob.size>0);
    out.push((await MAOMAOChatService.sendTurn({apiConfig:{...config,model:'ordinary-fixture'},apiMessages:message,requestFields:{},usageContext:{feature:'rewrite',conversationId:'conversation-1'}})).streamResult.ok);
    const cancel=new AbortController();cancel.abort();
    try{await PhoneAPI.complete({apiConfig:config,messages:message,signal:cancel.signal});}catch(_){out.push('cancelled');}
    return out;
  },base);
  assert.deepEqual(returned,['normal secret reply','failed',true,true,true,true,'cancelled']);
  assert.equal(requests.length,7);
  let q=await a.evaluate(()=>PhoneUsageLedger.query({limit:200}));
  assert.equal(q.available,true);assert.equal(q.count,7);assert.equal(q.totals.totalKnown,6);assert.equal(q.totals.totalUnknown,1);
  assert.equal(q.totals.totalTokens,49);assert.equal(q.totals.error,2);assert.equal(q.totals.success,5);
  assert.equal(q.rows.find(r=>r.feature==='chat').profileId,'preset-fixture');
  assert.equal(q.rows.find(r=>r.feature==='chat').conversationId,'conversation-1');
  const fallback=q.rows.filter(r=>r.feature==='group-chat');
  assert.equal(fallback.length,2);assert.equal(fallback[0].requestId,fallback[1].requestId);assert.notEqual(fallback[0].attemptId,fallback[1].attemptId);
  assert.equal(fallback.find(r=>r.state==='success').cachedInputTokens,2);
  assert.equal(q.rows.find(r=>r.model==='unknown-fixture').totalTokens,null);
  assert.equal(q.rows.find(r=>r.model==='error-fixture').totalTokens,4);
  assert.doesNotMatch(JSON.stringify(q),/secret|mock\/chat|fixture-old-log/);
  assert.equal(await a.evaluate(()=>localStorage.getItem('api_call_logs')),'fixture-old-log');
  assert.equal((await a.evaluate(()=>PhoneUsageLedger.query({feature:'group-chat',limit:1}))).hasMore,true);

  // Same-scope concurrent independent windows: both real attempts must remain.
  await Promise.all([a,a2].map(p=>p.evaluate(base=>PhoneAPI.complete({apiConfig:{baseUrl:base,apiKey:'fixture-secret',model:'primary'},messages:[{role:'user',content:'another private message'}],usageContext:{feature:'chat'}}),base)));
  await Promise.all([a,a2].map(p=>p.evaluate(()=>PhoneUsageLedger.query())));
  q=await a.evaluate(()=>PhoneUsageLedger.query());
  assert.equal(q.count,9);assert.equal(q.totals.totalTokens,79);
  assert.equal((await b.evaluate(()=>PhoneUsageLedger.query())).count,0);
  await b.evaluate(base=>PhoneAPI.complete({apiConfig:{baseUrl:base,apiKey:'fixture-secret',model:'primary'},messages:[{role:'user',content:'another private message'}],usageContext:{feature:'chat'}}),base);
  assert.equal((await b.evaluate(()=>PhoneUsageLedger.query())).count,1);
  await c.evaluate(base=>PhoneAPI.complete({apiConfig:{baseUrl:base,apiKey:'fixture-secret',model:'primary'},messages:[{role:'user',content:'another private message'}]}),base);
  assert.equal((await c.evaluate(()=>PhoneUsageLedger.query())).rows[0].feature,'date');
  // Storage identity and duplicate callbacks; this intentionally creates a
  // synthetic direct attempt only under isolated C, not a real provider bill.
  const idempotent=await c.evaluate(async()=>{
    const m={requestId:'test-duplicate',attemptId:'test-duplicate:1',feature:'forum'};
    const a=PhoneUsageLedger.begin(m),b=PhoneUsageLedger.begin(m);
    const aReady=await a.ready,bReady=await b.ready;
    const first=await PhoneUsageLedger.finish(a,{state:'success',usage:{total_tokens:5}});
    const second=await PhoneUsageLedger.finish(a,{state:'success',usage:{total_tokens:900}});
    return [aReady,bReady,first,second,(await PhoneUsageLedger.query({feature:'forum'})).totals.totalTokens];
  });
  assert.deepEqual(idempotent,[true,false,true,false,5]);

  // A real POST originates in account A. A later replacement scope must not
  // finish its usage in B, even when provider replies with a valid true total.
  await a.evaluate(base=>{window.latePromise=PhoneAPI.complete({apiConfig:{baseUrl:base,apiKey:'fixture-secret',model:'late-fixture'},messages:[{role:'user',content:'another secret prompt'}],usageContext:{feature:'chat'}}).catch(()=>{});},base);
  await seen;
  await a.evaluate(async()=>{await PhoneUsageLedger.query();window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'B'};document.querySelector('meta[name=mao-account-id]').content='B';});
  late();
  await a.evaluate(()=>window.latePromise);
  assert.equal((await a.evaluate(()=>PhoneUsageLedger.query())).count,1);
  const aHistory=await a2.evaluate(()=>PhoneUsageLedger.query());
  assert.equal(aHistory.count,10);assert.equal(aHistory.totals.pending,1);assert.equal(aHistory.totals.totalTokens,79);
  assert.equal(requests.length,12);
  await ctx.close();
  console.log(JSON.stringify({engine:apple?'webkit':'chromium',actualPosts:requests.length,scopeRowsA:aHistory.count,scopeRowsB:1,scopeRowsC:2,knownTokensA:aHistory.totals.totalTokens,duplicateBlocked:true,lateAccountIsolated:true,privacy:true}));
}finally{
  if(browser)await browser.close();
  server.close();
}
