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
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('dialog',d=>d.accept());
  const market=server.origin+'/theme-store/theme-store.html';
  async function openMarket(){await page.goto(market);await page.locator('[data-category="categories"]').click();await page.locator('[data-sf="category"][data-id="bubbles"]').click();await page.locator('[data-contour-id="'+presetId+'"]').waitFor({state:'visible'});await page.locator('#bubbleScope').selectOption('global');}
  await openMarket();const card=page.locator('[data-contour-id="'+presetId+'"]');assert.match(await card.innerText(),/糖雾双线/);
  await card.locator('.ml-contour-svg').first().waitFor({state:'attached'});
  assert.equal(await card.locator('.ml-contour-svg').count(),2);
  await card.locator('[data-action="bubble-apply"]').click();
  assert.equal(await page.evaluate(()=>MaoBubbleStyle.entry('global','').extras.myBubbleContourMode),'double');
  await page.goto(server.origin+'/chat/v21/r21.html?id='+role+'&type=role');
  await page.waitForFunction(()=>window.MaoV21Chat&&window.go);
  await page.evaluate(id=>{MaoV21Chat.open({id,type:'role',name:'测试角色'});MaoV21Chat.refresh();if(!document.querySelector('#p-chat.active'))go('chat')},role);
  await page.locator('#chatStream [data-ml-contour]').first().waitFor({state:'visible'});
  assert.equal(await page.locator('#chatStream [data-ml-contour]').count(),2);
  const texts=await page.locator('#chatStream [data-ml-contour]').allTextContents();assert.ok(texts.some(t=>t.includes('你好呀'))&&texts.some(t=>t.includes('特别长')));
  for(const width of [360,375,390,393,412,430,600,768]){
   await page.setViewportSize({width,height:844});
   const layout=await page.locator('#chatStream [data-ml-contour]').evaluateAll(nodes=>nodes.map(b=>({body:b.getBoundingClientRect().width,svg:b.querySelector('svg').getBoundingClientRect().width,path:b.querySelector('path').getAttribute('d'),outer:b.querySelector('path').getAttribute('stroke'),inner:b.querySelectorAll('path')[1].getAttribute('stroke'),alpha:b.querySelector('path').getAttribute('fill-opacity'),glass:b.hasAttribute('data-ml-glass'),stops:Array.from(b.querySelectorAll('linearGradient stop')).map(s=>Number(s.getAttribute('stop-opacity')))})));
   assert.equal(layout.length,2);for(const x of layout){assert.ok(x.svg>x.body&&x.path.includes(' C ')&&x.path.endsWith(' Z'));assert.notEqual(x.outer,x.inner);assert.equal(x.glass,true);assert.equal(Number(x.alpha),1);assert.equal(x.stops.length,6);assert.ok(x.stops.every(n=>n>0&&n<1));assert.ok(x.stops[0]>x.stops[3],'subtle glass reflection, transparent center');}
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
  assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('beauty_visual_presets_v1')).some(p=>p.id==='my_saved')),true);
  await openMarket();await card.locator('[data-action="bubble-apply"]').click();assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')!==null),true);
  await page.locator('[data-action="bubble-reset-initial"]').click();assert.equal(await page.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('beauty_visual_presets_v1')).some(p=>p.id==='my_saved')),true);
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close();}
});
