import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await context.addInitScript(()=>{
   if(!localStorage.getItem('reader-fixture')){localStorage.setItem('reader-fixture','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'r1',name:'测试角色'}]));localStorage.setItem('maomao_reader_settings_v1',JSON.stringify({comments:true,commentRoleId:'r1',mode:'scroll'}));}
   const getAll=IDBObjectStore.prototype.getAll;
   IDBObjectStore.prototype.getAll=function(...args){
     if(location.search==='?readFailure' && ['books','comments'].includes(this.name))throw new DOMException('fixture blocked','InvalidStateError');
     return getAll.apply(this,args);
   };
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){if(window.failReaderPut&&['books','comments'].includes(this.name))throw new DOMException('fixture quota','QuotaExceededError');return put.apply(this,args);};
   const del=IDBCursor.prototype.delete;
   IDBCursor.prototype.delete=function(...args){if(window.failReaderDelete&&this.source.name==='books')throw new DOMException('fixture deletion failed','QuotaExceededError');return del.apply(this,args);};
 });
 const p=await context.newPage();p.on('dialog',d=>d.accept());p.on('pageerror',e=>console.error('page error',e.message));
 const url=server.origin+'/library/library.html#shelf';
 await p.goto(url);await p.locator('#shelfGrid .book-card').first().waitFor();
 await p.evaluate(()=>window.failReaderPut=true);
 await p.locator('#importFile').setInputFiles({name:'Fallback actual.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 归途\n　　这是真实原文。\n　　第二段仍然保存。\n第二章 后来\n　　第三段不丢失。')});
 await p.locator('#confirmBookImport').click();
 const book=()=>p.locator('#shelfGrid .book-card').filter({hasText:'Fallback actual'});
 await book().waitFor();
 const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_reader_local_books_v1'))[0]);assert.equal(saved.chapters.length,2);
 await book().click();await p.locator('#readerView[aria-hidden=false]').waitFor();
 const first=()=>p.locator('.chapter-page[data-ch="0"] [data-reader-paragraph="0"] .reader-paragraph');
 await first().press('Enter');await p.locator('#coReadReplyInput').fill('真实本机段评');await p.locator('#coReadReplySend').click();
 await p.locator('#paragraphCommentThread').getByText('真实本机段评',{exact:false}).waitFor();
 const savedComment=await p.evaluate(()=>JSON.parse(localStorage.getItem('maomao_reader_comments_v1'))[0]);assert.equal(savedComment.bookId,saved.id);
 await p.goto(server.origin+'/library/library.html?readFailure#shelf');
 await book().waitFor();
 await p.locator('#shelfView [data-reader-warning="books"]').waitFor();
 await book().click();
 await p.locator('#readerView[aria-hidden=false]').waitFor();
 await first().press('Enter');
 await p.locator('[data-reader-warning="comments"]').waitFor();
 await p.locator('#paragraphCommentThread').getByText('真实本机段评',{exact:false}).waitFor();
 // Reload with working IndexedDB, not an IDB-read failure: both fallback records remain visible.
 await p.goto(server.origin+'/library/library.html?reopen=1#shelf');await book().waitFor();await book().click();await p.locator('#readerView[aria-hidden=false]').waitFor();await first().waitFor();await first().press('Enter');await p.locator('#paragraphSheet').waitFor({state:'visible'});
 await p.locator('#paragraphCommentThread').getByText('真实本机段评',{exact:false}).waitFor({timeout:7000}).catch(async e=>{console.error('reopen diagnostic',await p.evaluate(()=>({thread:document.querySelector('#paragraphCommentThread').textContent,heading:document.querySelector('#paragraphCommentHeading').textContent,context:document.querySelector('#paragraphContext').textContent,toast:document.querySelector('#toast').textContent,fallback:localStorage.getItem('maomao_reader_comments_v1'),scope:window.__MAO_ACCOUNT_SCOPE__,href:location.href,settings:localStorage.getItem('maomao_reader_settings_v1')})));throw e;});assert.match(await first().textContent(),/真实原文/);
 await p.locator('#closeParagraphSheet').click();await p.locator('#readerBack').click();await p.locator('.tab-item[data-route="settings"]').click();
 // The clear operation migrates fallback rows safely; a subsequent failed
 // books cursor delete rolls the real books/comments transaction back.
 await p.evaluate(()=>window.failReaderDelete=true);await p.locator('#clearRow').click();await p.waitForFunction(()=>/失败|未清空|原资料/.test(document.querySelector('#toast').textContent),null,{timeout:7000}).catch(async e=>{console.error('clear diagnostic',await p.evaluate(()=>({toast:document.querySelector('#toast').textContent,bookFallback:localStorage.getItem('maomao_reader_local_books_v1'),commentFallback:localStorage.getItem('maomao_reader_comments_v1'),hash:location.hash,fail:window.failReaderDelete})));throw e;});
 const dbRows=()=>p.evaluate(async()=>new Promise((resolve,reject)=>{const req=indexedDB.open('maomao-reading-library',2);req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,tx=db.transaction(['books','comments'],'readonly'),a=tx.objectStore('books').getAll(),b=tx.objectStore('comments').getAll();tx.oncomplete=()=>{db.close();resolve({books:a.result,comments:b.result});};tx.onerror=()=>reject(tx.error);};}));
 let rows=await dbRows();assert.ok(rows.books.some(r=>r.id===saved.id));assert.ok(rows.comments.some(r=>r.id===savedComment.id));
 // Source rows are byte-identical; no partial successful toast.
 assert.deepEqual(rows.books.find(r=>r.id===saved.id).chapters,saved.chapters);
 assert.deepEqual(rows.comments.find(r=>r.id===savedComment.id).thread,savedComment.thread);
 await p.goto(server.origin+'/library/library.html?reopen=2#shelf');await book().waitFor();await book().click();await p.locator('#readerView[aria-hidden=false]').waitFor();await first().waitFor();await first().press('Enter');await p.locator('#paragraphSheet').waitFor({state:'visible'});await p.locator('#paragraphCommentThread').getByText('真实本机段评',{exact:false}).waitFor();
 await p.locator('#closeParagraphSheet').click();await p.locator('#readerBack').click();await p.locator('.tab-item[data-route="settings"]').click();await p.evaluate(()=>window.failReaderDelete=false);
 await p.locator('#clearRow').click();await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已清空本地书籍'),null,{timeout:12000});
 rows=await dbRows();assert.equal(rows.books.some(r=>r.id===saved.id),false);assert.equal(rows.comments.some(r=>r.id===savedComment.id),false);
 await p.locator('.tab-item[data-route="shelf"]').click();assert.equal(await book().count(),0);assert.ok(await p.locator('#shelfGrid .book-card').count()>0);
 console.log('PASS fallback real import/comment/reload, real IDB atomic failure rollback and successful clear, seed retained',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
