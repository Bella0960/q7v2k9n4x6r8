// 足迹回归：条目/日历可点元素在 WebKit 也能 tap 打开详情；
// 头图未设置纯灰不加载演示图，上传按角色真持久化、刷新恢复、切角色不串；
// 失败不覆盖原头图；上传在途切账号（同角色 ID）不串写、不回填。
// 双内核都必须正向保存成功，不接受“诚实失败”分支冒充通过。
// Run: ENGINE=chromium|webkit node tests/footprint-webkit-tap-hero.browser.mjs
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engineName = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
const engine = engineName === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
// 另一张不同字节的 PNG，用于失败/串写负例时与原图区分（内容不需可解码，仓储只存字节）。
const png2 = Buffer.from(png);
png2[png2.length - 20] ^= 0xff;
let browser;

async function seed(page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('__fp_seeded')) return;
    localStorage.setItem('__fp_seeded', '1');
    const d = new Date();
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: '甲' }, { id: 'role-b', name: '乙' }]));
    localStorage.setItem('footprint_role-a', JSON.stringify({ [key]: [{ id: 'a1', time: '09:00', action: '甲的足迹', status: '散步', thought: '甲的想法' }] }));
    localStorage.setItem('footprint_role-b', JSON.stringify({ [key]: [{ id: 'b1', time: '10:00', action: '乙的足迹', status: '读书', thought: '乙的想法' }] }));
  });
}
const heroSrc = page => page.evaluate(() => document.getElementById('footprintHero').getAttribute('src'));
const heroKey = (page, role) => page.evaluate(r => localStorage.getItem('footprint_hero_' + r), role);
const toastText = page => page.evaluate(() => document.querySelector('.toast')?.textContent || '');
async function uploadHero(page, buffer, name = 'hero.png') {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#footprintHero').tap()]);
  await chooser.setFiles({ name, mimeType: 'image/png', buffer });
}
async function waitHeroSaved(page, role) {
  await page.waitForFunction(r => Boolean(localStorage.getItem('footprint_hero_' + r)), role, { timeout: 30000 });
  await page.waitForFunction(
    () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
    null, { timeout: 30000 });
}

