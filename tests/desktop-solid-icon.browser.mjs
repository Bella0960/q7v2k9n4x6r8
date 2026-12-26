// Run after npm run build. Same desktop entry as the mobile interaction benchmark.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try {
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try {
      for(const [settings,filter] of [
        [{},'none'],
        [{home_desktop_opacity:'55'},'blur(14px)'],
        [{home_icon_style:'glass'},'blur(14px)'],
        [{home_custom_icon_bg:'rgba(1,2,3,0.5)'},'blur(14px)'],
        [{home_icon_style:'clean'},'none']
      ]){
        const ctx=await browser.newContext({...devices[engine===webkit?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
        await ctx.route('**/*',r=>{
          const u=new URL(r.request().url());
          if(u.origin!==server.origin)return r.abort();
          if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
          if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
          return r.continue();
        });
        await ctx.addInitScript(s=>Object.assign(localStorage,s),settings);
        const p=await ctx.newPage();
        await p.goto(server.origin+'/index.html',{waitUntil:'domcontentloaded'});
        const state=await p.evaluate(()=>{
          const icons=[...document.querySelectorAll('.app-icon')];
          const read=icon=>{
            const c=getComputedStyle(icon);
            return c.backdropFilter||c.webkitBackdropFilter;
          };
          const filters=[...new Set(icons.map(read))];
          const target=document.querySelector('[data-drag="app_chat"] .app-icon');
          const bg=getComputedStyle(target).backgroundColor;
          // Mimic the custom artwork setter, then clear without reloading.
          target.style.setProperty('background-color','transparent','important');
          const custom=read(target);
          target.style.removeProperty('background-color');
          return {filters,bg,custom,restored:read(target),count:icons.length};
        });
        assert.ok(state.count>=30);
        assert.deepEqual(state.filters,[filter]);
        assert.equal(state.restored,filter);
        assert.equal(state.custom,settings.home_icon_style==='clean'?'none':'blur(14px)');
        if(!Object.keys(settings).length)assert.equal(state.bg,'rgb(201, 201, 201)');
        if(!Object.keys(settings).length){
          // Use the same persisted wallpaper path as the desktop settings. The
          // conditional filter must follow saved artwork without a navigation.
          const wallpaper=await p.evaluate(async()=>{
            const root=document.documentElement,icon=document.querySelector('[data-drag="app_chat"] .app-icon');
            const filter=()=>getComputedStyle(icon).backdropFilter||getComputedStyle(icon).webkitBackdropFilter;
            const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
            const g=canvas.getContext('2d');g.fillStyle='#222';g.fillRect(0,0,4,8);g.fillStyle='#fff';g.fillRect(4,0,4,8);
            await window.MAOMAOWallpaperStore.save(canvas.toDataURL());
            await window.MAOMAOApplyDesktopWallpaper();
            const on=[root.getAttribute('data-home-wallpaper'),filter()];
            await window.MAOMAOWallpaperStore.clear();
            await window.MAOMAOApplyDesktopWallpaper();
            return [on,[root.getAttribute('data-home-wallpaper'),filter()]];
          });
          assert.deepEqual(wallpaper,[['custom','blur(14px)'],[null,'none']]);
        }
        console.log(engine.name(),settings,state);
        await ctx.close();
      }
    } finally {await browser.close();}
  }
} finally {await server.close();}
