import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'], viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
// QA15 signed default (c84c77ee), not an approximation of a user-custom arrangement.
const original={v:14,pages:[
 ['clock-lg','app_inspect','app_worldbook','app_memory','app_forum','duo','photowall','app_wallet','app_music','app_beauty','app_theme_store'],
 ['app_characters','app_encounter','app_footprint','app_settings','app_tutorial','app_theme_studio','app_finance','app_takeout','app_couple','app_growth','app_companion','app_games','app_luckroom','app_cafe','app_live_room','app_poster'],
 ['app_library','app_envelope','app_diary','app_novelstudio','app_dreamtravel','app_date']],
 dock:['app_chat','app_shop'],removed:['image','postcard','polaroid','dialog','music','clock','todo','calendar','countdown','note','social','triple','ins','profile','stack']};
const merged=structuredClone(original);merged.pages[0].splice(merged.pages[0].indexOf('app_beauty'),1);
const final=structuredClone(merged);final.pages[0].splice(9,0,'app_theme_studio');final.pages[1].splice(final.pages[1].indexOf('app_theme_studio'),1);
const KEY='ds_layout_v14',PRE=KEY+'_before_workbench_merge_v1';
let oldServer;
try{
 if(process.env.QA18_SOURCE){
  const root=path.resolve(process.env.QA18_SOURCE);
  oldServer=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://local'),f=path.resolve(root,'.'+url.pathname);if(!f.startsWith(root+path.sep))throw Error('outside');const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}[path.extname(f)]||'application/octet-stream';res.writeHead(200,{'Content-Type':mime});res.end(await fs.readFile(f));}catch{if(!res.headersSent)res.writeHead(404);res.end();}});await new Promise(resolve=>oldServer.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+oldServer.address().port;
  for(const [layout,count] of [[null,8],[original,7]]){
   const p=await ctx.newPage();
   await p.route(/^https?:\/\//,r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await p.addInitScript(({layout,KEY,PRE})=>{localStorage.removeItem(PRE);if(layout)localStorage.setItem(KEY,JSON.stringify(layout));else localStorage.removeItem(KEY);},{layout,KEY,PRE});
   await p.goto(origin+'/index.html');await p.waitForFunction(()=>window.MAOMAORefreshCustomIcons);
   assert.equal(await p.locator('.home-page[data-page="0"] .desktop-grid>.app-tile').count(),count);
   if(layout){assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),PRE),original);assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY),merged);}
   await p.close();
  }
 }
 const thirdCustom=structuredClone(merged);[thirdCustom.pages[2][0],thirdCustom.pages[2][1]]=[thirdCustom.pages[2][1],thirdCustom.pages[2][0]];
 const removedByOwner=structuredClone(merged);removedByOwner.pages[0].splice(3,1);removedByOwner.removed.push('app_memory');
 const creatorOld=structuredClone(original),creatorMerged=structuredClone(merged),creatorFinal=structuredClone(final);
 for(const l of [creatorOld,creatorMerged,creatorFinal])l.pages[1].splice(l.pages[1].indexOf('app_settings')+1,0,'app_admin_center');
 const cases=[
  ['fresh',null,null,final,8,false],['direct-QA15',original,null,final,8,false],['via-QA18',merged,original,final,8,false],
  ['creator-QA18',creatorMerged,creatorOld,creatorFinal,8,true],['custom-third',thirdCustom,original,thirdCustom,7,false],
  ['user-removed-tile',removedByOwner,original,removedByOwner,6,false],['no-proven-original',merged,null,merged,7,false]
 ];
 for(const [name,state,backup,expected,count,owner] of cases){
  const p=await ctx.newPage();await p.route(/^https?:\/\//,async r=>{
   if(!r.request().url().startsWith(server.origin+'/'))return r.abort();
   if(owner&&r.request().url().endsWith('/index.html')){const res=await r.fetch(),h=await res.text();return r.fulfill({response:res,body:h.replace('<head>','<head><meta name="mao-account-role" content="super_admin">')});}
   return r.continue();
  });
  await p.addInitScript(({KEY,PRE,state,backup})=>{if(sessionStorage.getItem('seeded'))return;sessionStorage.setItem('seeded','1');if(state)localStorage.setItem(KEY,JSON.stringify(state));else localStorage.removeItem(KEY);if(backup)localStorage.setItem(PRE,JSON.stringify(backup));else localStorage.removeItem(PRE);},{state,backup,KEY,PRE});
  await p.goto(server.origin+'/index.html');await p.waitForFunction(()=>window.MAOMAORefreshCustomIcons);
  assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY),expected,name);
  assert.equal(await p.locator('.home-page[data-page="0"] .desktop-grid>.app-tile').count(),count,name);
  assert.equal(await p.locator('.desktop-grid [data-drag="app_theme_studio"]').count(),1,name);
  await p.reload();await p.waitForFunction(()=>window.MAOMAORefreshCustomIcons);
  assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY),expected,name+' idempotent');
  if(backup)assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),PRE),backup,name+' immutable evidence');
  await p.close();
 }
 console.log('PASS exact QA15 default + QA18 merge migration, fresh/creator/reload/custom/removed/no-proof desktop paths',apple?'WebKit':'Chromium');
}finally{if(oldServer)await new Promise(r=>oldServer.close(r));await ctx.close();await browser.close();await server.close();}
