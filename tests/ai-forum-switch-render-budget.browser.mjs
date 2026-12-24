import assert from 'node:assert/strict';
import { chromium,webkit,devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',old=process.env.BASELINE==='1';
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const server=await startPwaBuiltServer();
const fixtureId='MAO-FORUMSWITCH0001',count=600;
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:fixtureId,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}});return r.continue()});
 const p=await context.newPage();
 const url=server.origin+'/forum/forum.html';
 await p.goto(url,{waitUntil:'domcontentloaded'});
 await p.locator('#viewRoot h1').waitFor();
 await p.evaluate(count=>{
  const posts=Array.from({length:count},(_,i)=>({id:'fixture_'+i,name:'测试者'+i,owner:i%2?'me':'person',tag:i%2?'me':'test',themeId:'reality',title:'测试主题 '+i,body:'测试帖子正文 '+i,topic:'生活观察',created:i+1,likes:i%30,comments:[],mediaAssetIds:[]}));
  // There is one tagged record outside current theme and one role placeholder.
  posts.push({id:'not_visible',themeId:'academy',title:'另一个主题',name:'测试',body:'主题隔离',owner:'person',comments:[]});
  posts.push({id:'placeholder',themeId:'reality',title:'占位记录',name:'角色',body:'占位',owner:'role',generatedBy:'fallback',comments:[]});
  localStorage.setItem('forum_posts',JSON.stringify(posts));localStorage.setItem('forum_config',JSON.stringify({theme:'reality',name:'我的论坛',world:'本地测试，不请求外部服务'}));
 },count);
 await p.reload({waitUntil:'domcontentloaded'});
 await p.waitForFunction(count=>document.querySelectorAll('#viewRoot article.post').length>=count-1,count);
 const originalOrder=await p.locator('#viewRoot article.post').evaluateAll(e=>e.map(n=>n.dataset.post));
 assert.equal(new Set(originalOrder).size,originalOrder.length);assert.ok(!originalOrder.includes('not_visible')&&!originalOrder.includes('placeholder'));
 await p.evaluate(()=>{
  const get=Storage.prototype.getItem,profile=PhoneStorage.getMyProfile;
  window.__forumBudget={config:0,avatar:0};
  Storage.prototype.getItem=function(key){if(String(key).includes('forum_config'))window.__forumBudget.config++;return get.call(this,key);};
  PhoneStorage.getMyProfile=function(...args){window.__forumBudget.avatar++;return profile.apply(this,args);};
 });
 async function click(page){
  const nav=p.locator('.nav-item[data-page='+page+']');
  const start=Date.now();await nav.click();
  await p.waitForFunction(page=>document.querySelector('.nav-item[data-page='+page+']').classList.contains('active'),page);return Date.now()-start;
 }
 const discoverMs=await click('discover');
 const rec=await p.locator('#viewRoot article.post').count();assert.equal(rec,4);
 const homeMs=await click('home');
 assert.deepEqual(await p.locator('#viewRoot article.post').evaluateAll(e=>e.map(n=>n.dataset.post)),originalOrder);
 const metrics=await p.evaluate(()=>window.__forumBudget);
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',old,count,metrics,discoverMs,homeMs,visible:originalOrder.length}));
 if(old){assert.ok(metrics.config>=count*2,'baseline must capture redundant reads');assert.ok(metrics.avatar>=count/3);}
 else {assert.ok(metrics.config<=2,'one config snapshot per render');assert.ok(metrics.avatar<=2,'one profile read at most per render');}
 // Runtime settings must be read fresh on the next render, not cached across tabs.
 await p.evaluate(()=>localStorage.setItem('forum_config',JSON.stringify({theme:'academy',name:'我的论坛'})));
 await click('discover');await click('home');
 assert.match(await p.locator('#viewRoot h1').first().innerText(),/校园/);
 assert.equal(await p.locator('#viewRoot [data-post=not_visible]').count(),1,'new theme record is reachable in its feature or feed');
 assert.equal(await p.locator('#viewRoot article.post[data-post=fixture_599]').count(),0);
 console.log('PASS AI forum actual tab switch snapshot, all posts/order and new theme');
 await context.close();
}finally{await browser.close();await server.close();}
