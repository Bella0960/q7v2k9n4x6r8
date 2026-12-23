import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../settings/js/icon-batch.js',import.meta.url),'utf8'),ctx);
const batch=ctx.MaoIconBatch;
const apps=[{id:'app_chat',name:'聊天'},{id:'app_music',name:'音乐'},{id:'app_other',name:'音乐'}];
const file=(name,type='image/png',size=300)=>({name,type,size});
test('auto-match exact app ID or unique localized name only',()=>{
  assert.equal(batch.inferTarget('app_chat.png',apps),'app_chat');
  assert.equal(batch.inferTarget('APP_CHAT.PNG',apps),'app_chat');
  assert.equal(batch.inferTarget('聊天.webp',apps),'app_chat');
  assert.equal(batch.inferTarget('音乐.jpeg',apps),'');
  assert.equal(batch.inferTarget('chat.png',apps),'');
  assert.equal(batch.inferTarget('app_chat.gif',apps),'');
});
test('reject unsupported, oversized, too many files and ambiguous target sets',()=>{
  assert.throws(()=>batch.validateFiles([file('x.gif','image/gif')]));
  assert.throws(()=>batch.validateFiles([file('x.png','image/png',9*1024*1024)]));
  assert.throws(()=>batch.validateFiles(Array.from({length:9},()=>file('x.png','image/png',8*1024*1024))));
  assert.throws(()=>batch.validateFiles(Array.from({length:65},()=>file('x.png'))));
  assert.ok(batch.validateTargets([{target:'app_chat'},{target:'app_chat'}],apps));
  assert.ok(batch.validateTargets([{target:'app_admin_center'}],apps));
  assert.ok(batch.validateTargets([{target:''}],apps));
  assert.equal(batch.validateTargets([{target:'app_chat'},{target:'app_music'}],apps),'');
});
test('signature validates bytes, not extension alone',()=>{
  assert.equal(batch.validSignature(Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]),'x.png'),true);
  assert.equal(batch.validSignature(Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]),'x.jpeg'),false);
  assert.equal(batch.validSignature(Uint8Array.from([255,216,255,0,0,0,0,0,0,0,0,0]),'x.jpg'),true);
  assert.equal(batch.validSignature(Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80]),'x.webp'),true);
});
test('compression prepares sequentially and writes nothing; cancel/failure cannot yield partial entries',async()=>{
  const rows=[{file:file('a.png'),target:'app_chat'},{file:file('b.png'),target:'app_music'}];
  let inFlight=0, peak=0, calls=[];
  const compress=async f=>{inFlight++;peak=Math.max(peak,inFlight);calls.push(f.name);await Promise.resolve();inFlight--;return 'data:image/jpeg;base64,AAAA';};
  const result=await batch.prepare(rows,apps,()=>true,null,compress);
  assert.equal(peak,1);
  assert.deepEqual(calls,['a.png','b.png']);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),[{key:'home_icon_img_app_chat',dataUrl:'data:image/jpeg;base64,AAAA'},{key:'home_icon_img_app_music',dataUrl:'data:image/jpeg;base64,AAAA'}]);
  let live=true, n=0;
  await assert.rejects(batch.prepare(rows,apps,()=>live,null,async()=>{n++;live=false;return 'data:image/jpeg;base64,AAAA';}),/取消/);
  assert.equal(n,1);
  await assert.rejects(batch.prepare(rows,apps,()=>true,null,async f=>{if(f.name==='b.png')throw new Error('bad');return 'data:image/jpeg;base64,AAAA';}),/bad/);
});
