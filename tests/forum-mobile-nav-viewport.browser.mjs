import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

// Test the built, real desktop entry. Browser chrome and a soft keyboard are
// modeled as visual-viewport resize events, since headless has neither UI.
const apple = process.env.FORUM_ENGINE === 'webkit';
const baseline = process.env.FORUM_BASELINE === '1';
const width = Number(process.env.FORUM_WIDTH) || (apple ? 390 : 412);
const browser = apple ? await webkit.launch() : await chromium.launch({
  headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']
});
const server = await startPwaBuiltServer({ root: process.env.FORUM_DIST || 'dist' });
const labels = ['讨论','发现','消息','我的'];
const account = { id:'MAO-FORUMQA0001', role:'user', status:'active' };

async function run(kind) {
  const height = kind === 'short' || kind === 'no-dvh' ? 560 : 844;
  const visual = kind === 'toolbar' ? 680 : height;
  const context = await browser.newContext({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'], viewport: {width,height}, serviceWorkers:'block'
  });
  const errors = [];
  await context.route(/^https?:\/\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({ json: {ok:true,account} });
    if (kind === 'no-dvh' && url.pathname === '/forum/forum.html' && request.isNavigationRequest()) {
      const response = await route.fetch();
      // Simulate an older layout engine rejecting declarations containing dvh.
      const body = (await response.text()).replace(/(?:max-|min-)?height\s*:[^;}]*dvh[^;}]*(?:;|(?=\}))/gi, '');
      return route.fulfill({response,body});
    }
    return route.continue();
  });
  await context.addInitScript(({kind,visual}) => {
    if (kind === 'no-dvh') {
      Object.defineProperty(window,'visualViewport',{configurable:true,value:undefined});
    } else if (kind === 'toolbar' && window.visualViewport) {
      const vv = window.visualViewport;
      let height = visual;
      Object.defineProperty(vv,'height',{ configurable:true, get:()=>height });
      window.__qaForumVisibleHeight = next => { height = next; vv.dispatchEvent(new Event('resize')); };
    }
  }, {kind,visual});
  const page = await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  const forum = '**/forum/forum.html';
  const desktop = '**/index.html';
  const nav = page.getByRole('navigation',{name:'论坛导航'});
  const tabs = nav.getByRole('button');
  const metrics = () => page.evaluate(() => {
    const nav = document.querySelector('.forum-app > .bottom-nav');
    const r = nav.getBoundingClientRect(), area = document.getElementById('scrollArea');
    const visible = Math.floor(window.visualViewport?.height || window.innerHeight);
    const hit = [...nav.querySelectorAll('.nav-item')].every(b=>{
      const q=b.getBoundingClientRect();
      return q.y+q.height/2 <= visible && b.contains(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2));
    });
    return { barBottom:r.bottom, barHeight:r.height, shellHeight:document.querySelector('.forum-app').getBoundingClientRect().height,
      visible,
      clientHeight: document.documentElement.clientHeight, display:getComputedStyle(nav).display,
      visibility:getComputedStyle(nav).visibility, hit, scroll:area.scrollHeight > area.clientHeight };
  });
  async function inViewport() {
    await page.waitForFunction(() => !document.documentElement.classList.contains('nf-enter'));
    // The initial layout viewport may settle after the head script executes.
    // Require real measured geometry to converge promptly, then retain every assertion.
    const layoutStart=Date.now();
    await page.waitForFunction(() => {const nav=document.querySelector('.forum-app > .bottom-nav');return Math.abs(nav.getBoundingClientRect().bottom-Math.floor(window.visualViewport?.height||window.innerHeight))<=1},null,{timeout:1000});
    console.log('visible geometry converged (ms)',Date.now()-layoutStart);
    const result = await metrics();
    assert.ok(Math.abs(result.barBottom-result.visible) <= 1, JSON.stringify(result));
    assert.equal(result.display,'grid');
    assert.equal(result.visibility,'visible');
    assert.equal(result.hit,true, 'all original tab hit targets are on-screen');
    assert.deepEqual(await tabs.allTextContents(),labels);
    return result;
  }
  async function openForum() {
    const app = page.locator('[data-drag="app_forum"]');
    assert.equal(await app.getAttribute('data-href'),'forum/forum.html');
    await app.tap();
    await page.waitForURL(forum);
    await page.locator('#viewRoot .masthead').waitFor();
    await page.waitForFunction(() => !document.documentElement.classList.contains('nf-enter'));
  }

  try {
    await page.goto(server.origin+'/index.html',{waitUntil:'domcontentloaded'});
    await openForum();
    const result = await metrics();
    console.log(apple ? 'WEBKIT' : 'CHROMIUM',width,kind,baseline?'BEFORE':'AFTER',JSON.stringify(result));
    if (baseline && kind !== 'normal') {
      assert.ok(result.barBottom-result.visible>20 && !result.hit, 'baseline should place its existing bar below the viewport');
      return;
    }
    assert.equal((await inViewport()).scroll,true);
    await page.locator('#scrollArea').evaluate(area=>{area.scrollTop=area.scrollHeight;});
    await page.waitForFunction(()=>document.getElementById('scrollArea').scrollTop>0);
    await inViewport();

    if (kind !== 'toolbar') return;
    // Opening and closing the existing inline search must not determine
    // whether the bar fits. Headless focusing an input alone has no keyboard.
    await page.locator('#searchToggle').tap();
    await page.locator('#searchInput').waitFor();
    await inViewport();
    await page.evaluate(() => window.__qaForumVisibleHeight(438));
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-forum-ime'));
    assert.equal((await metrics()).visibility,'hidden','existing keyboard behavior stays unobstructed');
    await page.evaluate(() => { window.__qaForumRestoreStart=performance.now(); window.__qaForumVisibleHeight(680); });
    // The viewport adapter coalesces the restore into one animation frame.
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-forum-ime'),null,{timeout:1000});
    const restoreMs=await page.evaluate(()=>performance.now()-window.__qaForumRestoreStart);
    assert.ok(restoreMs<1000,'the unobstructed tab bar must recover promptly');
    console.log('synthetic keyboard restore observed (ms)',Math.round(restoreMs));
    await inViewport();
    await page.locator('#searchToggle').tap();
    await page.locator('#searchInput').waitFor({state:'detached'});
    await inViewport();
    await page.locator('#composeTop').tap();
    await page.locator('#composeOverlay.show').waitFor();
    assert.equal((await metrics()).hit,false,'composer still covers the navigation while open');
    await page.locator('#closeCompose').tap();
    await page.locator('#composeOverlay.show').waitFor({state:'hidden'});
    await inViewport();

    await nav.getByRole('button',{name:'发现'}).tap();
    assert.equal(await nav.locator('.nav-item.active').textContent(),'发现');
    await nav.getByRole('button',{name:'讨论'}).tap();
    assert.equal(await nav.locator('.nav-item.active').textContent(),'讨论');
    for (const [label,destination] of [['消息','forum-notifications.html'],['我的','forum-profile.html']]) {
      await nav.getByRole('button',{name:label}).tap();
      await page.waitForURL('**/'+destination);
      await page.goBack();
      await page.waitForURL(forum);
      await inViewport();
    }
    await page.locator('#backButton').tap();
    await page.waitForURL(desktop);
    await openForum();
    await inViewport();
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
  }
}

try {
  for (const kind of (process.env.FORUM_CASE ? [process.env.FORUM_CASE] : ['short','normal','toolbar','no-dvh'])) await run(kind);
  console.log('PASS original forum navigation viewport and tab actions');
} finally {
  await browser.close();
  await server.close();
}
