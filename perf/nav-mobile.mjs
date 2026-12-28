// Build both revisions, then BASE=/path/to/old/dist node perf/nav-mobile.mjs
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
const apple = process.env.ENGINE === 'webkit';
const browser = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-proxy-server'] }));
const roots = [process.env.BASE, 'dist'].filter(Boolean);
const chat = '[data-drag="app_chat"]',
  settings = '[data-drag="app_settings"]',
  back = '.r21-desktop-return';
try {
  for (const width of (process.env.WIDTHS || '390').split(',').map(Number)) {
    for (let round = 0; round < Number(process.env.N || 1); round++) {
      for (const root of round % 2 ? [...roots].reverse() : roots) {
        const server = await startPwaBuiltServer({ root });
        const ctx = await browser.newContext({
          ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
          deviceScaleFactor: Number(process.env.DPR || 1),
          viewport: { width, height: 844 },
          serviceWorkers: 'block',
        });
        try {
          await ctx.addInitScript(() => {
            window.longest = PerformanceObserver.supportedEntryTypes.includes('longtask')
              ? 0
              : null;
            window.events = 0;
            addEventListener('mao:viewportchange', () => window.events++);
            if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
              new PerformanceObserver((l) =>
                l
                  .getEntries()
                  .forEach((e) => (window.longest = Math.max(window.longest, e.duration))),
              ).observe({ type: 'longtask' });
            document.addEventListener('click', () => (sessionStorage.navStart = Date.now()), true);
          });
          if (process.env.CHECK_WARM_PIXELS === '1') {
            await ctx.addInitScript(() => {
              if (!location.pathname.endsWith('/chat/v21/home.html')) return;
              const timeline = (window.homeTimeline = []);
              const mark = (label) =>
                timeline.push([
                  label,
                  Math.round(performance.now()),
                  document.visibilityState,
                  document.fonts.status,
                ]);
              for (const name of ['pageshow', 'load', 'DOMContentLoaded', 'visibilitychange'])
                addEventListener(name, () => mark(name), true);
              // A timer that advances during an rAF gap distinguishes rendering
              // suspension from a script blocking the whole main thread.
              for (const n of [100, 250, 500, 1000, 2000, 3000])
                setTimeout(() => mark('timer' + n), n);
            });
          }
          const p = await ctx.newPage();
          p.setDefaultTimeout(20000);
          if (!apple) {
            const c = await ctx.newCDPSession(p);
            await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            if (process.env.SLOW)
              await c.send('Network.emulateNetworkConditions', {
                offline: false,
                latency: 120,
                downloadThroughput: 500000,
                uploadThroughput: 150000,
              });
          }
          async function step(name, from, to) {
            if (from) {
              const point = await p.waitForFunction((sel) => {
                const el = document.querySelector(sel),
                  r = el?.getBoundingClientRect();
                if (!r?.width) return;
                const x = r.x + r.width / 2,
                  y = r.y + r.height / 2;
                if (el.contains(document.elementFromPoint(x, y))) return { x, y };
              }, from);
              const { x, y } = await point.jsonValue();
              await p.touchscreen.tap(x, y);
            } else await p.goto(server.origin + '/index.html', { waitUntil: 'commit' });
            await p.waitForFunction((sel) => {
              const el = document.querySelector(sel),
                r = el?.getBoundingClientRect();
              return (
                document.readyState !== 'loading' &&
                r?.width &&
                el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
                !el.disabled &&
                !el.closest('[inert]')
              );
            }, to);
            const metrics = await p.evaluate(async trace => {
              const start = Number(sessionStorage.navStart) || performance.timeOrigin;
              const ready = Date.now() - start;
              const atHit = window.homeTimeline
                ? [Math.round(performance.now()), document.visibilityState, document.fonts.status]
                : undefined;
              let firstFrame;
              await new Promise((r) =>
                requestAnimationFrame(() => {
                  firstFrame = Date.now() - start;
                  requestAnimationFrame(r);
                }),
              );
              const resources = performance.getEntriesByType('resource');
              const paint = performance.getEntriesByName('first-contentful-paint')[0];
              return {
                ready,
                ...(trace ? {
                  resources: resources.filter(e=>e.name.startsWith(location.origin+'/')).map(e=>[
                    new URL(e.name).pathname,Math.round(e.startTime),Math.round(e.responseEnd),
                    e.transferSize,e.decodedBodySize,
                  ]),
                  doc: performance.getEntriesByType('navigation').map(e=>[
                    e.responseStart,e.responseEnd,e.transferSize,e.domInteractive,e.domContentLoadedEventEnd,
                  ]),
                } : {}),
                atHit,
                firstFrame,
                timeline: window.homeTimeline,
                twoFrames: Date.now() - start,
                clockSkew: Math.round(performance.timeOrigin + performance.now() - Date.now()),
                fonts: document.fonts?.status,
                slowestResource: Math.round(
                  resources.reduce((max, e) => Math.max(max, e.duration), 0),
                ),
                fcp: paint ? Math.round(performance.timeOrigin + paint.startTime - start) : null,
                events: window.events,
                longest: window.longest,
                dom: document.all.length,
                images: document.images.length,
                heap: performance.memory?.usedJSHeapSize,
                duplicates: resources.length - new Set(resources.map((e) => e.name)).size,
              };
            }, process.env.RESOURCES === '1');
            console.log(JSON.stringify({ root, width, round, name, ...metrics }));
          }
          await step('cold', null, chat);
          await p.evaluate(() => {
            const roles = Array.from({ length: 30 }, (_, i) => ({
              id: 'bench' + i,
              name: 'Bench ' + i,
              createdAt: i + 1,
            }));
            localStorage.ai_custom_characters = JSON.stringify(roles);
            for (const role of roles)
              localStorage['chat_history_' + role.id] = JSON.stringify([
                { role: 'assistant', text: 'Test', time: 1700000000000 },
              ]);
          });
          await step('chat', chat, back);
          await step('exitChat', back, chat);
          await p.locator('.page-dots [data-page="1"]').tap();
          await p.waitForFunction(
            () => Math.abs(homeScreen.scrollLeft - homeScreen.clientWidth) < 2,
          );
          await step('settings', settings, 'a.lp-title');
          await step('exitSettings', 'a.lp-title', settings);
          await step('warmChat', chat, back);
          if (process.env.CHECK_WARM_PIXELS === '1') {
            // Separate pass: screenshots disturb subsequent frame measurements.
            // Confirm a real conversation name is painted, not just hit-testable.
            const row = p.locator('#conversationList .conversation .name').first();
            const started = await p.evaluate(() => Number(sessionStorage.navStart));
            const box = await row.boundingBox();
            if (!box || box.y < 0 || box.y + box.height > 844) throw Error('Missing visible name');
            const shot = await p.screenshot({ clip: box });
            const sampled = Date.now() - started;
            const { default: sharp } = await import('sharp');
            const bytes = await sharp(shot).greyscale().raw().toBuffer();
            let ink = 0;
            for (const value of bytes) if (value < 160) ink++;
            if (ink < 10) throw Error('Conversation name has not painted');
            console.log(JSON.stringify({ root, width, round, name: 'warmPixels', sampled, ink }));
            continue;
          }
          const scroll = await p.evaluate(async () => {
            const el = document.querySelector('#conversationList').parentElement;
            let max = 0,
              last = performance.now();
            for (let i = 0; i < 16; i++) {
              el.scrollTop = (i <= 8 ? i : 16 - i) * 40;
              await new Promise((r) => requestAnimationFrame(r));
              max = Math.max(max, performance.now() - last);
              last = performance.now();
            }
            return { max: Math.round(max), range: el.scrollHeight - el.clientHeight };
          });
          console.log(JSON.stringify({ root, width, round, name: 'scroll', ...scroll }));
          await step('detail', '#conversationList .conversation', '#p-chat.active #messageInput');
          const input = p.locator('#messageInput');
          await input.tap();
          const start = Date.now();
          await p.keyboard.type('test');
          const typing = Date.now() - start;
          const menuStart = Date.now();
          await p.locator('#plusBtn').tap();
          await p.waitForFunction(
            () =>
              document.querySelector('#plusBtn').getAttribute('aria-expanded') === 'true' ||
              document.querySelector('#matrix.active'),
          );
          console.log(
            JSON.stringify({
              root,
              width,
              round,
              name: 'input',
              typing,
              menu: Date.now() - menuStart,
            }),
          );
          if ((await input.inputValue()) !== 'test') throw Error('input mismatch');
        } finally {
          await ctx.close();
          await server.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
