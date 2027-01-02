import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';

const engine=process.env.ENGINE||"chromium";
const folder=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
 const type=types[name.split('.').at(-1)]||'application/octet-stream';
 try{return new Response(await fs.readFile(folder+'/'+name),{headers:{'content-type':type,'access-control-allow-origin':'*'}})}
 catch{return new Response(null,{status:404})}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>{
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 return Response.json({ok:false},{status:404});
 }})}};
const server=http.createServer(async(req,res)=>{
 try{const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}
 catch(e){console.error(e);res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const apple=engine==='webkit';
const profileDir=await fs.mkdtemp('/tmp/mao-avatar-');
const options={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'allow',reducedMotion:'reduce'};
if(!apple){options.executablePath=process.env.CHROMIUM_PATH;options.args=['--no-sandbox'];}
const ctx=await (apple?webkit:chromium).launchPersistentContext(profileDir,options);
try {
  await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
  const page=ctx.pages()[0] || await ctx.newPage();
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready && navigator.serviceWorker.controller);
  const initialImage=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=60;
    const x=c.getContext('2d');x.fillStyle='#ed1d24';x.fillRect(0,0,60,60);
    const image=c.toDataURL('image/png');
    const a={id:'mask_a',name:'合成面具甲',nickname:'头像审核人甲',avatar:image};
    const b={id:'mask_b',name:'合成面具乙',nickname:'头像审核人乙',avatar:''};
    for (const [k,v] of Object.entries({myProfile:JSON.stringify(a),user_masks:JSON.stringify([a,b]),active_mask_id:a.id,
      ai_custom_characters:JSON.stringify([{id:'gray-peer',name:'合成对方',avatar:image}]),
      'chat_history_gray-peer':JSON.stringify([{mid:'1',role:'assistant',type:'text',text:'合成角色消息',time:Date.now()-4000},{mid:'2',role:'user',type:'text',text:'合成本人消息',time:Date.now()-2000}]),
      'v21_chat_settings_gray-peer':JSON.stringify({chatAvatar:true,chatPortraits:{role:true,self:true}})})) localStorage.setItem(k,v);
    return image;
  });

  const file={name:'portrait.png',mimeType:'image/png',buffer:Buffer.from(initialImage.split(',')[1],'base64')};
  const messages=[];
  page.on('dialog',async d=>{messages.push(d.message());await d.accept()});
  for(const [route,button,field] of [['forum/forum-profile.html','#bigAvatar','avatar'],['profile/profile.html','#profileCover','cover']]){
    await page.goto(origin+'/'+route);
    const control=page.locator(button);
    if(field==='cover')await page.locator('details.archive-me-personal summary').tap();
    console.log(route,await control.isVisible());
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),control.tap({timeout:3000})]);
    await picker.setFiles(file);
    await page.waitForFunction(field=>JSON.parse(localStorage.myProfile)[field]?.startsWith('data:image/jpeg'),field,{timeout:3000});
    const state=await page.evaluate(field=>{
      const [a,b]=JSON.parse(localStorage.user_masks),profile=JSON.parse(localStorage.myProfile);
      return {same:a[field]===profile[field],other:b[field]||'',id:localStorage.active_mask_id};
    },field);
    assert.deepEqual(state,{same:true,other:'',id:'mask_a'});
    assert.deepEqual(messages,[]);
    await page.reload();
    assert.ok(await page.evaluate(field=>MaskSystem.getActiveIdentity().profile[field]===JSON.parse(localStorage.myProfile)[field],field));
    assert.ok(await page.evaluate(field=>{
      const before=[localStorage.user_masks,localStorage.myProfile];
      const owner=MaskSystem.captureMediaOwner();
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k.endsWith('myProfile'))throw new DOMException('quota','QuotaExceededError');
        return set.call(this,k,v);
      };
      let saved;
      try {saved=MaskSystem.saveActiveMedia(owner,field,'data:image/jpeg;base64,/9j/AAAA');}
      finally{Storage.prototype.setItem=set;}
      return !saved&&localStorage.user_masks===before[0]&&localStorage.myProfile===before[1];
    },field),'write failure rolls back profile and masks');
  }
  const original=await page.evaluate(()=>localStorage.myProfile);
  await page.goto(origin+'/worldbook/mask/mask.html');
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具乙'}).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch [data-history-owner="0"]').tap();
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.maskId==='mask_b'&&window.__MAO_ACCOUNT_SCOPE__.ready);
  assert.ok(await page.evaluate(()=>!JSON.parse(localStorage.myProfile||'{}').avatar));
  await page.goto(origin+'/worldbook/mask/mask.html');
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具甲'}).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch').getByText('[ 确认切换 ]',{exact:true}).tap();
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.maskId==='mask_a'&&window.__MAO_ACCOUNT_SCOPE__.ready);
  for(const field of ['avatar','cover']){
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.myProfile)[k]===JSON.parse(localStorage.user_masks)[0][k],field),true);
    assert.ok(await page.evaluate(([k,v])=>JSON.parse(localStorage.myProfile)[k]===v,[field,JSON.parse(original)[field]]));
  }
  console.log('PASS',engine,'avatar, cover, rollback and A/B/A restoration');
} finally {
  await ctx.close();
  await fs.rm(profileDir,{recursive:true,force:true});
  await new Promise(r=>{server.close(r);server.closeAllConnections?.();});
}
