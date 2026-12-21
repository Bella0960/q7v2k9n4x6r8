// Requires npm run build, then run with MOMENT_ENGINE=chromium or webkit.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker.js';
const {chromium, webkit, devices} = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const isApple=process.env.MOMENT_ENGINE==='webkit', baseline=process.env.MOMENT_BASELINE==='1';
const dist=path.resolve(process.env.MOMENT_DIST||'dist');
const id='MAO-PROFILETEST0001', mock='/__model-only/v1';
const authorA='mom-fixture-a', authorB='mom-fixture-b';
const authorName='合成重名角色';
const reply='沿着你刚说的这条路，今晚很适合去看星星。';
const calls=[];let mode='success', release;
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'};
const env={ASSETS:{async fetch(request){
  const url=new URL(request.url), asset=url.pathname.replace(/^\//,'')||'index.html', target=path.resolve(dist,asset);
  if(!target.startsWith(dist+path.sep))return new Response(null,{status:404});
  try{return new Response(await readFile(target),{headers:{'content-type':types[path.extname(asset).slice(1)]||'application/octet-stream'}});}
  catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>id,get:()=>({fetch:async request=>{
  if(new URL(request.url).pathname==='/api/accounts/me'&&request.headers.get('cookie')?.includes('mao_profile_fixture=1'))return Response.json({ok:true,account:{id,role:'user',status:'active'}});
  return Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});
}})}};
const server=createServer(async(req,res)=>{
  try{
    if(req.method==='POST'&&req.url.startsWith(mock)){
      let raw='';for await(const part of req) raw+=part;
      const body=JSON.parse(raw);calls.push(body);
      if(mode==='hold')await new Promise(r=>{release=r;});
      if(mode==='fail') return res.writeHead(401,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'local synthetic failure'}}));
      return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{content:reply}}]}));
    }
    const result=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env,{waitUntil(){}});
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));}
  catch(e){res.writeHead(500);res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;

try{
const browser=await (isApple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
const context=await browser.newContext({...devices[isApple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
await context.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
await context.addCookies([{name:'mao_profile_fixture',value:'1',url:origin,httpOnly:true}]);
const p=await context.newPage();p.setDefaultTimeout(22000);
const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.goto(origin+'/index.html');await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id,id);
await p.evaluate(({authorA,authorB,authorName,mock})=>{
  localStorage.setItem('ai_custom_characters', JSON.stringify([
   {id:authorA,name:authorName,persona:'PERSONA_A_DONT_USE 合成咖啡师',createdAt:1},
   {id:authorB,name:authorName,persona:'PERSONA_B_USE 合成夜班天文观测员',tone:'自然克制',createdAt:2}
  ]));
  localStorage.setItem('myProfile',JSON.stringify({id:'synthetic-moment-owner',nickname:'合成发动态本人'}));
  localStorage.setItem('v21_chat_settings_'+authorA,JSON.stringify({autoCommentMoments:false}));
  localStorage.setItem('chat_auto_comment_'+authorA,'true');
  localStorage.setItem('v21_chat_settings_'+authorB,JSON.stringify({autoCommentMoments:true}));
  const profile={id:'fixture-local',provider:'custom',baseUrl:location.origin+mock,apiKey:'synthetic-only',model:'synthetic-only',stream:false};
  localStorage.setItem('api_profiles_v1',JSON.stringify([profile]));
  localStorage.setItem('api_active_profile',profile.id);
  localStorage.setItem('api_settings',JSON.stringify(profile));
},{authorA,authorB,authorName,mock});
const feed=()=>p.goto(origin+'/chat/v21/r21.html?page=moments');
const find=(text)=>p.evaluate(text=>JSON.parse(localStorage.getItem('moments')||'[]').find(post=>post.content===text)||null,text);
const compose=async text=>{
 await p.locator('#p-moments.active button[onclick="go(\'composeMoment\')"]').tap();
 await p.locator('#p-composeMoment.active #postText').fill(text);
};
const publish=async()=>{await p.locator('#p-composeMoment.active header>button').last().tap();await p.locator('#p-moments.active').waitFor();};
const text='第一条合成用户自拍动态';
await feed();await compose(text);await publish();
const own=await find(text);assert.equal(own?.authorId,'me');
if(baseline){
 await p.waitForTimeout(1150);assert.equal(calls.length,0);assert.deepEqual((await find(text)).commentList,[]);
 console.log('BASELINE R21 persisted own post, made no requests',isApple?'webkit':'chromium');
}else{
 const waitReply=async t=>p.waitForFunction(({t,reply})=>JSON.parse(localStorage.getItem('moments')||'[]').find(x=>x.content===t)?.commentList?.some(c=>c.text===reply),{t,reply});
 await waitReply(text);
 assert.equal((await find(text)).commentList.length,1);
 assert.equal((await find(text)).commentList[0].authorId,authorB);
 assert.equal(calls.length,1);
 const prompt=JSON.stringify(calls[0]);
 const visiblePost=p.locator('#postList .timeline-item').filter({hasText:text});
 await visiblePost.locator('.momentbar button').filter({hasText:/评论|COMMENT/}).first().tap();
 await visiblePost.getByText(reply,{exact:false}).waitFor({state:'visible'});
 assert.match(prompt,/PERSONA_B_USE/);assert.doesNotMatch(prompt,/PERSONA_A_DONT_USE/);
 // A hard reload does not create new replies. An explicit replay of the standalone confirmation is also deduped.
 await p.reload();assert.equal((await find(text)).commentList.length,1);
 const replay=await context.newPage();await replay.goto(origin+'/chat/moments/moments.html?publishedPostId='+encodeURIComponent(own.id));await replay.waitForTimeout(700);
 assert.equal(calls.length,1);await replay.close();
 await feed();
 const draft='只输入未发的合成草稿';await compose(draft);await p.waitForTimeout(350);assert.equal(await find(draft),null);assert.equal(calls.length,1);
 await feed();
 const priv='私密合成内容不能泄露';await compose(priv);
 await p.locator('#p-composeMoment [data-choice="visibility"]').tap();
 await p.locator('#p-momentVisibility.active').getByText('私密',{exact:true}).tap();
 await p.locator('#p-momentVisibility.active button[onclick="saveVisibility()"]').tap();
 await publish();assert.equal((await find(priv)).visibility,'private');assert.equal(calls.length,1);
 const foreign='另一角色发布，不能模拟本人触发';await p.evaluate(({foreign,authorA})=>{
   const all=JSON.parse(localStorage.getItem('moments'));all.push({id:'foreign-role-moment',authorId:authorA,byAI:true,visibility:'public',content:foreign,commentList:[]});localStorage.setItem('moments',JSON.stringify(all));
 },{foreign,authorA});
 await p.goto(origin+'/chat/moments/moments.html?publishedPostId=foreign-role-moment');
 await p.waitForTimeout(350);assert.equal(calls.length,1);
 await feed();mode='fail';const failed='接口失败不影响这条发布';
 await compose(failed);await publish();await p.getByText(/动态已发布；角色暂未回评/).waitFor();
 assert.equal((await find(failed)).commentList.length,0);
 assert.equal(calls.length,2);
 mode='success';
 await p.goto(origin+'/forum/post-create.html');
 const standalone='独立合成发布入口也会回评';await p.locator('#contentInput').fill(standalone);
 await Promise.all([p.waitForURL('**/chat/v21/r21.html*'),p.locator('#btnPublish').tap()]);
 await waitReply(standalone);
 const sent=await find(standalone);assert.equal(sent.commentList.length,1);assert.equal(sent.commentList[0].authorId,authorB);assert.equal(calls.length,3);
 // Only an explicitly allowed role sees a custom post; a role that was mentioned but excluded never receives its text.
 await p.evaluate(({authorA,authorB})=>{
   const all=JSON.parse(localStorage.getItem('moments'));all.push({id:'custom-allow',authorId:'me',visibility:'custom',
    visibleTo:[authorB],mentions:[authorA],content:'只给角色B看的合成动态',commentList:[]});localStorage.setItem('moments',JSON.stringify(all));
 },{authorA,authorB});
 await p.goto(origin+'/chat/moments/moments.html?publishedPostId=custom-allow');
 await waitReply('只给角色B看的合成动态');assert.equal(calls.length,4);
 assert.equal((await find('只给角色B看的合成动态')).commentList[0].authorId,authorB);
 await feed();mode='hold';
 const late='合成动态等待回评时被改成私密';
 await compose(late);await publish();
 for(let i=0;i<100&&!release;i++)await p.waitForTimeout(40);
 assert.ok(release);assert.equal(calls.length,5);
 const pending=await find(late);
 const parallel=await context.newPage();
 await parallel.goto(origin+'/chat/v21/r21.html?page=moments&publishedPostId='+encodeURIComponent(pending.id));
 await parallel.waitForTimeout(250);
 assert.equal(calls.length,5,'same post lease should not dispatch a duplicate');
 await p.evaluate(id=>{
   const all=JSON.parse(localStorage.getItem('moments'));all.find(x=>x.id===id).visibility='private';
   localStorage.setItem('moments',JSON.stringify(all));
 },pending.id);
 release();release=null;await p.waitForTimeout(500);
 assert.deepEqual((await find(late)).commentList,[],'late reply cannot land after visibility revoked');
 await parallel.close();
 assert.deepEqual(errors,[]);
 console.log('PASS owner publication, real persona, same-name isolation, no draft/private/excluded/foreign requests, no duplicate replay, published despite API error',isApple?'webkit':'chromium');
}
await context.close();
}finally{await browser.close();}
}finally{release?.();await new Promise(r=>{server.close(r);server.closeAllConnections();});}
