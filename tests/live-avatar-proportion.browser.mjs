import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 for(const width of [360,411,600,768]){
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:width>=600?960:844},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-LIVEHOSTTEST01',role:'user',status:'active'}}});if(u.pathname==='/companion/live.html'){const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace('<head>','<head><meta name="mao-account-id" content="MAO-LIVEHOSTTEST01"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-LIVEHOSTTEST01",ready:true}</script>')});}return r.continue()});
  await ctx.addInitScript(()=>{const img=(portrait)=>{const c=document.createElement('canvas');c.width=portrait?480:720;c.height=portrait?720:480;const x=c.getContext('2d');const colors=['#ef202d','#20c940','#2252ec'];for(let i=0;i<3;i++){x.fillStyle=colors[i];if(portrait)x.fillRect(0,i*240,480,240);else x.fillRect(i*240,0,240,480);}return c.toDataURL('image/png')};localStorage.ai_custom_characters=JSON.stringify([{id:'role-p',name:'完整头像纵图',avatar:img(true)},{id:'role-l',name:'完整头像横图',avatar:img(false)},{id:'role-none',name:'无头像',avatar:''}]);});
  const p=await ctx.newPage();
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  for(const id of ['role-p','role-l']){
   await p.goto(server.origin+'/companion/live.html?roleId='+id);
   await p.waitForFunction(()=>document.querySelector('#hostPortrait').style.backgroundImage.includes('data:image/png'),null,{polling:100});
   const data=await p.evaluate(()=>['hostAvatarTop','hostPortrait'].map(id=>{const e=document.getElementById(id),s=getComputedStyle(e);return {img:e.style.backgroundImage,size:s.backgroundSize,pos:s.backgroundPosition,repeat:s.backgroundRepeat,box:e.getBoundingClientRect().toJSON()}}));
   assert.equal(data[0].img,data[1].img);for(const a of data){assert.equal(a.size,'contain');assert.equal(a.pos,'50% 50%');assert.equal(a.repeat,'no-repeat');assert.ok(Math.abs(a.box.width-a.box.height)<1.5);}
   const box=data[1].box;const img=await p.screenshot({clip:{x:box.x,y:box.y,width:box.width,height:box.height}});
   const pix=await p.evaluate(async ({base,portrait})=>{const i=new Image();i.src='data:image/png;base64,'+base;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);return [.22,.50,.78].map(v=>[...x.getImageData(Math.round(c.width*(portrait ? .5 : v)),Math.round(c.height*(portrait ? v : .5)),1,1).data.slice(0,3)]);},{base:img.toString('base64'),portrait:id==='role-p'});
   assert.ok(pix[0][0]>pix[0][1]+90&&pix[1][1]>pix[1][0]+80&&pix[2][2]>pix[2][0]+90,JSON.stringify(pix));
   const unchanged=await p.evaluate(id=>JSON.parse(localStorage.ai_custom_characters).find(x=>x.id===id).avatar,id);
   assert.ok(data[1].img.includes(unchanged),'role source image unchanged');
  }
  await p.goto(server.origin+'/companion/live.html?roleId=role-none');await p.waitForFunction(()=>document.querySelector('#hostNameTop').textContent.includes('无头像'),null,{polling:100});
  assert.equal(await p.locator('#hostPortrait').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(222, 222, 222)');
  assert.equal(await p.locator('#hostPortrait').evaluate(e=>getComputedStyle(e).backgroundImage),'none');
  assert.deepEqual(errors,[]);
  await ctx.close();console.log('PASS live portrait full proportions and original color bands',apple?'WebKit':'Chromium',width);
 }
}finally{await browser.close();await server.close();}
