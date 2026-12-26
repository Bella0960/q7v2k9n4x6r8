import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,stat} from 'node:fs/promises';import {resolve,extname} from 'node:path';import {deflateSync} from 'node:zlib';
import { chromium,webkit,devices } from 'playwright';
import {fixture,ACTORS,submission,bubble} from './helpers/creator-market-fixture.mjs';
const root=resolve(import.meta.dirname,'..'),fallback=process.env.CREATOR_MEDIA_TEST_SOURCE?resolve(process.env.CREATOR_MEDIA_TEST_SOURCE):root;
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.png':'image/png'};
const srv=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,rel=pathname.substring(1);
 if(!/^[a-zA-Z0-9_./-]+$/.test(rel)||rel.includes('..')){res.writeHead(400);res.end();return;}
 try{let f=resolve(root,rel);if(!await stat(f).then(s=>s.isFile()).catch(()=>false))f=resolve(fallback,rel);
 let data=await readFile(f);res.writeHead(200,{'content-type':MIME[extname(f)]||'application/octet-stream','cache-control':'no-store'});res.end(data);}catch(e){res.writeHead(404);res.end();}
});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port;
const fx=await fixture({origin,media:true}),{F,A,B,C}=ACTORS,apple=process.env.ENGINE==='webkit';
const browser=await(apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const errors=[];
async function actor(id){const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.route('**/*',async r=>{const req=r.request(),u=new URL(req.url());if(u.origin!==origin){if(u.protocol==='data:'||u.protocol==='blob:')return r.continue();return r.abort();}
 if(u.pathname.startsWith('/api/')){const headers=await req.allHeaders();headers.cookie='MAO_SESSION='+fx.tokens.get(id);const bytes=req.postDataBuffer();const resp=await fx.app(new Request(req.url(),{method:req.method(),headers,...(bytes?{body:bytes}:{})}));return r.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())});}
 if(u.pathname.endsWith('.html')){const resp=await r.fetch(),html=await resp.text(),tag='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="'+(id===F?'super_admin':'user')+'"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';return r.fulfill({response:resp,body:html.replace(/<head\b[^>]*>/i,h=>h+tag)});}
 return r.continue();});
 await p.goto(origin+'/theme-store/creator-market.html');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);return {ctx,p};}
