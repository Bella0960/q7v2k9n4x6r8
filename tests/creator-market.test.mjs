import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeMigrations } from '../worker/lib/migrations.js';
import { fixture, ACTORS, RIGHTS, submission, persona, worldbook, bubble } from './helpers/creator-market-fixture.mjs';
const {F,A,B,C}=ACTORS;
const apply=(x,id,body)=>x.call(id,'/items','POST',body);
const grant=(x,id,value=true)=>x.call(F,'/members','POST',{accountId:id,approved:value});
const verdict=(x,id,decision,reason='合规检查完成')=>x.call(F,'/items/'+id+'/review','POST',{decision,reason});
test('closed beta only, no anonymous, forged page identity or cross origin mutations',async t=>{
 const x=await fixture();t.after(()=>x.db.close());
 assert.equal((await x.call(null,'/status')).status,401);
 assert.equal((await x.call(A,'/status')).data.available,false);
 assert.equal((await x.call(A,'/items')).status,403);
 assert.equal((await x.call(A,'/members','POST',{accountId:B,approved:true})).status,403);
 assert.equal((await x.call(F,'/members','POST',{accountId:A,approved:true},{origin:'https://evil.example.test'})).status,403);
 assert.equal((await x.call(A,'/status','GET',undefined,{'x-mao-account-context':F})).status,409);
 assert.equal((await x.call(F,'/status')).data.founder,true);
 assert.equal((await grant(x,A)).status,200);assert.equal((await x.call(A,'/status')).data.available,true);
 x.authorityEnabled.set(A,false);assert.equal((await x.call(A,'/items')).status,401);
 const off=await fixture({enabled:false});t.after(()=>off.db.close());assert.equal((await off.call(F,'/status')).status,404);assert.ok(!off.exec("SELECT name FROM sqlite_master WHERE name='creator_market_items'").length);
 assert.ok(!runtimeMigrations({MAO_IDENTITY_MODE:'local',MAO_QA_CREATOR_MARKET_ENABLED:'true'}).some(m=>m.version==='0023_creator_market'));
});
test('actual persisted submission, pending isolation, founder review, peer use and withdrawal',async t=>{
 const x=await fixture();t.after(()=>x.db.close());
 await grant(x,A);await grant(x,B);
 const v=submission('bubble',bubble());let r=await apply(x,A,v);assert.equal(r.status,200,JSON.stringify(r.data));let id=r.data.item.id;
 assert.equal(r.data.item.status,'pending');assert.equal(r.data.item.owned,true);
 assert.equal(x.exec('SELECT author_id FROM creator_market_items WHERE id=?',id)[0].author_id,A);
 assert.equal((await x.call(B,'/items')).data.items.length,0);
 assert.equal((await x.call(B,'/items/'+id)).status,404);
 assert.equal((await x.call(B,'/items/'+id+'/install')).status,404);
 assert.equal((await x.call(B,'/items/'+id+'/review','POST',{decision:'approve',reason:'伪造'})).status,403);
 assert.equal((await x.call(F,'/review')).data.items.length,1);
 assert.equal((await verdict(x,id,'approve')).status,200);
 const preview=await x.call(B,'/items/'+id);assert.equal(preview.status,200);assert.equal(preview.data.canInstall,true);assert.equal(preview.headers.get('cache-control'),'no-store');assert.equal(preview.data.item.owned,false);
 const peer=JSON.stringify(preview.data);assert.ok(!peer.includes(A)&&!peer.includes(F)&&!peer.includes('reviewReason')&&!peer.includes('reportCount'));
 assert.deepEqual((await x.call(B,'/items/'+id+'/install')).data.payload,v.payload);
 assert.equal((await x.call(B,'/items/'+id+'/favorite','POST',{saved:true})).status,200);
 assert.equal((await x.call(B,'/favorites')).data.items.length,1);assert.equal((await x.call(A,'/favorites')).data.items.length,0);
 assert.equal((await x.call(B,'/items/'+id+'/withdraw','POST',{})).status,403);
 assert.equal((await x.call(A,'/items/'+id+'/withdraw','POST',{})).status,200);
 assert.equal((await x.call(B,'/favorites')).data.items.length,0);
 assert.equal((await x.call(B,'/items/'+id+'/install')).status,404);
 assert.equal((await x.call(A,'/mine')).data.items[0].status,'withdrawn');
 assert.equal((await verdict(x,id,'approve')).status,409);
});
test('closed cohort quota, explicit regrant does not resurrect and moderation report handling',async t=>{
 const x=await fixture();t.after(()=>x.db.close());await grant(x,A);await grant(x,B);await grant(x,C);
 const {item}= (await apply(x,A,submission('persona',persona()))).data;await verdict(x,item.id,'approve');
 const q=()=>x.call(B,'/items/'+item.id+'/report','POST',{reason:'rights'});
 assert.equal((await q()).status,200);await q();assert.equal(x.exec('SELECT COUNT(*) n FROM creator_market_reports')[0].n,1);
 const review=(await x.call(F,'/review')).data.items[0];assert.equal(review.reportReasons[0].reason,'rights');
 assert.equal((await verdict(x,item.id,'dismiss')).status,200);assert.equal((await x.call(F,'/review')).data.items.length,0);
 assert.equal((await grant(x,A,false)).status,200);assert.equal((await x.call(A,'/items')).status,403);
 assert.equal((await x.call(B,'/items/'+item.id+'/install')).status,404);
 await grant(x,A);assert.equal((await x.call(B,'/items/'+item.id+'/install')).status,404);
 assert.equal((await x.call(A,'/mine')).data.items[0].status,'removed');
 for(let i=0;i<6;i++){const id='MAO-EXTENSION'+String(i).padStart(4,'0');await x.addAccount(id);assert.equal((await grant(x,id)).status,200);}
 const extra='MAO-EXTENSION9999';await x.addAccount(extra);assert.equal((await grant(x,extra)).status,409);
 assert.equal(x.exec('SELECT COUNT(*) n FROM creator_market_members')[0].n,9);
});
test('strict source shapes, no raw exports or unapproved multimedia, no PII obvious markers',async t=>{
 const x=await fixture();t.after(()=>x.db.close());await grant(x,A);
 const valid=[submission('persona',persona()),submission('worldbook',worldbook()),submission('bubble',bubble())];
 const theme={list:globalThis.MAOMAOThemeStudio.defaults('list'),detail:globalThis.MAOMAOThemeStudio.defaults('detail'),bubble:bubble()};
 valid.push(submission('theme',theme));
 for(const v of valid)assert.equal((await apply(x,A,v)).status,200);
 const bad=[
  {...valid[0],agreement:false},{...valid[0],rightsVersion:'old'},
  {...valid[0],authorId:B},{...valid[0],category:'sticker'},
  submission('persona',{...persona(),apiKey:'sensitive'}),
  submission('persona',{...persona(),persona:'<script>alert(1)</script>'}),
  submission('persona',{...persona(),persona:'联系 13812345678'}),
  submission('persona',{...persona(),persona:'example@demo.com'}),
  submission('worldbook',{title:'测试',entries:[{name:'条目',content:'文本',keywords:[],type:'regex'}]}),
  submission('theme',{...theme,safeCSS:{source:'body{color:red}'}}),
  submission('theme',{...theme,list:{...theme.list,listImage:'as_'+('A'.repeat(32))}}),
  submission('bubble',{...bubble(),extras:{projectData:'private'}})
 ];
 for(const v of bad)assert.equal((await apply(x,A,v)).status,400,JSON.stringify(v).slice(0,80));
 assert.equal(x.exec('SELECT COUNT(*) n FROM creator_market_items')[0].n,4);
 assert.equal((await apply(x,A,submission('persona',{...persona(),persona:'a'.repeat(99000)}))).status,413);
 for(let i=0;i<4;i++)assert.equal((await apply(x,A,submission('persona',persona(),'作品'+i))).status,200);
 assert.equal((await apply(x,A,submission('persona',persona(),'超额'))).status,409);
});
test('founder alone can author/moderate; pending approval not automatic, rejected resource remains private',async t=>{
 const x=await fixture();t.after(()=>x.db.close());await grant(x,A);
 const r=await apply(x,F,submission('worldbook',worldbook()));const id=r.data.item.id;
 assert.equal((await x.call(A,'/items/'+id)).status,404);
 assert.equal((await verdict(x,id,'reject','原创许可未确认')).status,200);
 assert.equal((await x.call(A,'/items/'+id)).status,404);
 assert.equal((await x.call(F,'/mine')).data.items[0].status,'rejected');
});

