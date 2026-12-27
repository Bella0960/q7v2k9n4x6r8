import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const a=process.env.ENGINE==='webkit',engine=a?webkit:chromium,b=await engine.launch({executablePath:a?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH}),s=await startPwaBuiltServer({root:process.env.BASE||'dist'}),old=s.release;
try{
 const c=await b.newContext({...devices[a?'iPhone 13':'Pixel 7'],serviceWorkers:'allow'}),p=await c.newPage();p.setDefaultTimeout(20000);
 await c.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'r',name:'角色'}]);localStorage.chat_history_r=JSON.stringify([{mid:'m',role:'user',text:'角色测试消息',time:1}]);});
 await p.goto(s.origin+'/index.html');await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:35000});
 let next=old;if(process.env.BASE){
  await p.evaluate(()=>navigator.serviceWorker.addEventListener('controllerchange',()=>window.__upgraded=true,{once:true}));next=s.switchRoot('dist');assert.notEqual(old,next);
  await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update()});await p.waitForFunction(()=>window.__upgraded,null,{timeout:35000});
 }
 await p.goto(s.origin+'/chat/v21/r21.html?chat=r&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current?.()?.id==='r'&&window.MaoLifeMemory?.dialogueBackground);
 const urls=await p.evaluate(()=>{const tags=[...document.scripts].map(el=>el.src);return {entry:tags.find(u=>/\/life-memory-[\w-]+\.mao-[a-f0-9]{24}\.js\?/.test(u)),repo:tags.find(u=>/\/life-repository-[\w-]+\.js\?/.test(u)),sound:tags.find(u=>/\/sound-system\.js\?/.test(u))};});
 for(const u of Object.values(urls)){assert.ok(u);assert.equal(new URL(u).searchParams.get('mao_rev'),next);}
 await p.waitForFunction(async urls=>(await Promise.all(Object.values(urls).map(u=>caches.match(u)))).every(Boolean),urls);
 if(process.env.BASE){const stale=await p.evaluate(async({urls,old})=>Promise.all(Object.values(urls).map(async s=>{const u=new URL(s);u.searchParams.set('mao_rev',old);return(await fetch(u)).status})),{urls,old});assert.deepEqual(stale,[409,409,409]);}
 await c.setOffline(true);
 const results=await p.evaluate(async({urls,next})=>{const responses=await Promise.all(Object.values(urls).map(async u=>{const r=await fetch(u);return[r.status,r.headers.get('x-mao-release'),await r.text()]}));const source=responses[0][2];const dependency=source.match(/from\s+["'](\.\/life-repository-[\w-]+\.js\?mao_rev=[a-f0-9]+)["']/)?.[1];return {assets:responses.map(r=>r.slice(0,2)),matches:!!dependency&&new URL(dependency,urls.entry).href===urls.repo,soundDefault:SoundSystem.readConfig().receive,chatReady:document.querySelector('#p-chat.active #chatStream').textContent.includes('角色测试消息')};},{urls,next});
 assert.ok(results.matches&&results.chatReady);assert.deepEqual(results.assets,[[200,next],[200,next],[200,next]]);assert.equal(results.soundDefault,'bubble');console.log(JSON.stringify({engine:engine.name(),old,next,offlineAssets:3,stale:process.env.BASE?409:null,sharedURL:true,chat:true}));
 await c.close();
}finally{await b.close();await s.close();}
