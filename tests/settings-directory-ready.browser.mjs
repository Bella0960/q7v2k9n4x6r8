// Built R3 settings. Run with BASE pointing at a baseline build to compare timings.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    { executablePath: engine === chromium ? process.env.CHROMIUM_PATH : process.env.WEBKIT_PATH },
  );
  try {
    for (const root of [process.env.BASE, 'dist'].filter(Boolean)) {
      const server = await startPwaBuiltServer({ root });
      const page = await browser.newPage({
        ...devices[engine === webkit ? 'iPhone 13' : 'Pixel 7'],
        deviceScaleFactor: 1,
        viewport: { width: Number(process.env.WIDTH || 390), height: 844 },
        serviceWorkers: 'block',
      });
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.setDefaultTimeout(12000);
      try {
        await page.goto(server.origin + '/settings/settings.html');
        await page.evaluate(() => {
          window.locks = [];
          document.addEventListener('click', () => (window.clicked = performance.now()), true);
          new MutationObserver(() => {
            if (!launchpad.inert || !deck.inert) window.locks.push(isAnimating);
          }).observe(launchpad, { attributes: true, attributeFilter: ['inert'] });
        });
        const timing = { root, engine: engine.name(), enter: [], exit: [] };
        const elapsed = () => page.evaluate(() => Math.round(performance.now() - window.clicked));
        for (const idx of [4, 1, 4, 0, 4]) {
          await page.locator('.lp-item[data-idx="' + idx + '"]').tap();
          await page.waitForFunction(
            (i) =>
              opened &&
              !isAnimating &&
              !deck.inert &&
              currentIdx === i &&
              window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[i]),
            idx,
          );
          timing.enter.push(await elapsed());
          await page.locator('#deckUi > #backBtn').tap();
          await page.waitForFunction(
            () => !opened && !isAnimating && !launchpad.inert && currentIdx === -1,
          );
          timing.exit.push(await elapsed());
        }
        await page.locator('.lp-item[data-idx="1"]').tap();
        await page.waitForFunction(() => opened && !isAnimating && currentIdx === 1);
        await page.waitForTimeout(1100);
        assert.deepEqual(
          await page.evaluate(() => [
            currentIdx,
            opened,
            isAnimating,
            deck.inert,
            launchpad.inert,
            getComputedStyle(liquid).opacity,
          ]),
          [1, true, false, false, true, '0'],
        );
        assert.deepEqual(errors, []);
        timing.locks = await page.evaluate(() => window.locks);
        console.log(JSON.stringify(timing));
        if (root === 'dist') {
          assert.equal(timing.locks.length, 11);
          assert.ok(
            timing.locks.every((lock) => !lock),
            'revealed controls must accept navigation',
          );
        }
      } finally {
        await page.close();
        await server.close();
      }
    }
  } finally {
    await browser.close();
  }
}
