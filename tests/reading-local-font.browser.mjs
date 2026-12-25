import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
// Original synthetic test-only glyph outlines; not an OS font or product asset.
const fixtureFont=Buffer.from('AAEAAAAKAIAAAwAgT1MvMkUARlEAAAEoAAAAYGNtYXAAVQDzAAABlAAAAERnbHlmmNwzJAAAAeQAAABOaGVhZDG1S7QAAACsAAAANmhoZWEHHgQSAAAA5AAAACRobXR4BMQAeAAAAYgAAAAKbG9jYQA0ACcAAAHYAAAACm1heHAABgAGAAABCAAAACBuYW1lHki8iQAAAjQAAAFccG9zdABVACQAAAOQAAAAKgABAAAAAQAAMFeKyV8PPPUAAwPoAAAAAOdRhAwAAAAA51GEDAA8AAADwAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAARMADwAjAPAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAAEAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwRMAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAaQMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAETAA8ADwAPAA8AAAAAAACAAAAAwAAABQAAwABAAAAFAAEADAAAAAIAAgAAgAAACAAQQBp//8AAAAgAEEAaf///+H/wf+aAAEAAAAAAAAAAAAAAA0ADQAaACcAAAABADwAAAPAArwAAwAAMyERITwDhPx8ArwAAAEAPAAAA8ACvAADAAAzIREhPAOE/HwCvAAAAQA8AAADwAK8AAMAADMhESE8A4T8fAK8AAAAAAAACgB+AAEAAAAAAAEAGQAAAAEAAAAAAAIABwAZAAEAAAAAAAMAEwAgAAEAAAAAAAQAGQAAAAEAAAAAAAYAFwAzAAMAAQQJAAEAMgBKAAMAAQQJAAIADgB8AAMAAQQJAAMAJgCKAAMAAQQJAAQAMgBKAAMAAQQJAAYALgCwU3ludGhldGljIFJlYWRpbmcgRml4dHVyZVJlZ3VsYXJTeW50aGV0aWMtUmVhZGluZy0xU3ludGhldGljUmVhZGluZ0ZpeHR1cmUAUwB5AG4AdABoAGUAdABpAGMAIABSAGUAYQBkAGkAbgBnACAARgBpAHgAdAB1AHIAZQBSAGUAZwB1AGwAYQByAFMAeQBuAHQAaABlAHQAaQBjAC0AUgBlAGEAZABpAG4AZwAtADEAUwB5AG4AdABoAGUAdABpAGMAUgBlAGEAZABpAG4AZwBGAGkAeAB0AHUAcgBlAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAMAJABMAAA=','base64');
const apple=process.env.ENGINE==='webkit';
const owner='MAO-TESTTESTTEST0001', other='MAO-TESTTESTTEST0002';
const assets={async fetch(req){
 const url=new URL(req.url),name=url.pathname.slice(1)||'index.html';
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',json:'application/json'};
 try{return new Response(await fs.readFile('dist/'+name),{headers:{'content-type':types[name.split('.').at(-1)]||'application/octet-stream','access-control-allow-origin':'*'}});}
 catch{return new Response(null,{status:404});}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async req=>{
 const cookie=req.headers.get('cookie')||'';
 if(new URL(req.url).pathname==='/api/accounts/me'&&cookie.includes('mao_synthetic='))return Response.json({ok:true,account:{id:cookie.includes('mao_synthetic=2')?other:owner,username:'QA Synthetic',role:'user',status:'active'}});
 return Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
}})}};
const server=http.createServer(async(req,res)=>{
 try{const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}
 catch(e){res.writeHead(500).end();console.error(e);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},screen:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
try {
 await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 const remote=[];await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():(remote.push(r.request().url()),r.abort()));
 const p=await ctx.newPage();p.setDefaultTimeout(16000);
 const screen=async(name)=>{if(process.env.SCREEN_PREFIX)await p.screenshot({path:process.env.SCREEN_PREFIX+'-'+name+'.png',scale:'css',animations:'disabled'});};
 await p.goto(origin+'/library/library.html');
 await p.locator('.tab-item[data-route=settings]').tap();
 await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id,owner);
 await screen('settings');
 const choose=p.waitForEvent('filechooser');await p.locator('#readerFontImport').tap();
 await (await choose).setFiles({name:'独立验收字体.ttf',mimeType:'font/ttf',buffer:fixtureFont});
 await p.getByText('已导入 独立验收字体',{exact:false}).waitFor();
 await p.locator('#readerFontFile').setInputFiles({name:'合成验证 otf.otf',mimeType:'font/otf',buffer:Buffer.from('T1RUTwAJAIAAAwAQQ0ZGILUJLAsAAAMQAAAAi09TLzJFAEZRAAABAAAAAGBjbWFwAFYA8gAAAqwAAABEaGVhZDHJTCoAAACcAAAANmhoZWEHCgQmAAAA1AAAACRobXR4BMQAeAAAA5wAAAAKbWF4cAAEUAAAAAD4AAAABm5hbWWhiJoAAAABYAAAAUpwb3N0AAMAAAAAAvAAAAAgAAEAAAABAAAzzn9UXw889QADA+gAAAAA51GEeQAAAADnUYR5AFAAAAPAAlgAAAADAAIAAAAAAAAAAQAAAyD/OAAABEwAPACgA6wAAQAAAAAAAAAAAAAAAAAAAAEAAFAAAAQAAAADBEwBkAAFAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAA/Pz8/AAAAIABpAyD/OAAAAyAAyAAAAAAAAAAAAAAAAAAAACAAAAAAAAoAfgABAAAAAAABABUAAAABAAAAAAACAAcAFQABAAAAAAADABUAHAABAAAAAAAEABUAAAABAAAAAAAGABMAMQADAAEECQABACoARAADAAEECQACAA4AbgADAAEECQADACoAfAADAAEECQAEACoARAADAAEECQAGACYAplN5bnRoZXRpYyBSZWFkaW5nIE9URlJlZ3VsYXJTeW50aGV0aWMtUmVhZGluZy1PVEZTeW50aGV0aWNSZWFkaW5nT1RGAFMAeQBuAHQAaABlAHQAaQBjACAAUgBlAGEAZABpAG4AZwAgAE8AVABGAFIAZQBnAHUAbABhAHIAUwB5AG4AdABoAGUAdABpAGMALQBSAGUAYQBkAGkAbgBnAC0ATwBUAEYAUwB5AG4AdABoAGUAdABpAGMAUgBlAGEAZABpAG4AZwBPAFQARgAAAAAAAgAAAAMAAAAUAAMAAQAAABQABAAwAAAACAAIAAIAAAAgAEEAaf//AAAAIABBAGn////i/8D/mgABAAAAAAAAAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEABAEAAQEBFFN5bnRoZXRpY1JlYWRpbmdPVEYAAQEBGfgbAvgbA/gYBNuL+lT47AXgD4v3HxLnEQABAQEWU3ludGhldGljIFJlYWRpbmcgT1RGAAAAACIAAQBKAAQBAQ0ZHCj64NsW+gT47P4EBg764NsW+gT47P4EBg764A764NsW+gT47P4EBg4ABEwAPAA8ADwAPAAA','base64')});
 await p.getByText('已导入 合成验证 otf',{exact:false}).waitFor();
 await p.locator('#readerFontFile').setInputFiles({name:'合成验证 woff2.woff2',mimeType:'font/woff2',buffer:Buffer.from('d09GMgABAAAAAAGQAAoAAAAAA8AAAAFJAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAARApUTgE2AiQDCgsKAAQgBYJcByob+wIgngWOa1IPeWyEVqt8tIsfI/h+v9+edw9uDY9eRbSTf+gM6SU8RUIkkpKEQv6qm3B9IxBmwt2oTyjCG1jyTCxdAsmrGZz/4Th/f1P/KIJ5HuVRxvFYNLZI1HnRA2mbBPKsSAPLE8/c1WrbHpJLOER/3qjkWXxokWANdPMUkxplshnZ4Bvgk/oKBcNxxDdpCe3aVZi0zZriCbYEAEjQjoJu9AESBEJkZtdAS3/VrdVqBpHvufvR5fu+tf/2Uv7g97q+y9VTHspXBUUFgqMmeUYgL1sBmRh0khRI+wEqsE6PKggTNLVKmwmtGDIJk4a3GrOqiOwQVpyIVun1oBXznmAK0mrBpx7nAm18Hd0/aGxm4N0qnyJKJcu9rrpzfq+ow9ECZIbmBnQf46bmgNkoBXjBlH5dLGEmR2KZOPSxTSZcEOf1trPOAA==','base64')});
 await p.getByText('已导入 合成验证 woff2',{exact:false}).waitFor();
 await p.locator('#readerFontFile').setInputFiles({name:'假字体.otf',mimeType:'font/otf',buffer:Buffer.from('broken')});
 await p.getByText('原设置未更改',{exact:false}).waitFor();
 const list=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_reader_settings_v1'))?.readerFonts||[]);
 assert.equal((await list()).length,3);
 const saved=(await list())[0];
 assert.equal(await p.evaluate(()=>localStorage.getItem('active_font_preset_id')),null,'global app font untouched');
 assert.equal(await p.evaluate(()=>[...document.fonts].some(f=>f.family==='MaoReaderLocalFont')),false,'font is not installed on settings');
 await p.locator('#importFile').setInputFiles({name:'字体试读.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 排字\n\nAi Ai Ai 这是用来检查字体实际尺寸的一段正文。\n\n“AAAA”仍是同一本书。')});
 await p.locator('#importDialog.is-open').waitFor();await p.locator('#confirmBookImport').tap();
 await p.locator('.tab-item[data-route=shelf]').tap();
 await p.locator('#shelfGrid .book-card').filter({hasText:'字体试读'}).tap();
 const reader=p.locator('#readerView[aria-hidden=false]');await reader.waitFor();
 await p.locator('#readerBody').click({position:{x:125,y:100}});await p.locator('#ctrlSet').tap();
 const prefs=p.locator('#readSettings.is-open');await prefs.waitFor();
 await prefs.locator('#rsLocalFont').scrollIntoViewIfNeeded();
 await prefs.locator('#rsLocalFont').selectOption(saved.id);
 await p.waitForFunction(()=>[...document.fonts].some(f=>f.family==='MaoReaderLocalFont'&&f.status==='loaded'));
 await prefs.locator('#rsLocalFontRemove:not(:disabled)').waitFor();
 const pickerStyle=await prefs.locator('#rsLocalFont').evaluate(el=>{const c=getComputedStyle(el);return [c.webkitAppearance,c.borderTopWidth,c.borderBottomWidth,c.borderRadius];});
 assert.deepEqual(pickerStyle,['none','0px','1px','0px']);
 await p.locator('#toast:not(.show)').waitFor({state:'attached'});
 await screen('select');
 const actual=await reader.locator('.reader-paragraph').first().evaluate(el=>{
  const font=getComputedStyle(el).fontFamily,c=document.createElement('canvas').getContext('2d');
  c.font='16px MaoReaderLocalFont';const builtin=c.measureText('AAAA').width;
  c.font='16px serif';return {font,builtin,ordinary:c.measureText('AAAA').width};
 });
 assert.match(actual.font,/MaoReaderLocalFont/);assert.ok(actual.builtin>actual.ordinary+10,JSON.stringify(actual));
 await p.reload();await reader.waitFor();
 await p.waitForFunction(()=>[...document.fonts].some(f=>f.family==='MaoReaderLocalFont'&&f.status==='loaded'));
 await p.locator('#readerBody').click({position:{x:125,y:100}});await p.locator('#ctrlSet').tap();
 await prefs.locator('#rsPaper').tap();
 await prefs.locator('#rsPaperDetails > summary').tap();
 await prefs.getByText('字体与标记',{exact:true}).tap();
 const quoteFontId=(await list())[1].id;
 await prefs.locator('#rsPaperQuoteFont').selectOption(quoteFontId);
 await p.waitForFunction(()=>[...document.fonts].some(f=>f.family==='MaoReaderQuoteFont'&&f.status==='loaded'));
 assert.match(await reader.locator('.paper-quote').first().evaluate(el=>getComputedStyle(el).fontFamily),/MaoReaderQuoteFont/);
 assert.match(await reader.locator('.reader-paragraph').first().evaluate(el=>getComputedStyle(el).fontFamily),/MaoReaderLocalFont/);
 await p.goto(origin+'/settings/backup-center.html');
 await p.waitForFunction(()=>window.MAOMAOBackupEngine);
 const backup=await p.evaluate(async()=>{
   const create=URL.createObjectURL;let capture;
   URL.createObjectURL=function(b){if(b.type==='application/json')capture=b;return create.call(URL,b);};
   try{await MAOMAOBackupEngine.exportScope('reading');return capture?JSON.parse(await capture.text()):null;}
   finally{URL.createObjectURL=create;}
 });
 assert.equal(JSON.parse(backup.data.maomao_reader_settings_v1).font,saved.id);
 assert.equal(backup.__backup.complete,true,JSON.stringify(backup.__backup.manifest.media));
 const font=backup.indexedDB['maomao-reading-library'].reader_fonts.find(f=>f.id===saved.id);
 assert.equal(Buffer.from(font.bytes,'base64').compare(fixtureFont),0,'reading category preserves binary bytes');
 const fresh=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await fresh.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 await fresh.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const restored=await fresh.newPage();
 restored.on('dialog',async dlg=>{assert.match(dlg.message(),/只恢复「书架与阅读」/);await dlg.accept();});
 await restored.goto(origin+'/settings/backup-center.html');
 await restored.waitForFunction(()=>window.MAOMAOBackupEngine);
 await restored.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'synthetic-reading.json',{type:'application/json'}),'reading'),backup);
 await restored.waitForFunction(id=>JSON.parse(localStorage.getItem('maomao_reader_settings_v1')||'null')?.font===id,saved.id,{timeout:18000});
 await restored.goto(origin+'/library/library.html#shelf');
 await restored.locator('#shelfGrid .book-card').filter({hasText:'字体试读'}).tap();
 await restored.waitForFunction(()=>[...document.fonts].some(f=>f.family==='MaoReaderLocalFont'&&f.status==='loaded'));
 assert.match(await restored.locator('.reader-paragraph').first().evaluate(el=>getComputedStyle(el).fontFamily),/MaoReaderLocalFont/);
 await restored.waitForFunction(()=>[...document.fonts].some(f=>f.family==='MaoReaderQuoteFont'&&f.status==='loaded'));
 assert.match(await restored.locator('.paper-quote').first().evaluate(el=>getComputedStyle(el).fontFamily),/MaoReaderQuoteFont/);
 await fresh.close();

 await ctx.addCookies([{name:'mao_synthetic',value:'2',url:origin}]);await p.goto(origin+'/library/library.html#settings');
 await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id,other);
 assert.deepEqual(await list(),[]);assert.equal(await p.evaluate(()=>[...document.fonts].some(f=>f.family==='MaoReaderLocalFont')),false);
 assert.equal(remote.length,0);
 console.log('PASS '+(apple?'WebKit':'Chromium')+' actual TTF/OTF/WOFF2 decode and TTF glyph width, picker, scoped persistence & backup binary, bad-file protection, and separate account.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
