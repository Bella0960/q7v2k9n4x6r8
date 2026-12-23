// Browser-native portable bytes: two authenticated isolated synthetic accounts,
// real existing MediaRepository IDB + bytes-v1, real R21 render after explicit apply.
import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',seed={ai_custom_characters:JSON.stringify([{id:'role-alpha',name:'角色甲',persona:'甲'}]),'chat_history_role-alpha':JSON.stringify([{mid:'packet',role:'user',senderId:'me',type:'packet',text:'红包',amount:52,packetStatus:'未领取',time:1700000000000}])};
try{const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 async function account(id){const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.route('**/*',async r=>{const url=new URL(r.request().url());if(url.origin!==server.origin)return r.abort();if(url.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(url.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!url.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});return p;}
 const p=await account(A),q=await account(B);
 async function editor(p){await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=list');await p.waitForFunction(()=>window.MAOMAOThemeStudio&&window.MaoBubbleStyle&&window.MAOMAOThemeStudioAssets&&window.__MAO_ACCOUNT_SCOPE__?.ready===true);if(!await p.evaluate(()=>!!window.MaoMessageCardStyle))await p.addScriptTag({url:server.origin+'/shared/js/message-card-style.js'});if(!await p.evaluate(()=>!!window.MaoThemePackage))await p.addScriptTag({url:server.origin+'/shared/js/theme-package.js'});}
 await editor(p);const exported=await p.evaluate(async()=>{const blob=await(await fetch('/chat/chat/assets/r21-ridge.jpg')).blob(),id=await MAOMAOThemeStudioAssets.upload(new File([blob],'ridge.jpg',{type:'image/jpeg'}),'cards.redpacketImage');if(!MaoMessageCardStyle.save('redpacket','global','',{background:'#557799',image:id},true))throw Error('card save');const p=await MaoThemePackage.save('可携带','global','',['cards']);if(!p.ok)throw Error(p.error);const f=await MaoThemePackage.exportFile(p.value.id);if(!f.ok)throw Error(f.error);return {text:await f.value.blob.text(),id,pid:p.value.id};});assert.match(exported.text,/"format":"mao-theme-package"/);assert.doesNotMatch(exported.text,/MAO-AAAAAAAAAAAA|角色甲|"amount":52/);
 await editor(q);assert.equal(await q.evaluate(id=>new PhoneStorage.MediaRepository().getAsset(id).then(r=>r.ok),exported.id),false,'same ID cannot read source account');
 const mutated=JSON.parse(exported.text);mutated.assets[0].mime='image/gif';const rejected=await q.evaluate(s=>MaoThemePackage.importFile(new File([s],'bad.json',{type:'application/json'})),JSON.stringify(mutated));assert.equal(rejected.ok,false);assert.equal(await q.evaluate(()=>MaoThemePackage.summary().value.length),0);assert.equal(await q.evaluate(id=>new PhoneStorage.MediaRepository().getAsset(id).then(r=>r.ok),exported.id),false);
 // All three malformed formats have structurally acceptable headers and a
 // fresh matching SHA identity. A hash proves identity, never decodability.
 const actualDecode=await q.evaluate(async s=>{
  const api=MaoThemePackage,repo=new PhoneStorage.MediaRepository(),base=JSON.parse(s);
  const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
  const corrupt=png.slice();corrupt[41]=0;
  const jpeg=Uint8Array.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0,255,217]);
  const webp=Uint8Array.from([82,73,70,70,18,0,0,0,87,69,66,80,86,80,56,76,5,0,0,0,47,0,0,0,0,0]);
  const validWebp=Uint8Array.from(atob('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAMAAUAmJaQAA3AA/vz0AAA='),c=>c.charCodeAt(0));
  async function asset(bytes,mime){
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
   let bits='';for(const n of hash.slice(0,20))bits+=n.toString(2).padStart(8,'0');
   const id='as_'+Array.from({length:32},(_,i)=>alphabet[parseInt(bits.slice(i*5,i*5+5),2)]).join('');
   let binary='';for(const n of bytes)binary+=String.fromCharCode(n);
   const file=JSON.parse(JSON.stringify(base));file.manifest.parts.cards.redpacket.image=id;file.manifest.assetIds=[id];file.assets=[{id,mime,size:bytes.length,base64:btoa(binary)}];
   return {id,file:new File([JSON.stringify(file)],'local-image.json',{type:'application/json'})};
  }
  const original=[localStorage.getItem(api.KEY),localStorage.getItem(MaoMessageCardStyle.KEY)];
  const results=[];let opened=0,released=0,active=new Set(),maxActive=0;
  const make=URL.createObjectURL,remove=URL.revokeObjectURL;
  URL.createObjectURL=function(b){const id=make.call(URL,b);opened++;active.add(id);maxActive=Math.max(maxActive,active.size);return id;};
  URL.revokeObjectURL=function(id){if(active.delete(id))released++;return remove.call(URL,id);};
  try{
   for(const [bytes,mime] of [[corrupt,'image/png'],[jpeg,'image/jpeg'],[webp,'image/webp']]){
    const a=await asset(bytes,mime),r=await api.importFile(a.file);
    results.push({mime,ok:r.ok,error:r.error||'',stored:(await repo.getAsset(a.id)).ok,original:JSON.stringify(original)===JSON.stringify([localStorage.getItem(api.KEY),localStorage.getItem(MaoMessageCardStyle.KEY)])});
   }
   const valid=[];for(const [bytes,mime] of [[png,'image/png'],[validWebp,'image/webp']]){
    const a=await asset(bytes,mime),r=await api.importFile(a.file);valid.push({mime,ok:r.ok,error:r.error||''});
    if(r.ok)await api.remove(r.value.id);
   }
   return {results,valid,opened,released,maxActive,active:active.size};
  }finally{URL.createObjectURL=make;URL.revokeObjectURL=remove;}
 },exported.text);
 for(const r of actualDecode.results){assert.equal(r.ok,false,r.mime);assert.match(r.error,/真实解码|实际解码/);assert.equal(r.stored,false);assert.equal(r.original,true);}
 for(const r of actualDecode.valid)assert.equal(r.ok,true,r.mime+': '+r.error);
 assert.equal(actualDecode.opened,actualDecode.released);assert.equal(actualDecode.active,0);assert.equal(actualDecode.maxActive,1);
 console.log('PASS true browser decode rejects rehashed corrupt PNG/JPEG/WebP before catalog/bytes write; valid PNG/WebP remain importable, all local URLs released');
 const imported=await q.evaluate(s=>MaoThemePackage.importFile(new File([s],'theme.json',{type:'application/json'})),exported.text);assert.equal(imported.ok,true,imported.error);assert.notEqual(imported.value.id,exported.pid);assert.equal(await q.evaluate(()=>MaoMessageCardStyle.entry('redpacket','global','')),null,'file import never applies');const importedAgain=await q.evaluate(s=>MaoThemePackage.importFile(new File([s],'theme.json',{type:'application/json'})),exported.text);assert.equal(importedAgain.ok,true,importedAgain.error);assert.equal(await q.evaluate(id=>new PhoneStorage.MediaRepository().getAsset(id).then(r=>r.ok),exported.id),true);
 const exportedAgain=await q.evaluate(async id=>{const f=await MaoThemePackage.exportFile(id);if(!f.ok)throw Error(f.error);return JSON.parse(await f.value.blob.text()).assets;},imported.value.id);assert.deepEqual(exportedAgain,JSON.parse(exported.text).assets,'actual binary preserved across accounts');
 const applied=await q.evaluate(id=>MaoThemePackage.apply(id,'role','role-alpha',['cards']),imported.value.id);assert.equal(applied.ok,true,applied.error);assert.equal((await q.evaluate(id=>MaoThemePackage.remove(id),imported.value.id)).ok,true);assert.equal(await q.evaluate(id=>new PhoneStorage.MediaRepository().listByOwner('theme-package-live','["role","role-alpha","cards.redpacketImage"]').then(r=>r.ok&&r.value.some(a=>a.assetId===id)),exported.id),true);assert.equal(await q.evaluate(id=>MaoThemePackage.summary().value.some(x=>x.id===id),importedAgain.value.id),true);
 await q.goto(server.origin+'/chat/v21/r21.html?chat=role-alpha&type=role&name='+encodeURIComponent('角色甲'));await q.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='role-alpha'&&document.querySelector('#chatStream .packet'));await q.waitForFunction(()=>getComputedStyle(document.querySelector('#chatStream .packet')).backgroundImage.includes('blob:'));assert.equal(await q.locator('#chatStream .packet').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(85, 119, 153)');assert.match(await q.locator('#chatStream .packet').innerText(),/未领取/);assert.match(await q.locator('#chatStream .packet').innerText(),/52/);
 await editor(p);assert.equal(await p.evaluate(()=>MaoThemePackage.summary().value.length),1,'source account still owns original');
 console.log('PASS real portable asset transfer requires explicit import, new private account bytes-v1 dedup, tamper reject, no auto apply, R21 visual and permanent source/active references',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
