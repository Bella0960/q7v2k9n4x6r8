import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer({root:process.env.BUILT_ROOT || 'dist'});
const browser = await (apple?webkit:chromium).launch(apple ? {} : {executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
async function run() {
try {
  const ctx = await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
  const modelCalls=[];
  await ctx.route('https://date-voice.example/v1/chat/completions',async route=>{
    const req=route.request();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'*'};
    if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers});return;}
    modelCalls.push(req.postData());
    const content=req.postData().includes('平静地说简短句子。') ?
      JSON.stringify([{style:'我的改名文风',text:'我摆好杯子。\n“我们继续说吧。”'}]) :
      '乙端无关。甲抬起头。\n“我听着。”';
    const body='data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n';
    await route.fulfill({status:200,headers:{...headers,'content-type':'text/event-stream'},body});
  });
  await ctx.addInitScript(()=>{
    window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:"MAO-FOUNDER000001",role:"super_admin"};
    if(localStorage.getItem('date-avatar-voice-fixture')) return;
    localStorage.setItem('date-avatar-voice-fixture','1');
    localStorage.setItem('api_profiles_v1',JSON.stringify([{id:'synthetic-only',name:'Fixture',provider:'custom',baseUrl:'https://date-voice.example/v1',apiKey:'fake-qa-voice-never-dispatch',model:'fixture-model'}]));
    localStorage.setItem('api_active_profile','synthetic-only'); localStorage.setItem('myProfile',JSON.stringify({nickname:'测试用户'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-voice-a',name:'甲角色',persona:'甲自己的角色设定'},{id:'role-voice-b',name:'乙角色',persona:'乙自己的角色设定'}]));
    localStorage.setItem('chat_history_role-voice-a',JSON.stringify([{mid:'a-m',role:'assistant',mode:'date',text:'甲说过的话。',time:1700000000000}]));
    localStorage.setItem('chat_history_role-voice-b',JSON.stringify([{mid:'b-m',role:'assistant',mode:'date',text:'乙独立故事。',time:1700000000000}]));
  });
  const p=await ctx.newPage(); p.setDefaultTimeout(10000);
  const goto=async(id)=>p.goto(server.origin+'/chat/date/date.html?id='+id);
  await goto('role-voice-a');
  await p.getByRole('button',{name:'角色资料'}).waitFor();
  assert.equal(await p.locator('#byName').textContent(),'甲角色');
  const openDrawer=async()=>{
    await p.locator('#sceneMeta').evaluate(target=>{
      const box=target.getBoundingClientRect(), x=box.x, y=box.y+10;
      for (const [type,offset] of [['touchstart',0],['touchmove',76],['touchend',105]]) {
        const evt=new Event(type,{bubbles:true,cancelable:true});
        const pt={identifier:1,clientX:x+offset,clientY:y};
        Object.defineProperties(evt,{touches:{value:type==='touchend'?[]:[pt]},changedTouches:{value:[pt]}});
        target.dispatchEvent(evt);
      }
    });
    await p.locator('#drawer[aria-hidden=false]').waitFor();
  };
  const openDetails=async(s)=>p.locator(s).evaluate(e=>e.open=true);
  await openDrawer();
  await openDetails('#drawer .major:nth-child(6)');
  await openDetails('#drawer .major:nth-child(6) .minor');
  await p.locator('#x-nameSize').fill('19');
  await p.locator('[data-field=nameColor]').fill('#883344');
  await p.locator('#x-avatarSize').fill('52');
  await p.locator('[data-setting=avatarShape][data-option=round]').click();
  const inspect=()=>p.locator('#byName').evaluate(n=>{
    const a=document.querySelector('.header-b .avatar-frame'), ns=getComputedStyle(n), as=getComputedStyle(a);
    return {name:ns.fontSize,color:ns.color,w:as.width,r:as.borderRadius,anim:as.transitionProperty};
  });
  if(process.env.BASELINE) {
    await p.waitForTimeout(250);
    console.log('BASELINE',await inspect(),'edit controls',await p.locator('#myPresets .preset-name').count());
    return;
  }
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#byName')).fontSize==='19px' && getComputedStyle(document.querySelector('.header-b .avatar-frame')).borderRadius==='50%');
  assert.deepEqual(await inspect(),{name:'19px',color:'rgb(136, 51, 68)',w:'52px',r:'50%',anim:'width, height, border-radius'});
  await p.locator('#resetAvatar').click();
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#byName')).fontSize==='13px' && getComputedStyle(document.querySelector('.header-b .avatar-frame')).width==='36px');
  assert.equal((await inspect()).w,'36px');
  const openVoices=async(k)=>{
    await openDetails('#drawer .major:nth-child(3)');
    await openDetails('#drawer .major:nth-child(3) .minor:nth-child('+k+')');
  };
  const snapshot=()=>p.evaluate(()=>structuredClone(window.__dateWopts.get()));
  const before=await snapshot();
  async function write(name,prompt){
    await p.locator('#presetName').fill(name); await p.locator('#presetPrompt').fill(prompt);
  }
  await openVoices(1);
  await p.locator('#addMy').click();
  await p.locator('#presetEdit[open]').waitFor();
  await write('取消不写入','不应保存这条草稿');
  await p.locator('#cancelPreset').click();
  assert.deepEqual(await snapshot(),before);
  await p.locator('#addMy').click(); await write('我的新文风','短句，保留动作和台词。'); await p.locator('#savePreset').click();
  let now=await snapshot(); const newItem=now.replyStyles.at(-1);
  assert.equal(newItem.name,'我的新文风'); assert.equal(newItem.selected,true);
  assert.deepEqual(now.characterStyles,before.characterStyles);
  await p.getByRole('button',{name:'编辑文风预设 我的新文风'}).click();
  await write('我的改名文风','平静地说简短句子。'); await p.locator('#savePreset').click();
  now=await snapshot(); assert.equal(now.replyStyles.at(-1).id,newItem.id); assert.equal(now.replyStyles.at(-1).name,'我的改名文风');
  await openVoices(2);
  await p.locator('#addChar').click(); await write('角色的新文风','遵循角色的人设。'); await p.locator('#savePreset').click();
  now=await snapshot(); assert.equal(now.characterStyles.at(-1).name,'角色的新文风');
  await p.locator('#closeDrawer').click();
  await p.locator('#replyOptionsBtn').click();
  await p.waitForFunction(()=>!document.querySelector('#replyOptionsBtn').disabled);
  assert.match(modelCalls[0],/平静地说简短句子。/);
  assert.doesNotMatch(modelCalls[0],/乙自己的角色设定/);
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>document.querySelector('#replyOptionsBtn')?.getAttribute('aria-expanded')==='false');
  assert.equal(modelCalls.length,1,'close does not invoke another generation or send');
  await p.locator('#dateInput').fill('我坐回来。“你刚刚说什么？”');
  await p.locator('#dateSend').click();
  await p.getByText('“我听着。”',{exact:true}).waitFor();
  assert.equal(modelCalls.length,2);
  assert.match(modelCalls[1],/遵循角色的人设。/);
  assert.match(modelCalls[1],/甲自己的角色设定/);
  assert.doesNotMatch(modelCalls[1],/乙自己的角色设定/);
  await p.reload(); await p.locator('#byName').waitFor(); await openDrawer(); await openVoices(2);
  assert.deepEqual((await snapshot()).characterStyles,now.characterStyles);
  await p.getByRole('button',{name:'编辑文风预设 角色的新文风'}).click();
  p.once('dialog',d=>d.dismiss());
  await p.locator('#deletePreset').click(); assert.deepEqual((await snapshot()).characterStyles,now.characterStyles);
  p.once('dialog',d=>d.accept());
  await p.locator('#deletePreset').click(); assert.equal((await snapshot()).characterStyles.length,before.characterStyles.length);
  assert.deepEqual((await snapshot()).replyStyles,now.replyStyles);
  await goto('role-voice-b');
  await p.getByText('乙独立故事。').waitFor();
  assert.equal(await p.locator('#byName').textContent(),'乙角色');
  assert.equal(await p.getByText('甲说过的话。',{exact:true}).count(),0);
  console.log('PASS',process.env.ENGINE||'chromium','avatar/name appearance and real role, both voice rows/edit/rename/cancel/confirmed delete/reload; role story isolation');
} finally { await browser.close(); await server.close(); }
}
await run();