const crc=b=>{let n=0xffffffff;for(const v of b){n^=v;for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;}return(n^0xffffffff)>>>0;};
function chunk(type,d){const h=Buffer.alloc(8),tail=Buffer.alloc(4);h.writeUInt32BE(d.length);h.write(type,4);tail.writeUInt32BE(crc(Buffer.concat([h.subarray(4),d])));return Buffer.concat([h,d,tail]);}
const header=Buffer.alloc(13);header.writeUInt32BE(2);header.writeUInt32BE(2,4);header[8]=8;header[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,255,100,100,255,255,140,160,255,0,120,160,140,255,24,32,48,255]))),chunk('IEND',Buffer.alloc(0))]);
const ans={id:(await globalThis.MaoCreatorMarketMedia.digest(png)).id,mime:'image/png',size:png.length,base64:png.toString('base64')};
const pack={format:'mao-theme-package',v:2,manifest:{id:'tp_'+'a'.repeat(32),name:'本机原题',createdAt:1,parts:{bubble:bubble(),cards:{myBubbleSticker1:{...globalThis.MaoMessageCardStyle.defaults('myBubbleSticker1'),image:ans.id}}},assetIds:[ans.id]},assets:[ans]};
try{
 await fx.call(F,'/members','POST',{accountId:A,approved:true});await fx.call(F,'/members','POST',{accountId:B,approved:true});
 const aa=await actor(A),bb=await actor(B),cc=await actor(C),a=aa.p,b=bb.p,c=cc.p;
 await a.locator('#publishOpen').waitFor();await b.locator('#publishOpen').waitFor();await c.getByText('资源库目前仅向已获共享权限').waitFor();
 async function publish(category,name,file){
  await a.locator('#publishOpen').tap();await a.locator('#publishCategory').selectOption(category);await a.locator('#publishName').fill(name);await a.locator('#publishAuthor').fill('测试原创');
  if(!await a.locator('#payloadFold').evaluate(e=>e.open))await a.locator('#payloadFold summary').tap();await a.locator('#publishFile').setInputFiles(file);await a.locator('#selectionStatus').getByText('文件仅在本机载入',{exact:false}).waitFor();
  assert.equal(fx.exec('SELECT COUNT(*) n FROM creator_market_items')[0].n,category==='sticker'?0:1);
  await a.locator('#previewCheck').tap();await a.locator('#publishPreview img').waitFor();assert.ok(await a.locator('#publishPreview img').evaluate(e=>e.complete&&e.naturalWidth>0));assert.equal(await a.locator('#publishSubmit').isDisabled(),true);
  await a.locator('#publishConsent').check();await a.locator('#publishSubmit').tap();const item=a.locator('.market-card').filter({hasText:name});await item.waitFor();const id=await item.getAttribute('data-item-id');
  assert.equal((await fx.call(B,'/items/'+id+'/install')).status,404);
  assert.equal((await fx.call(F,'/items/'+id+'/review','POST',{decision:'approve',reason:'原创已审核'})).status,200);
  return id;
 }
 const id=await publish('sticker','原创小表情',{name:'sticker.png',mimeType:'image/png',buffer:png});
 const tid=await publish('theme','原创带图气泡',{name:'theme.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))});
 await b.locator('#reload').tap();await b.locator('.market-card').filter({hasText:'原创小表情'}).tap();
 await b.locator('#marketDetail img').waitFor();assert.ok(await b.locator('#marketDetail img').evaluate(e=>e.naturalWidth>0));
 await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await b.getByText('已收录到真实贴纸档案',{exact:false}).waitFor();
 const local=await b.evaluate(()=>JSON.parse(localStorage.getItem('sticker_libraries')));
 assert.equal(local.length,1);assert.equal(local[0].creatorMarketSource.id,id);const key=local[0].stickers[0].mediaKey;
 assert.equal(await b.evaluate(async key=>new Promise((resolve,reject)=>{const r=indexedDB.open('maomao-media-store',2);r.onsuccess=()=>{const d=r.result,x=d.transaction('wallpapers').objectStore('wallpapers').get(key);x.onsuccess=()=>{resolve(x.result.dataUrl);d.close();};x.onerror=reject;};r.onerror=reject;}),key),'data:image/png;base64,'+ans.base64);
 assert.equal(await a.evaluate(()=>localStorage.getItem('sticker_libraries')),null);
 await b.locator('#detailClose').tap();await b.locator('.market-card').filter({hasText:'原创带图气泡'}).tap();await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await b.getByText('已收录到本机作品档案',{exact:false}).waitFor();
 const work=await b.evaluate(()=>MaoThemePackage.list().value);assert.equal(work.length,1);assert.deepEqual(work[0].assetIds,[ans.id]);assert.equal(await b.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
 const exported=await b.evaluate(async id=>JSON.parse(await (await MaoThemePackage.exportFile(id)).value.blob.text()),work[0].id);assert.equal(exported.assets[0].base64,ans.base64);
 await b.locator('#detailClose').tap();await b.goto(origin+'/chat/sticker/sticker-manager.html');await b.getByText('原创小表情',{exact:true}).waitFor();
 assert.equal((await fx.call(A,'/items/'+id+'/withdraw','POST',{})).status,200);assert.equal((await fx.call(B,'/items/'+id+'/install')).status,404);
 assert.deepEqual(errors,[]);console.log('PASS real browser file preview, explicit approval, cross-account authorization, actual sticker archive and theme import/export bytes, no auto-apply',process.env.ENGINE);
 await aa.ctx.close();await bb.ctx.close();await cc.ctx.close();
}finally{await browser.close();await new Promise(r=>srv.close(r));fx.db.close();}
