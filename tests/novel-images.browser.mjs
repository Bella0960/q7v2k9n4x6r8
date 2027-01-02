import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:false});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const p=await c.newPage();
 p.setDefaultTimeout(6500);
 const profile='maomao_novel_author_profile_v1',key='maomao_novel_author_v1';
 await p.addInitScript(key=>{
  if(sessionStorage.seed)return;
  sessionStorage.seed='1';
  localStorage.setItem(key,JSON.stringify({works:[{id:'a',title:'测试书',chapters:[]}]}));
 },key);
 await p.goto(server.origin+'/novel/workshop.html');
 const file=async color=>{
  const url=await p.evaluate(color=>{
   const canvas=document.createElement('canvas');
   canvas.width=1920;canvas.height=1200;
   const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,1920,1200);
   return canvas.toDataURL();
  },color);
  return {name:'test.png',mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')};
 };
 const upload=async (sel,color)=>p.locator(sel).first().setInputFiles(await file(color));
 const avatar='.page-author #avatar-uploader';
 const read=()=>p.evaluate(profile=>JSON.parse(localStorage.getItem(profile))?.avatarImage,profile);
 await p.locator('.global-nav [data-target=author]').tap();
 await upload(avatar,'red');
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.avatarImage,profile);
 const red=await read();
 await p.reload();
 await p.locator('.global-nav [data-target=author]').tap();
 await upload(avatar,'green');
 await p.waitForFunction(([k,old])=>JSON.parse(localStorage.getItem(k))?.avatarImage!==old,[profile,red]);
 const green=await read();
 await upload('.page-author #bg-uploader','blue');
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).bg,profile);
 await p.locator('.global-nav [data-target=library]').tap();
 await upload('.page-library .cover-file','orange');
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).works[0].cover,key);
 await p.reload();
 assert.equal(await read(),green);
 const sizes=await p.evaluate(async ([profile,key])=>{
  const a=JSON.parse(localStorage.getItem(profile));
  return Promise.all([a.avatarImage,a.bg,JSON.parse(localStorage.getItem(key)).works[0].cover].map(async src=>{
   const img=new Image();img.src=src;await img.decode();return img.width;
  }));
 },[profile,key]);
 console.log(sizes);
 assert.deepEqual(sizes,[512,1280,960]);
}finally{await browser.close();await server.close()}
