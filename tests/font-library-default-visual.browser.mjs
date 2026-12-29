import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const baseline=process.env.FONT_BASELINE_DIST;if(!baseline)throw Error('Supply unmodified baseline dist for this independent comparison');
const engine=process.env.ENGINE==='webkit'?'webkit':'chromium',w=engine==='webkit';const browser=await (w?webkit:chromium).launch({executablePath:w?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const routes=[
 ['/settings/settings.html','.lp-hero',['.lp-hero','.lp-desc','.lp-name','.lp-title','.lp-en']],
 ['/settings/settings.html?page=05&sub=font-manager','#fontsPage.active',['#fontsPage.active h2','#fontPreviewCn','#fontPreviewEn','#fontSize','#fontSizeValue','#fontUploadButton','#fontRestoreActive','#fontsPage [data-save-close]']],
 ['/library/library.html','.hero-title',['.hero-title','.cn-title','.description','.section-title']],
];
try{
 const read=async(root,tag)=>{
  const server=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[w?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==server.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{ok:false}}):r.continue();});
   const p=await ctx.newPage(),results=[];
   await p.addInitScript(()=>{let n=1229;Math.random=()=>((n=(n*1664525+1013904223)>>>0)/4294967296);});
   for(const [i,[path,ready,selectors]] of routes.entries()){
    await p.goto(server.origin+path,{waitUntil:'load'});await p.locator(ready).first().waitFor();await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    // Opening the real font editor animates the shadow panel and its host.
    // Comparing its moving y coordinate with the other build's settled value
    // is not a default-visual comparison. Preserve strict equality; finish
    // real, finite entry transitions on both builds before the measurement.
    await p.locator(ready).first().evaluate(async anchor=>{
      const roots=[document,anchor.getRootNode(),anchor];
      for(let round=0;round<2;round++){
        const live=new Set();
        for(const root of roots){for(const a of root.getAnimations?.({subtree:true})||[]){const end=a.effect?.getComputedTiming?.().endTime;if(a.playState==='running'&&Number.isFinite(end)&&end>0&&end<4000)live.add(a);}}
        await Promise.all([...live].map(a=>a.finished.catch(()=>{})));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      }
    });
    const metrics=[];for(const selector of selectors)metrics.push(await p.locator(selector).first().evaluate(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return [r.x,r.y,r.width,r.height,s.fontFamily,s.fontSize,s.lineHeight,s.fontWeight];}));
    const png=await p.screenshot({animations:'disabled',caret:'hide'});if(process.env.FONT_PROOF_DIR)await writeFile(join(process.env.FONT_PROOF_DIR,engine+'-default-'+tag+'-'+i+'.png'),png);
    results.push({metrics,hash:createHash('sha256').update(png).digest('hex')});
   }return results;
  }finally{await ctx.close();await server.close();}
 };
 const original=await read(baseline,'before'),current=await read(process.env.DIST||'dist','after');
 for(let i=0;i<routes.length;i++){assert.deepEqual(current[i].metrics,original[i].metrics,routes[i][0]);assert.equal(current[i].hash,original[i].hash,routes[i][0]+' default pixels');console.log(routes[i][0],current[i].metrics.length,'default layout/type metrics identical; exact screenshot match:',current[i].hash===original[i].hash);}
}finally{await browser.close();}

