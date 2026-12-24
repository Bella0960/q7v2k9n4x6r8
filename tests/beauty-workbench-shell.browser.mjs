import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 const old={v:14,pages:[['app_music','app_beauty','app_wallet'],['app_settings','app_theme_studio','app_characters','app_theme_store']],dock:['app_chat'],removed:['note']};
 await ctx.addInitScript(old=>{if(!localStorage.getItem('ds_layout_v14'))localStorage.setItem('ds_layout_v14',JSON.stringify(old));},old);
 const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.goto(server.origin+'/index.html');await p.waitForFunction(()=>JSON.parse(localStorage.ds_layout_v14).pages.flat().includes('app_theme_studio')&&!JSON.parse(localStorage.ds_layout_v14).pages.flat().includes('app_beauty'));
 assert.equal(await p.locator('[data-drag="app_beauty"]').count(),0);assert.equal(await p.locator('[data-drag="app_theme_studio"]').count(),1);assert.equal(await p.locator('[data-drag="app_theme_store"]').count(),1);
 const migrated=await p.evaluate(()=>JSON.parse(localStorage.ds_layout_v14));assert.ok(migrated.pages.flat().includes('app_music'));assert.ok(migrated.pages.flat().includes('app_wallet'));assert.ok(migrated.pages.flat().includes('app_characters'));assert.ok(migrated.dock.includes('app_chat'));assert.equal(await p.evaluate(()=>localStorage.getItem('ds_layout_v14_before_workbench_merge_v1')),JSON.stringify(old));
 await p.locator('[data-drag="app_theme_studio"]').tap();await p.waitForURL('**/theme-studio/workbench.html');assert.equal(await p.locator('h1').textContent(),'美化工作台');assert.equal(await p.locator('.atlas-wordmark').innerText(),'WORK\nbench.');assert.equal(await p.locator('[data-workbench-panel]').count(),10);await p.locator('summary[data-area="chat"]').tap();await p.waitForURL('**/workbench.html?area=chat');await p.locator('[data-area="overview"]').tap();assert.equal(await p.locator('[data-workbench-panel]').count(),16);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'workbench fits viewport');
 assert.equal(await p.locator('[data-area-panel]:not([hidden])').count(),1);
 assert.equal(await p.locator('[data-area="overview"]').getAttribute('aria-pressed'),'true');
 for(const width of [360,375,390,393,412,430,600,768]){
  await p.setViewportSize({width,height:width>=600?960:844});
  const rail=await p.locator('.area-rail button').evaluateAll(rows=>rows.map(r=>{const x=r.getBoundingClientRect();return {x:x.x,y:x.y,width:x.width,right:x.right,height:x.height};}));
  assert.equal(rail.length,5);assert.ok(rail.every(g=>g.x>=0&&g.right<=width+1&&g.height>=44&&g.width>=44),'all five targets fit');
  assert.ok(rail.slice(1).every((g,i)=>g.x>=rail[i].right&&Math.abs(g.y-rail[0].y)<1),'one line, no overlap');
  for(const area of ['chat','desktop','assets','works','overview']){
   await p.locator('[data-area="'+area+'"]').tap();
   assert.equal(await p.locator('[data-area-panel]:not([hidden])').count(),1);
   assert.equal(await p.locator('[data-area-panel="'+area+'"]').isVisible(),true);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow '+width+' '+area);
  }
 }
 await p.setViewportSize({width:390,height:844});
 await p.locator('[data-select-area="desktop"].object').tap();assert.equal(await p.locator('[data-workbench-panel="desktop"]').isVisible(),true);
 assert.equal(await p.locator('[data-workbench-panel="chat-list"]').isVisible(),false);
 await p.locator('[data-area="chat"]').tap();assert.equal(await p.locator('[data-workbench-panel="css"]').isVisible(),false);
 await p.locator('.advanced summary').tap();assert.equal(await p.locator('[data-workbench-panel="css"]').isVisible(),true);
 await p.locator('.advanced summary').tap();assert.equal(await p.locator('[data-workbench-panel="css"]').isVisible(),false);
 const destinations=[['chat-detail','**/theme-studio/theme-studio.html?**','#panelTitle','聊天详情'],['bubble','**/theme-studio/theme-studio.html?**','#panelTitle','聊天气泡'],['css','**/beauty/beauty.html?**','#tabCss:not(.hide)',null],['widgets','**/theme-studio/widget-studio.html?**','#cwSave',null],['font','**/settings/settings.html?**','#fontsPage.active .subhero h2','字体管理'],['icons','**/settings/settings.html?**','#iconsPage.active .subhero h2','图标管理'],['desktop','**/settings/appearance.html?**','#appBack',null],['global-theme','**/settings/appearance.html?**','#themeClassicOption',null],['theme-scope','**/settings/settings.html?**','#scopePage.active',null],['desktop-display','**/settings/settings.html?**','#desktopPage.active',null],['message-cards','**/theme-studio/message-cards.html?**','#cardKind',null],['animated-decoration','**/theme-studio/message-cards.html?**','#cardDecorationRail',null],['advanced-bubble','**/beauty/beauty.html?**','#tabVisual:not(.hide)',null],['presets','**/theme-studio/works.html?**','#worksCount',null]];
 async function openPanel(id){const target=p.locator('[data-workbench-panel="'+id+'"]');const area=await target.evaluate(el=>el.closest('[data-area-panel]').dataset.areaPanel);await p.locator('[data-area="'+area+'"]').tap();if(await target.locator('xpath=ancestor::details').count()&&!await target.isVisible())await p.locator('.advanced summary').tap();await target.tap();}
 for(const [id,url,selector,content] of destinations){await openPanel(id);await p.waitForURL(url);await p.locator(selector).first().waitFor();if(content)assert.equal(await p.locator(selector).textContent(),content);
 if(id==='desktop'){assert.equal(await p.locator('#wallpaperInput').count(),1);assert.equal(await p.locator('#themeClassicOption').isVisible(),false);}
 if(id==='animated-decoration'){
  assert.equal(await p.locator('#cardKind').inputValue(),'myAvatarFrame','direct active decoration editor, not a placeholder');
  assert.equal(await p.locator('[data-decoration-kind]').count(),4);
  assert.equal(await p.locator('.card-section[open]').count(),0,'workbench decoration sections start folded');
  await p.locator('#cardBasicSection summary').tap();
  for(const kind of ['partnerAvatarFrame','myBubbleMotion','partnerBubbleMotion','myAvatarFrame']){
   await p.locator('[data-decoration-kind="'+kind+'"]').tap();
   assert.equal(await p.locator('#cardKind').inputValue(),kind);assert.equal(await p.locator('[data-decoration-kind="'+kind+'"]').getAttribute('aria-pressed'),'true');
   assert.ok(await p.locator('#card-upload-image').isVisible());
  }
 }
 if(id==='global-theme'){assert.equal(await p.locator('#themeClassicOption').isVisible(),true);assert.equal(await p.locator('#wallpaperPreviewBox').isVisible(),false);}
 await p.getByRole('button',{name:'返回美化工作台'}).or(p.getByRole('link',{name:'返回美化工作台'})).or(p.locator('.back-btn')).first().tap();await p.waitForURL(u=>u.pathname==='/theme-studio/workbench.html');}
 await openPanel('market');await p.waitForURL('**/theme-store/theme-store.html');await p.locator('#categoryNav [data-category="categories"]').tap();await p.locator('[data-sf="category"][data-id="studio"]').tap();await p.waitForURL('**/theme-studio/workbench.html');assert.equal(await p.locator('.atlas-wordmark').count(),1);
 console.log('PASS two-app desktop migration, one workbench directory, contextual independent editor returns and marketplace entry',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
