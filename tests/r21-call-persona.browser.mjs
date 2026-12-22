import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker.js';

const { chromium, webkit, devices } = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const engine = process.env.ENGINE || 'chromium';
const account = 'MAO-AAAAAAAAAAAA', token = 'synthetic-call-only';
const role = 'persona-call-a', other = 'persona-call-b', roleName = '测试通话角色', otherName = '另一个通话角色';
const personaA = '合成角色特征甲：用宠溺又嘴硬的短句', personaB = '合成角色特征乙：从容直接';
const root = path.resolve(process.env.DIST || 'dist');
const type = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
const assets = { async fetch(req) {
  const url = new URL(req.url), file = path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if (!file.startsWith(root+path.sep)) return new Response('',{status:403});
  try { return new Response(await readFile(file),{headers:{'content-type':type[path.extname(file)]||'application/octet-stream'}}); }
  catch (_) { return new Response('',{status:404}); }
}};
const env = {ASSETS:assets,CLOUD_DB:{idFromName:n=>n,get:()=>({async fetch(req){
  if (new URL(req.url).pathname==='/api/accounts/me')
    return req.headers.get('cookie')?.includes('MAO_SESSION='+token)
      ? Response.json({ok:true,account:{id:account,name:'Synthetic',role:'user',status:'active'}})
      : Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});
  return Response.json({ok:false},{status:404});
}})}};
const requests = [], serverErrors = [];
const sleep = ms => new Promise(r=>setTimeout(r,ms));
let delayNextOpening = false, delayNextEnd = false, failNextEnd = false;
const server = createServer(async(req,res)=>{
  try {
    if (req.url.startsWith('/__call_fixture/')&&req.method==='POST') {
      let raw=''; for await(const b of req)raw+=b;
      const data=JSON.parse(raw), joined=data.messages.map(m=>m.content).join('\n');
      const mode=joined.includes('用户刚主动挂断这次文字')?'end':joined.includes('用户刚主动拨来这次文字')?'opening':'typed';
      const kind=/(?:这次文字|正在进行应用内模拟)视频通话/.test(joined)?'video':'voice', actor=joined.includes(personaB)?'b':'a';
      assert.ok(joined.includes(actor==='b'?personaB:personaA),'persona missing from the actual prompt');
      const event={mode,kind,actor,aborted:false,joined}; requests.push(event);
      res.once('close',()=>{ if(!res.writableEnded)event.aborted=true; });
      const delayed=(mode==='opening'&&delayNextOpening)||(mode==='end'&&delayNextEnd);
      if(mode==='opening')delayNextOpening=false;
      const fails=mode==='end'&&failNextEnd;
      if(mode==='end'){delayNextEnd=false;failNextEnd=false;}
      await sleep(delayed?2800:200);
      if(event.aborted)return;
      if(fails)return res.writeHead(503,{'content-type':'application/json'}).end('{}');
      const speech=mode==='opening'?'角色先开口 '+kind+actor:mode==='end'?'角色挂断后回复 '+kind+actor:'角色接着回答 '+kind+actor+'。\n“[记住:引用原句]”';
      const text=speech+'\n[记住:合成协议元数据]\n[记住：第二个合成标记]';
      assert.doesNotMatch(joined, /合成协议元数据|第二个合成标记/);
      if(data.stream===false)return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{role:'assistant',content:text},finish_reason:'stop'}]}));
      const frame=JSON.stringify({choices:[{delta:{content:text}}]});
      return res.writeHead(200,{'content-type':'text/event-stream'}).end('data: '+frame+'\n\ndata: [DONE]\n\n');
    }
    const response=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers}),env,{waitUntil(){}});
    res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }catch(e){serverErrors.push(String(e));res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const b=await (engine==='webkit'?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try {
  const ctx=await b.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.addCookies([{name:'MAO_SESSION',value:token,url:origin,httpOnly:true}]);
  const speechRequests = [];
  await ctx.route('**/*',r=>{
    const url = new URL(r.request().url());
    if (url.pathname.includes('/v1/t2a_v2')) speechRequests.push(url.pathname);
    return url.origin===origin?r.continue():r.abort();
  });
  const p=await ctx.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(14000);
  await p.goto(origin+'/index.html');
  await p.waitForFunction(account=>window.__MAO_ACCOUNT_SCOPE__?.accountId===account,account);
  await p.evaluate(({role,other,roleName,otherName,personaA,personaB})=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:roleName,persona:personaA,createdAt:1},{id:other,name:otherName,persona:personaB,createdAt:2}]));
    for(const id of [role,other])localStorage.setItem('chat_history_'+id, JSON.stringify([{mid:'seed-'+id,role:'assistant',type:'text',text:'之前的合成聊天',time:Date.now()}]));
    const baseUrl=location.origin+'/__call_fixture/v1';
    localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'p1',provider:'custom',baseUrl,apiKey:'test-no-charge',model:'fixture'}]));
    localStorage.setItem('api_active_profile','p1');
    localStorage.setItem('api_settings',JSON.stringify({baseUrl,apiKey:'test-no-charge',model:'fixture'}));
    localStorage.setItem('minimax_tts_config',JSON.stringify({enabled:true,apiKey:'synthetic-speech',groupId:'fixture'}));
    for (const id of [role,other]) localStorage.setItem('chat_voice_id_'+id, 'fixture_'+id);
  },{role,other,roleName,otherName,personaA,personaB});
  const enter=async(id=role,name=roleName)=>{
    await p.goto(origin+'/chat/v21/r21.html?type=role&chat='+encodeURIComponent(id)+'&name='+encodeURIComponent(name));
    await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,id);
  };
  const open=async(kind,id=role,name=roleName)=>{
    await enter(id,name);
    await p.locator('#plusBtn').tap();
    await p.locator('#matrixGrid button[onclick="matrixAction(6)"]').tap();
    await p.locator('#overlayContent button[onclick*="startCall(\''+kind+'\')"]').tap();
    await p.waitForURL('**/chat/call/'+kind+'-call.html?*');
    assert.equal(new URL(p.url()).searchParams.get('origin'),'user');
    await p.waitForFunction(()=>window.__MAO_CALL_STATE__?.().state==='ONGOING');
  };
  const typed=async value=>{
    await p.locator('#callInput').fill(value);
    await p.locator('#callForm button[type=submit]').tap();
  };
  const end=async()=>{
    await p.locator('#callHangup').tap();
    await p.waitForURL('**/chat/v21/r21.html?*callReturn=1');
  };
  const backText=await Promise.resolve((kind,actor)=>p.getByText('角色挂断后回复 '+kind+actor,{exact:true}));
  await open('voice');
  await p.getByText('角色先开口 voicea',{exact:true}).waitFor().catch(async error=>{console.log('diagnostics', requests.map(({mode,kind,actor,aborted})=>({mode,kind,actor,aborted})),serverErrors,errors,await p.evaluate(()=>({
    page: location.pathname, scope:window.__MAO_ACCOUNT_SCOPE__?.ready,
    owner:window.MaoV21Chat?.callAccountId?.(), open:sessionStorage.getItem('mao_call_opening_v1'),
    messages:document.querySelector('#callMsgs')?.textContent,
    hasModel:!!localStorage.getItem('api_profiles_v1')
  })));throw error;});
  await typed('测试用户在通话里的话 [记住:用户原句]');
  await p.getByText('角色接着回答 voicea。 “[记住:引用原句]”',{exact:true}).waitFor();
  assert.ok(requests.find(r=>r.mode==='typed')?.joined.includes('测试用户在通话里的话 [记住:用户原句]'));
  await end(); await backText('voice','a').waitFor();
  assert.deepEqual(requests.map(r=>r.mode),['opening','typed','end']);
  assert.equal(speechRequests.length,0,'outbound simulated calls remain text-only with configured speech');
  await p.reload();await backText('voice','a').waitFor();
  assert.equal(requests.filter(r=>r.mode==='end').length,1);
  const saved=await p.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),role);
  assert.equal(saved.filter(x=>x.type==='call').length,1);
  assert.equal(saved.filter(x=>x.relatedCallId).length,1);
  assert.doesNotMatch(JSON.stringify(saved), /合成协议元数据|第二个合成标记/);
  assert.ok(!saved.some(x=>x.text?.includes('测试用户在通话里的话')),'private call transcript should not copy into chat history');

  delayNextOpening=true;
  await open('video',other,otherName);
  for(let i=0;i<45&&!requests.some(r=>r.actor==='b'&&r.mode==='opening');i++)await sleep(30);
  assert.ok(requests.some(r=>r.actor==='b'&&r.mode==='opening'));
  await typed('不用等开场，我先讲话');
  await p.getByText('角色接着回答 videob。 “[记住:引用原句]”',{exact:true}).waitFor();
  await p.locator('#callMin').tap();
  await p.waitForURL('**/chat/v21/r21.html?*minCall=1');
  await p.getByRole('button',{name:'恢复通话'}).tap();
  await p.waitForURL('**/chat/call/video-call.html?*resume=1');
  await p.getByText('角色接着回答 videob。 “[记住:引用原句]”',{exact:true}).waitFor();
  await p.locator('#callMin').tap();
  await p.waitForURL('**/chat/v21/r21.html?*minCall=1');
  delayNextEnd=true;
  await p.getByRole('button',{name:'结束通话'}).tap();
  await p.waitForURL('**/chat/v21/r21.html?*callReturn=1');
  assert.equal(await backText('video','b').count(),0,'a slow reply should not hold the hangup');
  await backText('video','b').waitFor();
  assert.ok(requests.filter(r=>r.actor==='b').every(r=>r.kind==='video'&&!r.joined.includes(personaA)));
  assert.equal(requests.filter(r=>r.actor==='b'&&r.mode==='opening').length,1);
  assert.equal(requests.filter(r=>r.actor==='b'&&r.mode==='typed').length,1);
  assert.ok(!requests.find(r=>r.actor==='b'&&r.mode==='end').joined.includes('角色先开口 videob'), 'preempted opening never enters the transcript');
  if(engine==='chromium')assert.ok(requests.find(r=>r.actor==='b'&&r.mode==='opening')?.aborted);
  assert.equal(requests.filter(r=>r.actor==='b'&&r.mode==='end').length,1);

  await p.goto(origin+'/chat/call/voice-call.html?id='+role+'&mode=incoming&callId=incoming-fixture');
  await p.locator('#incomingAccept').tap();
  await p.waitForFunction(()=>window.__MAO_CALL_STATE__?.().state==='ONGOING');
  await end();
  assert.equal(requests.length,6,'incoming accept/hangup must not loop into automatic requests');

  await open('voice');
  await p.getByText('角色先开口 voicea',{exact:true}).waitFor();
  failNextEnd=true;
  await end();
  await sleep(700);
  const repaired=await p.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),role);
  assert.equal(repaired.filter(x=>x.type==='call').length,3);
  assert.equal(repaired.filter(x=>x.relatedCallId).length,1,'failure keeps receipt without a fake reply');
  assert.equal(speechRequests.length,0,'automated persona reactions must not invoke speech');
  assert.deepEqual(errors,[]);
  assert.deepEqual(serverErrors,[]);
  console.log('PASS',engine,'R21 real voice/video, role prompt, opening, typed preemption, minimized resume/end, one reaction and safe failures');
} finally {
  await b.close();server.closeAllConnections();server.close();
}
