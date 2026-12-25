import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium, webkit } from 'playwright';

const root=process.env.READER_BASELINE_ROOT||resolve(new URL('..',import.meta.url).pathname);
const server=createServer(async(req,res)=>{
 try {
  const pathname=new URL(req.url,'http://localhost').pathname;
  const path=resolve(root,'.'+pathname);
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  const body=await readFile(path);
  res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.js')?'application/javascript':'application/octet-stream'}).end(body);
 } catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
const apple=process.env.ENGINE==='webkit';
try{
 browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']}));
 for(const width of [375,390,430]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const page=await context.newPage();page.setDefaultTimeout(10000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await context.addInitScript(paperEdition=>{
    localStorage.setItem('maomao_reader_settings_v1',JSON.stringify({comments:true,mode:'scroll',paperEdition}));
    window.readerOffsetReads=0;
    document.addEventListener('click',e=>{if(e.target.closest('#shelfGrid .book-card'))window.readingStart=performance.now();},true);
    const offset=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetTop');
    Object.defineProperty(HTMLElement.prototype,'offsetTop',{...offset,get(){if(this.classList.contains('chapter-page'))readerOffsetReads++;return offset.get.call(this);}});
  },process.env.PAPER==='1');
  await page.goto(base+'/library/library.html#shelf');
  const paragraphs=1800, chapters=42;
  const long=Array.from({length:chapters},(_,c)=>'第'+(c+1)+'章 边界 '+(c+1)+'\n'+
    Array.from({length:c===0?paragraphs:17},(_,i)=>'　　片段 '+c+' / '+i+' 的合成阅读定位正文。这个段落不会被删去。').join('\n')).join('\n');
  await page.locator('#importFile').setInputFiles({name:'长篇窗口验收.txt',mimeType:'text/plain',buffer:Buffer.from(long)});
  await page.locator('#confirmBookImport').click();
  await page.locator('#shelfGrid .book-card').filter({hasText:'长篇窗口验收'}).click();
  await page.locator('#readerView[aria-hidden=false]').waitFor();
  const stats=()=>page.evaluate(()=>({
    pages:document.querySelectorAll('#readerBody .chapter-page').length,
    paragraphs:document.querySelectorAll('#readerBody .paragraph-block').length,
    offsetReads:readerOffsetReads,
    top:document.querySelector('#readerBody').scrollTop
  }));
  const initial=await stats();
  const openingMs=Math.round(await page.evaluate(()=>performance.now()-window.readingStart));
  if(process.env.READER_BASELINE_ROOT){
   await page.locator('#readerBody').evaluate(e=>{e.scrollTop=46000;});
   await page.waitForTimeout(120);
   console.log((apple?'WebKit':'Chromium'),width,'original baseline',initial,{openingMs,offsetReads:(await stats()).offsetReads-initial.offsetReads});
   await context.close();continue;
  }
  assert.ok(initial.pages<=3 && initial.paragraphs<=100,JSON.stringify(initial));
  assert.equal(await page.locator('#tocList [data-ch]').count(),chapters);
  // Drive the real scroll container deep into chapter 01. Window selection
  // must follow it without a scan of every chapter's offsetTop.
  await page.locator('#readerBody').evaluate(e=>{e.scrollTop=46000;});
  await page.waitForFunction(()=>Number(document.querySelector('.chapter-page[data-ch="0"] .paragraph-block')?.dataset.readerParagraph)>400);
  const deep=await stats();assert.ok(deep.pages<=3&&deep.paragraphs<=106,JSON.stringify(deep));
  assert.equal(deep.offsetReads-initial.offsetReads,0);
  const visible=()=>page.evaluate(()=>{
   const parent=document.querySelector('#readerBody'),isSmooth=parent.classList.contains('mode-smooth');
   const sec=parent.querySelector('.chapter-page[data-ch="0"]'),r=(isSmooth?sec:parent).getBoundingClientRect();
   return [...sec.querySelectorAll('.paragraph-block')].map(e=>[Number(e.dataset.readerParagraph),e.getBoundingClientRect()]).filter(([,x])=>x.bottom>r.top+.5&&x.top<r.bottom).map(([index,x])=>[index,Math.round(x.top-r.top)])[0];
  });
  const initialAnchor=await visible();assert.ok(initialAnchor&&initialAnchor[0]>400);
  const openSettings=async()=>{
   await page.locator('#readerBody').click({position:{x:130,y:125}});
   await page.locator('#ctrlSet').click();
   await page.locator('#readSettings.is-open').waitFor();
  };
  await openSettings();
  await page.locator('#rsComments').click();
  assert.deepEqual(await visible(),initialAnchor,'comment switch preserves exact top paragraph and offset');
  await page.locator('#rsFsUp').click();
  const afterFont=await visible();
  assert.equal(afterFont[0],initialAnchor[0]);assert.ok(Math.abs(afterFont[1]-initialAnchor[1])<=1,JSON.stringify({initialAnchor,afterFont}));
  await page.locator('#readSettings [data-mode="smooth"]').click();
  const afterMode=await visible();assert.equal(afterMode[0],initialAnchor[0]);assert.ok(Math.abs(afterMode[1]-initialAnchor[1])<=1,JSON.stringify({initialAnchor,afterMode}));
  await page.locator('#readSettings [data-mode="none"]').click();
  assert.deepEqual(await visible(),afterMode,'no-animation mode keeps the same reading anchor');
  await page.locator('#readSettings [data-mode="curl"]').click();
  assert.deepEqual(await visible(),afterMode,'real fold mode preserves the same reading anchor');
  await page.locator('#readSettings [data-mode="smooth"]').click();
  assert.deepEqual(await visible(),afterMode,'back to smooth mode keeps the same reading anchor');
  await page.locator('#sheetBackdrop').click({position:{x:8,y:8}});
  const target=page.locator('.chapter-page[data-ch="0"] [data-reader-paragraph="'+afterMode[0]+'"] .reader-paragraph');
  await target.press('Enter');
  await page.locator('#paragraphSheet.is-open').waitFor();
  assert.match(await page.locator('#paragraphContext').textContent(),new RegExp('0 / '+afterMode[0]+'(?![0-9])'));
  await page.locator('#closeParagraphSheet').click();
  await page.waitForTimeout(750); // existing hold-to-open gesture debounce
  if(!await page.locator('#readerControls').evaluate(el=>el.classList.contains('is-open')))await page.locator('#readerBody').click({position:{x:130,y:125}});
  await page.locator('#ctrlToc').click();
  await page.locator('#tocList [data-ch="33"]').click();
  await page.waitForFunction(()=>document.getElementById('ctrlPage').textContent.startsWith('34/'));
  await page.locator('.chapter-page[data-ch="33"] [data-reader-paragraph="0"]').waitFor();
  assert.match(await page.locator('.chapter-page[data-ch="33"] [data-reader-paragraph="0"]').textContent(),/33 \/ 0/);
  assert.ok((await stats()).pages<=3);
  await page.waitForFunction(()=>Object.keys(localStorage).filter(k=>k.includes('maomao_reader_progress')).some(k=>JSON.parse(localStorage[k]).chapter===33));
  await page.reload();
  await page.waitForFunction(()=>document.getElementById('ctrlPage').textContent.startsWith('34/'));
  assert.match(await page.locator('.chapter-page[data-ch="33"] [data-reader-paragraph="0"]').textContent(),/33 \/ 0/);
  const source=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('maomao-reading-library');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result, request=db.transaction('books','readonly').objectStore('books').getAll();
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{const book=request.result.find(b=>b.name==='长篇窗口验收');db.close();resolve(book?.chapters.map(c=>c.paras.length));};
    };
  }));
  assert.equal(source?.length,chapters); assert.equal(source?.[0],paragraphs); assert.equal(source?.at(-1),17);
  await context.close();
  console.log((apple?'WebKit':'Chromium'),width,'bounded chapter/paragraph DOM and absolute deep/TOC/segment/mode/style anchor passed',initial,deep,initialAnchor,{openingMs});
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
