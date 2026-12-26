import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,stat} from 'node:fs/promises';import {resolve,extname} from 'node:path';
import { chromium,webkit,devices } from 'playwright';
import {fixture,ACTORS,submission,bubble} from './helpers/creator-market-fixture.mjs';
const root=resolve(import.meta.dirname,'..'),site=resolve(root,'dist');
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.png':'image/png'};
const srv=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,rel=pathname.substring(1);
 if(!/^[a-zA-Z0-9_./-]+$/.test(rel)||rel.includes('..')){res.writeHead(400);res.end();return;}
 try{const f=resolve(site,rel);
 let data=await readFile(f);res.writeHead(200,{'content-type':MIME[extname(f)]||'application/octet-stream','cache-control':'no-store'});res.end(data);}catch(e){res.writeHead(404);res.end();}
});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port;
const fx=await fixture({origin,media:true}),{F,A,B,C}=ACTORS,apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const errors=[], coverRequests=[];
async function actor(id){const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.route('**/*',async r=>{const req=r.request(),u=new URL(req.url());if(u.origin!==origin){if(u.protocol==='data:'||u.protocol==='blob:')return r.continue();return r.abort();}
 if(u.pathname.startsWith('/api/')){if(u.pathname.endsWith('/cover'))coverRequests.push({id,path:u.pathname});const headers=await req.allHeaders();headers.cookie='MAO_SESSION='+fx.tokens.get(id);const bytes=req.postDataBuffer();
 const resp=await fx.app(new Request(req.url(),{method:req.method(),headers,...(bytes?{body:bytes}:{})}));
 return r.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())});}
 if(u.pathname.endsWith('.html')){const resp=await r.fetch(),html=await resp.text(),tag='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="'+(id===F?'super_admin':'user')+'"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';return r.fulfill({response:resp,body:html.replace(/<head\b[^>]*>/i,h=>h+tag)});}
 return r.continue();});
 return {ctx,p};}
