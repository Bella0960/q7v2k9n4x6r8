import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH});
const server=await startPwaBuiltServer(),image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
await ctx.addInitScript(img=>{
  window.__coverReads=[];window.__coverIdbReads=[];
  const get=IDBObjectStore.prototype.get;IDBObjectStore.prototype.get=function(key){if(this.name==='wallpapers'&&/^(chat_bg_|role_cover_|group_cover_|moments_cover_bg|offline_scene_bg)/.test(String(key)))window.__coverIdbReads.push(String(key));return get.call(this,key)};
  const read=Storage.prototype.getItem;Storage.prototype.getItem=function(key){if(String(key).startsWith('r4bg_')&&!String(key).includes('scoped_reset'))window.__coverReads.push(String(key).slice(5));return read.call(this,key)};
  if(localStorage.getItem('__cover_demand_seed'))return;
  localStorage.setItem('__cover_demand_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'合成甲',persona:'测试',createdAt:1},{id:'B',name:'合成乙',persona:'测试',createdAt:2}]));
  localStorage.setItem('phone_groups',JSON.stringify([{id:'G',name:'合成群',groupName:'合成群',type:'group',owner:'me',members:[{id:'A',name:'合成甲'}]}]));
  localStorage.setItem('date_writing_opts',JSON.stringify({bgImage:img}));
  for(const key of ['chat_bg_A','role_cover_A','chat_bg_B','group_cover_G','moments_cover_bg','offline_scene_bg_A'])localStorage.setItem('r4bg_'+key,img);
},image);
const p=await ctx.newPage();p.setDefaultTimeout(15000);
const open=async(id,name,type='role')=>{await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(name)+'&type='+type);await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,id);await p.locator('#p-chat.active').waitFor();await p.waitForTimeout(450)};
const reads=()=>p.evaluate(()=>[...new Set(window.__coverReads)]);
const painted=sel=>p.waitForFunction(sel=>document.querySelector(sel)?.style.backgroundImage.includes('data:image'),sel);
await open('A','合成甲');const first=await reads();const dbFirst=await p.evaluate(()=>window.__coverIdbReads);console.log('initial role',first,'IndexedDB',dbFirst);
if(process.env.BASELINE==='1'){assert.ok(first.includes('moments_cover_bg')&&first.some(k=>k.startsWith('offline_scene_bg_'))&&first.some(k=>k.startsWith('group_cover_')));await ctx.close();}else{
assert.ok(first.includes('chat_bg_A'));assert.ok(first.every(k=>k==='chat_bg_A'),JSON.stringify(first));assert.ok(dbFirst.includes('chat_bg_A')&&dbFirst.every(k=>k==='chat_bg_A'),JSON.stringify(dbFirst));await painted('#p-chat');
await p.locator('#p-chat .chat-head button').last().tap();await p.locator('#p-chatSettings.active').waitFor();await painted('#p-chatSettings .hero > .photo');assert.ok((await reads()).includes('role_cover_A'));assert.ok(!(await reads()).includes('moments_cover_bg'));
await p.locator('#p-chatSettings .nav button').first().tap();await p.locator('#p-chat.active').waitFor();await p.locator('#p-chat .chat-head button').first().tap();await p.locator('#p-home.active').waitFor();await p.locator('#p-home .tabs button').filter({hasText:'MOMENTS'}).tap();await p.locator('#p-moments.active').waitFor();await painted('#p-moments .moment-cover > .photo');assert.ok((await reads()).includes('moments_cover_bg'));console.log('after actual settings and moments',await reads());
await open('B','合成乙');const second=await reads();assert.ok(second.includes('chat_bg_B'));assert.ok(second.every(k=>k==='chat_bg_B'),JSON.stringify(second));await painted('#p-chat');
await open('G','合成群','group');const group=await reads();assert.ok(group.includes('chat_bg_G'));assert.ok(group.every(k=>k==='chat_bg_G'),JSON.stringify(group));
await p.locator('#p-chat .chat-head button').last().tap();await p.locator('#p-groupSettings.active').waitFor();await painted('#groupCover');assert.ok((await reads()).includes('group_cover_G'));console.log('group settings',await reads());
await open('A','合成甲');await p.locator('#chatName').tap();await p.locator('#chatModeSheet').waitFor({state:'visible'});await p.locator('#chatModeSheet [data-chat-mode="offline"]').tap();await p.waitForURL(u=>u.pathname.endsWith('/chat/date/date.html'));await p.waitForFunction(()=>document.documentElement.style.getPropertyValue('--story-bg-image').includes('data:image'));console.log('actual Date saved background preserved');
await ctx.close();console.log('PASS background reads only on active routes, role isolation');}
}finally{await browser.close();await server.close();}
