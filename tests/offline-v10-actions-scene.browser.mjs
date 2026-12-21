// Exact story and scene controls through the real chat-to-offline route.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer({root:process.env.BUILT_ROOT || 'dist'});
const browser = await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const role = 'date-acceptance-main';
const name = '验收角色甲';
const modelURL = 'https://date-actions.example/v1/chat/completions';
const calls=[];
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],acceptDownloads:true,serviceWorkers:'block',reducedMotion:'no-preference'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  await ctx.route(modelURL,async r=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    calls.push(r.request().postDataJSON());
    const text=calls.length===1?'角色扶稳了杯子。\n“这是后来续写的。”':'窗外亮了一点。\n“这是重写后的话。”';
    return r.fulfill({status:200,headers:{...headers,'content-type':'text/event-stream'},
      body:'data: '+JSON.stringify({choices:[{delta:{content:text}}]})+'\n\ndata: [DONE]\n\n'});
  });
  await ctx.addInitScript(({role,name})=>{
    if(localStorage.getItem('__date_actions_seed'))return;
    localStorage.setItem('__date_actions_seed','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name,persona:'验收角色说话克制。'},{id:'date-acceptance-other',name:'验收角色乙',persona:'乙不应出现在甲的请求。'}]));
    localStorage.setItem('myProfile',JSON.stringify({nickname:'验收用户'}));
    localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'fixture-only',name:'本地模拟',provider:'custom',baseUrl:'https://date-actions.example/v1',apiKey:'synthetic-fixture-key',model:'synthetic-model'}]));
    localStorage.setItem('api_active_profile','fixture-only');
    localStorage.setItem('chat_history_'+role,JSON.stringify([
      {mid:'old-date',role:'assistant',mode:'date',text:'窗边有灯。\n“这句旧剧情要留住。”',time:1700000000000},
      {mid:'old-online',role:'assistant',text:'线上独立测试文本不应导出',time:1700000001000}
    ]));
    localStorage.setItem('chat_history_date-acceptance-other',JSON.stringify([{mid:'other',role:'assistant',mode:'date',text:'乙的独立剧情不应导出',time:1700000000000}]));
  },{role,name});
  const page=await ctx.newPage();
  page.setDefaultTimeout(13000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.origin+'/chat/v21/r21.html?type=role&chat='+role+'&name='+encodeURIComponent(name));
  await page.waitForFunction(()=>typeof window.openRoleDate==='function');
  await page.locator('#p-chat .chat-head').getByText(name,{exact:true}).first().tap();
  await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
  await page.waitForURL('**/chat/date/date.html?id='+role+'&from=chat');
  await page.getByText('“这句旧剧情要留住。”',{exact:true}).waitFor();
  assert.equal(await page.locator('#byName').textContent(),name);
  const open=async()=>{
    await page.locator('#sceneMeta').evaluate(target=>{
      const box=target.getBoundingClientRect(),x=box.x+5,y=box.y+10;
      for(const [type,dx] of [['touchstart',0],['touchmove',76],['touchend',105]]){
        const ev=new Event(type,{bubbles:true,cancelable:true});
        const contact={identifier:1,clientX:x+dx,clientY:y};
        Object.defineProperties(ev,{touches:{value:type==='touchend'?[]:[contact]},changedTouches:{value:[contact]}});
        target.dispatchEvent(ev);
      }
    });
    await page.locator('#drawer[aria-hidden=false]').waitFor();
  };
  const section=(i)=>page.locator('#drawer .major').nth(i);
  const expansion=async(loc)=>{if(!await loc.evaluate(e=>e.open))await loc.locator(':scope > summary').tap();};
  const close=()=>page.locator('#closeDrawer').tap();
  const history=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),role);
  await open();await expansion(section(0));await page.locator('#continueBtn').tap();
  await close();
  await page.getByText('“这是后来续写的。”',{exact:true}).waitFor();
  assert.equal(calls.length,1);
  assert.match(JSON.stringify(calls[0]),/请继续当前剧情/);
  assert.doesNotMatch(JSON.stringify(calls[0]),/乙不应出现在甲|synthetic-fixture-key/);
  const continued=await history();
  assert.equal(continued.length,3,'Continue appends only the generated reply, not a fake user line');
  await open();await expansion(section(0));await page.locator('#rerollBtn').tap();await close();
  await page.getByText('“这是重写后的话。”',{exact:true}).waitFor();
  assert.equal(calls.length,2);
  const rerolled=await history();
  assert.equal(rerolled.length,3,'Rewrite replaces the visible reply, not older story or online history');
  assert.equal(rerolled[0].text,continued[0].text);
  assert.equal(rerolled[1].text,continued[1].text);
  assert.equal(await page.getByText('“这是后来续写的。”',{exact:true}).count(),0);

  await open();await expansion(section(0));
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#exportBtn').tap()]);
  assert.match(download.suggestedFilename(),/验收角色甲.*\.txt$/);
  const stream=await download.createReadStream();const chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  const exported=Buffer.concat(chunks).toString('utf8');
  assert.match(exported,/这句旧剧情要留住。/);
  assert.match(exported,/这是重写后的话。/);
  assert.doesNotMatch(exported,/线上独立测试文本|乙的独立剧情|这是后来续写的/);
  await expansion(section(4));
  await page.locator('#hapticToggle').tap();
  assert.equal(await page.locator('#hapticToggle').getAttribute('aria-pressed'),'false');
  await expansion(section(4).locator('.minor').first());
  await page.locator('#bgToggle').tap();
  assert.equal(await page.locator('#bgToggle').getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('#sceneBg').evaluate(e=>getComputedStyle(e).display),'none');
  await page.locator('#bgToggle').tap();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#sceneBg')).display!=='none');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=','base64');
  await page.locator('#bgImageFile').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>window.__dateWopts.get().bgImage.startsWith('data:image/'));
  const bgBefore=await page.evaluate(()=>window.__dateWopts.get().bgImage);
  assert.ok(bgBefore.length>32);
  await page.reload();
  await page.waitForFunction(()=>window.__dateWopts.get().bgImage.startsWith('data:image/'));
  await open();await expansion(section(4));
  assert.equal(await page.locator('#hapticToggle').getAttribute('aria-pressed'),'false');
  await expansion(section(4).locator('.minor').first());
  await page.locator('#clearBg').tap();
  await page.waitForFunction(()=>window.__dateWopts.get().bgImage==='');
  await close();
  await page.locator('#backLink').tap();
  await page.waitForURL(u=>u.pathname.endsWith('/chat/v21/r21.html')&&u.searchParams.get('chat')===role);
  assert.equal(calls.length,2,'Background, settings and export must not call model');
  await page.waitForFunction(()=>typeof window.openRoleDate==='function');
  await page.locator('#p-chat .chat-head').getByText(name,{exact:true}).first().tap();
  await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
  await page.waitForURL('**/chat/date/date.html?id='+role+'&from=chat');
  await page.locator('#dateInput').fill('* 把书签夹回书里。');
  await page.locator('#dateSend').tap();
  await page.locator('#story .p-you .v10-narration > .narration').getByText('把书签夹回书里。',{exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('#dateSend').disabled);
  assert.equal(calls.length,3,'only explicit SEND dispatches a third request');
  assert.ok((await history()).some(m=>m.role==='user'&&m.text==='* 把书签夹回书里。'),'the action marker is hidden only in presentation, not rewritten in history');
  assert.deepEqual(errors,[]);
  console.log('PASS',process.env.ENGINE||'chromium','true chat entry, continue/reroll/export, haptic preference, background upload/reload/clear, role return');
} finally {await browser.close();await server.close();}
