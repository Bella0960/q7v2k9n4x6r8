import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for (const [name,engine] of Object.entries({chromium,webkit})) test('stock widget footprints in mixed desktop grids: '+name, {timeout:180000}, async()=>{
  const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'}); let browser;
  try {
    const executablePath=name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH;
    browser=await engine.launch({executablePath});
    const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:411,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
    const id='MAO-AAAAAAAAAAAA',p=await ctx.newPage();p.setDefaultTimeout(10000);
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()); if(u.origin!==srv.origin)return r.abort();
      if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});
      if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
      if(!u.pathname.endsWith('.html'))return r.continue();
      const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
    });
    const home=async()=>{await p.goto(srv.origin+'/index.html');await p.waitForFunction(()=>localStorage.getItem('ds_layout_v14')&&window.MAOMAOOpenIconCustomize);};
    await home();
    const ids=['postcard','image','clock','clock-lg','polaroid','dialog','duo','triple','photowall','ins','profile','stack','music','todo','calendar','countdown','note','social'];
    const records=[];
    // Every catalog entry is restored from its own saved 4-column desktop,
    // followed by icons. Batch three pages per visit; no layout capacity tricks.
    await p.setViewportSize({width:390,height:844});
    for(let k=0;k<ids.length;k+=3){
      let batch=ids.slice(k,k+3);
      await p.evaluate(({ids,batch})=>{
        const l=JSON.parse(localStorage.ds_layout_v14);
        l.pages=batch.map((id,i)=>[id,['app_takeout','app_growth','app_cafe'][i]]);
        l.removed=ids.filter(id=>!batch.includes(id));
        localStorage.setItem('ds_layout_v14',JSON.stringify(l));
      },{ids,batch});await home();
      for(const width of [360,390,411,430,600,768]){
        await p.setViewportSize({width,height:width>=600?960:844});
        for(const size of ['small','medium','large']){
          await p.evaluate(s=>{document.documentElement.setAttribute('data-theme','liquid-glass');document.documentElement.setAttribute('data-icon-size',s);document.documentElement.setAttribute('data-mao-icon-size-custom','');},size);
          const sample=await p.evaluate(batch=>batch.map((id,i)=>{
            const w=document.querySelector('#gridPage'+i+' > [data-drag="'+id+'"]'),g=w.parentElement,r=w.getBoundingClientRect(),icon=w.nextElementSibling?.querySelector('.app-icon')?.getBoundingClientRect(),cover=w.querySelector('.pc-bg-top')?.getBoundingClientRect();
            const range=document.createRange(), walker=document.createTreeWalker(w,NodeFilter.SHOW_TEXT);let bottom=r.y,right=r.x;
            while(walker.nextNode()){const n=walker.currentNode,el=n.parentElement;if(!n.nodeValue.trim()||!el||el.closest('.ds-del,svg,script,style,[hidden]')||!el.getClientRects().length)continue;range.selectNodeContents(n);for(const b of range.getClientRects()){bottom=Math.max(bottom,b.bottom);right=Math.max(right,b.right);}}
            const full=getComputedStyle(w).gridColumnStart==='span 4', gs=getComputedStyle(g);
            const usable=g.clientWidth-parseFloat(gs.paddingLeft)-parseFloat(gs.paddingRight);
            const parts=Array.from(w.querySelectorAll('.pc-avatar,.pc-bg-top,.pc-name,.pc-sign,.stack-img,.sc-polaroid,.pf-stat,.pw-item,.triple-item')).map(e=>e.getBoundingClientRect());
            const edgeOverflow=Math.max(0,...parts.map(b=>Math.max(r.left-b.left,b.right-r.right,b.bottom-r.bottom,r.top-b.top)));
            return {id,edgeOverflow,usable,w:r.width,h:r.height,grid:g.clientWidth,spill:Math.round(bottom-r.bottom),side:Math.round(right-r.right),gap:icon&&icon.left<r.right&&icon.right>r.left?Math.round(icon.top-bottom):null,cover:cover&&Math.round(cover.width),full};
          }),batch);
          records.push(...sample.map(o=>({...o,width,size})));
        }
      }
    }
    const worst=id=>records.filter(r=>r.id===id).sort((a,b)=>b.spill-a.spill)[0];
    console.log(name,JSON.stringify(ids.map(id=>worst(id))));
    console.log('postcard',JSON.stringify(records.find(r=>r.id==='postcard'&&r.width===411&&r.size==='large')));
    assert.equal(records.length,18*6*3);
    for(const r of records){
      const label=JSON.stringify(r);assert.ok(r.w>0&&r.h>0&&r.w<=r.grid+1,label);
      if(r.full)assert.ok(Math.abs(r.usable-r.w)<1,label);
      assert.ok(r.spill<=1&&r.side<=1&&(r.gap==null||r.gap>=0)&&r.edgeOverflow<=1,label);
      if(r.id==='postcard')assert.equal(r.cover,Math.round(r.w),label);
    }
  }finally{await browser?.close();await srv.close();}
});
