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
 await p.locator('[data-drag="app_theme_studio"]').tap();await p.waitForURL('**/theme-studio/workbench.html');assert.equal(await p.locator('h1').textContent(),'美化工作台');assert.equal(await p.locator('[data-workbench-panel]').count(),10);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'workbench directory fits viewport');
 assert.equal(await p.locator('.group[open]').count(),0,'all primary directory groups begin at the same collapsed level');
 for(const width of [360,375,390,393,412,430,600,768]){
  await p.setViewportSize({width,height:width>=600?960:844});
  const geometry=await p.locator('.group-title').evaluateAll(rows=>rows.map(r=>{const x=r.getBoundingClientRect();return {x:x.x,y:x.y,width:x.width,bottom:x.bottom};}));
  assert.ok(geometry[0].x<geometry[1].x&&geometry[0].y<geometry[1].y&&Math.abs(geometry[0].x-geometry[2].x)<1,'approved staggered two-column editorial composition');
  assert.ok(geometry[0].bottom<=geometry[1].y&&geometry[1].bottom<=geometry[2].y,'staggered chapters do not overlap');
  assert.ok(geometry.every(g=>g.x>=0&&g.x+g.width<=width+1&&g.width>=100),'every chapter remains an accessible full target');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow '+width);
 }
 await p.setViewportSize({width:390,height:844});

 assert.equal(await p.evaluate(()=>Array.from(document.querySelectorAll('.group-title')).every(el=>{const p=getComputedStyle(el,'::after');return ['none','normal','""'].includes(p.content)&& (p.content!=='""'||p.pointerEvents==='none')})) ,true,'no extra plus/minus markers or intercepting decorative overlays');
 const desktopGroup=p.locator('.group').nth(1);assert.equal(await desktopGroup.getAttribute('open'),null);
 await desktopGroup.locator('summary').tap();await desktopGroup.locator('[data-workbench-panel="desktop"]').waitFor({state:'visible'});
 await p.locator('.contents-spread.is-open').waitFor();assert.equal(await p.locator('.group').nth(0).isVisible(),false,'selected chapter is a full-width independent directory');
 await desktopGroup.locator('summary').tap();await desktopGroup.locator('[data-workbench-panel="desktop"]').waitFor({state:'hidden'});
 await p.locator('.group').nth(0).waitFor({state:'visible'});assert.equal(await p.locator('.contents-spread.is-open').count(),0);

 const destinations=[['chat-detail','**/theme-studio/theme-studio.html?**','#panelTitle','聊天详情'],['bubble','**/theme-studio/theme-studio.html?**','#panelTitle','聊天气泡'],['css','**/beauty/beauty.html?**','#tabCss:not(.hide)',null],['widgets','**/theme-studio/widget-studio.html?**','#cwSave',null],['font','**/settings/settings.html?**','#fontsPage.active .subhero h2','字体管理'],['icons','**/settings/settings.html?**','#iconsPage.active .subhero h2','图标管理'],['desktop','**/settings/appearance.html?**','#appBack',null],['presets','**/theme-studio/works.html?**','#worksCount',null]];
 async function openPanel(id){const target=p.locator('[data-workbench-panel="'+id+'"]');const group=p.locator('details:not([open]):has([data-workbench-panel="'+id+'"]) > summary');if(await group.count())await group.tap();await target.tap();}
 for(const [id,url,selector,content] of destinations){await openPanel(id);await p.waitForURL(url);await p.locator(selector).first().waitFor();if(content)assert.equal(await p.locator(selector).textContent(),content);await p.getByRole('button',{name:'返回美化工作台'}).or(p.getByRole('link',{name:'返回美化工作台'})).or(p.locator('.back-btn')).first().tap();await p.waitForURL('**/theme-studio/workbench.html');}
 await openPanel('market');await p.waitForURL('**/theme-store/theme-store.html');await p.locator('#categoryNav [data-category="categories"]').tap();await p.locator('[data-sf="category"][data-id="studio"]').tap();await p.waitForURL('**/theme-studio/workbench.html');
 console.log('PASS two-app desktop migration, one workbench directory, contextual independent editor returns and marketplace entry',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
