import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE||'chromium',apple=engine==='webkit';
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const model='https://fixture-model.invalid/v1';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
try{
 for(const n of [800,1600]) {
 const profile=apple?mkdtempSync(join(tmpdir(),'chatlong-wpe-')):null;
 const options={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'no-preference'};
 const ctx=apple?await webkit.launchPersistentContext(profile,options):await browser.newContext(options);
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin===server.origin)return r.continue();if(r.request().url().startsWith(model)){return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:'这是合成回复。'}}]})+'\n\ndata: [DONE]\n\n'})}return r.abort()});
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FIXTURELONG01',role:'user',status:'active'}}}));
 await ctx.addInitScript(()=>{
   if(!sessionStorage.getItem('_fixtureLong')){
      sessionStorage.setItem('_fixtureLong','1');
      localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'性能角色',persona:'合成角色',createdAt:1},{id:'B',name:'转发测试角色',persona:'合成角色二',createdAt:2}]);
      const p={id:'mock',name:'mock',provider:'custom',baseUrl:'https://fixture-model.invalid/v1',apiKey:'fixture',model:'mock',maxTokens:512};
      localStorage.api_profiles_v1=JSON.stringify([p]);localStorage.api_active_profile='mock';localStorage.api_settings=JSON.stringify(p);
      localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false,chatAvatar:true,chatPortraits:{role:true,self:true}});
      localStorage.chat_history_A='[]';localStorage.sticker_libraries='[]';
   }
   const p=window.__longProbe={renders:[],replaced:0,reads:0,queryScans:0,longtasks:[]};
   const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
   Object.defineProperty(Element.prototype,'innerHTML',{...d,set(v){if(this.id!=='chatStream')return d.set.call(this,v);const s=performance.now();const r=d.set.call(this,v);const rows=this.querySelectorAll('.msg').length;p.renders.push({ms:performance.now()-s,t:performance.now(),rows});if(rows===28&&window.chatLoadedRange?.()?.start>0&&!window.__longOrdinaryNode)window.__longOrdinaryNode=this.querySelector('.msg:last-child');return r;}});
   const replaced=Element.prototype.replaceWith; Element.prototype.replaceWith=function(...a){if(this.parentElement?.id==='chatStream')p.replaced++;return replaced.apply(this,a)};
   const read=Storage.prototype.getItem;Storage.prototype.getItem=function(...a){if(/myProfile|user_masks|chat_history_A|\bsticker_libraries\b|v21_chat_settings_A/.test(String(a[0])))p.reads++;return read.apply(this,a)};
   const q=Element.prototype.querySelectorAll;Element.prototype.querySelectorAll=function(...a){if(this.id==='chatStream')p.queryScans++;return q.apply(this,a)};
   try{new PerformanceObserver(l=>p.longtasks.push(...l.getEntries().map(x=>({ms:x.duration,start:x.startTime})))).observe({type:'longtask',buffered:true})}catch{}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(30000);
 await page.goto(server.origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('性能角色')+'&type=role');
 await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&window.PhoneStorage?.MediaRepository&&window.MAOMAOWallpaperStore);
 await page.evaluate(async({n,png})=>{
   const blob=await fetch(png).then(r=>r.blob()),repo=new PhoneStorage.MediaRepository();
   const res=await repo.putBlob(blob,{type:'chat-media',mimeType:'image/png',ownerType:'chat-message',ownerId:'fixture-long'});
   if(!res.ok)throw Error(JSON.stringify(res));
   const id=res.value.assetId;
   await MAOMAOWallpaperStore.saveStickerImage('sticker_media_sticker_fixture',png);
   const roles=JSON.parse(localStorage.ai_custom_characters);roles[0].avatar=png;localStorage.ai_custom_characters=JSON.stringify(roles);localStorage.myProfile=JSON.stringify({nickname:'测试本人',avatar:png});
   localStorage.sticker_libraries=JSON.stringify([{id:'fixture',stickers:[{id:'sticker_fixture',mediaKey:'sticker_media_sticker_fixture',img:'',name:'测试贴纸'}]}]);
   localStorage.chat_history_A=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'fixture-'+i,time:1700000000000+i*1000,role:i%2?'user':'assistant',...(i%10===0?{type:'image',photoAssetId:id,text:'[图片]'}:i%10===2?{type:'sticker',stickerId:'sticker_fixture',stickerLibraryId:'fixture',text:'贴纸'}:{type:'text',text:'合成历史消息 '+i})})));
 },{n,png});
 const start=Date.now();await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(n=>{const w=window.chatLoadedRange?.();return w&&w.list.length===n&&w.start===n-28&&document.querySelectorAll('#chatStream [data-archive-message]').length===28&&document.querySelectorAll('#chatStream .sticker-image[src]').length>0&&[...document.querySelectorAll('#chatStream .paperpic .photo')].every(el=>el.style.backgroundImage.includes('data:image'));},n);
 const ready=Date.now()-start;
 const first=await page.evaluate(n=>{window.__longOrdinaryNode=document.querySelector('#chatStream [data-archive-message="'+(n-1)+'"]');return {probe:window.__longProbe,first:window.chatLoadedRange().start,raw:JSON.parse(localStorage.chat_history_A).length,rows:document.querySelectorAll('#chatStream [data-archive-message]').length}},n);
 console.log('first screen',engine,n,JSON.stringify(first));
 assert.equal(first.rows,28);assert.equal(first.raw,n);assert.equal(first.first,n-28);assert.deepEqual(first.probe.renders.map(x=>x.rows),[28,28]);
 let oldStart=first.first;
 // Rapid consecutive top scrolls deliberately do not wait for new media.
 // Verify the old MID remains in the same viewport, even if its media row
 // is legitimately replaced. Then exercise all older pages with strict DOM.
 for(let round=0;round<3;round++){
   const state=await page.evaluate(()=>{const s=document.querySelector('#chatStream');s.scrollTop=0;return currentChatHistoryAnchor();});
   const want=oldStart-18;
   await page.waitForFunction(want=>window.chatLoadedRange()?.start===want,want);
   const position=await page.evaluate(mid=>{const s=document.querySelector('#chatStream'),w=window.chatLoadedRange(),i=w.list.findIndex(v=>String(v.mid)===mid),row=s.querySelector('[data-archive-message="'+i+'"]');return row?.getBoundingClientRect().top-s.getBoundingClientRect().top;},state.mid);
   assert.ok(Math.abs(position-state.offset)<=2.5,'rapid MID anchor '+state.mid+' shifted '+(position-state.offset));
   oldStart=want;
 }
 while(oldStart>0){
   // Let the previous batch finish its legitimate partial media replacement,
   // then require the first already-resolved row to stay the same node/offset.
   await page.waitForFunction(()=>{const w=window.chatLoadedRange();return w.list.slice(w.start,w.end).every(v=>v.type!=='image'&&v.type!=='sticker'||!!v.photo)});
   const anchor=await page.evaluate(()=>{const s=document.querySelector('#chatStream');s.scrollTop=0;window.__olderAnchor=s.firstElementChild;return window.__olderAnchor.getBoundingClientRect().top;});
   const want=Math.max(0,oldStart-18);
   try{await page.waitForFunction(want=>window.chatLoadedRange()?.start===want,want,{timeout:10000});}catch(e){console.error('older failure',oldStart,want,await page.evaluate(()=>({start:window.chatLoadedRange()?.start,scroll:document.querySelector('#chatStream').scrollTop,hidden:document.hidden})));throw e}
   // Newly inserted media may change height; preserve the exact old row
   // after its partial repaint too, not just immediately after insertion.
   await page.waitForFunction(()=>{const w=window.chatLoadedRange();return w.list.slice(w.start,w.end).every(v=>v.type!=='image'&&v.type!=='sticker'||!!v.photo)});
   const delta=await page.evaluate(anchor=>({delta:Math.abs(window.__olderAnchor.getBoundingClientRect().top-anchor),same:window.__olderAnchor.isConnected}),anchor);
   assert.equal(delta.same,true,'existing resolved node retained from '+oldStart);assert.ok(delta.delta<=2.5,'older scroll anchor shifted '+delta.delta+' from '+oldStart);
   oldStart=want;
 }
 await page.waitForFunction(n=>document.querySelectorAll('#chatStream [data-archive-message]').length===n&&document.querySelectorAll('#chatStream .sticker-image[src]').length===n/10&&[...document.querySelectorAll('#chatStream .paperpic .photo')].every(el=>el.style.backgroundImage.includes('data:image')),n);
 const entry=await page.evaluate(()=>({...window.__longProbe,rows:document.querySelectorAll('#chatStream [data-archive-message]').length,scroll:document.querySelector('#chatStream').scrollTop,ordinaryPreserved:window.__longOrdinaryNode?.isConnected===true,portraits:[...document.querySelectorAll('#chatStream .chat-avatar-mini .photo')].filter(e=>e.style.backgroundImage.includes('data:image/png')).length}));
 assert.deepEqual(entry.renders.map(x=>x.rows),[28,28]);assert.equal(entry.replaced,n/5);assert.equal(entry.rows,n);assert.equal(entry.ordinaryPreserved,true);assert.ok(entry.portraits>=n/2,'resolved real portraits on media and text rows');
 const scroll=await page.evaluate(async()=>{const s=document.querySelector('#chatStream'),times=[];for(let i=0;i<24;i++){const t=performance.now();s.scrollTop=(i%8)/8*(s.scrollHeight-s.clientHeight);await new Promise(requestAnimationFrame);times.push(performance.now()-t)}s.scrollTop=s.scrollHeight;return times.sort((a,b)=>a-b)});
 await page.locator('#messageInput').fill('合成请求');await page.locator('.composer button.send').tap();
 await page.waitForFunction(()=>document.querySelector('#chatStream').textContent.includes('这是合成回复。'));
 await page.waitForTimeout(250);
 const reply=await page.evaluate(()=>({...window.__longProbe,rows:document.querySelectorAll('#chatStream [data-archive-message]').length,actual:JSON.parse(localStorage.chat_history_A).length}));
 console.log(JSON.stringify({engine,n,ready,entry,scrollP95:scroll[Math.floor(scroll.length*.95)],reply}));
 assert.equal(reply.actual,n+2);assert.equal(reply.rows,n+2);assert.deepEqual(reply.renders.map(x=>x.rows),[28,28]);
 const history=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A));assert.equal(history[0].type,'image');assert.ok(history[0].photoAssetId);assert.equal(history[2].type,'sticker');assert.equal(history[2].stickerId,'sticker_fixture');
 await page.locator('#chatStream [data-archive-message="2"] [data-r21-sticker-preview]').tap();
 await page.locator('#overlay.active .fullphoto').waitFor();
 assert.equal(await page.locator('#overlay.active .fullphoto').getAttribute('src'),png);
 await page.evaluate(()=>window.closeOverlay());
 // Exercise real row bindings after partial replacement; confirmations use the
 // formal bridge and preserve canonical history rather than physically delete.
 if(n===800){
  const hold=async index=>{
    const row=page.locator('#chatStream [data-archive-message="'+index+'"]');
    await row.evaluate(el=>el.scrollIntoView({block:'center'}));
    const r=await row.boundingBox();assert.ok(r);
    const x=r.x+r.width/2,y=r.y+r.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.locator('#r12Menu').waitFor({timeout:5000});await page.mouse.up();
  };
  await hold(2);
  await page.locator('#r12Menu .add-option').filter({hasText:'转发'}).tap();
  await page.locator('#overlay.active .add-option').filter({hasText:'转发测试角色'}).tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_B||'[]').some(m=>m.forwarded&&m.stickerId==='sticker_fixture'));
  await hold(0);
  await page.locator('#r12Menu .add-option').filter({hasText:'转发'}).tap();
  await page.locator('#overlay.active .add-option').filter({hasText:'转发测试角色'}).tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_B||'[]').some(m=>m.forwarded&&m.type==='image'&&m.photoAssetId));
  await hold(1); // original ordinary DOM row, not a replaced media row
  await page.locator('#r12Menu .add-option').filter({hasText:'删除'}).tap();
  await page.locator('#confirmAction').tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.mid==='fixture-1'&&m.hiddenInV21));
  const ownIndex=await page.evaluate(()=>window.__MAO_V21_R21_STATE__.messages[window.__MAO_V21_R21_STATE__.contact].findIndex(m=>m.text==='合成请求'));
  assert.ok(ownIndex>=0);
  await hold(ownIndex);await page.locator('#r12Menu .add-option').filter({hasText:'撤回'}).tap();await page.locator('#confirmAction').tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.type==='recalled'));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream').textContent.includes('合成回复。'));
  assert.equal(await page.locator('#chatStream').getByText('合成历史消息 1',{exact:true}).count(),0);
  await page.goto(server.origin+'/chat/v21/r21.html?chat=B&name='+encodeURIComponent('转发测试角色')+'&type=role');
  await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='B'&&document.querySelector('#chatStream .sticker-image[src]')&&[...document.querySelectorAll('#chatStream .paperpic .photo')].some(el=>el.style.backgroundImage.includes('data:image')));
  assert.equal(await page.locator('#chatStream [data-archive-message]').count(),2);
  assert.equal(await page.locator('#chatStream').getByText('合成历史消息 1',{exact:true}).count(),0);
  // Runtime-level same-document stale media race: hold only A's media reads
  // across an owner switch. The real UI route test above separately checks B.
  await page.evaluate(()=>{
    const rt=MaoV21Chat, original=rt.mediaDataUrl;
    let release; const gate=new Promise(r=>{release=r});window.__releaseOldMedia=release;
    window.__lateMediaReads=0;
    rt.mediaDataUrl=function(...args){if(rt.current()?.id==='A'){window.__lateMediaReads++;return gate.then(()=>original.apply(rt,args));}return original.apply(rt,args);};
    rt.open({id:'A',type:'role',name:'性能角色'});
    const s=window.__MAO_V21_R21_STATE__;s.contact='性能角色';s.contactType='role';rt.refresh();
    // Visibility-based loading may not have started before the switch.
    // Put a real image inside overscan so both engines exercise the race.
    const pics=document.querySelectorAll('#chatStream .paperpic');
    if(!pics.length)throw Error('missing source image');
    pics[pics.length-1].scrollIntoView({block:'center',behavior:'instant'});
    rt.hydrateLoadedChatMedia();
    rt.open({id:'B',type:'role',name:'转发测试角色'});s.contact='转发测试角色';s.contactType='role';rt.refresh();
  });
  assert.ok(await page.evaluate(()=>window.__lateMediaReads>0));
  await page.waitForFunction(()=>document.querySelectorAll('#chatStream [data-archive-message]').length===2&&document.querySelector('#chatStream .sticker-image[src]')&&[...document.querySelectorAll('#chatStream .paperpic .photo')].some(el=>el.style.backgroundImage.includes('data:image')));
  await page.evaluate(()=>{window.__targetRows=[...document.querySelectorAll('#chatStream [data-archive-message]')];window.__releaseOldMedia();});
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>MaoV21Chat.current()?.id==='B'&&window.__targetRows.every((r,i)=>r===document.querySelectorAll('#chatStream [data-archive-message]')[i])),true);
  assert.equal(await page.locator('#chatStream [data-archive-message]').count(),2);
  console.log('PASS long history true press, media forwarding, hide, recall, reload, role media isolation and delayed source callback guard',engine);
 }
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
 }
}finally{await browser?.close();await server.close();}
