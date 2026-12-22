// Run after npm run build; PROFILE_DIST may point to an exact old QA build.
// Uses the real desktop/chat/settings UI and a loopback-only synthetic account.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker.js';
const {chromium, webkit, devices} = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const isApple=process.env.PROFILE_ENGINE==='webkit', baseline=process.env.PROFILE_BASELINE==='1';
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
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name,persona,createdAt:1},{id:role+'-second',name,persona:'同名但另一份人设',createdAt:2}]));
    localStorage.setItem('chat_history_'+role,JSON.stringify(Array.from({length:60},(_,i)=>({mid:'chat-'+i,role:i%2?'user':'assistant',type:'text',text:'用于检查底层聊天没有被带着滑动的独立消息 '+i,time:Date.now()+i}))));
  },{role,name,persona});
  await Promise.all([page.waitForURL('**/chat/v21/home.html*'),page.locator('[data-drag="app_chat"]').tap()]);
  await Promise.all([page.waitForURL('**/chat/v21/r21.html*'),page.getByText(name,{exact:true}).first().tap()]);
  await page.waitForFunction(role=>window.MaoV21Chat?.current?.()?.id===role,role);
  const chat=page.locator('#chatStream');
  await chat.evaluate(n=>{n.scrollTop=Math.round(n.scrollHeight/3);});
  const chatTop=await chat.evaluate(n=>n.scrollTop);assert.ok(chatTop>40);
  if(settingsEntry){
    await page.locator('#p-chat.active .chat-head').getByRole('button',{name:'[ MENU ]'}).tap();
    await page.locator('#p-chatSettings.active').waitFor();
    await page.locator('#p-chatSettings').getByRole('button',{name:/角色与记忆/}).tap();
  }
  const open=async()=>{
    if(settingsEntry)await page.locator('#p-chatSettings').getByRole('button',{name:/角色资料/}).tap();
    else{await page.locator('#chatName').tap();await page.locator('#overlay.active [data-chat-mode="profile"]').tap();}

    await page.locator('#overlay.active .profile-sheet').waitFor();
  };
  await open();
  const sheet=page.locator('#overlay.active');
  const quote=sheet.locator('.quote');
  const actual=await quote.textContent();
  if(baseline){
    assert.equal(actual.length,160);
    assert.ok(!actual.includes(tail));
    assert.equal(await quote.evaluate(n=>n.scrollHeight<=n.clientHeight+1),true);
    console.log('REPRO role intro truncated at 160 characters before browser can scroll',isApple?'webkit':'chromium');
  }else{
    assert.equal(actual,persona);assert.equal(await quote.locator('em').count(),0);
    const close=sheet.getByRole('button',{name:/CLOSE|关闭/}), date=sheet.getByRole('button',{name:/赴约/});
    const check=()=>quote.evaluate(el=>({top:el.scrollTop,height:el.clientHeight,total:el.scrollHeight,width:el.clientWidth,totalWidth:el.scrollWidth,wrap:getComputedStyle(el).whiteSpace}));
    const initial=await check();assert.equal(initial.wrap,'pre-wrap');assert.ok(initial.total-initial.height>500);assert.ok(initial.totalWidth<=initial.width+1);
    const realViewport=await page.evaluate(()=>visualViewport.height);
    for(const item of [close,date]){const r=await item.boundingBox();assert.ok(r.y>=0&&r.y+r.height<=realViewport+1,'existing buttons must remain visible');}
    const d=await quote.boundingBox(), cx=Math.round(d.x+d.width/2), bottom=Math.round(d.y+d.height*.85), top=Math.round(d.y+d.height*.15);
    const cdp=isApple?null:await context.newCDPSession(page);
    if(isApple)await quote.focus();
    for(let i=0;i<20;i++){
      const state=await check();if(state.total-state.height-state.top<=2) break;
      if(cdp){
        const press=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:cx,y}]});
        await press('touchStart',bottom);for(let j=1;j<=6;j++){await press('touchMove',Math.round(bottom+(top-bottom)*j/6));}
        await press('touchEnd',top);await page.waitForTimeout(80);
      }else{
        // Mobile WPE has no native wheel or touchmove protocol; use real keyboard scrolling on the focusable quote.
        await page.keyboard.press('PageDown');await page.waitForTimeout(110);
      }
    }
    await page.waitForFunction(()=>{const a=document.querySelector('#overlay .r21-role-profile-intro');return a.scrollHeight-a.clientHeight-a.scrollTop<=2;});
    const last=await quote.evaluate(el=>{const r=new Range();const m=el.lastChild;r.setStart(m,m.textContent.lastIndexOf('【'));r.setEnd(m,m.textContent.length);const a=r.getBoundingClientRect(), b=el.getBoundingClientRect();return {bottom:a.bottom,limit:b.bottom,top:a.top,visibleFrom:b.top};});
    assert.ok(last.bottom<=last.limit+2&&last.top>=last.visibleFrom-2,JSON.stringify(last));
    assert.equal(await chat.evaluate(n=>n.scrollTop),chatTop,'scroll leaked to background chat');
    await close.tap();await sheet.waitFor({state:'hidden'});
    assert.equal(await chat.evaluate(n=>n.scrollTop),chatTop);
    await open();assert.equal((await check()).top,0);
    const display=sheet.getByRole('button',{name:'修改显示 ID'});
    const defaults=await display.textContent(); assert.match(defaults,/^ID R-[0-9A-Z]{7}$/);
    await display.tap();
    await sheet.getByRole('textbox',{name:'自定义显示 ID'}).fill('雪夜-09');
    await sheet.getByRole('button',{name:/保存/}).tap();
    assert.equal(await display.textContent(),'ID 雪夜-09');
    await display.tap();
    await sheet.getByRole('textbox',{name:'自定义显示 ID'}).fill('不应该保存');
    await sheet.getByRole('button',{name:/取消/}).tap();
    assert.equal(await display.textContent(),'ID 雪夜-09');
    const currentUrl=page.url();
    await page.goto(origin+'/chat/v21/r21.html?type=role&chat='+encodeURIComponent(role+'-second')+'&name='+encodeURIComponent(name));
    await page.waitForFunction(role=>window.MaoV21Chat?.current?.()?.id===role+'-second',role);
    await open();
    assert.notEqual(await display.textContent(),defaults);
    assert.notEqual(await display.textContent(),'ID 雪夜-09');
    assert.equal(await quote.textContent(),'同名但另一份人设');
    await page.goto(currentUrl);
    await page.waitForFunction(role=>window.MaoV21Chat?.current?.()?.id===role,role);
    await open();
    assert.equal(await display.textContent(),'ID 雪夜-09');
    assert.equal(await quote.textContent(),persona);
    await display.tap();
    await sheet.getByRole('button',{name:/恢复默认/}).tap();
    assert.equal(await display.textContent(),defaults);
    assert.equal(await page.evaluate(role=>JSON.parse(localStorage.getItem('chat_history_'+role)).length,role),60);
    await Promise.all([page.waitForURL(url=>url.pathname.endsWith('/chat/date/date.html')&&url.searchParams.get('id')===role),date.tap()]);
    assert.deepEqual(errors,[]);
    console.log('PASS role profile, intact persona and footer, background preserved',isApple?'webkit-keyboard':'chromium-touch',{initial,last,chatTop});
  }
  await context.close();
 }finally{await browser.close();}
}finally{await new Promise(r=>{server.close(r);server.closeAllConnections();});}
