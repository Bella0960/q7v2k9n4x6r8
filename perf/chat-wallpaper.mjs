// Local synthetic IDB images only. BASE must be a built tree.
import { chromium, webkit, devices } from 'playwright';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
const upload = await sharp({
  create: { width: 1800, height: 2400, channels: 3, background: '#9136ab' },
})
  .png()
  .toBuffer();
const apple = process.env.ENGINE === 'webkit';
const browser = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
try {
  for (const width of (process.env.WIDTHS || '390').split(',').map(Number)) {
    for (let i = 0; i < Number(process.env.N || 1); i++) {
      const roots = [process.env.BASE, 'dist'].filter(Boolean);
      for (const root of i % 2 ? roots.reverse() : roots) {
        const server = await startPwaBuiltServer({ root });
        const p = await browser.newPage({
          ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
          viewport: { width, height: 844 },
          serviceWorkers: 'block',
        });
        try {
          p.setDefaultTimeout(12000);
          await p.addInitScript(() => {
            let store;
            window.reads = [];
            Object.defineProperty(window, 'MAOMAOWallpaperStore', {
              configurable: true,
              get() {
                return store;
              },
              set(v) {
                store = v;
                const get = v.getByKey;
                v.getByKey = async function (k) {
                  const row = { k, start: Math.round(performance.now()) };
                  reads.push(row);
                  const d = await get.call(this, k);
                  row.end = Math.round(performance.now());
                  return d;
                };
              },
            });
          });
          await p.goto(server.origin + '/settings/settings.html');
          const images = await p.evaluate(async () => {
            localStorage.ai_custom_characters = JSON.stringify(
              ['A', 'B'].map((id) => ({ id, name: id, persona: 'test' })),
            );
            const c = document.createElement('canvas');
            c.width = 1080;
            c.height = 1920;
            const ctx = c.getContext('2d'),
              images = {};
            for (const id of ['A', 'B']) {
              ctx.fillStyle = id === 'A' ? '#cc3344' : '#3355cc';
              ctx.fillRect(0, 0, c.width, c.height);
              images[id] = c.toDataURL('image/jpeg', 0.86);
              await MAOMAOWallpaperStore.saveByKey('chat_bg_' + id, images[id]);
            }
            return images;
          });
          for (const id of ['A', 'B']) {
            await p.goto(server.origin + '/chat/v21/r21.html?chat=' + id, {
              waitUntil: 'commit',
            });
            const applied = await (
              await p.waitForFunction(() => {
                const page = document.querySelector('#p-chat.active');
                if (page?.dataset.r4ChatBgApplied)
                  return Math.round(performance.now());
              })
            ).jsonValue();
            await p.waitForLoadState('load');
            const before = await p.evaluate(async (image) => {
              const page = document.querySelector('#p-chat');
              if (!page.style.backgroundImage.includes(image))
                throw Error('wrong image');
              const img = new Image();
              img.src = image;
              await img.decode();
              await new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              );
              const painted = Math.round(performance.now());
              const rows = reads.filter((r) => r.k.startsWith('chat_bg_'));
              go('chatSettings');
              return { painted, rows };
            }, images[id]);
            await p.locator('#p-chatSettings.active').waitFor();
            await p.evaluate(() => {
              reads.length = 0;
              go('chat');
            });
            await p.waitForFunction(() =>
              reads.some((r) => r.k.startsWith('chat_bg_') && r.end),
            );
            await p.waitForTimeout(100);
            const back = await p.evaluate(() =>
              reads.filter((r) => r.k.startsWith('chat_bg_')),
            );
            await p.evaluate(() => go('wallpaper'));
            await p.locator('#p-wallpaper.active').waitFor();
            await p.waitForFunction(() =>
              document
                .querySelector('#wpPreview')
                .style.backgroundImage.includes('data:image'),
            );
            const [chooser] = await Promise.all([
              p.waitForEvent('filechooser'),
              p.locator('#wpGrid .plus-tile').tap(),
            ]);
            await chooser.setFiles({
              name: 'fixture.png',
              mimeType: 'image/png',
              buffer: upload,
            });
            await p.waitForFunction(() =>
              document
                .querySelector('#wpPreview')
                .style.backgroundImage.includes('blob:'),
            );
            await p.evaluate(() => {
              const save = MAOMAOWallpaperStore.saveByKey;
              MAOMAOWallpaperStore.saveByKey = async function (...args) {
                window.writeStart = performance.now();
                const result = await save.apply(this, args);
                window.writeEnd = performance.now();
                return result;
              };
              document.addEventListener(
                'click',
                () => (window.tapTime = performance.now()),
                { capture: true, once: true },
              );
            });
            await p
              .locator('#p-wallpaper button[onclick="saveWallpaper()"]')
              .tap();
            await p.waitForFunction(
              () => window.writeEnd && document.querySelector('#p-chat.active'),
            );
            const timing = await p.evaluate(async (id) => {
              const data = await MAOMAOWallpaperStore.getByKey('chat_bg_' + id);
              if (
                !document
                  .querySelector('#p-chat')
                  .style.backgroundImage.includes(data)
              )
                throw Error('saved image differs');
              const img = new Image();
              img.src = data;
              await img.decode();
              if (img.naturalWidth !== 1200 || img.naturalHeight !== 1600)
                throw Error('wrong resolution');
              await new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              );
              return {
                encode: Math.round(writeStart - tapTime),
                write: Math.round(writeEnd - writeStart),
                saved: Math.round(performance.now() - tapTime),
              };
            }, id);
            console.log(
              JSON.stringify({
                root,
                width,
                i,
                id,
                applied,
                ...before,
                back,
                ...timing,
              }),
            );
            if (root === 'dist') {
              assert.equal(back.length, 1);
              assert.equal(before.rows.length, 1);
            }
          }
        } finally {
          await p.close();
          await server.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