test('market accepts prior full v1 themes and new labels without relaxing the publish boundary',async t=>{
 const x=await fixture();t.after(()=>x.db.close());await grant(x,A);await grant(x,B);
 const api=globalThis.MAOMAOThemeStudio,full=api.defaults('list');
 const old=Object.fromEntries(Object.entries(full).filter(([k])=>!api.homeOptional.includes(k)));
 for(const list of [old,{...full,navChats:'🌸'.repeat(24),desktopLabel:'回到桌面'}]){
   const r=await apply(x,A,submission('theme',{list}));assert.equal(r.status,200,JSON.stringify(r.data));
   const id=r.data.item.id;assert.equal((await x.call(B,'/items/'+id+'/install')).status,404);
   await verdict(x,id,'approve');const installed=(await x.call(B,'/items/'+id+'/install')).data.payload;
   assert.deepEqual(installed.list,api.clean('list',list));
 }
 for(const value of ['🌸'.repeat(25),'邮箱: demo@example.com','MAO-AAAAAAAAAAAA','https://example.test','<b>','\u202e隐藏',7]){
   const r=await apply(x,A,submission('theme',{list:{...full,navChats:value}}));assert.equal(r.status,400);
 }
 const missing={...old};delete missing.headerBg;
 for(const list of [missing,{...full,unexpected:'hi'},{...full,indexRail:'unknown'}])assert.equal((await apply(x,A,submission('theme',{list}))).status,400);
});