try {
  browser = await engine.launch();
  for (const [width, height] of [[390, 844], [820, 1180]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const external = [];
    page.on('request', r => {
      if (!r.url().startsWith(server.origin) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url());
    });
    await seed(page);
    await page.goto(server.origin + '/chat/footprint/footprint.html');
    await page.waitForFunction(() =>
      document.querySelector('.role-item.active')?.dataset.roleId === 'role-a' &&
      document.querySelector('.timeline')?.textContent.includes('甲的足迹'),
    null, { timeout: 30000 });
    assert.equal(await heroSrc(page), null, 'hero must not load a demo image when unset');
    assert.deepEqual(external, [], 'no external demo image requests');

    // 条目 tap 打开详情（WebKit div click 合成回归）+ 底栏返回
    await page.locator('.t-item').first().tap();
    await page.waitForFunction(() =>
      document.querySelector('.detail-title')?.textContent === '甲的足迹',
    null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => document.querySelector('.detail-title').textContent), '甲的足迹');
    await page.locator('.nav-btn[aria-label="足迹首页"]').tap();

    // 头图上传必须真保存（双内核正向），刷新恢复
    await uploadHero(page, png);
    await waitHeroSaved(page, 'role-a');
    const savedAsset = await heroKey(page, 'role-a');
    assert.ok(savedAsset, 'hero asset id persisted');
    await page.waitForFunction(() =>
      (document.querySelector('.toast')?.textContent || '').includes('已保存'),
    null, { timeout: 30000 });
    assert.ok((await toastText(page)).includes('已保存'), 'success toast');
    await page.reload();
    await page.waitForFunction(
      () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
      null, { timeout: 30000 });
    assert.equal(await heroKey(page, 'role-a'), savedAsset, 'hero key survives reload');

    // 切角色不串：乙无头图、时间线只显乙；切回甲恢复甲头图
    await page.locator('.role-item[data-role-id="role-b"]').first().tap();
    await page.waitForFunction(() =>
      document.querySelector('.role-item.active')?.dataset.roleId === 'role-b' &&
      document.querySelector('.timeline')?.textContent.includes('乙的足迹') &&
      !document.getElementById('footprintHero').getAttribute('src'),
    null, { timeout: 30000 });
    assert.equal(await heroSrc(page), null, 'role-b must not inherit role-a hero');
    assert.ok(await page.evaluate(() => document.querySelector('.timeline').textContent.includes('乙的足迹')));
    assert.ok(!(await page.evaluate(() => document.querySelector('.timeline').textContent.includes('甲的足迹'))));
    await page.locator('.role-item[data-role-id="role-a"]').first().tap();
    await page.waitForFunction(
      () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
      null, { timeout: 30000 });

    if (width === 390) {
      // 日历日期 + 列表 tap 打开详情；键盘 Enter 激活条目
      await page.locator('.nav-btn[aria-label="足迹日历"]').tap();
      await page.locator('.cal-day.active').first().waitFor({ state: 'visible', timeout: 30000 });
      await page.locator('.cal-day.active').first().tap();
      await page.locator('.cal-list-item').first().waitFor({ state: 'visible', timeout: 30000 });
      await page.locator('.cal-list-item').first().tap();
      await page.waitForFunction(() =>
        document.querySelector('.detail-title')?.textContent === '甲的足迹',
      null, { timeout: 30000 });
      assert.equal(await page.evaluate(() => document.querySelector('.detail-title').textContent), '甲的足迹',
        'calendar list tap opens detail');
      await page.locator('.nav-btn[aria-label="足迹首页"]').tap();
      await page.locator('.t-item').first().waitFor({ state: 'visible', timeout: 30000 });
      await page.locator('.t-item').first().focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() =>
        document.querySelector('.detail-title')?.textContent === '甲的足迹',
      null, { timeout: 30000 });
      assert.equal(await page.evaluate(() => document.querySelector('.detail-title').textContent), '甲的足迹',
        'keyboard Enter opens detail');
      await page.locator('.nav-btn[aria-label="足迹首页"]').tap();
      await page.locator('.t-item').first().waitFor({ state: 'visible', timeout: 30000 });

      // 取消选图不改原头图
      {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#footprintHero').tap()]);
        await page.evaluate(() => document.getElementById('photoPicker').dispatchEvent(new Event('cancel')));
        await chooser.setFiles([]);
        await page.waitForTimeout(300);
        assert.equal(await heroKey(page, 'role-a'), savedAsset, 'cancel keeps hero key');
        assert.ok((await heroSrc(page) || '').startsWith('blob:'), 'cancel keeps hero display');
      }

      // 保存失败不覆盖原头图（注入仓储失败）
      await page.evaluate(() => {
        const media = window.PhoneStorage.repository.media();
        const proto = Object.getPrototypeOf(media);
        window.__fpOrigPutBlob = proto.putBlob;
        proto.putBlob = async () => ({ ok: false, error: { code: 'INJECTED', message: 'injected' } });
      });
      await uploadHero(page, png2, 'hero2.png');
      await page.waitForFunction(
        () => (document.querySelector('.toast')?.textContent || '').includes('未保存'),
        null, { timeout: 30000 });
      await page.evaluate(() => {
        const media = window.PhoneStorage.repository.media();
        Object.getPrototypeOf(media).putBlob = window.__fpOrigPutBlob;
      });
      assert.equal(await heroKey(page, 'role-a'), savedAsset, 'failed save must not overwrite hero key');
      await page.waitForFunction(
        () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
        null, { timeout: 30000 });

      // 双账号负例：上传在途切账号（同角色 ID），不得串写 B 的头图键、不得假成功。
      // 真实切账号是新文档 + 命名空间存储；此处在同文档模拟作用域对象被替换且
      // B 命名空间下同角色已有自己的头图（哨兵值），验证快照守卫拒绝落键。
      await page.evaluate(() => {
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-AAAAAAAAAAAA', ready: true };
        const media = window.PhoneStorage.repository.media();
        const proto = Object.getPrototypeOf(media);
        window.__fpOrigPutBlob = proto.putBlob;
        window.__fpPutOpts = null;
        window.__fpReleasePut = null;
        proto.putBlob = function (file, opts) {
          window.__fpPutOpts = opts;
          return new Promise(resolve => {
            window.__fpReleasePut = () => resolve(window.__fpOrigPutBlob.call(this, file, opts));
          });
        };
      });
      await uploadHero(page, png2, 'hero2.png');
      await page.waitForFunction(() => Boolean(window.__fpReleasePut), null, { timeout: 30000 });
      const putOpts = await page.evaluate(() => window.__fpPutOpts);
      assert.equal(putOpts.ownerType, 'footprint-hero');
      assert.deepEqual(JSON.parse(putOpts.ownerId), ['MAO-AAAAAAAAAAAA', 'role-a'],
        'ownerId frozen from click-time account snapshot');
      await page.evaluate(() => {
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-BBBBBBBBBBBB', ready: true };
        localStorage.setItem('footprint_hero_role-a', 'B-account-sentinel');
        window.__fpReleasePut();
      });
      await page.waitForFunction(
        () => (document.querySelector('.toast')?.textContent || '').includes('未保存'),
        null, { timeout: 30000 });
      assert.equal(await heroKey(page, 'role-a'), 'B-account-sentinel',
        'in-flight account switch must not overwrite other account hero');
      await page.evaluate(asset => {
        const media = window.PhoneStorage.repository.media();
        Object.getPrototypeOf(media).putBlob = window.__fpOrigPutBlob;
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-AAAAAAAAAAAA', ready: true };
        localStorage.setItem('footprint_hero_role-a', asset);
      }, savedAsset);

      // 恢复回填竞态：头图读取在途切账号，迟到结果不得画到新账号页面。
      await page.locator('.role-item[data-role-id="role-b"]').first().tap();
      await page.waitForFunction(() =>
        document.querySelector('.role-item.active')?.dataset.roleId === 'role-b',
      null, { timeout: 30000 });
      await page.evaluate(() => {
        const media = window.PhoneStorage.repository.media();
        const proto = Object.getPrototypeOf(media);
        window.__fpOrigToUrl = proto.toObjectUrl;
        window.__fpReleaseUrl = null;
        proto.toObjectUrl = function (assetId) {
          return new Promise(resolve => {
            window.__fpReleaseUrl = () => resolve(window.__fpOrigToUrl.call(this, assetId));
          });
        };
      });
      await page.locator('.role-item[data-role-id="role-a"]').first().tap();
      await page.waitForFunction(() => Boolean(window.__fpReleaseUrl), null, { timeout: 30000 });
      await page.evaluate(() => {
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-BBBBBBBBBBBB', ready: true };
        window.__fpReleaseUrl();
      });
      await page.waitForTimeout(600);
      assert.equal(await heroSrc(page), null, 'late hero load must not paint after account switch');
      await page.evaluate(() => {
        const media = window.PhoneStorage.repository.media();
        Object.getPrototypeOf(media).toObjectUrl = window.__fpOrigToUrl;
        delete window.__MAO_ACCOUNT_SCOPE__;
      });
      await page.reload();
      await page.waitForFunction(
        () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
        null, { timeout: 30000 });

      // 选中角色持久化：给乙上传头图后重进，仍停在乙且头图恢复，
      // 不再默认回到甲导致误以为图片丢了、反复上传。
      await page.locator('.role-item[data-role-id="role-b"]').first().tap();
      await page.waitForFunction(() =>
        document.querySelector('.role-item.active')?.dataset.roleId === 'role-b',
      null, { timeout: 30000 });
      await uploadHero(page, png);
      await waitHeroSaved(page, 'role-b');
      const roleBAsset = await heroKey(page, 'role-b');
      await page.reload();
      await page.waitForFunction(
        () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
        null, { timeout: 30000 });
      assert.equal(await page.evaluate(() =>
        document.querySelector('.role-item.active')?.dataset.roleId), 'role-b',
        're-entry restores last selected role');
      assert.ok(await page.evaluate(() =>
        document.querySelector('.timeline').textContent.includes('乙的足迹')));

      // 资产悬空（元数据在、字节丢）：恢复必须露错可重试；
      // 同一张图重新上传必须修好（转码/换格式绕开悬空 hash）。
      await page.evaluate(async assetId => {
        const names = (await indexedDB.databases()).map(d => d.name)
          .filter(name => name && name.endsWith('assets'));
        for (const name of names) {
          await new Promise(resolve => {
            const req = indexedDB.open(name);
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('blobs')) { db.close(); resolve(); return; }
              const tx = db.transaction('blobs', 'readwrite');
              tx.objectStore('blobs').delete(assetId);
              tx.oncomplete = () => { db.close(); resolve(); };
              tx.onerror = () => { db.close(); resolve(); };
            };
            req.onerror = () => resolve();
          });
        }
      }, roleBAsset);
      await page.reload();
      await page.waitForFunction(() => {
        const el = document.getElementById('footprintHeroStatus');
        return el && !el.hidden && el.textContent.includes('恢复失败') &&
          el.querySelector('[data-fp-retry="hero"]');
      }, null, { timeout: 30000 });
      assert.equal(await heroSrc(page), null, 'dangling hero must not paint');
      await uploadHero(page, png);
      await page.waitForFunction(
        () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
        null, { timeout: 30000 });
      assert.notEqual(await heroKey(page, 'role-b'), roleBAsset,
        're-upload repairs dangling asset with a fresh asset id');
      await page.reload();
      await page.waitForFunction(
        () => (document.getElementById('footprintHero').getAttribute('src') || '').startsWith('blob:'),
        null, { timeout: 30000 });

      // 不可解码的 HEIC 不得原样存入并假成功：明确报错、原头图不动。
      const beforeHeic = await heroKey(page, 'role-b');
      {
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'), page.locator('#footprintHero').tap()]);
        await chooser.setFiles({
          name: 'photo.heic', mimeType: 'image/heic',
          buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99])
        });
      }
      await page.waitForFunction(
        () => (document.querySelector('.toast')?.textContent || '').includes('未保存'),
        null, { timeout: 30000 });
      assert.equal(await heroKey(page, 'role-b'), beforeHeic,
        'undecodable HEIC must not overwrite hero key');
    }
    await page.close();
    console.log('Footprint tap/hero pass:', engineName, width);
  }
} finally {
  await browser?.close();
  await server.close();
}
