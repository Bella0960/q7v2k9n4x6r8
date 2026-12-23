import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.BUILT_ROOT||'dist'});
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const role='date-format-fixture-role', account='MAO-FOUNDER000001', model='https://date-format.invalid/v1', name='长篇验收角色';
const rounds=[
  {narration:'他放下杯子。\n雨沿窗滑落，灯光穿过水痕。',dialogue:'“路上还好吗？”',narrationEn:'He set down the cup as rain slid down the window.'},
  {narration:'他看着写有「预留」两字的桌卡，没有催促。',dialogue:'看见那个“预留”牌子了吗？我们可以慢慢坐。',narrationEn:'He glanced at the reserved sign without hurrying her.'},
  {narration:'他把围巾搭在椅背上，松开手。',dialogue:'我刚才在门口等了一小会儿。',narrationEn:'He laid his scarf on the chair and unclenched his hand.'},
  {narration:'门外的风忽然小了些。',dialogue:'下回想坐哪边？',narrationEn:'The wind outside suddenly eased.'}
];
const noEnglish=rounds.map((r,i)=>({narration:'重写第'+(i+1)+'轮。'+r.narration,dialogue:r.dialogue}));
const oldPlain=['灯暗了一点。','他看着手表。','水面没有动。','他收起菜单。'].map((n,i)=>n+'\n\n'+'「旧格式第'+(i+1)+'轮。」').join('\n\n');
const calls=[], wires=[JSON.stringify({dateRounds:rounds}),JSON.stringify({dateRounds:rounds.slice(0,3)}),JSON.stringify({dateRounds:noEnglish}),oldPlain,JSON.stringify({dateRounds:rounds}),JSON.stringify({dateRounds:noEnglish})];
try{
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
  await ctx.route(model+'/chat/completions',async r=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    const wire=wires[calls.length]||'';
    calls.push(r.request().postDataJSON());
    const chunks=[wire.slice(0,1),wire.slice(1,99),wire.slice(99)];
    const sse=chunks.map(content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('')+'data: [DONE]\n\n';
    return r.fulfill({status:200,headers:{...headers,'content-type':'text/event-stream'},body:sse});
  });
  await ctx.addInitScript(({role,name,model})=>{
    if(localStorage.getItem('__date_format_seed'))return;
    localStorage.setItem('__date_format_seed','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name,persona:'长篇验收人设：始终只扮演当前人物。'}]));
    localStorage.setItem('myProfile',JSON.stringify({nickname:'验收用户'}));
    localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'fixture-only',name:'本地模拟',provider:'custom',baseUrl:model,apiKey:'synthetic-fixture-key',model:'synthetic-model',maxTokens:2600}]));
    localStorage.setItem('api_active_profile','fixture-only');
    localStorage.setItem('date_writing_opts',JSON.stringify({wordBase:1200}));
    const kept=[{mid:'legacy-date',role:'assistant',mode:'date',text:'此前的事。 “旧记录保留。”',time:1700000000000}];
    localStorage.setItem('chat_history_'+role,JSON.stringify(kept));
  },{role,name,model});
  const page=await ctx.newPage();
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.origin+'/chat/v21/r21.html?type=role&chat='+role+'&name='+encodeURIComponent(name));
  await page.waitForFunction(()=>typeof window.openRoleDate==='function');
  await page.locator('#p-chat .chat-head').getByText(name,{exact:true}).first().tap();
  await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
  await page.waitForURL('**/chat/date/date.html?id='+role+'&from=chat');
  await page.getByText('“旧记录保留。”',{exact:true}).waitFor();
  await page.waitForFunction(()=>window.PhoneStream?.chat&&document.querySelector('#dateSend')&&!document.querySelector('#dateSend').disabled);
  const read=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),role);
  const before=await read();
  const row=()=>page.locator('#story .p-ai[data-idx]').last();
  const expectBlocks=async()=>assert.deepEqual(await row().locator(':scope > .text-block').evaluateAll(nodes=>nodes.map(n=>n.classList.contains('v10-narration')?'narration':n.querySelector('.dialogue .text,.text')?'dialogue':'?')),Array.from({length:4},()=>['narration','dialogue']).flat());
  await page.evaluate(()=>{
    const modelChat=PhoneStream.chat;
    window.__scenePaint=[];
    PhoneStream.chat=function(opts){
      const prefix=['{','{"dateRounds":[{"narration":"一段真实中文','{"dateRounds":[{"narration":"一段真实中文","narrationEn":"Do not flash this text"}'];
      if(typeof opts.onPaint==='function'){
        for(const fragment of prefix){
          opts.onPaint(fragment);
          window.__scenePaint.push(document.querySelector('#story .p-streaming')?.textContent||'');
        }
      }
      return modelChat.call(this,opts);
    };
  });
  const act=async(id,index)=>{
    await page.locator('#sceneMeta').evaluate(target=>{
      const b=target.getBoundingClientRect(),x=b.x+5,y=b.y+10;
      for(const [type,dx] of [['touchstart',0],['touchmove',76],['touchend',103]]){
        const contact={identifier:1,clientX:x+dx,clientY:y};const event=new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperties(event,{touches:{value:type==='touchend'?[]:[contact]},changedTouches:{value:[contact]}});
        target.dispatchEvent(event);
      }
    });
    await page.locator('#drawer[aria-hidden=false]').waitFor();
    const section=page.locator('#drawer .major').first();
    if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').tap();
    await page.locator(id).tap();
    await page.locator('#closeDrawer').tap();
    await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
    assert.equal(calls.length,index,'one synthetic model request per explicit action');
  };
  assert.equal(calls.length,0,"loading existing narration makes no generation request");
  await act('#continueBtn',1);
  await page.getByText('“下回想坐哪边？”',{exact:true}).last().waitFor();
  await expectBlocks();
  assert.match(calls[0].messages[0].content,/dateRounds 恰好 4 轮/);
  assert.match(calls[0].messages[0].content,/长篇验收人设/);
  assert.match(calls[0].messages[0].content,/绝不为译文缩短中文剧情/);
  assert.equal(calls[0].max_tokens,2600);
  assert.deepEqual(await page.evaluate(()=>window.__scenePaint),['','','']);
  const generated=await read(), last=generated.at(-1);
  assert.deepEqual(generated.slice(0,-1),before);
  assert.equal(last.dateNarrationPairs.length,4);
  assert.equal(last.dateNarrationPairs[0].zh, '他放下杯子。 雨沿窗滑落，灯光穿过水痕。');
  assert.equal(last.dateNarrationPairs[1].zh, '他看着写有‘预留’两字的桌卡，没有催促。');
  assert.equal(last.dateNarrationPairs[1].en,rounds[1].narrationEn);
  assert.doesNotMatch(last.text,/dateRounds|He set down|The wind outside/);
  assert.match(last.text,/“看见那个‘预留’牌子了吗？我们可以慢慢坐。”/);
  assert.match(calls[0].messages[0].content,/每一个 dateRounds 条目默认都要提供同一段旁白的英文译文/);
  const narration=row().locator('.v10-narration > .narration');
  const toggle=async i=>{
    const target=narration.nth(i);
    await target.evaluate(el=>el.scrollIntoView({block:'center'}));
    await target.tap();
  };
  assert.equal(await narration.nth(0).textContent(),last.dateNarrationPairs[0].zh);
  await toggle(0);
  assert.equal(await narration.nth(0).textContent(),rounds[0].narrationEn);
  assert.equal(await narration.nth(1).textContent(),last.dateNarrationPairs[1].zh);
  await toggle(1);
  assert.equal(await narration.nth(1).textContent(),rounds[1].narrationEn);
  await toggle(0);
  assert.equal(await narration.nth(0).textContent(),last.dateNarrationPairs[0].zh);
  assert.equal(await narration.nth(1).textContent(),rounds[1].narrationEn);
  assert.deepEqual(await read(),generated);
  assert.equal(calls.length,1,"narration taps and scrolling never request translation");
  const styles=await row().evaluate(el=>({narr:getComputedStyle(el.querySelector('.narration')).fontStyle,dialogue:getComputedStyle(el.querySelector('.dialogue .text')).fontFamily}));
  assert.equal(styles.narr,'italic');
  assert.match(styles.dialogue,/Songti SC|SimSun/);

  await act('#continueBtn',2);
  await page.getByText(/本轮没写成四段旁白与对白/).last().waitFor();
  assert.deepEqual(await read(),generated,'malformed long response cannot change existing history or replace the role');
  const secondRequest=JSON.stringify(calls[1].messages);
  assert.match(secondRequest,/下回想坐哪边/);
  assert.doesNotMatch(secondRequest,/He set down|The wind outside|dateNarrationPairs/);

  await act('#rerollBtn',3);
  await page.getByText(/重写第4轮。/).last().waitFor();
  await expectBlocks();
  const rewritten=await read();
  assert.equal(rewritten.length,generated.length);
  assert.equal(rewritten.at(-1).mid,last.mid);
  assert.ok(!Object.hasOwn(rewritten.at(-1),'dateNarrationPairs'));
  await act('#continueBtn',4);
  await page.getByText('“旧格式第4轮。”',{exact:true}).last().waitFor();
  await expectBlocks();
  assert.equal((await read()).length,rewritten.length+1);

  await page.evaluate(()=>{
    const profiles=JSON.parse(localStorage.getItem('api_profiles_v1'));
    profiles[0].maxTokens=1200;
    localStorage.setItem('api_profiles_v1',JSON.stringify(profiles));
  });
  await act('#continueBtn',5);
  await page.getByText('“下回想坐哪边？”',{exact:true}).last().waitFor();
  await expectBlocks();
  assert.equal(calls[4].max_tokens,1200);
  assert.doesNotMatch(calls[4].messages[0].content,/narrationEn/);
  assert.equal((await read()).at(-1).dateNarrationPairs.length,4);assert.ok((await read()).at(-1).dateNarrationPairs.every(p=>p.en));
  await act('#continueBtn',6); await expectBlocks();assert.equal(calls.length,6);assert.ok(!Object.hasOwn((await read()).at(-1),'dateNarrationPairs'));assert.match(await page.locator('#dateToast').textContent(),/生成上限较低|未返回英文/);
  assert.deepEqual(errors,[]);
  console.log('PASS',process.env.ENGINE||'chromium','long V10 four scene pairs, established role, constrained budget, no raw wire/extra call, legacy validation and rewrite');
} finally { await browser.close();await server.close(); }
