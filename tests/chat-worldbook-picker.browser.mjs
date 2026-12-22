// Run after npm run build; PROFILE_DIST may point to an exact old QA build.
// Uses the real desktop/chat/settings UI and a loopback-only synthetic account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker.js';
const {chromium, webkit, devices} = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const isApple=process.env.ENGINE==='webkit', baseline=process.env.PROFILE_BASELINE==='1';
const settingsEntry=process.env.PROFILE_ENTRY==='settings';
const viewport=process.env.PROFILE_HEIGHT?{width:Number(process.env.PROFILE_WIDTH)||390,height:Number(process.env.PROFILE_HEIGHT)}:null;
const dist=path.resolve(process.env.PROFILE_DIST||'dist');
const id='MAO-PROFILETEST0001', role='synthetic-profile-long', name='匿名合成角色';
const tail='【这里是完整简介的最后一段】';
const paragraphs=Array.from({length:32},(_,i)=>'第'+(i+1)+'段：这是用于验证角色资料可读性的合成内容，不是用户资料。');
const persona=paragraphs.join('\n\n')+'\n\n'+'SyntheticUnbroken'.repeat(12)+'\n\n<em>这不是标记</em>\n\n'+tail;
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
  try{const result=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env,{waitUntil(){}});
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));}
  catch(e){res.writeHead(500);res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
try {
 const browser=await (isApple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
 try{
  const context=await browser.newContext({...devices[isApple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce',...(viewport?{viewport}:{})});
  await context.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await context.addCookies([{name:'mao_profile_fixture',value:'1',url:origin,httpOnly:true}]);
  const page=await context.newPage();page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/index.html');await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id,id);
  await page.evaluate(({role,name,persona})=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name,persona,worldBookIds:['one','missing'],createdAt:1},{id:'other',name:'另一角色',worldBookIds:['two']}]));
    localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'one',title:'城市资料'},{id:'two',title:'全局不自动挂载',isGlobal:true},{id:'three',title:'停用资料',enabled:false}]));
    localStorage.setItem('chat_history_'+role,JSON.stringify(Array.from({length:60},(_,i)=>({mid:'chat-'+i,role:i%2?'user':'assistant',type:'text',text:'用于检查底层聊天没有被带着滑动的独立消息 '+i,time:Date.now()+i}))));
  },{role,name,persona});
  await Promise.all([page.waitForURL('**/chat/v21/home.html*'),page.locator('[data-drag="app_chat"]').tap()]);
  await Promise.all([page.waitForURL('**/chat/v21/r21.html*'),page.getByText(name,{exact:true}).first().tap()]);
  await page.waitForFunction(role=>window.MaoV21Chat?.current?.()?.id===role,role);

  const open=async()=>{
    await page.locator('#p-chat.active .chat-head').getByRole('button',{name:'[ MENU ]'}).tap();
    await page.locator('#p-chatSettings.active').waitFor();
    await page.locator('#p-chatSettings').getByRole('button',{name:/角色与记忆/}).tap();
    await page.locator('#p-chatSettings').getByRole('button',{name:/挂载世界书/}).tap();
    await page.locator('#v21WorldbookPicker').waitFor();
  };
  await open();
  const picker=page.locator('#v21WorldbookPicker');
  const one=picker.getByRole('button',{name:/城市资料/});
  const two=picker.getByRole('button',{name:/全局不自动挂载/});
  assert.equal(await one.getAttribute('aria-pressed'),'true');
  assert.equal(await two.getAttribute('aria-pressed'),'false');
  assert.equal(await picker.getByText(/停用资料（已停用）/).count(),1);
  assert.equal(await picker.getByText('missing',{exact:true}).count(),0);
  await two.tap();
  await one.tap();
  assert.equal(await one.getAttribute('aria-pressed'),'false');
  assert.equal(await two.getAttribute('aria-pressed'),'true');
  const state=await page.evaluate(role=>({actual:window.RoleWorldbookBindings.read(role).ids,also:JSON.parse(localStorage.getItem('ai_custom_characters')),catalog:JSON.parse(localStorage.getItem('phone_worldbooks'))}),role);
  assert.deepEqual(state.actual,['missing','two']);
  assert.deepEqual(state.also[0].worldBookIds,['missing','two']);
  assert.equal(state.also[0].persona,persona);
  assert.deepEqual(state.also[1].worldBookIds,['two']);
  assert.equal(state.catalog.length,3);
  await page.reload();await page.waitForFunction(role=>window.MaoV21Chat?.current?.()?.id===role,role);
  await open();
  assert.equal(await two.getAttribute('aria-pressed'),'true');
  await Promise.all([page.waitForURL('**/worldbook/worldbook/worldbook.html?id='+role),picker.getByRole('button',{name:/打开世界书/}).tap()]);
  await page.goto(origin+'/worldbook/characters/characters.html');
  await page.locator('#roleListContainer [data-id="'+role+'"]').first().tap();
  await page.locator('[data-profile-action="basic"]').tap();
  await page.locator('#worldBookBindList .wb-bind-item[data-book-id=two]').waitFor();
  const selected = await page.locator('#worldBookBindList .wb-bind-item.is-checked').evaluateAll(rows=>rows.map(n=>n.dataset.bookId));
  assert.deepEqual(selected,['two']);
  assert.deepEqual(errors,[]);
  console.log('PASS actual conversation mount names, tap add/remove, role metadata, other role and catalog isolation, reload and original worldbook entry',isApple?'WebKit':'Chromium');
 } finally {await browser.close();}
} finally {await new Promise(r=>server.close(r));}
