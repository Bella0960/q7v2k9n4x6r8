import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('one all-chat reset restores local and group bubbles, preserves saved work and other account: '+name,{timeout:150000},async()=>{
 const apple=name==='webkit',server=await startPwaBuiltServer({root:process.env.BUBBLE_DIST||'dist'});let browser;
 try{browser=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const A='MAO-AAAAAAAAAAAA', B='MAO-BBBBBBBBBBBB';
 const seed={beauty_visual_presets_v1:JSON.stringify([{id:'saved-color',name:'我保存的气泡',data:{myBubbleBg:'#FFE4F0'}}]),ai_custom_characters:JSON.stringify([{id:'role-alpha',name:'同名角色',persona:'alpha'},{id:'role-beta',name:'同名角色',persona:'beta'}]),phone_groups:JSON.stringify([{id:'G',name:'测试群',groupName:'测试群',type:'group',owner:'me',members:[{id:'role-alpha',name:'同名角色'}]}]),
 'beauty_chat_global_v1':JSON.stringify({v:1,vars:{myBubbleBg:'#123456',partnerBubbleBg:'#654321',myBubbleRadiusTL:10,avatarSize:29}})};
 for(const id of ['role-alpha','role-beta','G'])seed['chat_history_'+id]=JSON.stringify([{mid:id+'-1',role:'assistant',senderId:'role-alpha',senderName:'同名角色',type:'text',text:'你好，原文不改',time:1700000000000},{mid:id+'-2',role:'user',senderId:'me',type:'text',text:'我的原文不改',time:1700000000100},{mid:id+'-3',role:'assistant',senderId:'role-alpha',type:'gift',text:'白花',gift:{name:'白花',description:'白花'},time:1700000000200}]);
 async function accountPage(id){
  const p=await ctx.newPage();p.setDefaultTimeout(30000);
  await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch(),html=await res.text();const tags=`<meta name="mao-account-id" content="${id}"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed=${JSON.stringify(seed)};if(${JSON.stringify(id)}===${JSON.stringify(B)})delete seed.beauty_chat_global_v1;for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>`;return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+tags)});});return p;
 }
 async function enter(p,id='role-alpha',type='role'){await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(type==='group'?'测试群':'同名角色')+'&type='+type);await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.current()?.id===id&&document.querySelector('#chatStream .msg.me > [data-mao-text-bubble]'),id);}
 async function styles(p){return p.evaluate(()=>{const pick=q=>{const node=document.querySelector(q);if(!node)return null;const s=getComputedStyle(node);return {background:s.backgroundColor,color:s.color,radius:s.borderRadius,padding:s.padding,fontSize:s.fontSize,lineHeight:s.lineHeight,border:s.border,textAlign:s.textAlign};};return {mark:document.querySelector('#p-chat').hasAttribute('data-mao-bubble-custom'),mine:pick('#chatStream .msg.me > [data-mao-text-bubble]'),other:pick('#chatStream .msg.them > [data-mao-text-bubble]'),gift:pick('#chatStream .ticket')};});}

 const p=await accountPage(A),q=await accountPage(B),market=server.origin+'/theme-store/theme-store.html';
 async function open(p){await p.bringToFront();await p.goto(market);await p.locator('[data-category="categories"]').tap();await p.locator('[data-sf="category"][data-id="bubbles"]').tap();}
 async function ordinary(p,scope,id){await p.locator('#bubbleScope').selectOption(scope);await p.locator('[data-action="bubble-apply"][data-id="'+id+'"]').tap();}
 async function defaults(p,id,type){await p.bringToFront();await enter(p,id,type);return styles(p);}
 const standard=await defaults(q,'role-alpha','role');assert.equal(standard.mark,false);
 await open(q);await ordinary(q,'role-alpha','builtin-wechat-bubble');
 const qRaw=await q.evaluate(()=>localStorage.getItem(MaoBubbleStyle.KEY));
 await open(p);await ordinary(p,'global','builtin-candy-fog-outline');
 await ordinary(p,'role-alpha','builtin-wechat-bubble');
 await p.locator('#bubbleScope').selectOption('role-beta');await p.locator('[data-action="pink-star-apply"]').tap();
 await p.waitForFunction(()=>MaoBubbleStyle.selected('role','role-beta')&&document.querySelector('[data-action="pink-star-apply"]').getAttribute('aria-pressed')==='true');
 const saved=await p.evaluate(()=>{const a=MaoBubbleStyle;if(!a.apply('group','G',a.selected('role','role-alpha'),{}))throw Error('seed group');
 localStorage.setItem('maomao_market_collection_v1',JSON.stringify({v:1,favorites:['default'],outfits:[],creations:[]}));
 localStorage.setItem('beauty_chat_role-alpha',JSON.stringify({v:1,vars:{myBubbleBg:'#FFFF00',chatBg:'',transferBg:'#112233'}}));
 return ['beauty_visual_presets_v1','maomao_theme_packages_v2','chat_history_role-alpha','maomao_market_collection_v1'].map(k=>localStorage.getItem(k));});
 assert.ok(saved[0]&&saved[1]);assert.equal((await defaults(p,'role-alpha','role')).mark,true);assert.equal((await defaults(p,'role-beta','role')).mark,true);assert.equal((await defaults(p,'G','group')).mark,true);
 let once=true;p.on('dialog',d=>once?(once=false,d.dismiss()):d.accept());
 await open(p);await p.locator('#bubbleScope').selectOption('global');await p.locator('[data-action="bubble-reset-initial"]').tap();
 assert.ok(await p.evaluate(()=>MaoBubbleStyle.selected('role','role-alpha')),'cancel never commits');
 await p.locator('[data-action="bubble-reset-initial"]').tap();
 await p.waitForFunction(()=>MaoBubbleStyle.selected('global','')===null);
 for(const [type,id] of [['role','role-alpha'],['role','role-beta'],['group','G']]){
  const got=await defaults(p,id,type);assert.equal(got.mark,false,'overrides remain: '+type+' '+id);assert.deepEqual(got.mine,standard.mine);assert.deepEqual(got.other,standard.other);
  assert.equal(await p.locator('#chatStream [data-ml-contour], #chatStream .pink-star-ornament').count(),0);
 }
 const real=await p.evaluate(()=>({marker:JSON.parse(localStorage.getItem('maomao_theme_market_builtin_v1')).entries,legacy:JSON.parse(localStorage.getItem('beauty_chat_role-alpha')).vars, saved:['beauty_visual_presets_v1','maomao_theme_packages_v2','chat_history_role-alpha','maomao_market_collection_v1'].map(k=>localStorage.getItem(k))}));
 assert.deepEqual(real.marker,[]);assert.deepEqual(real.legacy,{chatBg:'',transferBg:'#112233'});assert.deepEqual(real.saved,saved);
 await open(q);assert.equal(await q.evaluate(()=>localStorage.getItem(MaoBubbleStyle.KEY)),qRaw);
 // Independent editor route: verify one role still inherits, then reset ALL via the workbench.
 await open(p);await ordinary(p,'global','builtin-wechat-bubble');await ordinary(p,'role-alpha','builtin-candy-fog-outline');
 await ordinary(p,'role-beta','builtin-candy-fog-outline');
 const work=server.origin+'/beauty/beauty.html?workbench=1';await p.goto(work);
 await p.locator('#vbScope').selectOption('role-alpha');await p.locator('#btnLeft').tap();
 await p.waitForFunction(()=>!MaoBubbleStyle.selected('role','role-alpha'));assert.equal(await p.evaluate(()=>MaoBubbleStyle.resolve('role','role-alpha').myBubbleBg),'#95EC69');assert.ok(await p.evaluate(()=>MaoBubbleStyle.selected('role','role-beta')));
 await p.locator('#vbScope').selectOption('global');await p.locator('#btnLeft').tap();
 await p.waitForFunction(()=>!MaoBubbleStyle.selected('global',''));assert.equal((await defaults(p,'role-beta','role')).mark,false);
 await open(p);await ordinary(p,'role-beta','builtin-candy-fog-outline');
 await p.goto(server.origin+'/theme-studio/theme-studio.html?workbench=1&panel=bubble');await p.locator('#bubbleScope').selectOption('global');
 await p.locator('#disableButton').tap();await p.waitForFunction(()=>!MaoBubbleStyle.selected('role','role-beta'));assert.equal((await defaults(p,'role-beta','role')).mark,false);
 await ctx.close();
 }finally{if(browser)await browser.close();await server.close();}
});
