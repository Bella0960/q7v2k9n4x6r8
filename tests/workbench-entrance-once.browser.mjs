// Workbench cover entrance (~1.2s, 15 finite animations) must play once per
// document: leaving stops it immediately instead of running until pagehide
// while the desktop loads, and returning (bfcache pageshow / foreground)
// shows the exact final frame instead of replaying it. Interaction
// transitions stay live after the entrance is settled.
// Run (source tree):  ENGINE=webkit|chromium node tests/workbench-entrance-once.browser.mjs
// Run (built dist):   DIST=dist ENGINE=chromium node tests/workbench-entrance-once.browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';

const engine = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
async function startServer() {
  if (process.env.DIST) {
    const { startPwaBuiltServer } = await import('./helpers/pwa-built-server.mjs');
    return startPwaBuiltServer({ root: process.env.DIST });
  }
  const root = path.resolve(path.join(import.meta.dirname, '..'));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, bytes) => {
      if (error) { res.writeHead(404, { 'Cache-Control': 'no-store' }).end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(bytes);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }) };
}

const server = await startServer();
const browser = await (engine === 'webkit' ? webkit : chromium).launch(
  engine === 'webkit' && process.env.WEBKIT_EXEC ? { executablePath: process.env.WEBKIT_EXEC } : {});
