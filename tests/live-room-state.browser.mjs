// 直播间关注/点赞状态按角色恢复的真实浏览器验收。
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.LIVE_STATE_QA_PORT || 34934);
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const origin = new URL(base).origin;
let server = null;
let browser = null;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
};

try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [
      new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'
    ], { stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 90; i += 1) {
      if (server.exitCode !== null) throw new Error('vite exited');
      try {
        const response = await fetch(new URL('companion/live.html', base), { signal: AbortSignal.timeout(600) });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(ready, 'local vite not ready');
  }

  browser = process.env.ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname !== '/companion/live.html') return route.continue();
    const upstream = await route.fetch();
    const html = await upstream.text();
    return route.fulfill({response:upstream,body:html.replace('<head>', '<head><meta name="mao-account-id" content="MAO-LIVEHOSTTEST01"><script>window.__MAO_ACCOUNT_SCOPE__={accountId:"MAO-LIVEHOSTTEST01",ready:true}</script>')});
  });
  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'live-role-a', name: '主播A', persona: 'ROLE_A_SIGNAL：讲话沉稳，称呼观众为读者。', avatar: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="240"><rect width="120" height="240" fill="pink"/></svg>') },
      { id: 'live-role-b', name: '主播B', persona: 'ROLE_B_SIGNAL：讲话俏皮。' }
    ]));
    if (!localStorage.getItem('qa-live-state-seeded')) {
      localStorage.setItem('phone_current_contact', 'live-role-a');
      localStorage.removeItem('maomao_live_room_state_v1');
      localStorage.setItem('maomao_live_bg_v1', JSON.stringify({ type: 'preset', key: 'midnight' }));
      localStorage.setItem('qa-live-state-seeded', '1');
    }
  });

  const page = await context.newPage();
  const tapLive = async selector => {
    const handle=await page.waitForFunction(selector=>{
      const e=document.querySelector(selector);
      if(!e || e.disabled)return null;
      const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return r.width>0 && r.height>0 && (hit===e || e.contains(hit)) ? {x,y}:null;
    },selector);
    const {x,y}=await handle.jsonValue();
    await page.touchscreen.tap(x,y);
  };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('companion/live.html', base).href, { waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();

  const avatar = await page.evaluate(() => {
    const top=getComputedStyle(document.querySelector('#hostAvatarTop'));
    const hero=getComputedStyle(document.querySelector('#hostPortrait'));
    return {size:top.backgroundSize, position:top.backgroundPosition, repeat:top.backgroundRepeat, top:top.backgroundImage, hero:hero.backgroundImage, heroSize:hero.backgroundSize, heroPosition:hero.backgroundPosition, heroRepeat:hero.backgroundRepeat};
  });
  check('顶部与中央头像均使用原图完整居中显示', avatar.size==='contain' && avatar.position==='50% 50%' && avatar.repeat==='no-repeat' && avatar.top===avatar.hero && avatar.top!=='none' && avatar.heroSize==='contain' && avatar.heroPosition==='50% 50%' && avatar.heroRepeat==='no-repeat', JSON.stringify(avatar));
  await page.evaluate(() => { localStorage.removeItem('api_settings');localStorage.removeItem('api_active_profile'); });
  await page.locator('#messageInput').fill('没有配置时的测试');
  await page.locator('#messageInput').press('Enter');
  await page.getByText('主播暂未连接回复服务').waitFor();
  check('未连服务不会以主播身份显示套话', await page.locator('#chatStream .bubble.host').count()===0);
  await page.evaluate(() => {
    localStorage.setItem('api_profiles_v1', JSON.stringify([{id:'live-test',apiKey:'synthetic-not-real',baseUrl:'https://fixture.invalid/v1',model:'live-active-test'}]));
    localStorage.setItem('api_active_profile','live-test');
    window.PhoneAPI.complete = async opts => {
      opts.verifyDispatch();
      window.__liveProbe={model:opts.apiConfig.model, system:opts.messages[0].content};
      return '读者，晚上好。';
    };
  });
  await page.locator('#messageInput').fill('晚上好');
  await page.locator('#messageInput').press('Enter');
  await page.locator('#chatStream .bubble.host').filter({hasText:'读者，晚上好。'}).waitFor();
  const probe=await page.evaluate(()=>window.__liveProbe);
  check('用当前方案和当前主播人设接话', probe?.model==='live-active-test' && /ROLE_A_SIGNAL/.test(probe.system) && !/ROLE_B_SIGNAL/.test(probe.system));
  assert.equal(await page.locator('#followBtn').textContent(), '+ 关注');
  assert.equal(await page.locator('#likeCount').textContent(), '0');
  await tapLive('#followBtn');
  await tapLive('#likeBtn');
  await tapLive('#likeBtn');
  await page.waitForFunction(() => document.getElementById('followBtn').textContent === '已关注');
  await page.waitForFunction(() => document.getElementById('likeCount').textContent === '2');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();
  await page.waitForFunction(() => document.getElementById('followBtn').textContent === '已关注');
  await page.waitForFunction(() => document.getElementById('likeCount').textContent === '2');
  const persisted = await page.evaluate(() => localStorage.getItem('maomao_live_room_state_v1'));
  check('刷新后关注和点赞恢复', /live-role-a/.test(persisted) && /"followed":true/.test(persisted), persisted);

  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.live-room')).getPropertyValue('--stage-bg'));
  check('直播间背景继续恢复', /linear-gradient|radial-gradient/.test(bg), bg.slice(0, 80));

  await page.evaluate(() => {
    window.PhoneAPI.complete=async options=>{
      options.verifyDispatch();
      window.__liveLateStarted=true;
      return await new Promise(resolve=>{window.__releaseLiveTestReply=resolve;});
    };
  });
  await page.locator('#messageInput').fill('切角色前的弹幕');
  await page.locator('#messageInput').press('Enter');
  await page.waitForFunction(()=>window.__liveLateStarted===true);
  await page.evaluate(() => {
    localStorage.setItem('phone_current_contact','live-role-b');
    window.__releaseLiveTestReply('这句过时的回复不可出现');
  });
  await page.waitForTimeout(150);
  check('切换角色后旧在途回复丢弃',await page.getByText('这句过时的回复不可出现').count()===0);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#followBtn').waitFor();
  const isolated = await page.evaluate(() => ({
    follow: document.getElementById('followBtn').textContent,
    likes: document.getElementById('likeCount').textContent
  }));
  check('切换主播后状态隔离', isolated.follow === '+ 关注' && isolated.likes === '0', JSON.stringify(isolated));

  const overflow = [];
  for (const width of [360, 375, 390, 393, 412, 430, 600, 768]) {
    await page.setViewportSize({ width, height: width >= 600 ? 1024 : 844 });
    await page.waitForTimeout(80);
    const fit = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (fit[0] > fit[1] + 1) overflow.push([width, ...fit]);
  }
  check('八档宽度无横向溢出', overflow.length === 0, JSON.stringify(overflow));
  check('无未捕获 JS 错误', errors.length === 0, JSON.stringify(errors));

  await context.close();
} catch (error) {
  console.error('HARNESS ERROR', error);
  results.push(false);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} live state checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
