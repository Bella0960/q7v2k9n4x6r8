/* R3 02「AI 与连接」真实接线浏览器回归（构建产物 + 本地 mock，不使用真实密钥）。
 *
 * 覆盖：
 *  - 固定 sk-proj- 前缀移除，任意格式密钥完整粘贴/保存/刷新恢复；
 *  - 多 API Profiles 切换隔离；
 *  - /models 拉取、默认模型原地折叠选择（含搜索过滤、选中自动收起）、失败后手填 Model ID；
 *  - PING 分级（鉴权/限流/模型不在列表）与真实生成探测；
 *  - 不再出现假 PING 计时与演示说明。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const origin = server.origin;
let browser = null;

const CORS = {
  'access-control-allow-origin': '*',
  'content-type': 'application/json;charset=utf-8'
};

function initStorage() {
  // addInitScript 在每次刷新/重进时都会执行；仅在全新上下文首次播种，
  // 否则会把“刷新恢复”用例中刚保存的密钥重新覆盖回种子值。
  if (localStorage.getItem('api_profiles_v1')) return;
  const p1 = {
    id: 'p1', name: '主方案', provider: 'custom',
    baseUrl: 'https://api.mao-test.local/v1',
    apiKey: 'sk-proj-synthetic-aaa', model: 'model-a', temperature: 0.7, maxTokens: 4096
  };
  const p2 = {
    id: 'p2', name: '备用方案', provider: 'custom',
    baseUrl: 'https://api.mao-test.local/v1',
    apiKey: 'plain-key-bbb', model: 'model-b', temperature: 0.5, maxTokens: 2048
  };
  localStorage.clear();
  localStorage.setItem('api_profiles_v1', JSON.stringify([p1, p2]));
  localStorage.setItem('api_active_profile', 'p1');
  localStorage.setItem('api_settings', JSON.stringify(p1));
}

async function enter02(page) {
  await page.goto(origin + '/settings/settings.html');
  await page.locator('.lp-item[data-idx="1"]').tap();
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => {
    const host = document.querySelector('[data-v9-page="02"]');
    return Boolean(host && host.shadowRoot && host.shadowRoot.getElementById('genTestButton'));
  }, { timeout: 10000 });
  return page.locator('[data-v9-page="02"]');
}

async function waitStatus(page, pattern, timeout = 9000) {
  const re = new RegExp(pattern);
  const deadline = Date.now() + timeout;
  let last = '';
  while (Date.now() < deadline) {
    last = await page.evaluate(() => {
      const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
      return sr ? sr.getElementById('pingStatus').textContent : '';
    });
    if (re.test(last)) return last;
    await page.waitForTimeout(180);
  }
  throw new Error('ping status ' + JSON.stringify(last) + ' did not match ' + pattern);
}

try {
  const executablePath = ['/opt/browser/chrome', process.env.CHROMIUM_PATH].find(p => p && fs.existsSync(p));
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--no-proxy-server']
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });

  let modelsStatus = 200;
  let modelsIds = ['model-a', 'model-x'];
  let genStatus = 200;

  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.includes('/v1/models')) {
      if (modelsStatus !== 200) {
        return route.fulfill({
          status: modelsStatus, headers: CORS,
          body: JSON.stringify({ error: { message: modelsStatus === 429 ? 'rate limited' : 'invalid api key' } })
        });
      }
      return route.fulfill({
        status: 200, headers: CORS,
        body: JSON.stringify({ data: modelsIds.map(id => ({ id })) })
      });
    }
    if (url.includes('/v1/chat/completions')) {
      if (genStatus !== 200) {
        return route.fulfill({
          status: genStatus, headers: CORS,
          body: JSON.stringify({ error: { message: "model 'ghost' does not exist" } })
        });
      }
      return route.fulfill({
        status: 200, headers: CORS,
        body: JSON.stringify({ choices: [{ message: { content: 'ok' } }] })
      });
    }
    if (url.startsWith(origin + '/')) return route.continue();
    return route.abort();
  });

  await context.addInitScript(initStorage);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  let h = await enter02(page);

  // 1) Prefix removed, key restored masked and complete.
  assert.equal(await h.locator('.key-prefix').count(), 0, 'fixed prefix span must be gone');
  assert.equal(await h.locator('#apiSecret').getAttribute('type'), 'password');
  assert.equal(await h.locator('#apiSecret').inputValue(), 'sk-proj-synthetic-aaa');

  // 2) Arbitrary key format: no-prefix replacement persists exactly to mirror + profile.
  await h.locator('#apiSecret').fill('plain-full-key-9999');
  await h.locator('#saveConfig').tap();
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.getItem('api_settings')).apiKey === 'plain-full-key-9999'; }
    catch { return false; }
  }, { timeout: 5000 });
  let stored = await page.evaluate(() => ({
    mirror: JSON.parse(localStorage.api_settings),
    profiles: JSON.parse(localStorage.api_profiles_v1)
  }));
  assert.equal(stored.mirror.apiKey, 'plain-full-key-9999');
  assert.equal(stored.profiles.find(p => p.id === 'p1').apiKey, 'plain-full-key-9999');
  assert.equal(stored.profiles.find(p => p.id === 'p2').apiKey, 'plain-key-bbb', 'other profile untouched');

  // 3) Re-enter restores the complete key.
  h = await enter02(page);
  assert.equal(await h.locator('#apiSecret').inputValue(), 'plain-full-key-9999');

  // 4) Switch profile: fields/active id change and keys stay isolated.
  await h.locator('#providerTrigger').tap();
  await h.locator('.holo-option[data-provider="p2"]').tap();
  await page.waitForFunction(() => localStorage.getItem('api_active_profile') === 'p2', null, { timeout: 5000 });
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && sr.getElementById('apiSecret').value === 'plain-key-bbb';
  }, { timeout: 5000 });
  stored = await page.evaluate(() => JSON.parse(localStorage.api_profiles_v1));
  assert.equal(stored.find(p => p.id === 'p1').apiKey, 'plain-full-key-9999', 'p1 key isolated');
  assert.equal(stored.find(p => p.id === 'p2').model, 'model-b');

  await h.locator('#providerTrigger').tap();
  await h.locator('.holo-option[data-provider="p1"]').tap();
  await page.waitForFunction(() => localStorage.getItem('api_active_profile') === 'p1');

  // 5) Inline accordion fetch + search filter + select collapses and persists.
  modelsStatus = 200;
  await h.locator('#modelFetchTrigger').tap();
  await page.waitForSelector('[data-v9-page="02"]', { state: 'attached' });
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && sr.querySelector('#maoModelFold.open') &&
      sr.querySelectorAll('#maoModelFold .mao-model-option').length === 2;
  }, { timeout: 8000 });

  // Search narrows the rendered options without another request.
  await h.locator('#maoModelSearch').fill('model-x');
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && sr.querySelectorAll('#maoModelFold .mao-model-option').length === 1;
  }, { timeout: 3000 });
  await h.locator('#maoModelSearch').fill('');
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && sr.querySelectorAll('#maoModelFold .mao-model-option').length === 2;
  }, { timeout: 3000 });

  await h.locator('#maoModelFold .mao-model-option', { hasText: 'model-x' }).tap();
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.api_settings).model === 'model-x'; } catch { return false; }
  }, { timeout: 5000 });
  // Choosing a model collapses the inline list and updates the collapsed field.
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && !sr.querySelector('#maoModelFold.open') &&
      sr.getElementById('modelName').value === 'model-x';
  }, { timeout: 3000 });

  // Refresh / re-enter restores the chosen model from the persisted profile.
  h = await enter02(page);
  assert.equal(await h.locator('#modelName').inputValue(), 'model-x');

  // Reopen: tapping the header again expands, and selection is marked in place.
  await h.locator('#modelFetchTrigger').tap();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    const sel = sr && sr.querySelector('#maoModelFold .mao-model-option.selected');
    return sr && sr.querySelector('#maoModelFold.open') && sel &&
      /SELECTED/.test(sel.textContent) && /model-x/.test(sel.textContent);
  }, { timeout: 5000 });

  // 6) Fetch failure must not block manual Model ID entry; USE collapses too.
  modelsStatus = 401;
  await h.locator('#maoModelRetry').tap();
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    const t = sr ? sr.getElementById('maoModelStatus').textContent : '';
    return /密钥|权限/.test(t);
  }, { timeout: 8000 });
  await h.locator('#maoModelManual').fill('manual-model-y');
  await h.locator('#maoModelUse').tap();
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.api_settings).model === 'manual-model-y'; } catch { return false; }
  }, { timeout: 5000 });
  await page.waitForFunction(() => {
    const sr = document.querySelector('[data-v9-page="02"]')?.shadowRoot;
    return sr && !sr.querySelector('#maoModelFold.open') &&
      sr.getElementById('modelName').value === 'manual-model-y';
  }, { timeout: 3000 });

  // 7) PING classification.
  modelsStatus = 401;
  await h.locator('#pingButton').tap();
  assert.match(await waitStatus(page, 'AUTH'), /AUTH/);

  modelsStatus = 429;
  await h.locator('#pingButton').tap();
  assert.match(await waitStatus(page, 'QUOTA|RATE'), /QUOTA|RATE/);

  modelsStatus = 200;
  modelsIds = ['some-other-model'];
  await h.locator('#pingButton').tap();
  assert.match(await waitStatus(page, 'NOT LISTED'), /NOT LISTED/);

  // 8) Real generation probe.
  genStatus = 200;
  await h.locator('#genTestButton').tap();
  assert.match(await waitStatus(page, 'GENERATION OK'), /GENERATION OK/);

  genStatus = 404;
  await h.locator('#genTestButton').tap();
  assert.match(await waitStatus(page, 'NOT FOUND|404'), /NOT FOUND|404/);

  // 9) Demo copy removed; no fake latency success.
  const footer = await h.locator('.footer-note').textContent();
  assert.doesNotMatch(footer, /VISUAL SIMULATION|DEMO VALUES/);
  const finalStatus = await waitStatus(page, 'NOT FOUND|404');
  assert.doesNotMatch(finalStatus, /\/ 24ms|CONNECTED \/ 24/);

  // Touch-visible add entry on a narrow phone; cancel leaves both prior rows intact.
  await page.setViewportSize({ width: 360, height: 640 });
  const beforeCreate = await page.evaluate(() => ({
    rows: JSON.parse(localStorage.api_profiles_v1), active: localStorage.api_active_profile
  }));
  await h.locator('#providerTrigger').tap();
  await h.getByRole('button', { name: /新增预设/ }).tap();
  await h.locator('#profileAddName').fill('取消时不保存');
  await h.locator('#profileAddForm [data-add-cancel]').tap();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.api_profiles_v1)), beforeCreate.rows);

  await h.locator('#providerTrigger').tap();
  await h.getByRole('button', { name: /新增预设/ }).tap();
  assert.equal(await h.locator('#profileAddKey').inputValue(), '');
  await h.locator('#profileAddName').fill('真机备用预设');
  await h.locator('#profileAddUrl').fill('https://api.mao-test.local/v1');
  await h.locator('#profileAddKey').fill('synthetic-new-profile');
  await h.locator('#profileAddModel').fill('model-backup-new');
  await h.getByRole('button', { name: /保存并切换/ }).tap();
  const created = await page.evaluate(() => ({
    rows: JSON.parse(localStorage.api_profiles_v1), active: localStorage.api_active_profile,
    mirror: JSON.parse(localStorage.api_settings)
  }));
  assert.deepEqual(created.rows.slice(0, -1), beforeCreate.rows);
  assert.equal(created.rows.at(-1).id, created.active);
  assert.equal(created.mirror.model, 'model-backup-new');
  assert.equal(await h.locator('#modelName').inputValue(), 'model-backup-new');
  await enter02(page);
  await h.locator('#providerTrigger').tap();
  await h.locator('.holo-option').filter({hasText:'主方案'}).tap();
  assert.equal(await page.evaluate(() => localStorage.api_active_profile), 'p1');
  await h.locator('#providerTrigger').tap();
  await h.locator('.holo-option').filter({hasText:'真机备用预设'}).tap();
  assert.equal(await h.locator('#apiSecret').inputValue(), 'synthetic-new-profile');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.api_profiles_v1).length), beforeCreate.rows.length + 1);

  const overflow = await page.evaluate(() => {
    const host = document.querySelector('[data-v9-page="02"]');
    return {
      doc: document.documentElement.scrollWidth > window.innerWidth + 1,
      shadow: host ? host.scrollWidth > host.clientWidth + 1 : false
    };
  });
  assert.equal(overflow.doc, false, 'no document horizontal overflow');
  assert.equal(overflow.shadow, false, 'no shadow horizontal overflow');
  assert.deepEqual(errors, [], 'no page errors');

  console.log('R3_API_CONNECTION_BROWSER_PASS');
  await context.close();
} finally {
  if (browser) await browser.close();
  await server.close();
}
