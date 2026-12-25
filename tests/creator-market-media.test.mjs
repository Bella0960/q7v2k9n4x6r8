import test from 'node:test';import assert from 'node:assert/strict';import {deflateSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {fixture,ACTORS,submission,bubble} from './helpers/creator-market-fixture.mjs';
import {SQL as OLD} from '../worker/migrations/0023_creator_market.js';
import {SQL as NEXT} from '../worker/migrations/0024_creator_market_media.js';
const M=globalThis.MaoCreatorMarketMedia,{F,A,B,C}=ACTORS;
const crc=b=>{let n=0xffffffff;for(const v of b){n^=v;for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;}return(n^0xffffffff)>>>0;};
function chunk(type,data){const h=Buffer.alloc(8),d=Buffer.from(data);h.writeUInt32BE(d.length);h.write(type,4);const tail=Buffer.alloc(4);tail.writeUInt32BE(crc(Buffer.concat([h.subarray(4),d])));return Buffer.concat([h,d,tail]);}
function png({width=2,height=2,extra=[],raw,tail=Buffer.alloc(0),color=6}={}){
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=color;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),...extra,chunk('IDAT',deflateSync(raw||Buffer.alloc((width*4+1)*height))),chunk('IEND',Buffer.alloc(0)),tail]);
}
async function asset(b=png()){return {id:(await M.digest(b)).id,mime:'image/png',size:b.length,base64:b.toString('base64')};}
const sticker=a=>({format:'mao-sticker-pack',v:1,assets:[a]});
const theme=a=>({format:'mao-theme-package',v:2,manifest:{id:'tp_'+'a'.repeat(32),name:'本机名称',createdAt:1700000000000,parts:{bubble:bubble(),cards:{myBubbleSticker1:{...globalThis.MaoMessageCardStyle.defaults('myBubbleSticker1'),image:a.id}},wallpaper:{image:a.id}},assetIds:[a.id]},assets:[a]});
test('valid PNG sticker and real theme structure with full SHA, scrub local manifest fields',async()=>{
 const a=await asset(),s=await M.validate('sticker',sticker(a)),p=await M.validate('theme',theme(a),'公开主题');
 assert.deepEqual(s.assets,[a]);assert.deepEqual(p.assets,[a]);assert.equal(p.manifest.name,'公开主题');assert.equal(p.manifest.createdAt,1);assert.notEqual(p.manifest.id,'tp_'+'a'.repeat(32));
 assert.equal((await M.digest(png())).sha256.length,64);assert.deepEqual(M.inspectPNG(png()).width,2);
});
test('rejects CRC/signature/hash, malicious extra/trailing chunks, private metadata, animated and oversized PNG',async()=>{
 const a=await asset();
 for(const b of [png({extra:[chunk('eXIf',Buffer.from('GPS'))]}),png({extra:[chunk('tEXt',Buffer.from('private email'))]}),png({extra:[chunk('acTL',Buffer.alloc(8))]}),png({tail:Buffer.from('<script/>')}),png({width:513,height:1}),png({raw:Buffer.from([5,0,0])}),Buffer.from('GIF89a'),Buffer.from('<svg/>')]){
  await assert.rejects(M.validate('sticker',sticker(await asset(b))));
 }
 let bad=png();bad[bad.length-1]^=1;await assert.rejects(M.validate('sticker',sticker(await asset(bad))));
 await assert.rejects(M.validate('sticker',sticker({...a,id:'as_'+'A'.repeat(32)})));
 await assert.rejects(M.validate('sticker',{...sticker(a),assets:[a,a]}));
 await assert.rejects(M.validate('sticker',sticker({...a,base64:a.base64.replace(/=$/,'')})));
 await assert.rejects(M.validate('sticker',sticker({...a,mime:'image/jpeg'})));
});
test('indexed PNG checks reconstructed palette indices and bounds indexed CPU; fixed RGB scanline validation',async()=>{
 const pal=chunk('PLTE',Buffer.from([255,100,100]));
 const indexed=png({width:2,height:2,color:3,extra:[pal],raw:Buffer.from([0,0,0,0,0,0])});
 await M.validate('sticker',sticker(await asset(indexed)));
 const badIndex=png({width:2,height:2,color:3,extra:[pal],raw:Buffer.from([0,0,1,0,0,0])});
 await assert.rejects(M.validate('sticker',sticker(await asset(badIndex))));
 const badFilter=png({raw:Buffer.from([5,...Array(8).fill(0),0,...Array(8).fill(0)])});
 await assert.rejects(M.validate('sticker',sticker(await asset(badFilter))));
});
test('strict theme slots, disallow unreferenced images, arbitrary private fields, executable parts and forbidden apps',async()=>{
 const a=await asset(),p=theme(a);
 for(const mutate of [x=>x.manifest.parts.safeCSS={source:'body{}'},x=>x.manifest.parts.cards.myBubbleSticker1.token='private',x=>x.assets[0].url='https://x',x=>x.manifest.assetIds=[],x=>x.manifest.parts.icons={items:[{appId:'app_admin_center',image:a.id}]},x=>x.fontBinary='data',x=>x.manifest.parts.bubble.extras.accountId='secret']){
  const bad=structuredClone(p);mutate(bad);await assert.rejects(M.validate('theme',bad,'公开主题'));
 }
});
test('0024 migration preserves old rows, favorites, reports and foreign keys on real SQLite',()=>{
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(OLD);
 db.exec("INSERT INTO creator_market_items VALUES('id','a','author','theme','name','desc','{}','published',1,1,NULL,NULL,NULL,'v1');INSERT INTO creator_market_favorites VALUES('b','id',1);INSERT INTO creator_market_reports VALUES('b','id','rights',1,NULL)");
 db.exec('BEGIN');db.exec(NEXT);db.exec('COMMIT');assert.equal(db.prepare('SELECT media_bytes FROM creator_market_items').get().media_bytes,0);assert.equal(db.prepare('SELECT item_id FROM creator_market_favorites').get().item_id,'id');assert.equal(db.prepare('SELECT reason FROM creator_market_reports').get().reason,'rights');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 db.close();
});
test('real authenticated API: default closed, explicit opt-in, pending hidden, metadata-only lists, reviewed download, withdrawal and disable',async t=>{
 const off=await fixture();t.after(()=>off.db.close());await off.call(F,'/members','POST',{accountId:A,approved:true});
 const a=await asset(),v=submission('sticker',sticker(a));
 assert.equal((await off.call(A,'/items','POST',v)).status,400);assert.equal((await off.call(A,'/status')).data.mediaEnabled,false);
 const x=await fixture({media:true});t.after(()=>x.db.close());for(const id of [A,B])assert.equal((await x.call(F,'/members','POST',{accountId:id,approved:true})).status,200);
 assert.equal((await x.call(C,'/items','POST',v)).status,403);
 assert.equal((await x.call(A,'/items','POST',submission('persona',{name:'测试',persona:'a'.repeat(70*1024),tone:'',appearanceDescription:'',styleKeywords:''}))).status,413);
 assert.equal((await x.call(A,'/items','POST',{...v,agreement:false})).status,400);
 assert.equal((await x.call(A,'/items','POST',submission('sticker',sticker({...a,id:'as_'+'A'.repeat(32)})))).status,400);
 const r=await x.call(A,'/items','POST',v);assert.equal(r.status,200,JSON.stringify(r.data));const id=r.data.item.id;
 assert.ok(r.data.item.preview.media);assert.equal((await x.call(B,'/items/'+id+'/install')).status,404);
 assert.equal((await x.call(F,'/items/'+id+'/review','POST',{decision:'approve',reason:'已审核'})).status,200);
 const list=await x.call(B,'/items?category=sticker');assert.equal(list.data.items.length,1);assert.ok(!JSON.stringify(list.data).includes(a.base64));
 const installed=await x.call(B,'/items/'+id+'/install');assert.equal(installed.status,200);assert.deepEqual(installed.data.payload,v.payload);
 assert.equal((await x.call(A,'/items','POST',submission('theme',theme(a)))).status,200);
 assert.equal((await x.call(A,'/items/'+id+'/withdraw','POST',{})).status,200);assert.equal((await x.call(B,'/items/'+id+'/install')).status,404);
});
