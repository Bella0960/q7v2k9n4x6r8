import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const presetId='builtin-candy-fog-outline',role='contour_role';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('market pastel contour, real messages and scoped reset: '+name,{timeout:140000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===server.origin?(u.pathname.startsWith('/api/')?r.fulfill({json:{ok:false}}):r.continue()):r.abort()});
  await ctx.addInitScript(role=>{if(localStorage.getItem('contour-fixture'))return;localStorage.setItem('contour-fixture','1');localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'测试角色',persona:'自然聊天'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'我'}));localStorage.setItem('beauty_visual_presets_v1',JSON.stringify([{id:'my_saved',name:'我的粉色预设',data:{myBubbleBg:'#FFE4F0'}}]));localStorage.setItem('chat_history_'+role,JSON.stringify([{role:'assistant',type:'text',text:'你好呀。',time:Date.now(),mid:'a'},{role:'user',type:'text',text:'这是一条特别长的消息，检查内外描边连成一体、文字自动换行以及左右两侧的时间布局，不能遮住消息本身。',time:Date.now()+1,mid:'b'}]));},role);
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('dialog',d=>d.accept(d.type()==='prompt'?'手工玻璃预设':undefined));
  const market=server.origin+'/theme-store/theme-store.html';
  async function openMarket(){await page.goto(market);await page.locator('[data-category="categories"]').click();await page.locator('[data-sf="category"][data-id="bubbles"]').click();await page.locator('[data-contour-id="'+presetId+'"]').waitFor({state:'visible'});await page.locator('#bubbleScope').selectOption('global');}
  await openMarket();const card=page.locator('[data-contour-id="'+presetId+'"]');assert.match(await card.innerText(),/糖雾双线/);
  await card.locator('.ml-contour-svg').first().waitFor({state:'attached'});
  assert.equal(await card.locator('.ml-contour-svg').count(),2);
  await card.locator('[data-action="bubble-apply"]').click();
  assert.equal(await page.evaluate(()=>MaoBubbleStyle.entry('global','').extras.myBubbleContourMode),'double');
  await page.goto(server.origin+'/chat/v21/r21.html?id='+role+'&type=role');
  await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.openChat==='function');
  await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'测试角色'});MaoV21Chat.refresh();window.openChat('测试角色','role',id)},role);
  await page.locator('#chatStream [data-ml-contour]').first().waitFor({state:'visible'});
  assert.equal(await page.locator('#chatStream [data-ml-contour]').count(),2);
  const texts=await page.locator('#chatStream [data-ml-contour]').allTextContents();assert.ok(texts.some(t=>t.includes('你好呀'))&&texts.some(t=>t.includes('特别长')));
  for(const width of [360,375,390,393,412,430,600,768]){
   await page.setViewportSize({width,height:844});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const layout=await page.locator('#chatStream [data-ml-contour]').evaluateAll(nodes=>nodes.map(b=>({body:b.getBoundingClientRect().width,svg:b.querySelector('.ml-contour-svg').getBoundingClientRect().width,path:b.querySelector('.ml-contour-svg > path').getAttribute('d'),outer:b.querySelector('.ml-contour-svg > path').getAttribute('stroke'),inner:b.querySelectorAll('.ml-contour-svg > path')[1].getAttribute('stroke'),alpha:b.querySelector('.ml-contour-svg > path').getAttribute('fill-opacity'),glass:b.hasAttribute('data-ml-glass'),stops:Array.from(b.querySelectorAll('.ml-contour-svg linearGradient stop')).map(s=>Number(s.getAttribute('stop-opacity')))})));
   assert.equal(layout.length,2);
   for(const x of layout){
    assert.ok(x.svg>x.body,'SVG extends to the real tail outside the body');
    assert.ok(x.path.includes(' C '),'chosen curved tail is visible even on a short bubble');
    assert.ok(x.path.endsWith(' Z'),'contour is a closed path');
    assert.notEqual(x.outer,x.inner,'two separate strokes');
    assert.equal(x.glass,true);
    assert.equal(Number(x.alpha),1);
    assert.equal(x.stops.length,6);
    assert.ok(x.stops.every(n=>n>0&&n<1));
    assert.ok(x.stops[0]>x.stops[3],'subtle glass reflection, transparent center');
   }
   assert.ok(layout[0].body<layout[1].body,'short bubble follows content rather than fixed long width');
   const tight=await page.locator('#chatStream [data-ml-contour]').first().evaluate(b=>{const node=Array.from(b.childNodes).find(n=>n.nodeType===3&&n.textContent.trim());if(!node)return null;const range=document.createRange();range.selectNodeContents(node);const text=range.getBoundingClientRect();const style=getComputedStyle(b);return {extra:b.getBoundingClientRect().width-text.width,expected:parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth)}});assert.ok(tight&&Math.abs(tight.extra-tight.expected)<=3,'one-line bubble fits text and equal padding '+JSON.stringify(tight));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(server.origin+'/beauty/beauty.html?workbench=1');
  await page.locator('#vbScope').selectOption('global');
  await page.locator('#btnLeft').waitFor({state:'visible'});
  assert.match(await page.locator('#btnLeft').innerText(),/恢复初始/);
  await page.locator('#btnLeft').click();
  await page.waitForFunction(()=>MaoBubbleStyle.selected('global','')===null);
  assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('beauty_visual_presets_v1')).some(p=>p.id==='my_saved')),true);
  // Build the same geometry using real, visible editor controls, not injected style.
  const shape=page.locator('details[data-advanced-group="shape"]');
  const tail=page.locator('details[data-advanced-group="tail"]');
  const colors=page.locator('details[data-advanced-group="colors"]');
  async function fold(el){if(!(await el.evaluate(d=>d.open)))await el.locator('summary').click();}
  for(const [side,shade,opacity,sheen] of [['partner','#D6E4EA','40','54'],['my','#F1C6D9','34','65']]){
   await page.locator('#vbEditSide').selectOption(side);
   await fold(shape);
   await page.locator('#vbLayoutContourMode').selectOption('double');
   await page.locator('#vbLayoutMaterial').selectOption('glass');
   await page.locator('#vbLayoutContourOuterColor').fill('#ffffff');
   await page.locator('#vbLayoutContourInnerColor').fill(shade);
   await page.locator('#vbLayoutContourOuterWidth').fill('1');
   await page.locator('#vbLayoutContourInnerWidth').fill('1');
   await page.locator('#vbLayoutContourGap').fill('2');
   await page.locator('#vbLayoutContourSheen').fill(sheen);
   await page.locator('#vbLayoutPadHorizontal').selectOption('8');
   await page.locator('#vbLayoutPadVertical').selectOption('6');
   await fold(colors);
   await page.locator('#vbSideOpacity').fill(opacity);
   await page.locator(side==='my'?'#vbMyBg':'#vbPartnerBg').fill(side==='my'?'#fff5fa':'#e9f8fc');
   await fold(tail);
   await page.locator('#vbSideTailShape').selectOption('curve');
   await page.locator('#vbSideTailSize').fill('8');
   await page.locator('#vbSideTailY').fill('9');
  }
  assert.ok(await page.locator('#vbPreview [data-ml-glass]').count()>=2);
  await page.locator('#btnPreset').click();
  await page.locator('#vbSavePresetBtn').click();
  const manuallySaved=await page.evaluate(()=>JSON.parse(localStorage.getItem('beauty_visual_presets_v1')).find(p=>p.name==='手工玻璃预设'));
  assert.equal(manuallySaved.data.myBubbleContourMode,'double');assert.equal(manuallySaved.data.myBubbleContourSheen,65);
  assert.equal(manuallySaved.data.partnerBubbleContourSheen,54);
  await page.locator('.vb-preset-chip').filter({hasText:'手工玻璃预设'}).click();
  await page.locator('#vbPresetOverlay').click({position:{x:5,y:5}});
  await page.locator('#btnRight').click();
  await page.waitForFunction(()=>MaoBubbleStyle.entry('global','')?.extras?.myBubbleContourSheen===65);
  await page.goto(server.origin+'/chat/v21/r21.html?id='+role+'&type=role');
  await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.openChat==='function');
  await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'测试角色'});MaoV21Chat.refresh();window.openChat('测试角色','role',id)},role);
  await page.locator('#chatStream [data-ml-glass]').first().waitFor({state:'visible'});
  assert.equal(await page.locator('#chatStream [data-ml-glass]').count(),2);
  assert.equal(await page.evaluate(()=>MaoBubbleStyle.entry('global','').extras.myBubbleContourSheen),65);
  await openMarket();await card.locator('[data-action="bubble-apply"]').click();assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')!==null),true);
  await page.locator('[data-action="bubble-reset-initial"]').click();assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('beauty_visual_presets_v1')).some(p=>p.id==='my_saved')),true);
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close();}
});

