// Compare built trees in alternating order. Instrument DOM reads without modifying their results.
import { chromium, webkit, devices } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
const apple = process.env.ENGINE === 'webkit';
const browser = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
try {
  for (let i = 0; i < Number(process.env.N || 1); i++) {
    const roots = [process.env.BASE, 'dist'].filter(Boolean);
    for (const root of i % 2 ? roots.reverse() : roots) {
      const s = await startPwaBuiltServer({ root });
      const p = await browser.newPage({
        ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
        deviceScaleFactor: 1,
        viewport: { width: 390, height: 844 },
        serviceWorkers: 'block',
      });
      try {
        p.setDefaultTimeout(18000);
        if (!apple) {
          const cdp = await p.context().newCDPSession(p);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        }
        await p.addInitScript(() => {
          window.probe = { width: 0, rect: 0, input: [], changes: 0, dust: [] };
          const pixels = CanvasRenderingContext2D.prototype.getImageData;
          CanvasRenderingContext2D.prototype.getImageData = function () {
            if (
              this.canvas.height === 100 &&
              document.querySelector('.r28-lyric-dust')
            )
              probe.dust.push(Math.round(performance.now()));
            return pixels.apply(this, arguments);
          };
          const d = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            'offsetWidth',
          );
          Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
            ...d,
            get() {
              if (this.classList.contains('conversation')) probe.width++;
              return d.get.call(this);
            },
          });
          const rect = Element.prototype.getBoundingClientRect;
          Element.prototype.getBoundingClientRect = function () {
            if (
              this.id === 'chatStream' ||
              this.hasAttribute('data-archive-message')
            )
              probe.rect++;
            return rect.apply(this, arguments);
          };
          let at, rectBefore;
          document.addEventListener(
            'input',
            (e) => {
              if (e.target.id === 'messageInput') {
                at = performance.now();
                rectBefore = probe.rect;
              }
            },
            true,
          );
          document.addEventListener(
            'beforeinput',
            (e) => {
              if (e.target.id === 'messageInput')
                probe.before = performance.now();
            },
            true,
          );
          window.addEventListener('input', (e) => {
            if (e.target.id === 'messageInput') {
              probe.input.push(performance.now() - at);
              probe.syncReads =
                (probe.syncReads || 0) + probe.rect - rectBefore;
              probe.total =
                (probe.total || 0) + performance.now() - (probe.before || at);
              const saved = JSON.parse(
                sessionStorage.v21_chat_return_state || 'null',
              );
              if (saved?.draft !== e.target.value || saved.id !== 'a0')
                probe.stale = true;
            }
          });
        });
        await p.goto(s.origin + '/index.html');
        await p.evaluate(() => {
          const roles = Array.from({ length: 60 }, (_, i) => ({
            id: 'a' + i,
            name: 'Person ' + i,
            createdAt: i + 1,
          }));
          localStorage.ai_custom_characters = JSON.stringify(roles);
          for (const r of roles)
            localStorage['chat_history_' + r.id] = JSON.stringify(
              Array.from({ length: r.id === 'a0' ? 160 : 1 }, (_, i) => ({
                mid: r.id + '_' + i,
                role: 'assistant',
                type: 'text',
                text: 'Sample ' + i,
                time: 1700000000000 + i,
              })),
            );
        });
        const chat = async () => {
          await p.locator('[data-drag=app_chat]').first().tap();
          await p.locator('#conversationList .conversation').first().waitFor();
        };
        await chat();
        await p.locator('.r21-desktop-return').first().tap();
        await chat();
        const list = await p.evaluate(async () => {
          const el = document.querySelector('#conversationList').parentElement;
          const ready = performance.now();
          const name = document.querySelector('#mbName');
          if (name)
            new MutationObserver(
              (records) => (probe.changes += records.length),
            ).observe(name, { childList: true });
          const frames = [];
          let last = performance.now();
          for (let i = 0; i < 50; i++) {
            el.scrollTop = (i <= 25 ? i : 50 - i) * 80;
            await new Promise((r) => requestAnimationFrame(r));
            const t = performance.now();
            frames.push(Math.round(t - last));
            last = t;
          }
          return {
            dust: probe.dust,
            ready: Math.round(ready),
            fcp: Math.round(
              performance.getEntriesByName('first-contentful-paint')[0]
                ?.startTime || 0,
            ),
            width: probe.width,
            changes: probe.changes,
            max: Math.max(...frames),
            slow: frames.filter((t) => t > 32).length,
            rows: document.querySelectorAll('.conversation.r30-enter').length,
          };
        });
        await p.waitForFunction(() => probe.dust.length > 0);
        const firstDust = await p.evaluate(() => probe.dust[0]);
        console.log(
          JSON.stringify({ root, i, stage: 'list', ...list, firstDust }),
        );
        if (root === 'dist') {
          assert.equal(list.width, 0);
          assert.ok(list.rows > 0, 'enter effect still runs');
          assert.ok(firstDust >= 1500);
        }
        await p.goto(s.origin + '/chat/v21/r21.html?chat=a0');
        await p.waitForFunction(
          () =>
            window.MaoV21Chat?.current()?.id === 'a0' &&
            window.chatLoadedRange?.()?.list.length === 160,
        );
        const input = p.locator('#messageInput');
        await input.tap();
        await p.evaluate(() => {
          probe.rect = 0;
          probe.input = [];
        });
        const start = Date.now();
        await p.keyboard.type('abcdefghijklmnopqrstuvwx');
        const typing = Date.now() - start;
        const data = await p.evaluate(() => {
          const saved = JSON.parse(sessionStorage.v21_chat_return_state);
          return {
            draft: saved.draft,
            mid: saved.anchor?.mid,
            reads: probe.rect,
            syncReads: probe.syncReads,
            beforeThroughInput: Math.round(probe.total),
            stale: !!probe.stale,
            count: probe.input.length,
            ms: +probe.input.reduce((x, y) => x + y, 0).toFixed(2),
          };
        });
        assert.equal(data.draft, 'abcdefghijklmnopqrstuvwx');
        assert.equal(data.count, 24);
        assert.ok(data.mid);
        assert.equal(data.stale, false);
        console.log(
          JSON.stringify({ root, i, stage: 'input', typing, ...data }),
        );
        if (root === 'dist')
          assert.ok(
            // Exclude unrelated rAF callbacks between keyboard events (e.g. snow).
            data.syncReads >= 24 && data.syncReads < 100,
            'stable draft should use the verified row index',
          );
        await p.evaluate(() => {
          document.querySelector('#chatStream').scrollTop = 200;
        });
        await p.keyboard.type('z');
        // Independent linear reference, including after scrolling and relayout.
        const checkAnchor = () =>
          p.evaluate(() => {
            const stream = document.querySelector('#chatStream');
            const views = window.chatLoadedRange().list;
            const top = stream.getBoundingClientRect().top;
            const row = [...stream.children].find(
              (r) =>
                r.hasAttribute('data-archive-message') &&
                r.getBoundingClientRect().bottom > top,
            );
            const saved = JSON.parse(sessionStorage.v21_chat_return_state);
            return (
              saved.anchor.mid ===
                String(views[Number(row.dataset.archiveMessage)].mid) &&
              Math.abs(
                saved.anchor.offset - (row.getBoundingClientRect().top - top),
              ) < 1
            );
          });
        assert.equal(await checkAnchor(), true);
        await p.evaluate(() => {
          document.querySelector(
            '#chatStream > :first-child',
          ).style.paddingBottom = '120px';
        });
        await p.keyboard.insertText('再见');
        assert.equal(await checkAnchor(), true);
      } finally {
        await p.close();
        await s.close();
      }
    }
  }
} finally {
  await browser.close();
}
