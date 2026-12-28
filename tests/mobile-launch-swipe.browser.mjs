// Desktop gestures during a deliberately stalled same-origin navigation.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple = process.env.ENGINE === 'webkit';
const browser = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
const server = await startPwaBuiltServer();
let release;
try {
  const ctx = await browser.newContext({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const session = apple
    ? p._connection.toImpl(p).delegate._pageProxySession
    : await ctx.newCDPSession(p);
  const touch = (type, x, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' && !apple
          ? []
          : [
              {
                x,
                y,
                id: 1,
                radiusX: 3,
                radiusY: 3,
                force: 1,
                rotationAngle: 0,
              },
            ],
      modifiers: 0,
    });
  const swipe = async () => {
    await touch('touchStart', 350, 130);
    for (const x of [270, 190, 110, 45]) await touch('touchMove', x, 130);
    await touch('touchEnd', 45, 130);
  };
  const stalled = new Promise((resolve) => (release = resolve));
  await p.route('**/chat/v21/home.html*', async (r) => {
    await Promise.race([
      stalled,
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
    await r.continue();
  });
  await p.goto(server.origin + '/index.html');
  const dock = p.locator('#dockBar [data-drag="app_chat"]');
  const bounds = await dock.boundingBox();
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  await p.evaluate(() => {
    document.addEventListener(
      'touchend',
      () => {
        if (!homeScreen.hasAttribute('data-mao-launching')) return;
        setTimeout(() => {
          sessionStorage.swipeSample = JSON.stringify([
            homeScreen.scrollLeft,
            document.body.classList.contains('home-editing'),
            homeScreen.hasAttribute('data-mao-launching'),
          ]);
        }, 80);
      },
      true,
    );
  });
  const request = p.waitForRequest('**/chat/v21/home.html*');
  // WPE's raw touch dispatch does not synthesize a trusted click.
  if (apple) await p.touchscreen.tap(x, y);
  else {
    await touch('touchStart', x, y);
    await p.waitForTimeout(110);
    await touch('touchEnd', x, y);
  }
  await request;
  await swipe();
  await new Promise((resolve) => setTimeout(resolve, 350));
  release();
  await p.waitForURL('**/chat/v21/home.html*');
  const sample = await p.evaluate(() => JSON.parse(sessionStorage.swipeSample));
  assert.deepEqual(sample, [0, false, true]);
  await p.locator('.r21-desktop-return').first().tap();
  await p.waitForURL('**/index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(
    () => document.querySelector('#homeScreen')?.clientWidth > 0,
  );
  await swipe();
  await p.waitForFunction(
    () =>
      Math.abs(homeScreen.scrollLeft - homeScreen.clientWidth) < 2 &&
      document.querySelector('.dot.active')?.dataset.page === '1',
  );
  assert.equal(
    await p.evaluate(() => document.body.classList.contains('home-editing')),
    false,
  );
  console.log(
    'PASS short touch, stalled launch swipe, first return swipe',
    sample,
  );
} finally {
  release?.();
  await browser.close();
  await server.close();
}