for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('initial restore stops only the active marketplace artwork and preserves saved work: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const account='MAO-AAAAAAAAAAAA';
   const page=await ctx.newPage();page.setDefaultTimeout(25000);page.on('dialog',d=>d.accept());
   // Reuse the working pink-star marketplace browser fixture's account bootstrap:
   // one canonical scope script, a page-bound route and local synthetic seed.
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(['blob:','data:'].includes(u.protocol))return r.continue();
    if(u.origin!==server.origin)return r.abort();
    if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    if(!u.pathname.endsWith('.html'))return r.continue();
    const res=await r.fetch({maxRetries:2}),body=await res.text();
    const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){if(localStorage.getItem("contour-fixture-seeded"))return;localStorage.setItem("ai_custom_characters",JSON.stringify([{id:"contour_role",name:"合成角色"}]));localStorage.setItem("contour-fixture-seeded","1");})();</script>';
    const injected=body.replace(/<head\b[^>]*>/i,x=>x+tags);
    assert.ok(injected!==body&&injected.includes('name="mao-account-id"'),'fixture must actually inject the real scope before the page starts');
    return r.fulfill({response:res,body:injected});
   });

  await page.goto(server.origin+'/theme-store/theme-store.html',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.MAOMAOStorefront,undefined,{timeout:12000});
   await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,account);
  await page.locator('[data-category="categories"]').click();await page.locator('[data-sf="category"][data-id="bubbles"]').click();await page.locator('#bubbleScope').selectOption('global');
  await page.locator('[data-action="pink-star-apply"]').click();
  const markerKey='maomao_theme_market_builtin_v1';
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'null')?.entries?.some(e=>e.type==='global'&&e.mode==='pink'),markerKey);
  const previous=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).entries.find(e=>e.type==='global'),markerKey);
  assert.ok(previous.cards.length>0);assert.ok(previous.cards.every(c=>c.before===null));
  const saved=await page.evaluate(()=>MaoThemePackage.list().value.map(w=>w.id));assert.ok(saved.length>0);
  await page.goto(server.origin+'/beauty/beauty.html?workbench=1',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,account);
  await page.locator('#vbScope').selectOption('global');await page.locator('#btnLeft').click();
  await page.waitForFunction(k=>window.MaoThemePackage&&MaoBubbleStyle.selected('global','')===null&&!JSON.parse(localStorage.getItem(k)||'null')?.entries?.some(e=>e.type==='global'),markerKey);
  for(const c of previous.cards)assert.equal(await page.evaluate(k=>MaoMessageCardStyle.entry(k,'global',''),c.kind),null,'no old marketplace layer left in '+c.kind);
  assert.deepEqual(await page.evaluate(()=>MaoThemePackage.list().value.map(w=>w.id)),saved,'restoring initial appearance never deletes saved works');
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close();}
});
