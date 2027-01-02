// Local Moments image-only and mixed comments on both browser engines.
import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=apple ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
 { const route='/chat/v21/r21.html?page=moments';
  const requests=[];
  const page=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  await page.route('**/*', async interceptor=>{
    const url=new URL(interceptor.request().url());
    if(url.origin!==server.origin)return interceptor.abort();
    if(url.pathname==='/api/accounts/me')return interceptor.fulfill({json:{ok:true,account:{id:'MAO-MOMENTQA001',role:'user',status:'active'}}});
    if(url.pathname.startsWith('/__moment-test/')){
      requests.push(url.pathname);
      const color=url.pathname.endsWith('me.svg')?'#555':'#999';
      return interceptor.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="'+color+'"/></svg>'});
    }
    return interceptor.continue();
  });
  await page.addInitScript(origin=>{
    if(localStorage.getItem('__stable_moment_fixture'))return;
    localStorage.setItem('__stable_moment_fixture','1');
    const me=origin+'/__moment-test/me.svg', role=origin+'/__moment-test/role.svg';
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本机作者',avatar:me}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-stable',name:'另一位作者',avatar:role}]));
    localStorage.setItem('moments',JSON.stringify([
      {id:'post-me',authorId:'me',author:'本机作者',avatar:me,content:'第一条合成动态',time:2,liked:false,likes:0,commentList:[{id:'original-comment',authorId:'role-stable',authorName:'另一位作者',content:'已有评论'}]},
      {id:'post-other',authorId:'role-stable',author:'另一位作者',avatar:role,content:'第二条合成动态',time:1,liked:false,likes:0,commentList:[]}
    ]));
  },server.origin);
  await page.goto(server.origin+route);
  await page.waitForURL(url=>url.pathname==='/chat/v21/r21.html'&&url.searchParams.get('page')==='moments');
  const first=page.locator('#postList .timeline-item').filter({hasText:'第一条合成动态'});
  await first.locator('.momentbar [data-fold]').tap();
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=1200;c.height=600;
    const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,c.width,c.height);
    return c.toDataURL().split(',')[1];
  });
  async function attach(){
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),first.getByLabel('添加评论图片').tap()]);
  await picker.setFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
  await first.getByLabel('移除待发送图片').waitFor();

  }
  const send=first.locator('.comment-form button.text-action');
  const photo=first.getByLabel('查看评论图片');
  await attach();
  await send.tap();
  await photo.waitFor();
  const records=()=>page.evaluate(()=>JSON.parse(localStorage.moments).find(p=>p.id==='post-me').commentList);
  const saved=await records();
  assert.equal(saved.length,2);
  assert.equal(saved[1].content,'');
  assert.match(saved[1].image,/^data:image\/jpeg;base64,/);
  assert.ok(saved[1].image.length<=160000);
  assert.deepEqual(await page.evaluate(async src=>{
    const img=new Image();img.src=src;await img.decode();return [img.width,img.height];
  },saved[1].image),[800,400]);
  await page.reload();
  await first.locator('.momentbar [data-fold]').tap();
  await photo.waitFor();
  await first.locator('.comment-form input').fill('图文评论');
  await attach();
  await page.evaluate(()=>{
    const save=MaoV21Chat.addMomentComment;
    MaoV21Chat.addMomentComment=function(){MaoV21Chat.addMomentComment=save;throw new Error('simulated storage failure');};
  });
  await send.tap();
  assert.equal((await records()).length,2);
  assert.equal(await first.locator('.comment-form input').inputValue(),'图文评论');
  await first.getByLabel('移除待发送图片').waitFor();
  await send.tap();
  await photo.nth(1).waitFor();
  const final=await records();
  assert.equal(final.length,3);
  assert.equal(final[2].content,'图文评论');
  assert.ok(final[2].image);
  await photo.first().tap();
  await page.locator('#overlayContent .fullphoto').waitFor();
  console.log('PASS',apple?'WebKit':'Chromium','image-only, reload, mixed comment and retry');
 }
} finally { await browser.close(); await server.close(); }
