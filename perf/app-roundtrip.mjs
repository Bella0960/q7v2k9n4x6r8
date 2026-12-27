// BASE=/path/to/previous/dist WIDTHS=375,430 N=2 ENGINE=webkit node perf/app-roundtrip.mjs
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const apple = process.env.ENGINE === 'webkit';
const routes = {
  chat: '.r21-desktop-return',
  settings: '.lp-title',
  diary: '#p-diary .nav button:first-child',
  cafe: '#goHome',
  inspect: '#backHome',
  library: '.js-to-desktop',
  music: 'button[onclick*="index.html"]',
};
const roots = [process.env.BASE, 'dist'].filter(Boolean);
const b = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
try {
  for (const width of (process.env.WIDTHS || '390').split(',').map(Number)) {
    for (let i = 0; i < Number(process.env.N || 1); i++) {
      for (const root of i % 2 ? [...roots].reverse() : roots) {
        const server = await startPwaBuiltServer({ root });
        const p = await b.newPage({
          ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
          viewport: { width, height: 844 },
          deviceScaleFactor: 1,
          serviceWorkers: 'block',
        });
        p.setDefaultTimeout(12000);
        try {
          const errors = [];
          p.on('pageerror', (e) => errors.push(e.message));
          await p.addInitScript(() => {
            document.addEventListener('click', () => (sessionStorage.started = Date.now()), true);
            window.tasks = [];
            if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
              new PerformanceObserver((l) =>
                window.tasks.push(...l.getEntries().map((e) => e.duration)),
              ).observe({ type: 'longtask' });
          });
          async function hit(sel) {
            const handle = await p.waitForFunction((sel) => {
              if (document.readyState === 'loading') return;
              for (const el of document.querySelectorAll(sel)) {
                const r = el.getBoundingClientRect(),
                  x = r.x + r.width / 2,
                  y = r.y + r.height / 2;
                if (
                  r.width &&
                  r.height &&
                  !el.closest('[inert]') &&
                  !el.disabled &&
                  el.contains(document.elementFromPoint(x, y))
                )
                  return { x, y };
              }
            }, sel);
            return handle.jsonValue();
          }
          async function measure(name, sel) {
            const pt = await hit(sel);
            const data = await p.evaluate(() => {
              const t = Number(sessionStorage.started) || performance.timeOrigin;
              const res = performance.getEntriesByType('resource');
              const nav = performance.getEntriesByType('navigation')[0];
              return {
                ready: Math.round(Date.now() - t),
                dcl: Math.round(nav.domContentLoadedEventEnd),
                bytes: nav.transferSize + res.reduce((s, r) => s + r.transferSize, 0),
                scripts: document.scripts.length,
                dom: document.all.length,
                fonts: document.fonts.size,
                longest: window.tasks.length ? Math.max(...window.tasks) : null,
                animations: document.getAnimations().length,
              };
            });
            console.log(JSON.stringify({ root, width, i, name, ...data }));
            return pt;
          }
          await p.goto(server.origin + '/index.html', { waitUntil: 'commit' });
          await measure('cold', '[data-drag="app_chat"]');
          for (const [id, back] of Object.entries(routes)) {
            const sel = '[data-drag="app_' + id + '"]';
            const tile = p.locator(sel);
            const n = await tile.evaluate((e) => e.closest('.home-page')?.dataset.page);
            if (n != null && (await p.locator('.dot.active').getAttribute('data-page')) !== n) {
              const dot = await hit('.page-dots [data-page="' + n + '"]');
              await p.touchscreen.tap(dot.x, dot.y);
              await p.waitForFunction(
                (n) => Math.abs(homeScreen.scrollLeft - homeScreen.clientWidth * Number(n)) < 2,
                n,
              );
            }
            const point = await hit(sel);
            await p.touchscreen.tap(point.x, point.y);
            const pt = await measure(id, back);
            await p.touchscreen.tap(pt.x, pt.y);
            await measure(id + '-back', sel);
            assert.equal(new URL(p.url()).pathname, '/index.html');
          }
          assert.deepEqual(errors, []);
        } finally {
          await p.close();
          await server.close();
        }
      }
    }
  }
} finally {
  await b.close();
}
