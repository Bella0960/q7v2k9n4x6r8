import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const baseline=process.env.BASELINE==='1', apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.BUILT_ROOT||'dist'});
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
const profile=apple?await mkdtemp(join(tmpdir(),'mao-forum-webkit-')):null;
let context;
try{
  // WPE's ephemeral storage cannot persist Blobs. A fresh on-disk browser
  // profile exercises the real IndexedDB repository, with no mock storage.
  context=apple?await webkit.launchPersistentContext(profile,{...devices['iPhone 13']}):await browser.newContext({...devices['Pixel 7']});
  const page=context.pages()[0]||await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='127.0.0.1'||u.protocol==='blob:'||u.protocol==='data:'?r.continue():r.abort()});
  await page.goto(server.origin+'/forum/forum.html');
  await page.waitForFunction(()=>window.ForumMedia&&window.PhoneStorage?.repository?.media);
  const seeded=await page.evaluate(async()=>{
    const files=[];
    for(let i=0;i<4;i++){
      const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;
      const ctx=canvas.getContext('2d');ctx.fillStyle='rgb('+50*i+',100,160)';ctx.fillRect(0,0,8,8);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      files.push(new File([blob],'test-'+i+'.png',{type:'image/png'}));
    }
    const assets=await ForumMedia.upload(files,'forum_post','test-fixture');
    const posts=Array.from({length:100},(_,i)=>({id:'fixture-'+i,name:'图文测试',avatar:'',role:'user',topic:'今日话题',time:'刚刚',title:'图片帖子 '+i,body:'本地测试图片，不涉及线上数据',mediaAssetIds:assets,likes:0,comments:[],liked:false,owner:'me',created:Date.now()-i,tag:'me',themeId:'reality'}));
    localStorage.setItem('forum_posts',JSON.stringify(posts));
    return {assets:assets.length}
  });
  // Attach only test instrumentation to the real repository script on reload.
  await page.route('**/media-repository.js*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text())+"\n;(function(){\n    const repo=PhoneStorage.repository.media(PhoneStorage.result);\n    const proto=Object.getPrototypeOf(repo),original=proto.toObjectUrl;\n    const stats=window.__testMediaStats={reads:0,pending:0,max:0,created:new Set(),revoked:new Set(),hold:false,releases:[]};\n    proto.toObjectUrl=async function(id){\n      stats.reads++;stats.pending++;stats.max=Math.max(stats.max,stats.pending);\n      try{\n        const r=await original.call(this,id);\n        if(r?.ok){const url=r.value.url;stats.created.add(url);\n          const revoke=r.value.revoke;r.value.revoke=()=>{stats.revoked.add(url);revoke()};\n        }\n        if(stats.hold)await new Promise(resolve=>stats.releases.push(resolve));\n        return r;\n      }finally{stats.pending--}\n    };\n    const origRevoke=URL.revokeObjectURL.bind(URL);\n    URL.revokeObjectURL=url=>{if(stats.created.has(url))stats.revoked.add(url);origRevoke(url)};\n\n})();"});
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__testMediaStats&&document.querySelectorAll('#viewRoot img[data-forum-media-asset]').length>=400);
  seeded.images=await page.locator('#viewRoot img[data-forum-media-asset]').count();
  // The real feed and actual IndexedDB media repository are used. Only the
  // synthetic test posts and a controllable result-delivery delay are injected.
  assert.ok(seeded.assets===4&&seeded.images>=400,JSON.stringify(seeded));
  const snapshot=()=>page.evaluate(()=>{const s=__testMediaStats;return {reads:s.reads,pending:s.pending,max:s.max,created:s.created.size,revoked:s.revoked.size,live:s.created.size-s.revoked.size,attached:document.querySelectorAll('#viewRoot img[data-forum-object-url]').length}});
  const imgs=page.locator('#viewRoot img[data-forum-media-asset]');
  await imgs.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#viewRoot img[data-forum-media-asset]')?.naturalWidth>0).catch(async e=>{console.error('image diagnostic',await page.evaluate(async()=>{const i=document.querySelector('#viewRoot img[data-forum-media-asset]');const r=i?.getBoundingClientRect();return {src:!!i?.src,complete:i?.complete,alt:i?.alt,rect:r?.toJSON(),scroll:document.getElementById('scrollArea')?.scrollTop,created:__testMediaStats.created.size,reads:__testMediaStats.reads,pending:__testMediaStats.pending,fetch:i?.src?await fetch(i.src).then(async r=>({ok:r.ok,bytes:(await r.blob()).size})).catch(e=>String(e)):null}}));throw e});
  await page.waitForFunction(()=>__testMediaStats.pending===0);
  const initial=await snapshot();
  console.log(JSON.stringify({baseline,apple,seeded,initial}));
  if(baseline){assert.ok(initial.reads>=seeded.images);}
  else{
    assert.ok(initial.reads<seeded.images/4,JSON.stringify(initial));
    assert.ok(initial.max<=4);
    assert.equal(initial.live,initial.attached);
    const far=imgs.nth(Math.floor(seeded.images*.75));
    assert.equal(await far.getAttribute('src'),null);
    await far.evaluate(img=>{const scroll=document.getElementById('scrollArea');const r=img.getBoundingClientRect(),v=scroll.getBoundingClientRect();scroll.scrollTop+=r.top-v.top-v.height/2});
    await page.waitForFunction(index=>{const r=document.querySelectorAll('#viewRoot img[data-forum-media-asset]')[index].getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight},Math.floor(seeded.images*.75));
    await page.waitForFunction(index=>document.querySelectorAll('#viewRoot img[data-forum-media-asset]')[index]?.naturalWidth>0,Math.floor(seeded.images*.75));
    await page.waitForFunction(()=>__testMediaStats.pending===0);
    const scrolled=await snapshot();assert.ok(scrolled.reads>initial.reads&&scrolled.reads<seeded.images/2);assert.equal(scrolled.live,scrolled.attached);
    // Start a real Blob read, replace its DOM before the result is delivered,
    // then release the result. Detached images must never retain a Blob URL.
    await page.evaluate(()=>{__testMediaStats.hold=true;document.getElementById('scrollArea').scrollTop=0});
    await page.locator('#searchToggle').tap();
    await imgs.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>__testMediaStats.releases.length>0);
    await page.evaluate(()=>{window.__oldMediaImg=document.querySelector('#viewRoot img[data-forum-media-asset]')});
    await page.locator('#searchInput').fill('no-such-test-post');
    assert.equal(await page.evaluate(()=>!__oldMediaImg.isConnected),true);
    await page.evaluate(()=>{const s=__testMediaStats;s.hold=false;s.releases.splice(0).forEach(fn=>fn())});
    await page.waitForFunction(()=>__testMediaStats.pending===0&&__testMediaStats.created.size===__testMediaStats.revoked.size);
    assert.equal(await page.evaluate(()=>__oldMediaImg.hasAttribute('src')),false);
    const cleared=await snapshot();assert.equal(cleared.live,0);
    // Leaving the page parks even already started reads; BFCache restoration
    // reuses the original asset IDs without changing the post data.
    await page.evaluate(()=>{__testMediaStats.hold=true;document.getElementById('scrollArea').scrollTop=0});
    await page.locator('#clearSearch').tap();
    await imgs.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>__testMediaStats.releases.length>0);
    await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));const s=__testMediaStats;s.hold=false;s.releases.splice(0).forEach(fn=>fn())});
    await page.waitForFunction(()=>__testMediaStats.pending===0&&__testMediaStats.created.size===__testMediaStats.revoked.size);
    assert.equal((await snapshot()).live,0);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await page.waitForFunction(()=>document.querySelector('#viewRoot img[data-forum-media-asset]')?.naturalWidth>0);
    await page.waitForFunction(()=>__testMediaStats.pending===0);
    const restored=await snapshot();assert.equal(restored.live,restored.attached);assert.ok(restored.max<=4);
    // Simulate the browser's visibility event while an actual media read
    // is in flight. No hidden render initiates another read; visible restores.
    await page.evaluate(()=>{__testMediaStats.hold=true});
    await page.locator('#searchInput').fill('图片帖子');
    await page.waitForFunction(()=>__testMediaStats.releases.length>0);
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
    await page.locator('#clearSearch').tap();
    const hiddenBefore=(await snapshot()).reads;
    await page.evaluate(()=>{const s=__testMediaStats;s.hold=false;s.releases.splice(0).forEach(fn=>fn())});
    await page.waitForFunction(()=>__testMediaStats.pending===0&&__testMediaStats.created.size===__testMediaStats.revoked.size);
    assert.equal((await snapshot()).reads,hiddenBefore);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
    await imgs.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('#viewRoot img[data-forum-media-asset]')?.naturalWidth>0);
    await page.waitForFunction(()=>__testMediaStats.pending===0);
    assert.equal((await snapshot()).max,4);
    // Test account marker only: a late result from a previous scope must
    // never attach, even if its original DOM node is still connected.
    await page.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'fixture-A'};__testMediaStats.hold=true});
    await page.locator('#searchInput').fill('图片帖子');
    await page.waitForFunction(()=>__testMediaStats.releases.length>0);
    await page.evaluate(()=>{window.__oldScopeImage=document.querySelector('#viewRoot img[data-forum-media-asset]');window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'fixture-B'};const s=__testMediaStats;s.hold=false;s.releases.splice(0).forEach(fn=>fn())});
    await page.waitForFunction(()=>__testMediaStats.pending===0&&__testMediaStats.created.size===__testMediaStats.revoked.size);
    assert.equal(await page.evaluate(()=>__oldScopeImage.hasAttribute('src')),false);
    await page.evaluate(()=>{delete window.__MAO_ACCOUNT_SCOPE__});
    await page.locator('#clearSearch').tap();
    await imgs.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('#viewRoot img[data-forum-media-asset]')?.naturalWidth>0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('forum_posts')).filter(x=>x.id.startsWith('fixture-')).length),100);
    console.log(JSON.stringify({scrolled,cleared,restored}));
    assert.deepEqual(errors,[]);
  }
}finally{await context?.close();await browser?.close();await server.close();if(profile)await rm(profile,{recursive:true,force:true})}
