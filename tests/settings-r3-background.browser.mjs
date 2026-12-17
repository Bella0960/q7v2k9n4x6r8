import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
const source=fs.readFileSync(process.env.SRC,'utf8');
const archive=JSON.parse(source.split('settingsPageSourceArchive')[1].split('>')[1].split('<')[0]);
const pages=JSON.parse(fs.readFileSync('settings/settings.html','utf8').split('  const PAGES = ')[1].split(';\n')[0]);
const failures=[];
async function inspect(width){
 const height=width===320?640:width===600?960:844;
 const p=await browser.newPage({viewport:{width,height},isMobile:width<1000,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(7000);
 p.on('pageerror',e=>failures.push([width,e.name]));
 await p.route('**/*',r=>r.request().url().startsWith('file:')||r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 try{
 for(const n of [3,4,5,6,7,2,8,9,10,11,12,13]){
 const key=String(n).padStart(2,'0');
 const css=Buffer.from(archive[key].html_b64,'base64').toString().split('<style>')[1].split('</style>')[0];
 assert.equal(pages[n-1].css,css);
 let master;
 for(const ref of width===390?[true,false]:[false]){
 await p.goto(ref?pathToFileURL(process.env.SRC).href:server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded'});
 await p.locator('.lp-item[data-idx="'+(n-1)+'"]').tap();
 const host=ref?p.frameLocator('iframe[data-page="'+key+'"]'):p.locator('[data-v9-page="'+key+'"]');
 const main=host.locator('.page,.shell').first();
 await main.waitFor();
 await p.waitForTimeout(ref?1100:750);
 const sample=()=>main.evaluate(el=>{
   const root=el.getRootNode(),box=root.host||document.body;
   const bg=root.querySelector('.backdrop');
   const style=getComputedStyle(el);
   return {color:getComputedStyle(box).backgroundColor,gradient:bg?getComputedStyle(bg).backgroundImage:null,
    font:style.fontFamily,padding:style.paddingTop,spacing:style.letterSpacing};
 });
 const data=await sample();
 if(ref)master=data;
 else{
   if(master)assert.deepEqual(data,master,key+' computed');
   const box=await host.boundingBox();
   assert.ok(Math.abs(box.x)<1 && box.width===width && box.height===height,key+' '+JSON.stringify(box));
   assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth+1),key+' overflow');
 }
 for(const pos of [0,0.5,1]){
   const metrics=await main.evaluate((el,pos)=>{
    const root=el.getRootNode(),scroll=root.host||document.scrollingElement;
    const inner=root.querySelector('#main');
    const scroller=inner&&inner.clientHeight<inner.scrollHeight&&getComputedStyle(inner).overflowY==='auto'?inner:scroll;
    scroller.scrollTop=(scroller.scrollHeight-scroller.clientHeight)*pos;
    const bg=root.querySelector('.backdrop')?.getBoundingClientRect();
    return [scroller.scrollTop,bg?.top,bg?.bottom,bg?.width];
   },pos);
   if(!ref&&n>=3&&n<=8)assert.deepEqual(metrics.slice(1),[0,height,width],key+' fixed '+metrics);
   if(process.env.R3_OUT && pos!==0.5 && (width===390||(n>=3&&n<=7&&[320,600].includes(width))))await p.screenshot({path:process.env.R3_OUT+'/bg-'+width+'-'+key+'-'+(ref?'master':'live')+'-'+pos+'.png'});
 }
 if(n===5&&!ref){
   await host.locator('[data-theme="dark"]').first().click();
   assert.ok(await host.evaluate(el=>el.classList.contains('theme-dark')&&getComputedStyle(el).getPropertyValue('--paper').trim().toLowerCase()==='#202426'));
 }
 }
 console.log('PASS',width,key);
 }
 }catch(e){failures.push([width,e.message.slice(0,220)])}finally{await p.close()}
}
try{
 for(const group of [[390,320,600,375,1280],[360,393,411,412,430]])await Promise.all(group.map(inspect));
 console.log(JSON.stringify(failures));
 if(failures.length)process.exitCode=1;
}finally{await browser.close();await server.close()}