const running = page => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
const finalFrame = page => page.evaluate(() => ({
  base: getComputedStyle(document.querySelector('.atlas-base')).opacity,
  word: getComputedStyle(document.querySelector('.atlas-wordmark span')).opacity,
  title: getComputedStyle(document.querySelector('.group-title')).opacity,
  colophon: getComputedStyle(document.querySelector('.index-colophon')).opacity,
  nameTransition: getComputedStyle(document.querySelector('.group-title .group-name')).transitionDuration,
  settled: document.documentElement.classList.contains('motion-settled'),
  hidden: document.documentElement.classList.contains('motion-hidden'),
}));
async function newCoverPage(extraRoute) {
  const ctx = await browser.newContext({ ...devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'no-preference' });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: false } });
    if (extraRoute) await extraRoute(url, route);
    return route.continue();
  });
  await ctx.addInitScript(() => {
    window.__entranceStarts = 0;
    document.addEventListener('animationstart', () => { window.__entranceStarts += 1; }, true);
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  return { ctx, page };
}

try {
  // 1) Fresh entry still plays the full entrance and settles on its own.
  {
    const { ctx, page } = await newCoverPage();
    await page.goto(server.origin + '/theme-studio/workbench.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(250);
    const during = await page.evaluate(() => {
      const list = document.getAnimations().filter(a => a.playState === 'running');
      return { count: list.length, maxEnd: Math.max(...list.map(a => (a.effect.getTiming().delay || 0) + (a.effect.getTiming().duration || 0))) };
    });
    assert.ok(during.count >= 10, 'entrance running on fresh entry: ' + during.count);
    assert.ok(during.maxEnd >= 1100 && during.maxEnd <= 1300, 'entrance span ~1.2s: ' + during.maxEnd);
    await page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 3000 });
    const settledFrame = await finalFrame(page);
    assert.deepEqual([settledFrame.base, settledFrame.word, settledFrame.title, settledFrame.colophon], ['0.89', '1', '1', '1'], 'natural final frame');

    // 2) bfcache-style return must not replay: zero running, same final
    //    frame, interaction transitions still live.
    const startsBefore = await page.evaluate(() => window.__entranceStarts);
    await page.evaluate(() => {
      for (const name of ['pagehide', 'pageshow']) {
        const event = new Event(name);
        Object.defineProperty(event, 'persisted', { value: true });
        dispatchEvent(event);
      }
    });
    await page.waitForTimeout(300);
    assert.equal(await running(page), 0, 'no entrance replay after persisted pageshow');
    assert.equal(await page.evaluate(() => window.__entranceStarts), startsBefore, 'no new animationstart after return');
    const returned = await finalFrame(page);
    assert.equal(returned.settled, true, 'entrance marked settled');
    assert.equal(returned.hidden, false, 'motion-hidden cleared on return');
    assert.deepEqual([returned.base, returned.word, returned.title, returned.colophon], ['0.89', '1', '1', '1'], 'final frame unchanged after return');
    assert.ok(returned.nameTransition.includes('0.24s'), 'interaction transition preserved: ' + returned.nameTransition);
    await ctx.close();
  }

  // 3) Hiding mid-entrance then returning must not replay either.
  {
    const { ctx, page } = await newCoverPage();
    await page.goto(server.origin + '/theme-studio/workbench.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(250);
    assert.ok(await running(page) > 0, 'entrance running before hide');
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(60);
    assert.equal(await running(page), 0, 'hidden stops entrance');
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(300);
    assert.equal(await running(page), 0, 'foreground return does not replay entrance');
    assert.equal((await finalFrame(page)).base, '0.89', 'final frame after foreground return');
    await ctx.close();
  }

  // 4) Leaving for a slow desktop stops rendering work at click time,
  //    not at pagehide/commit.
  {
    const samples = [];
    const { ctx, page } = await newCoverPage(async (url, route) => {
      if (url.pathname === '/index.html' && route.request().isNavigationRequest()) await new Promise(r => setTimeout(r, 1200));
    });
    await ctx.exposeFunction('__wbReport', sample => samples.push(sample));
    await ctx.addInitScript(() => {
      if (!location.pathname.endsWith('workbench.html')) return;
      let clicked = false;
      addEventListener('click', () => { clicked = true; }, true);
      setInterval(() => {
        if (clicked) window.__wbReport({
          running: document.getAnimations().filter(a => a.playState === 'running').length,
          motionHidden: document.documentElement.classList.contains('motion-hidden'),
          atlasVisibility: getComputedStyle(document.querySelector('.atlas-art')).visibility,
        });
      }, 100);
    });
    await page.goto(server.origin + '/theme-studio/workbench.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    assert.ok(await running(page) > 0, 'entrance running before leaving');
    await page.locator('.nav a').first().click({ noWaitAfter: true });
    await page.waitForURL('**/index.html', { timeout: 8000 });
    assert.ok(samples.length >= 3, 'sampled while desktop was loading: ' + samples.length);
    assert.ok(samples.every(s => s.running === 0 && s.motionHidden && s.atlasVisibility === 'hidden'), 'animations stopped and atlas layer dropped at click, before pagehide: ' + JSON.stringify(samples));
    await ctx.close();
  }

  // 5) Directory mode (?area=) still switches areas with its own motion.
  {
    const { ctx, page } = await newCoverPage();
    await page.goto(server.origin + '/theme-studio/workbench.html?area=overview');
    await page.locator('.object-spread').waitFor();
    await page.locator('[data-area="chat"]').tap();
    await page.locator('[data-area-panel="chat"]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-area-panel]:not([hidden])').count(), 1, 'directory area switch intact');
    await ctx.close();
  }

  // 6) Preserve stagger, blur and pressed-state motion across restoration.
  {
    const { ctx, page } = await newCoverPage();
    await page.goto(server.origin + '/theme-studio/workbench.html');
    const labels = page.locator('.contents-spread > details > .group-title');
    const frames = () => labels.evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      const name = getComputedStyle(node.querySelector('.group-name'));
      return {
        duration: style.animationDuration, delay: style.animationDelay,
        shadows: [style.textShadow, name.textShadow, getComputedStyle(node.querySelector('.group-brief')).textShadow],
        hint: getComputedStyle(node.querySelector('.group-index')).willChange, transition: name.transitionDuration
      };
    }));
    const fresh = await frames();
    assert.deepEqual(fresh.map(x => x.hint), ['opacity', 'auto', 'auto']);
    assert.deepEqual(fresh.map(x => x.delay), ['0.43s', '0.58s', '0.73s']);
    assert.ok(fresh.every(x => x.duration === '0.48s' && x.shadows.every(s => s !== 'none')));
    await page.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    const restored = await frames();
    assert.deepEqual(restored.map(x => x.shadows), fresh.map(x => x.shadows));
    assert.ok(restored.every(x => x.hint === 'auto' && x.transition.includes('0.24s')));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    assert.ok((await frames()).every(x => x.hint === 'auto'));
    assert.equal(await running(page), 0, 'reduced motion has no entrance');
    await ctx.close();
  }
  console.log('PASS workbench entrance plays once: fresh ~1.2s, leave stops at click, bfcache/foreground return no replay, final frame identical, directory intact', engine);
} finally {
  await browser.close();
  await server.close();
}
