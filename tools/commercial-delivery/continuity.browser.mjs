// Offline Android-origin simulation. No listener, live requests, account or user data.
// LEGACY_WEB = verified legacy APK assets/www; CONNECTED_WEB = candidate source or dist.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';

const oldRoot = resolve(process.env.LEGACY_WEB || 'dist');
const newRoot = resolve(process.env.CONNECTED_WEB || '.');
const legacy = 'https://appassets.androidplatform.net/assets/www/';
const qa = 'https://preview.mao520.com/';
const A = 'MAO-AAAAAAAAAAAA', B = 'MAO-BBBBBBBBBBBB';
const dir = await mkdtemp(resolve(tmpdir(),'mao-android-'));
const fixture = {
  user_masks: JSON.stringify([{id:'alpha',name:'A'},{id:'beta',name:'B'}]),
  active_mask_id:'beta',
  ai_custom_characters: JSON.stringify([{id:'r1',name:'Fixture',avatar:'img_1'}]),
  phone_current_contact:'r1', settings_statusbar:'0',
  chat_history_r1:JSON.stringify([{mid:'m1',role:'user',type:'text',text:'fixture',maskId:'beta'},
    {mid:'m2',role:'assistant',type:'image',assetId:'asset_1'}]),
  maomao_reader_progress_book1:'38'
};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const hash = data => createHash('sha256').update(data).digest('hex');

async function open(profile, account) {
  const base = account ? qa : legacy;
  const root = account ? newRoot : oldRoot;
  const ctx = await chromium.launchPersistentContext(resolve(dir,profile),{
    viewport:{width:390,height:844},serviceWorkers:'block', acceptDownloads:true,
    executablePath:process.env.CHROMIUM_PATH || undefined
  });
  try {
    await ctx.route('**/*',async route=>{
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      const rel = decodeURIComponent(new URL(url).pathname.slice(new URL(base).pathname.length));
      if (rel === 'api/accounts/me' && account) return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
      if (rel.startsWith('api/')) return route.fulfill({status:404,json:{ok:false}});
      const file = resolve(root, rel);
      if (!file.startsWith(root+sep)) return route.abort();
      if (account && rel==='settings/backup-center.html') {
        const html = await readFile(file,'utf8');
        const tags = '<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user">'+
          '<script src="/account/account-scope.js"></script><script src="/shared/js/mao-account-scope.js"></script>';
        return route.fulfill({contentType:'text/html',body:html.replace(/<head[^>]*>/i, m=>m+tags)});
      }
      try {await route.fulfill({path:file});} catch { await route.abort().catch(()=>{}); }
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(18000);
    page.on('dialog', async d => {
      if (d.type()!=="confirm" || !d.message().includes("覆盖当前全部数据")) await d.dismiss();
      else await d.accept();
    });
    await page.goto(base+'settings/backup-center.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.MAOMAOBackupEngine);
    if (account) await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id &&
      window.__MAO_ACCOUNT_SCOPE__.ready && window.__MAO_ACCOUNT_SCOPE__.lastVerifiedAt>0,account);
    return {ctx,page};
  } catch(e) {await ctx.close();throw e;}
}

async function storage({fixture,png,seed}) {
  if(seed) {
    for(const [k,v] of Object.entries(fixture)) localStorage.setItem(k,v);
    localStorage.setItem('access_token','never-export-synthetic');
  }
  const values = Object.fromEntries(Object.keys(fixture).map(k=>[k,localStorage.getItem(k)]));
  const bytes = Uint8Array.from(atob(png),c=>c.charCodeAt(0));
  const sets = [
    ['maomao-assets',2,[
      ['assets','assetId',{assetId:'asset_1',kind:'image',mime:'image/png',size:bytes.length,createdAt:1700000000001}],
      ['blobs','assetId',{assetId:'asset_1',blob:new Blob([bytes],{type:'image/png'})}],
      ['refs','assetId',{assetId:'asset_1',owner:'chat_r1',createdAt:1700000000011}],
      ['image_records','id',{id:'img_1',assetId:'asset_1',prompt:'fixture'}]]],
    ['maomao-reading-library',1,[
      ['books','id',{id:'book1',title:'Fixture book',content:'fixture page'}],
      ['comments','id',{id:'comment1',bookId:'book1',text:'fixture note'}]]]
  ];
  const rows={};
  for(const [name,version,stores] of sets) {
    const db=await new Promise((ok,no)=>{
      const req=seed?indexedDB.open(name,version):indexedDB.open(name);
      req.onupgradeneeded=()=>{for(const [key,keyPath] of stores)req.result.createObjectStore(key,{keyPath});};
      req.onsuccess=()=>ok(req.result); req.onerror=()=>no(req.error);
    });
    try {
      await new Promise((ok,no)=>{
        const tx=db.transaction(stores.map(s=>s[0]),seed?'readwrite':'readonly');
        tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
        for(const [key,keyPath,row] of stores) {
          const store=tx.objectStore(key);
          if(seed)store.put(row);
          const req=store.get(row[keyPath]);
          req.onsuccess=()=>{rows[key]=req.result??null;};
        }
      });
    }finally{db.close();}
  }
  if(rows.blobs) {
    const blob=rows.blobs.blob;
    rows.blobs={type:blob.type,bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))};
  }
  return {values,rows};
}

async function run(profile,account,action) {
  const {ctx,page}=await open(profile,account);
  try{return await action(page);}finally{await ctx.close();}
}
const get=(p,seed=false)=>p.evaluate(storage,{fixture,png,seed});
try {
  const {baseline,data}=await run('source',null,async p=>{
    const baseline=await get(p,true);
    assert.deepEqual(baseline.values,fixture);
    assert.ok(Object.values(baseline.rows).every(Boolean));
    const downloaded=p.waitForEvent('download');
    await p.evaluate(()=>window.MAOMAOBackupEngine.exportAll());
    const file=await downloaded;
    const data=await readFile(await file.path());
    assert.ok(!data.includes('never-export-synthetic'));
    return {baseline,data};
  });
  console.log('PASS original exporter, independent profile and secret exclusion');
  await run('target',A,async p=>{
    assert.equal(await p.evaluate(()=>localStorage.getItem("user_masks")),null);
    const reload=p.waitForEvent('domcontentloaded');
    await p.locator('#importFileInput').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:data});
    try {await reload;} catch(e) {
      console.error(await p.locator('#toastMsg,#toastBox').first().textContent({timeout:500}).catch(()=>'')); throw e;
    }
    await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready && !!window.MAOMAOBackupEngine);
    assert.deepEqual(await get(p),baseline);
  });
  assert.deepEqual(await run('target',A,p=>get(p)),baseline);
  await run('target',B,async p=>{
    const state=await get(p);
    assert.ok(Object.values(state.rows).every(v=>v===null));
    for(const k of ['user_masks','chat_history_r1','ai_custom_characters'])assert.equal(state.values[k],null);
  });
  assert.deepEqual(await run('target',A,p=>get(p)),baseline);
  assert.deepEqual(await run('source',null,p=>get(p)),baseline);
  assert.equal(hash(Buffer.from(baseline.rows.blobs.bytes)),hash(Buffer.from(png,'base64')));
  console.log('PASS settings import, cold profile reopen, A/B/A isolation, unchanged old profile and image bytes');
} finally {await rm(dir,{recursive:true,force:true});}
