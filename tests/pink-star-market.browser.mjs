import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',role='pink-alpha',other='pink-beta',marker='maomao_theme_market_builtin_v1';
const recipe=JSON.parse(readFileSync(new URL('../theme-store/builtins/pink-star/work.json',import.meta.url),'utf8'));
const prior={};for(const side of ['myBubble','partnerBubble'])Object.assign(prior,{[side+'Bg']:'#DDE8EE',[side+'Color']:'#223344',[side+'Opacity']:88,[side+'RadiusTL']:8,[side+'RadiusTR']:8,[side+'RadiusBR']:8,[side+'RadiusBL']:8});
const seed={ai_custom_characters:JSON.stringify([{id:role,name:'星星测试',persona:'测试'},{id:other,name:'另一角色',persona:'测试'}])};
const hist=[
 {role:'assistant',type:'text',text:'来啦！'},
 {role:'user',type:'text',text:'你好！'},
 {role:'assistant',type:'text',text:'这是一条需要正常换行的长句，文字应该固定从左边起始，贴纸在角落保持固定大小。'},
 {role:'user',type:'text',text:'我也发一条需要正常换行的长句，左右气泡位置不变，内部文字左对齐，不应有底色漏空。'},
 {role:'user',type:'voice',text:'4',duration:4,transcript:'语音消息的原始文本'},
 {role:'assistant',type:'voice',text:'4',duration:4,transcript:'对方的语音消息原文'}
].map((m,i)=>({...m,mid:'pink'+i,time:1700000000000+i}));
for(const r of [role,other]){seed['chat_history_'+r]=JSON.stringify(hist);seed['v21_chat_settings_'+r]=JSON.stringify({chatAvatar:false,textSnow:false});}
const priorStore={v:1,entries:[{type:'role',id:role,values:prior,extras:{myBubbleTextAlign:'right'}}]};
const priorCards={v:1,entries:[{kind:'voice',type:'role',id:role,enabled:true,values:{background:'#BBDDEE'}},{kind:'transfer',type:'role',id:role,enabled:true,values:{background:'#223344'}}]};
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
 async function acct(account){
  const p=await ctx.newPage();p.setDefaultTimeout(25000);
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),initial=account===A?{...seed,beauty_v21_bubble_optin_v1:JSON.stringify(priorStore),maomao_theme_message_cards_v1:JSON.stringify(priorCards)}:seed;const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){if(localStorage.getItem("pink-fixture-seeded"))return;var seed='+JSON.stringify(initial)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);localStorage.setItem("pink-fixture-seeded","1");})();</script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});
  return p;
 }
 async function mall(p,scope){
  await p.goto(server.origin+'/theme-store/theme-store.html');await p.waitForFunction(()=>window.MAOMAOStorefront&&window.__MAO_ACCOUNT_SCOPE__?.ready,undefined,{timeout:10000});await p.locator('#categoryNav [data-category="categories"]').tap();await p.locator('[data-sf="category"][data-id="bubbles"]').tap();await p.locator('#bubbleScope').selectOption(scope);
 }
 async function clickPink(p,pressed){
  const b=p.locator('[data-action="pink-star-apply"]');await b.tap();try{await p.waitForFunction(pressed=>document.querySelector('[data-action="pink-star-apply"]')?.getAttribute('aria-pressed')===String(pressed),pressed,{timeout:12000});}catch(e){console.error(await p.evaluate(()=>({toast:document.getElementById('storeToast').textContent,api:!!window.MaoThemePackage,storage:!!window.PhoneStorage,repo:!!window.PhoneStorage?.MediaRepository,packages:localStorage.getItem('maomao_theme_packages_v2')?.length,marker:localStorage.getItem('maomao_theme_market_builtin_v1'),scripts:Array.from(document.scripts).map(s=>s.src).filter(Boolean)})));throw e;}
 }
 async function enter(p,id=role){
  await p.bringToFront();await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type=role&name='+encodeURIComponent(id));try{await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#chatStream .msg-body[data-mao-text-bubble]'),id,{timeout:12000});}catch(e){console.error(await p.evaluate(()=>({loc:location.href,ready:window.__MAO_ACCOUNT_SCOPE__?.ready,active:window.MaoV21Chat?.current(),roles:localStorage.getItem('ai_custom_characters'),h1:localStorage.getItem('chat_history_pink-alpha')?.length,h2:localStorage.getItem('chat_history_pink-beta')?.length,stream:document.getElementById('chatStream')?.innerHTML?.slice(0,500)})));throw e;}
 }
 const p=await acct(A),q=await acct(B);await p.bringToFront();p.on('pageerror',e=>console.error('pageerror',e.stack||e.message));p.on('response',r=>{if(r.status()>=400&&r.url().includes('.js'))console.error('SCRIPT RESPONSE',r.status(),r.url());});
 await mall(p,role);
 const before=await p.evaluate(()=>[localStorage.getItem('beauty_v21_bubble_optin_v1'),localStorage.getItem('maomao_theme_message_cards_v1'),localStorage.getItem('maomao_theme_packages_v2')]);
 await p.locator('[data-action="pink-star-preview"]').tap();assert.ok(await p.locator('.pink-star-extra').isVisible());
 assert.equal(await p.locator('.pink-star-bubble').first().evaluate(el=>getComputedStyle(el).textAlign),'left');
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('beauty_v21_bubble_optin_v1'),localStorage.getItem('maomao_theme_message_cards_v1'),localStorage.getItem('maomao_theme_packages_v2')]),before,'viewing preview does not import or apply');
 for(const width of [360,390,430,600,768]){await p.setViewportSize({width,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.ok(await p.locator('.pink-star-card').evaluate(e=>e.scrollWidth<=e.clientWidth+2),'card overflow '+width);}
 await p.setViewportSize({width:390,height:844});if(process.env.SHOT_PREFIX){await p.locator('.pink-star-card').scrollIntoViewIfNeeded();await p.screenshot({path:process.env.SHOT_PREFIX+'-mall.png'});}
 console.log('PASS preview widths + never auto-applies',apple?'WebKit':'Chromium');
 await clickPink(p,true);
 const current=await p.evaluate(()=>({work:MaoThemePackage.list(),voice:MaoMessageCardStyle.entry('voice','role','pink-alpha'),other:MaoMessageCardStyle.entry('myBubbleSlice','role','pink-beta'),global:MaoBubbleStyle.selected('global',''),mine:MaoBubbleStyle.entry('role','pink-alpha'),transfer:MaoMessageCardStyle.entry('transfer','role','pink-alpha')}));
 assert.equal(current.work.ok,true);assert.equal(current.work.value.length,1);assert.equal(current.work.value[0].name,'粉雾星星气泡');assert.equal(current.mine.extras.myBubbleTextAlign,'left');assert.equal(current.mine.extras.partnerBubbleTextAlign,'left');
 assert.equal(current.other,null);assert.equal(current.global,null);assert.equal(current.transfer.values.background,'#223344');
 const exported=await p.evaluate(async()=>{const p=MaoThemePackage.list().value[0],f=await MaoThemePackage.exportFile(p.id);return f.ok?JSON.parse(await f.value.blob.text()):f;});
 assert.deepEqual(exported.assets,recipe.assets);assert.deepEqual(exported.manifest.parts,recipe.manifest.parts);
 await enter(p);await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-slice-frame[data-slice-base="fitted"]').length>=6&&document.querySelectorAll('#chatStream .mao-bubble-sticker').length>=7);
 const geom=await p.evaluate(()=>Array.from(document.querySelectorAll('#chatStream .msg-body[data-mao-text-bubble],#chatStream .voice-note')).map(e=>{const s=e.querySelector('.mao-slice-frame'),art=s?.querySelector('.mao-slice-art');return {mine:e.parentElement.classList.contains('me'),voice:e.classList.contains('voice-note'),width:e.getBoundingClientRect().width,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,align:getComputedStyle(e).textAlign,base:s&&getComputedStyle(s).backgroundColor,host:getComputedStyle(e).backgroundColor,baseWidth:s?.getBoundingClientRect().width,artWidth:art?.getBoundingClientRect().width,stars:Array.from(e.querySelectorAll('.mao-bubble-sticker')).map(n=>n.getBoundingClientRect().width).sort((a,b)=>a-b)};}));
 assert.equal(geom.length,6);assert.ok(geom.every(g=>g.base&&g.base!=='rgba(0, 0, 0, 0)'&&g.host==='rgba(0, 0, 0, 0)'&&Math.abs(g.baseWidth-g.artWidth)<1&&g.baseWidth>=g.width));
 assert.ok(geom.filter(g=>!g.voice).every(g=>g.align==='left'||g.align==='start'));
 const m=geom.filter(g=>g.mine&&!g.voice),o=geom.filter(g=>!g.mine&&!g.voice);assert.ok(m.length===2&&o.length===2&&m[0].width<m[1].width&&o[0].width<o[1].width);assert.ok(m.every(g=>g.right>300)&&o.every(g=>g.left<70));
 assert.deepEqual(m[0].stars,m[1].stars);assert.deepEqual(o[0].stars,o[1].stars);assert.ok(m[0].stars.length>0&&o[0].stars.length>0);
 const voice=p.locator('#chatStream .voice-note').last();const aria=await voice.getAttribute('aria-expanded');await voice.tap();assert.notEqual(await voice.getAttribute('aria-expanded'),aria);
 assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_pink-alpha')).map(m=>({mid:m.mid,text:m.text,transcript:m.transcript||null}))),hist.map(m=>({mid:m.mid,text:m.text,transcript:m.transcript||null})));if(process.env.SHOT_PREFIX)await p.screenshot({path:process.env.SHOT_PREFIX+'-chat.png'});
 console.log('PASS actual R21 pink long and short text, left alignment, exact fixed fill/art, voice, export original asset bytes',apple?'WebKit':'Chromium');
 await enter(p,other);assert.equal(await p.locator('#chatStream [data-mao-layer-kind]').count(),0);
 await enter(q);assert.equal(await q.locator('#chatStream [data-mao-layer-kind]').count(),0);assert.equal(await q.evaluate(()=>localStorage.getItem('maomao_theme_market_builtin_v1')),null);
 await p.bringToFront();await mall(p,role);await clickPink(p,false);
 let restored=await p.evaluate(()=>({style:MaoBubbleStyle.selected('role','pink-alpha'),voice:MaoMessageCardStyle.entry('voice','role','pink-alpha'),slice:MaoMessageCardStyle.entry('myBubbleSlice','role','pink-alpha'),transfer:MaoMessageCardStyle.entry('transfer','role','pink-alpha')}));
 assert.deepEqual(restored.style,prior);assert.equal(restored.voice.values.background,'#BBDDEE');assert.equal(restored.slice,null);assert.equal(restored.transfer.values.background,'#223344');
 await clickPink(p,true);assert.equal(await p.evaluate(()=>MaoThemePackage.list().value.length),1,'reapplication does not duplicate package');
 // Model an independent real editor write after the pre-set was applied.
 await p.evaluate(()=>{const r=MaoMessageCardStyle.entry('myBubbleSticker1','role','pink-alpha');if(!MaoMessageCardStyle.save('myBubbleSticker1','role','pink-alpha',{...r.values,offsetX:11},true))throw Error('edit failed');});
 const plain=p.locator('[data-action="bubble-apply"][data-id="builtin-wechat-bubble"]');await plain.tap();await p.waitForFunction(()=>MaoBubbleStyle.selected('role','pink-alpha')?.myBubbleBg==='#95EC69');
 await p.waitForFunction(()=>document.querySelector('[data-action="pink-star-apply"]')?.getAttribute('aria-pressed')==='false');
 const switched=await p.evaluate(()=>({edit:MaoMessageCardStyle.entry('myBubbleSticker1','role','pink-alpha'),slice:MaoMessageCardStyle.entry('myBubbleSlice','role','pink-alpha'),other:MaoMessageCardStyle.entry('partnerBubbleSticker1','role','pink-alpha'),voice:MaoMessageCardStyle.entry('voice','role','pink-alpha')}));
 assert.equal(switched.edit.values.offsetX,11);assert.equal(switched.slice,null);assert.equal(switched.other,null);assert.equal(switched.voice.values.background,'#BBDDEE');
 console.log('PASS role restore, reapply, exact manual edits retained, switch ordinary, account isolation',apple?'WebKit':'Chromium');
 await p.locator('#bubbleScope').selectOption('global');await clickPink(p,true);
 await p.locator('#bubbleScope').selectOption(other);await plain.tap();await p.waitForFunction(()=>MaoBubbleStyle.selected('role','pink-beta')?.myBubbleBg==='#95EC69');
 assert.equal(await p.evaluate(()=>MaoMessageCardStyle.resolve('myBubbleSlice','role','pink-beta')),null);
 assert.ok(await p.evaluate(()=>MaoMessageCardStyle.resolve('myBubbleSlice','global','')?.image));
 await enter(p,other);assert.equal(await p.locator('#chatStream [data-mao-layer-kind]').count(),0);
 await mall(p,other);await plain.tap();await p.waitForFunction(()=>!MaoBubbleStyle.selected('role','pink-beta'));
 assert.ok(await p.evaluate(async()=>{const api=window.MaoMessageCardStyle;return api?.resolve('myBubbleSlice','role','pink-beta')?.image;}));
 await p.locator('#bubbleScope').selectOption('global');await clickPink(p,false);assert.equal(await p.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
 assert.equal(await p.evaluate(()=>MaoMessageCardStyle.resolve('myBubbleSlice','global','')),null);
 await enter(q,other);assert.equal(await q.evaluate(()=>localStorage.getItem('maomao_theme_packages_v2')),null);
 console.log('PASS inherited global pink masked by plain role preset, plain stop follows global, global stop restores default',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await server.close();}
