import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const engine=process.env.ENGINE||'chromium', apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer();
const account='MAO-PROBEACCOUNT01', role='type-role-a', other='type-role-b';
const prompts=[];
try{
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
  await ctx.route('https://date-typography.invalid/v1/chat/completions',r=>{
    const req=r.request();
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
    const body=req.postDataJSON(); prompts.push(body.messages.find(m=>m.role==='system')?.content||'');
    const text='他抬眼看了看窗外。\n\n“这是角色回复'+prompts.length+'。”';
    return body.stream?r.fulfill({headers:{...headers,'Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:text}}]})+'\n\ndata: [DONE]\n\n'}):
      r.fulfill({headers,json:{choices:[{message:{content:text}}]}});
  });
  await ctx.addInitScript(({account,role,other})=>{
    window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account,role:'super_admin'};
    if(localStorage.getItem('__date_type_seed'))return;
    localStorage.setItem('__date_type_seed','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'字体测试甲',persona:'仅属于角色甲的人设。'},{id:other,name:'字体测试乙',persona:'不得用于角色甲。'}]));
    localStorage.setItem('api_settings',JSON.stringify({apiKey:'test-fixture-only',baseUrl:'https://date-typography.invalid/v1',model:'date-settings-test'}));
    localStorage.setItem('chat_history_'+role,JSON.stringify([{mid:'a',role:'assistant',mode:'date',text:'他把书轻轻合上。\n\n“我们去散步吧。”',time:1700000000000},{mid:'u',role:'user',mode:'date',text:'“我同意。”',time:1700000000001}]));
    localStorage.setItem('chat_history_'+other,JSON.stringify([{mid:'b',role:'assistant',mode:'date',text:'“乙的记录不要串进来。”',time:1700000000000}]));
  },{account,role,other});
  const page=await ctx.newPage();
  page.setDefaultTimeout(16000);
  await page.goto(server.origin+'/chat/date/date.html?id='+role+'&from=chat');
  const drawer=page.locator('#drawer'), input=page.locator('#dateInput');
  const story=page.locator('#story');
  await story.getByText('“我同意。”',{exact:true}).waitFor();
  const colorOrStyle=()=>page.evaluate(()=>{
    const style=s=>getComputedStyle(document.querySelector(s));
    const char=style('#story .v10-dialogue:not(.me)>.text'),me=style('#story .v10-dialogue.me>.text'),n=style('#story .v10-narration>.narration');
    return {family:char.fontFamily,weight:char.fontWeight,align:char.textAlign,meAlign:me.textAlign,fg:char.color,user:me.color,narration:n.color,narrationStyle:n.fontStyle,letter:char.letterSpacing,lh:char.lineHeight,size:char.fontSize};
  });
  const storyText=await story.innerText();
  let v=await colorOrStyle();
  assert.match(v.family,/Songti SC/);
  assert.deepEqual([v.weight,v.align,v.meAlign,v.fg,v.user,v.narration,v.narrationStyle,v.letter,v.size],['400','justify','right','rgb(17, 17, 17)','rgb(51, 51, 51)','rgb(153, 153, 153)','italic','1.5px','14px']);
  const expand=async name=>{
    const summary=drawer.locator('summary').filter({hasText:name}).first();
    if(!await summary.evaluate(el=>el.parentElement.open))await summary.tap();
  };
  const open=async()=>{await page.keyboard.press('Alt+ArrowRight');await page.waitForFunction(()=>document.getElementById('drawer').getAttribute('aria-hidden')==='false')};
  const close=async()=>{await page.keyboard.press('Escape');await page.waitForFunction(()=>document.getElementById('drawer').getAttribute('aria-hidden')==='true')};
  const tap=(key,val)=>drawer.locator(`[data-setting="${key}"][data-option="${val}"]`).tap();
  const selected=(key,val)=>drawer.locator(`[data-setting="${key}"][data-option="${val}"]`).getAttribute('aria-pressed');
  const field=(key,v)=>drawer.locator(`[data-field="${key}"]`).evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))},v);
  await open();
  await expand('文字与排版');await expand('字体与字号');
  for(const [name,match] of [['sans',/sans-serif/i],['kai',/KaiTi/i],['book',/Georgia/],['mono',/Courier New/]]){
    await tap('family',name);assert.match((await colorOrStyle()).family,match);
  }
  await tap('weight','600');
  await drawer.locator('#fontSize').evaluate(el=>{el.value='16';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#story .v10-dialogue .text')).fontSize==='16px');
  await expand('文字颜色');
  await field('charColor','#234567');await field('userColor','#345678');await field('narrationColor','#654321');
  await expand('行距与留白');
  await field('letterSpacing','2.4');await field('lineHeight','2.25');
  await expand('正文对齐与分隔');await tap('align','center');await tap('breakMode','line');
  await tap('density','compact');
  v=await colorOrStyle();
  assert.deepEqual([v.weight,v.align,v.meAlign,v.fg,v.user,v.narration,v.letter,v.lh],['600','center','right','rgb(35, 69, 103)','rgb(52, 86, 120)','rgb(101, 67, 33)','2.4px','36px']);
  assert.equal(await story.getAttribute('data-break'),'line');
  assert.equal(await story.getAttribute('data-date-density'),'compact');
  assert.ok(parseFloat(await story.locator('.msg-block .text-block + .text-block').first().evaluate(e=>getComputedStyle(e).borderTopWidth))>=1);
  assert.equal(await story.innerText(),storyText);
  await close();
  await page.reload();
  await story.getByText('“我同意。”',{exact:true}).waitFor();
  assert.deepEqual(await colorOrStyle(),v);
  assert.equal(await story.getAttribute('data-date-density'),'compact');
  await open();await expand('文字与排版');await expand('正文对齐与分隔');
  assert.equal(await selected('align','center'),'true');
  assert.equal(await selected('density','compact'),'true');
  await close();
  for(const [label,marker] of [['我方','本轮由用户主动推进'],['双方','双方都可以主动推动剧情'],['角色','本轮由角色主动推进']]){
    const beforeSend=prompts.length;
    await open();await expand('生成与叙事');await expand('叙述方式');
    await tap('initiator',label);await close();
    await page.reload();
    await story.getByText('“我同意。”',{exact:true}).waitFor();
    await open();await expand('生成与叙事');await expand('叙述方式');
    assert.equal(await selected('initiator',label),'true');
    await close();
    assert.equal(prompts.length,beforeSend,'choosing/reopening an initiator must not send');
    await input.fill('本轮由'+label+'发起。');
    const index=beforeSend+1;
    await page.locator('#dateSend').tap();
    await story.getByText('“这是角色回复'+index+'。”',{exact:true}).waitFor();
    assert.equal(prompts.length,index);
    assert.ok(prompts[index-1].includes(marker)&&prompts[index-1].includes('仅属于角色甲的人设。')&&!prompts[index-1].includes('不得用于角色甲。'));
  }
  const history=await page.evaluate(({role,other})=>[JSON.parse(localStorage.getItem('chat_history_'+role)),JSON.parse(localStorage.getItem('chat_history_'+other))],{role,other});
  assert.equal(history[0].length,8);
  assert.equal(history[1].length,1);
  assert.ok(history[1][0].text.includes('乙的记录'));
  await page.evaluate(()=>{const opts=JSON.parse(localStorage.getItem('date_writing_opts'));opts.initiator='self';localStorage.setItem('date_writing_opts',JSON.stringify(opts));});
  await page.reload();await open();await expand('生成与叙事');await expand('叙述方式');
  assert.equal(await selected('initiator','我方'),'true');
  console.log('PASS',engine,'signed fonts, colors, alignment/density/separation and actual SEND prompt for all initiators, after reload, with unchanged other-role history');
}finally{await browser.close();await server.close();}