async function createPublished(category,payload,title,author='原创测试室',owner=A){
 const v=submission(category,payload,title);v.authorLabel=author;
 const res=await fx.call(owner,'/items','POST',v);assert.equal(res.status,200,JSON.stringify(res.data));
 const id=res.data.item.id;const rev=await fx.call(F,'/items/'+id+'/review','POST',{decision:'approve',reason:'本地原创测试夹具'});assert.equal(rev.status,200);return id;
}
try{
 await fx.call(F,'/members','POST',{accountId:A,approved:true});await fx.call(F,'/members','POST',{accountId:B,approved:true});
 for(let i=0;i<20;i++){const b=bubble();b.values.myBubbleBg=['#E7EFE9','#F4E1E5','#E1E5F5','#E7DECF'][i%4];await createPublished('bubble',b,'原创气泡 '+String(i+1).padStart(3,'0'),'样式工作室',i<8?F:i<16?A:B);}
 const ids=[];
 for(const [name,title,author] of [['green-garden','青苔花园','Green lab'],['paper-letter','纸间来信','Paper room'],['moon-note','月光随笔','Luna studio'],['petite-stars','粉雾星语','小星球']]){
  const png=await readFile(resolve(root,'tests/native-gallery-fixtures',name+'.png')),asset={id:(await globalThis.MaoCreatorMarketMedia.digest(png)).id,mime:'image/png',size:png.length,base64:png.toString('base64')};
  const payload={format:'mao-theme-package',v:2,manifest:{id:'tp_'+'a'.repeat(32),name:title,createdAt:1,parts:{wallpaper:{image:asset.id}},assetIds:[asset.id]},assets:[asset]};
  ids.push(await createPublished('theme',payload,title,author,B));
 }
 const bb=await actor(B), b=bb.p;
 const ca=await actor(C);await ca.p.goto(origin+'/theme-store/theme-store.html');await ca.p.waitForURL('**/theme-store.html?category=discover');
 await ca.p.locator('#categoryNav').waitFor();assert.equal((await fx.call(C,'/items')).status,403);assert.ok(!coverRequests.some(r=>r.id===C));await ca.ctx.close();
 await b.goto(origin+'/theme-studio/workbench.html');await b.locator('a[href="../theme-store/theme-store.html"]:visible').first().tap();
 await b.waitForURL('**/creator-market.html?home=1&from=workbench');await b.locator('.market-card').first().waitFor();assert.match(await b.locator('.market-top .back').getAttribute('href'),/workbench\.html$/);
 assert.equal(await b.locator('.market-card').count(),20);
 await b.locator('.cover-image').first().waitFor();await b.waitForFunction(()=>document.querySelectorAll('.cover-image').length===4);
 assert.equal(new Set(await b.locator('.cover-image').evaluateAll(es=>es.map(e=>e.naturalWidth/e.naturalHeight))).size,4);
 assert.equal(await b.locator('.market-column').count(),2);
 assert.ok(coverRequests.every(r=>r.id===B&&ids.some(id=>r.path.includes(id))));
 const shots=process.env.GALLERY_SHOTS;if(shots)await b.screenshot({path:shots+'-gallery.png'});
 const heart=b.getByRole('button',{name:'收藏 粉雾星语',exact:true});await heart.tap();await b.getByRole('button',{name:'取消收藏 粉雾星语',exact:true}).waitFor();assert.equal(await b.locator('#marketDetail').evaluate(e=>e.open),false);
 await b.locator('.market-card').filter({hasText:'粉雾星语'}).tap();await b.locator('#marketDetail img').first().waitFor();if(shots){await b.evaluate(()=>document.activeElement?.blur());await b.screenshot({path:shots+'-detail.png'});}
 await b.locator('#detailClose').tap();
 while(await b.locator('.market-card').count()<24){const n=await b.locator('.market-card').count();await b.locator('#nextPage').waitFor();await b.locator('#nextPage').scrollIntoViewIfNeeded();await b.waitForFunction(n=>document.querySelectorAll('.market-card').length>n,n);}
 assert.equal(await b.locator('.market-card').count(),24);assert.equal(new Set(await b.locator('.market-card').evaluateAll(es=>es.map(e=>e.dataset.itemId))).size,24);
 await b.locator('#marketSearch').fill('Luna studio');await b.waitForFunction(()=>document.querySelectorAll('.market-card').length===1&&document.querySelector('.market-card').textContent.includes('月光随笔'));
 await b.locator('#marketSearch').fill('');await b.waitForFunction(()=>document.querySelectorAll('.market-card').length===20);
 await b.locator('#myMenu summary').tap();await b.locator('[data-view="favorites"]').tap();await b.waitForFunction(()=>document.querySelectorAll('.market-card').length===1&&document.querySelector('.market-card').textContent.includes('粉雾星语'));
 for(const width of [320,360,375,390,412,430,600,768]){await b.setViewportSize({width,height:844});assert.ok(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await b.setViewportSize({width:390,height:844});
 for(const cat of ['discover','themes','categories','mine']){const link=b.locator('.store-bottom a[href$="category='+cat+'"]');await link.tap();await b.locator('#categoryNav .category-tab.active[data-category="'+cat+'"]').waitFor();await b.goBack();await b.locator('#marketContent').waitFor();}
 const down=await actor(A);await down.p.route('**/api/creator-market/status',r=>r.abort('internetdisconnected'));
 await down.p.goto(origin+'/theme-store/theme-store.html');await down.p.waitForURL('**/theme-store.html?category=discover');await down.p.locator('#categoryNav').waitFor();await down.ctx.close();
 await b.goto(origin+'/index.html');await b.locator('[data-drag="app_theme_store"]').tap();
 await b.waitForURL('**/creator-market.html?home=1');await b.locator('.market-card').first().waitFor();
 await b.locator('.market-top .back').tap();await b.waitForURL('**/index.html');
 const cover=async user=>fx.app(new Request(origin+'/api/creator-market/items/'+ids[3]+'/cover',{headers:{cookie:'MAO_SESSION='+fx.tokens.get(user),'x-mao-account-context':user}}));
 assert.equal((await cover(C)).status,403);const real=await cover(B);assert.equal(real.headers.get('cache-control'),'no-store');assert.equal(real.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await real.arrayBuffer()),await readFile(resolve(root,'tests/native-gallery-fixtures/petite-stars.png')));
 assert.equal((await fx.call(B,'/items/'+ids[3]+'/withdraw','POST',{})).status,200);
 assert.equal((await cover(B)).status,404);assert.equal((await fx.call(A,'/items?q='+encodeURIComponent('粉雾星语'))).data.items.length,0);
 assert.deepEqual(errors,[]);console.log('PASS desktop and workbench main entry, four local categories, non-member fallback, 24 approved works, real PNG covers, native ratios, search, heart, eight widths '+(apple?'WebKit':'Chromium'));
 await bb.ctx.close();
}finally{await browser.close();await new Promise(resolve=>srv.close(resolve));fx.db.close();}
