import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const o=process.env.R3_OUT;
const s=fs.readFileSync(process.env.SRC,'utf8'),a=JSON.parse(s.split('settingsPageSourceArchive')[1].split('>')[1].split('<')[0])['01'],h=Buffer.from(a.html_b64,'base64').toString(),file='settings/settings.html',t=fs.readFileSync(file,'utf8'),p=JSON.parse(t.split('  const PAGES = ')[1].split(';\n')[0])[0];
const extract=x=>h.split('<'+x+'>')[1].split('</'+x+'>')[0];
assert.equal(createHash('sha256').update(h).digest('hex'),a.sha256);
assert.equal(p.css,extract('style'));
assert.deepEqual(p.scripts,[extract('script')]);
assert.equal(p.body,extract('body').replace('<script>'+p.scripts[0]+'</script>','').trim());
const b=await chromium.launch(),server=await startPwaBuiltServer();
try {
await Promise.all([360,375,390,393,412,430].map(async width=>{
 const page=await b.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.request().url().includes('/api/')?r.fulfill({json:{ok:false}}):r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 const results=[];
 for(const ref of [true,false]){
   await page.goto(ref?pathToFileURL(process.env.SRC).href:server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded'});
   await page.locator('.lp-item[data-idx="0"]').tap();
   await page.waitForTimeout(1500);
   const host=ref?page.frameLocator('iframe[data-page="01"]'):page.locator('[data-v9-page="01"]');
   const shot=label=>page.screenshot({path:o+'/'+width+'-'+(ref?'master':'live')+label+'.png'});
   await shot('');
   const metrics=[];
   for(const selector of ['#avatarButton','#nameTrigger','#emailRow','#passwordRow']){
     const el=host.locator(selector);
     const box=await el.boundingBox();
     metrics.push([selector,Math.round(box.x),Math.round(box.y),await el.evaluate(e=>{const c=getComputedStyle(e);return [c.fontFamily,c.fontSize,c.letterSpacing,c.color]})]);
   }
   if(!ref)assert.equal(await host.locator('#avatarButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(222, 222, 222)');
   await host.locator('#nameTrigger').tap();await page.waitForTimeout(500);
   await shot('-modal');
   metrics.push(await host.locator('.glass-panel').first().boundingBox());
   results.push(metrics);
 }
 fs.writeFileSync(o+'/'+width+'.json',JSON.stringify(results));
 assert.deepEqual(results[0],results[1]);
 console.log(width,results.map(r=>r.map(x=>Array.isArray(x)?x.slice(1,3):x)));
 await page.close();
}));
}finally{await b.close();await server.close()}