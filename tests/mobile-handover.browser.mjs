import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer();
const browser = await (apple
  ? webkit.launch()
  : chromium.launch({ executablePath: process.env.CHROMIUM_PATH }));
try {
  const p = await browser.newPage({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'],
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  p.setDefaultTimeout(25000);
  const urls = [],
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/assets/index-*.css*', (r) => {
    urls.push(r.request().url());
    return urls.length === 1 ? r.abort('connectionreset') : r.continue();
  });
  await p.goto(server.origin + '/index.html');
  await p.waitForFunction(
    () =>
      document.querySelector('link[data-mao-retried]')?.sheet &&
      homeScreen.scrollWidth > homeScreen.clientWidth * 2,
  );
  assert.equal(urls.length, 2);
  assert.equal(urls[0], urls[1]);
  const dock = p.locator('#dockBar [data-drag="app_chat"]');
  await dock.waitFor();
  console.log('Recovered stamped stylesheet', urls.length);
  const sizes = await p.evaluate(() => {
    const el = document.createElement('textarea');
    document.body.appendChild(el);
    el.style.setProperty('font-size', '12px', 'important');
    el.focus();
    const sizes = [getComputedStyle(el).fontSize];
    el.blur();
    sizes.push(getComputedStyle(el).fontSize);
    el.style.setProperty('font-size', '21px', 'important');
    el.focus();
    sizes.push(getComputedStyle(el).fontSize);
    el.remove();
    return sizes;
  });
  assert.deepEqual(sizes, [apple ? '16px' : '12px', '12px', '21px']);
  await p.waitForFunction(() => window.MAOMAOOpenIconCustomize);
  await p.evaluate(() => MAOMAOOpenIconCustomize());
  await p
    .locator('#liquidGlassControls [data-lg-style="tinted"]')
    .first()
    .tap();

  const colors = [];
  async function pixelCheck() {
    const glyph = p
      .locator('.desktop-grid .app-icon.maomao-liquid-glass-icon svg')
      .first();
    const rgb = await glyph.evaluate(
      (e) => getComputedStyle(e).backgroundColor,
    );
    const target = rgb.match(/\d+/g).map(Number);
    const bounds = await glyph.boundingBox();
    const image = await p.screenshot({ clip: bounds });
    const bytes = await sharp(image).removeAlpha().raw().toBuffer();
    let matching = 0;
    for (let n = 0; n < bytes.length; n += 3)
      if (target.every((v, i) => Math.abs(bytes[n + i] - v) < 18)) matching++;
    console.log('Glyph pixels', matching, rgb);
    assert.ok(matching > 4);
    colors.push(rgb);
  }
  for (const key of ['tone', 'hue']) {
    const slider = p.locator('input[data-lg-' + key + ']');
    const r = await slider.boundingBox();
    await p.mouse.move(r.x + r.width * 0.5, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width * 0.85, r.y + r.height / 2, { steps: 8 });
    await p.mouse.up();
    await p.waitForTimeout(350);
    await pixelCheck();
  }
  assert.equal(new Set(colors).size, 2);
  const saved = await p.evaluate(() =>
    JSON.parse(localStorage.maomao_liquid_glass_settings),
  );
  assert.ok(saved.tone > 70 && saved.hue > 250);
  await p.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3344cc';
    ctx.fillRect(0, 0, 192, 192);
    await MAOMAOWallpaperStore.saveByKey(
      'home_icon_img_app_chat',
      c.toDataURL(),
    );
    await MAOMAOWallpaperStore.save(c.toDataURL());
  });
  await p.reload();
  await p.waitForTimeout(900);
  console.log(
    'restored',
    await p.evaluate(async () => [
      document.querySelector('meta[name=theme-color]').content,
      (await MAOMAOWallpaperStore.getDesktopIcon('home_icon_img_app_chat'))
        .dataUrl.length,
      document.querySelector('#dockBar .app-icon').getAttributeNames(),
      document.hidden,
    ]),
  );
  await p.waitForFunction(() =>
    document.querySelector(
      '#dockBar [data-drag="app_chat"] .app-icon[data-mao-custom-icon]',
    ),
  );
  assert.equal(
    await dock
      .locator('.app-icon')
      .evaluate(
        (e) => e.classList.contains('glass') || e.hasAttribute('data-lg-ready'),
      ),
    false,
  );
  if (apple)
    await p.waitForFunction(
      () =>
        document.querySelector('meta[name="theme-color"]').content ===
        '#3344cc',
    );
  assert.equal(
    await p.evaluate(
      () => JSON.parse(localStorage.maomao_liquid_glass_settings).tone,
    ),
    saved.tone,
  );
  await p.route('**/chat/v21/home.html*', async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 950));
    await r.continue();
  });
  await p.evaluate(() =>
    document.addEventListener(
      'click',
      () => {
        sessionStorage.launchSample = JSON.stringify([
          homeScreen.hasAttribute('data-mao-launching'),
          getComputedStyle(homeScreen).overflowX,
          document.body.classList.contains('home-editing'),
        ]);
      },
      true,
    ),
  );
  const point = await dock.boundingBox();
  await p.touchscreen.tap(
    point.x + point.width / 2,
    point.y + point.height / 2,
  );
  await p.waitForURL('**/chat/v21/home.html*');
  assert.deepEqual(
    await p.evaluate(() => JSON.parse(sessionStorage.launchSample)),
    [true, 'hidden', false],
  );
  assert.deepEqual(errors, []);
  console.log('Pass mobile handover, focus, tint, wallpaper and custom icon');
} finally {
  await browser.close();
  await server.close();
}
