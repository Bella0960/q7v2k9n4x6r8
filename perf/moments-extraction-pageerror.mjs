import {chromium} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({root:'dist'}),browser=await chromium.launch(),p=await browser.newPage({serviceWorkers:'block'});
const errors=[];p.on('pageerror',e=>{errors.push(e.stack);console.log('MOMENTS_PAGE_ERROR '+e.stack)});
try{
 await p.goto(server.origin+'/chat/v21/r21.html?page=moments');await p.waitForTimeout(900);
 console.log('MOMENTS_STATE '+JSON.stringify(await p.evaluate(()=>({url:location.href,shared:typeof window.MaoRootMoments,controller:typeof window.momentMedia,state:window.__MAO_V21_R21_STATE__?.page,active:document.querySelector('.page.active')?.id,root:!!document.querySelector('#p-moments'),length:document.querySelectorAll('#pages .page').length,go:typeof window.go,errors:window.__r4InstallErr||''}))));
 if(errors.length)process.exitCode=1;
}finally{await browser.close();await server.close()}
