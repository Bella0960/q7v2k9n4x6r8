// Run against an already-built app: MAOMAO_TEST_ROOT=dist CHROMIUM_PATH=... node tests/minimax-tts-settings.browser.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

// A non-silent native decoder fixture; no provider is contacted.
const hex = execFileSync('ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i',
  'sine=frequency=440:sample_rate=32000:duration=1.4','-ac','1','-b:a','128k','-f','mp3','pipe:1']).toString('hex');
const server = await startPwaBuiltServer({root:process.env.MAOMAO_TEST_ROOT || 'dist'});
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  const requests = [];
  let mode = 'ok', replies = 0;
  const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type',
    'access-control-allow-methods':'POST,OPTIONS'};
  await page.route('**/*', route => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin === server.origin) return route.continue();
    const model = u.hostname === 'tts-chat-fixture.invalid' && u.pathname === '/v1/chat/completions';
    const voice = ['api.minimax.io','api.minimax.cn','api.minimaxi.com'].includes(u.hostname) && u.pathname === '/v1/t2a_v2';
    if (!model && !voice) return route.abort();
    if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers});
    const body = req.postDataJSON();
    if (model) {
      const text = '仅模拟通话回复' + ++replies;
      return body.stream ? route.fulfill({headers,contentType:'text/event-stream',
        body:`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`}) :
        route.fulfill({headers,json:{choices:[{message:{content:text}}]}});
    }
    requests.push({url:u.href,body});
    if (mode === 'quota') return route.fulfill({headers,json:{base_resp:{status_code:1008,status_msg:'fake-private-detail'}}});
    return route.fulfill({headers,json:{base_resp:{status_code:0},data:{audio:mode === 'ok' ? hex : '00010203040506070809'}}});
  });
  await page.addInitScript(() => {
    if (!localStorage.ai_custom_characters) {
      localStorage.ai_custom_characters = JSON.stringify([{id:'role-a',name:'甲音色',persona:'语音浏览器夹具'}]);
      localStorage.api_settings = JSON.stringify({apiKey:'only-fixture',baseUrl:'https://tts-chat-fixture.invalid/v1',model:'fixture'});
    }
    window.mediaProbe = [];
    const native = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      const el = this, attempt = {blob:el.src.startsWith('blob:')};
      window.mediaProbe.push(attempt);
      el.addEventListener('loadedmetadata',()=>{attempt.duration=el.duration;});
      el.addEventListener('playing',()=>{attempt.playing=true;});
      el.addEventListener('timeupdate',()=>{if(el.currentTime>0.08)attempt.advanced=true;});
      const result = native.apply(el,args);
      result?.then(()=>{attempt.resolved=true;},e=>{attempt.rejected=e.name;});
      return result;
    };
  });
  await page.goto(server.origin+'/index.html');
  await page.locator('[data-drag="app_settings"]').tap();
  await page.waitForURL('**/settings/settings.html');
  await page.locator('.lp-item[data-idx="2"]').tap();
  const host = page.locator('[data-v9-page="03"]'), input = host.locator('#previewText');
  const button = host.locator('#previewButton'), toast = host.locator('#toast.show');
  await host.getByText('speech-01-turbo',{exact:true}).waitFor();
  await page.waitForTimeout(1200); // allow the signed deck transition and field restoration to finish
  const preview = async text => { await input.fill(text); await button.tap(); };
  await preview('尚未配置语音');
  assert.match(await toast.textContent(),/API Key/);
  assert.equal(requests.length,0);

  await host.locator('#openService').tap();
  await host.locator('.region[data-region="global"]').tap();
  await host.locator('#apiKey').fill('tts-key-fixture');
  await host.locator('#saveService').tap(); // modern Key-only account
  await host.locator('#powerToggle').tap();
  await host.locator('.model-pick[data-model="speech-02"]').tap();
  await host.locator('#saveAll').tap();
  await host.locator('#openBindings').tap();
  await host.locator('#bindingsList input[data-role="role-a"]').fill('role-voice-fixture');
  await host.locator('#saveBindings').tap();
  await preview('本地真实 MP3 试听');
  await page.waitForFunction(()=>mediaProbe[0]?.playing&&mediaProbe[0].advanced&&mediaProbe[0].resolved);
  assert.ok((await page.evaluate(()=>mediaProbe[0])).duration>1);
  assert.equal(requests[0].url,'https://api.minimax.io/v1/t2a_v2');
  assert.equal(requests[0].body.model,'speech-02-turbo');
  assert.equal(requests[0].body.voice_setting.voice_id,'role-voice-fixture');
  assert.equal(requests[0].body.output_format,'hex');
  await preview('本地真实 MP3 试听');
  await page.waitForFunction(()=>mediaProbe[1]?.playing&&mediaProbe[1].resolved);
  assert.equal(requests.length,1,'valid repeat uses warm cache');

  mode = 'bad';
  await preview('损坏响应再试');
  await host.getByText(/无法解码或播放/).waitFor();
  assert.equal(await page.evaluate(()=>mediaProbe[2].rejected),'NotSupportedError');
  mode = 'ok';
  await preview('损坏响应再试');
  await page.waitForFunction(()=>mediaProbe[3]?.playing&&mediaProbe[3].resolved);
  assert.equal(requests.length,3,'bad response was not cached');
  mode = 'quota';
  await preview('测试账户额度提示');
  await host.getByText(/余额或语音额度不足/).waitFor();
  assert.ok(!(await toast.textContent()).includes('fake-private-detail'));
  console.log('PASS Settings 03 key-only, role voice, actual native playback, warm reuse, corrupt recovery, quota hint');

  // These are in-app simulated calls; no microphone/camera use or real service.
  for (const kind of ['voice','video']) {
    mode = 'bad';
    await page.goto(server.origin+'/chat/call/'+kind+'-call.html?id=role-a');
    await page.waitForFunction(()=>window.__MAO_CALL_STATE__?.().state==='ONGOING');
    await page.locator('#callInput').fill('测试合成不可播放时保留通话文字');
    await page.locator('#callForm button[type="submit"]').tap();
    await page.locator('#callMsgs p.them').filter({hasText:'仅模拟通话回复'}).waitFor();
    await page.getByText('语音播放失败，已保留文字',{exact:true}).waitFor();
    assert.equal(requests.at(-1).body.model,'speech-02-turbo');
    assert.equal(requests.at(-1).body.voice_setting.voice_id,'role-voice-fixture');
    console.log('PASS '+kind+' call keeps text on native decoder rejection');
  }
} finally {
  if (browser) await browser.close();
  await server.close();
}
