// Focused real-route acceptance for date and calls. Preserve the legacy deep link
// while exercising the current R21 UI. No real account, model or external network.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine = process.env.DETAIL_PROBE_ENGINE || 'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await ({chromium,webkit})[engine].launch();
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  await page.route('**/*', r => {
    const url=new URL(r.request().url());
    if(url.origin!==server.origin) return r.abort();
    if(url.pathname==='/api/accounts/me') return r.fulfill({json:{ok:true,account:{id:'MAO-TESTDETAIL0001',role:'user',status:'active'}}});
    if(url.pathname.startsWith('/api/')) return r.fulfill({status:404,json:{ok:false}});
    return r.continue();
  });
  await page.addInitScript(()=>{
    if(localStorage.getItem('__qa_detail_seed'))return;
    localStorage.setItem('__qa_detail_seed','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'probe',name:'测试',createdAt:1}]));
    localStorage.setItem('chat_history_probe',JSON.stringify(['a','b'].map((turnId,i)=>({mid:'mid'+i,from:'them',role:'assistant',type:'text',time:Date.now()+i,text:'消息'+i,turnId}))));
    localStorage.setItem('v21_chat_settings_probe',JSON.stringify({chatPortraits:{role:true,self:true},chatAvatar:true}));
  });
  await page.goto(server.origin+'/chat/chat/chat-detail.html?chat=probe&name='+encodeURIComponent('测试')+'&type=role');
  await page.waitForURL(u=>u.pathname==='/chat/v21/r21.html'&&u.searchParams.get('chat')==='probe');
  await page.locator('#p-chat.active').waitFor();
  const stream=page.locator('#chatStream'), face=stream.locator('.msg.them .chat-avatar-mini');
  await face.last().waitFor();assert.equal(await face.count(),2);
  assert.equal(await stream.locator('.chat-heart-entry,.inner-voice').count(),0);
  await page.evaluate(()=>{
    for(const [speakerId,turnId,text] of [['probe','a','匹配'],['other','b','不可见']])
      if(!ChatHeartPolicy.appendHearts(localStorage,{conversationId:'probe',speakerId,turnId},[text],Date.now()).ok)throw Error('seed');
  });
  const panel=page.locator('#overlay.active #overlayContent'), close=()=>panel.locator('.close').tap();
  await face.last().tap();await panel.getByText('暂无心声记录。',{exact:false}).waitFor();
  assert.ok(!(await panel.innerText()).includes('不可见'));await close();
  await face.first().tap();const voice=panel.locator('#specialVoice');
  await voice.waitFor();assert.equal(await voice.textContent(),'******');await voice.tap();
  await page.waitForFunction(()=>document.querySelector('#specialVoice')?.textContent==='匹配');await close();
  console.log('PASS turn and speaker isolation');
  const bubble=stream.locator('.msg.them .msg-body').first();await bubble.scrollIntoViewIfNeeded();
  const box=await bubble.boundingBox();assert.ok(box);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  const menu=panel.locator('#r12Menu');
  try {await menu.waitFor();} finally {await page.mouse.up();}
  assert.equal(Math.round((await panel.boundingBox()).width),240);
  await menu.getByRole('button',{name:/^心声/}).tap();await voice.waitFor();
  assert.equal(await voice.textContent(),'******');await close();console.log('PASS long press');
  await page.locator('#plusBtn').tap();await page.locator('#matrix.active [data-main="5"]').tap();
  const form=panel.locator('#r11VoiceForm'),send=form.locator('button').filter({hasText:'SEND'});
  await form.locator('#r11VoiceText').fill('语音文字测试');
  for(const value of ['0','1.5','61']){
    await form.locator('#r11VoiceSeconds').fill(value);await send.tap();
    assert.match(await form.locator('#r11VoiceError').innerText(),/整数/);
    assert.equal(await stream.locator('.voice-note').count(),0);
  }
  await form.locator('#r11VoiceSeconds').fill('37');await send.tap();
  const note=stream.locator('.voice-note'),transcript=stream.locator('.r11-voice-transcript');
  await note.waitFor();await page.reload();await note.waitFor();
  assert.equal(await note.count(),1);assert.match(await note.innerText(),/37"/);
  assert.equal(await transcript.isVisible(),false);await note.tap();await transcript.waitFor();
  assert.match(await transcript.innerText(),/语音文字测试/);await note.tap();
  await transcript.waitFor({state:'hidden'});
  console.log('PASS voice input, validation and reload');
} finally {await browser?.close();await server.close();}
