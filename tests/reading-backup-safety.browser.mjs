import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const account='MAO-AAAAAAAAAAAA';
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response:res,body:html.replace('<head>','<head>'+tags)});});
 const p=await ctx.newPage();p.on('dialog',d=>d.accept());await p.goto(server.origin+'/settings/settings.html');await p.waitForFunction(()=>!!window.MAOMAOBackupEngine);
 const fixture=await p.evaluate(()=>{const token=encodeURIComponent(JSON.stringify([window.__MAO_ACCOUNT_SCOPE__.accountId,window.__MAO_ACCOUNT_SCOPE__])),d=new Date(),day=d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();const keys={budget:'maomao_reader_budget_v1:'+token,consent:'maomao_reader_coread_v1:'+token,progress:'maomao_reader_progress_v1:'+token+':book1',request:'maomao_reader_request_v1:'+token};
 localStorage.setItem(keys.budget,JSON.stringify({day,count:2,lastAuto:20,attempted:['old']}));localStorage.setItem(keys.consent,JSON.stringify({auto:true,interval:60,limit:20}));localStorage.setItem(keys.progress,'{"chapter":1,"paragraph":2}');localStorage.setItem('maomao_reader_settings_v1','{"fs":18}');return {day,keys};});
 await p.evaluate(()=>{window.exports=[];const create=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){if(blob.type==='application/json')window.exports.push(blob.text());return create(blob);};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this);};});
 const getExport=()=>p.evaluate(async()=>{const before=window.exports.length;await MAOMAOBackupEngine.exportScope('reading');return window.exports.length>before?JSON.parse(await window.exports.at(-1)):null;});
 const other=await ctx.newPage();await other.goto(server.origin+'/library/library.html');
 await other.evaluate(key=>{navigator.locks.request(key,{mode:'exclusive'},()=>{window.holding=true;return new Promise(resolve=>window.release=resolve);});},fixture.keys.request);await other.waitForFunction(()=>window.holding===true);
 assert.equal(await getExport(),null,'real reading backup refuses while co-read lock held');await other.evaluate(()=>window.release());await other.close();
 let old=await getExport();for(let i=0;!old&&i<12;i++){await p.waitForTimeout(250);old=await getExport();}
 assert.ok(old?.__backup.complete);assert.equal(JSON.parse(old.data[fixture.keys.budget]).count,2);assert.ok(old.data[fixture.keys.consent]);assert.ok(old.data[fixture.keys.progress]);assert.ok(old.data.maomao_reader_settings_v1);
 await p.evaluate(({day,keys})=>{localStorage.setItem(keys.budget,JSON.stringify({day,count:7,lastAuto:40,attempted:['new']}));localStorage.setItem(keys.consent,JSON.stringify({auto:false,interval:180,limit:20}));},fixture);
 const restore=obj=>p.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'reading-fixture.json',{type:'application/json'}),'reading'),obj);
 // Cross-account, even with an otherwise valid manifest, cannot import auth or budget.
 const foreign=structuredClone(old),foreignKey='maomao_reader_budget_v1:'+encodeURIComponent(JSON.stringify(['MAO-BBBBBBBBBBBB',null]));foreign.data[foreignKey]=foreign.data[fixture.keys.budget];delete foreign.data[fixture.keys.budget];const list=foreign.__backup.manifest.localStorage.keys;list[list.indexOf(fixture.keys.budget)]=foreignKey;
 await restore(foreign);await p.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('其他账号'),null,{timeout:12000});
 // Restore older valid package; preserves local opt-out and monotonic ledger.
 await restore(old);await p.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('导入成功'),null,{timeout:20000});
 const state=await p.evaluate(({keys})=>({budget:JSON.parse(localStorage.getItem(keys.budget)),consent:JSON.parse(localStorage.getItem(keys.consent)),progress:localStorage.getItem(keys.progress)}),fixture);
 assert.equal(state.budget.count,7);assert.ok(state.budget.attempted.includes('new')&&state.budget.attempted.includes('old'));assert.equal(state.budget.lastAuto,40);assert.equal(state.consent.auto,false);assert.equal(state.progress,'{"chapter":1,"paragraph":2}');
 console.log('PASS real reading Settings category backup, held co-read lock rejects, foreign ledger rejects, old ledger never rewinds/consent stays disabled',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
