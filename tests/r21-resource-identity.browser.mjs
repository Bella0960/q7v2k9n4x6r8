import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';import {installLifeFixture} from './life-browser-scope.mjs';
const a=process.env.ENGINE==='webkit',engine=a?webkit:chromium,b=await engine.launch({executablePath:a?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
try{for(const root of [process.env.BASE,'dist'].filter(Boolean))for(const fail of [false,true]){
 const s=await startPwaBuiltServer({root}),c=await b.newContext({...devices[a?'iPhone 13':'Pixel 7'],serviceWorkers:'block'}),p=await c.newPage();const repo=[],sounds=[];p.setDefaultTimeout(12000);
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===s.origin?r.continue():r.abort());await installLifeFixture(c);
  await c.route('**/sound-system.js*',r=>{sounds.push(r.request().url());return fail&&sounds.length===1?r.abort('connectionreset'):r.continue();});
  p.on('request',r=>{const u=new URL(r.url());if(/\/life-repository-[\w-]+\.js$/.test(u.pathname))repo.push(u.href)});
  await c.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'r',name:'甲'}]);localStorage.chat_history_r=JSON.stringify([{mid:'u',role:'user',text:'消息',time:0}]);let sound;window.__assignments=[];Object.defineProperty(window,'SoundSystem',{configurable:true,get:()=>sound,set:v=>{sound=v;__assignments.push(v);if(__assignments.length===1)v.__retained={};}})});
  await p.goto(s.origin+'/chat/v21/r21.html?chat=r&type=role');
  if(fail&&root!=='dist'){await p.waitForFunction(()=>window.MaoLifeMemory?.dialogueBackground&&window.MaoV21Chat?.current?.()?.id==='r');await p.waitForTimeout(650);const baseline=await p.evaluate(()=>({tags:[...document.scripts].filter(x=>/\/sound-system\.js(?:[?#]|$)/.test(x.src)).map(x=>x.src),restored:typeof window.SoundSystem?.play==='function'}));assert.equal(baseline.tags.length,2);assert.equal(new Set(baseline.tags).size,1);console.log(JSON.stringify({engine:engine.name(),root,failedFirstSound:fail,baselineRestored:baseline.restored,serverAttempts:sounds.length}));continue;}
  await p.waitForFunction(()=>window.MaoLifeMemory?.dialogueBackground&&window.MaoV21Chat?.current?.()?.id==='r'&&typeof window.SoundSystem?.play==='function');
  await p.waitForFunction(()=>document.readyState==='complete');const data=await p.evaluate(async()=>{
   const tag=[...document.scripts].find(el=>/\/life-repository-[\w-]+\.js\?/.test(el.src));const module=await import(tag.src);const Repo=Object.values(module).find(x=>typeof x==='function'&&x.prototype?.initialize);const arepo=new Repo({roleId:'r',accountId:'MAO-TEST0000000001'}),root=arepo.initialize({role:{name:'甲'}});root.generationKeys={a:{at:1,summary:'只属于甲的合成记录',eventIds:['e']}};localStorage.setItem(arepo.key,JSON.stringify(root));const text=MaoLifeMemory.dialogueBackground('r');const other=MaoLifeMemory.dialogueBackground('someone');SoundSystem.saveCharSound('r','tri');return {text,other,sound:SoundSystem.readCharSound('r'),writes:__assignments.length,same:SoundSystem===__assignments[0],tags:[...document.scripts].filter(el=>/\/sound-system\.js(?:[?#]|$)/.test(el.src)).length};
  });
  assert.match(data.text,/只属于甲的合成记录/);assert.equal(data.other,'');assert.equal(data.sound,'tri');
  const fresh=root==='dist';assert.equal(new Set(repo).size,fresh?1:2);assert.ok(repo.some(x=>new URL(x).searchParams.get('mao_rev')===s.release));assert.equal(data.writes,fresh?1:2);assert.equal(data.same,fresh);assert.equal(data.tags,fresh&&!fail?1:2);if(fail){assert.equal(sounds.length,2);assert.equal(new URL(sounds[1]).searchParams.get('mao_retry'),'1');assert.equal(new URL(sounds[1]).searchParams.get('mao_rev'),s.release);}
  console.log(JSON.stringify({engine:engine.name(),root,failedFirstSound:fail,repoURLs:new Set(repo).size,soundEvaluations:data.writes,soundTags:data.tags,retainsFirst:data.same,lifeRole:true}));
 }finally{await c.close();await s.close();}
}}finally{await b.close();}
