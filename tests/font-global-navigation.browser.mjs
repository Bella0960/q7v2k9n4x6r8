import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
// Explicit independent coverage for installed font URL schemes. The default
// still exercises a real upload and never silently falls back on failure.
const fontUrlMode = process.env.FONT_URL_QA === '1';
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
const account = { id: 'MAO-FONTFIXTURE01', role: 'user', status: 'active' };
const existingFixture = readFileSync(new URL('./font-import-safety.browser.mjs', import.meta.url), 'utf8');
const bytes = existingFixture.match(/name:'audit-triangle\.ttf'[^\n]*?Buffer\.from\('([A-Za-z\d+/=]+)','base64'\)/)?.[1];
assert.ok(bytes, 'existing synthetic TTF fixture');
const font = { name: 'audit-global-triangle.ttf', mimeType: 'font/ttf', buffer: Buffer.from(bytes, 'base64') };
const profile = await mkdtemp(join(tmpdir(), 'mao-font-navigation-'));
let context;

try {
  // An ephemeral WPE context rejects IDB Blob writes even on a blank page.
  // Use normal durable storage like an ordinary phone browser profile.
  const options = { ...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers: 'block' };
  context = apple
    ? await webkit.launchPersistentContext(profile, options)
    : await chromium.launchPersistentContext(profile, { ...options, executablePath: process.env.CHROMIUM_PATH });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({ json: { ok: true, account } });
    if (url.pathname === '/synthetic-font-fixture.ttf') {
      return route.fulfill({ status: 200, contentType: 'font/ttf', body: font.buffer });
    }
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    const accountTags = '<meta name="mao-account-id" content="' + account.id + '">' +
      '<meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script>' +
      '<script src="/shared/js/mao-account-scope.js?v=4&mao_rev=' + server.release + '"></script>';
    const html = (await res.text()).replace(/<head\b[^>]*>/i, head => head + accountTags);
    return route.fulfill({ response: res, body: html });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const settings = '/settings/settings.html?page=05&sub=font-manager';
  const open = route => page.goto(server.origin + route, { waitUntil: 'domcontentloaded' });
  const active = () => page.evaluate(() => localStorage.getItem('active_font_preset_id'));
  async function awaitFont(selector) {
    await page.waitForFunction(() => {
      const face = Array.from(document.fonts).find(f => f.family.includes('MAOMAOUserFont'));
      return face?.status === 'loaded';
    });
    const target = page.locator(selector).first();
    await target.waitFor({ state: 'attached' });
    assert.match(await target.evaluate(node => getComputedStyle(node).fontFamily), /MAOMAOUserFont/i);
  }
  await open(settings);
  assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__?.accountId), account.id);
  assert.equal(await active(), null);
  assert.equal(await page.locator('#maomao-global-custom-font-style').count(), 0);
  if (fontUrlMode) {
    await open('/settings/font-settings.html');
    await page.locator('#fontUrlInput').fill(server.origin + '/synthetic-font-fixture.ttf');
    await page.locator('#fontSchemeName').fill('Synthetic font URL preset');
    await page.locator('#saveFontPresetBtn').click();
    await page.locator('#fontHint').filter({ hasText: '已保存并应用' }).waitFor();
    await open(settings);
  } else {
    const input = page.locator('#fontFile.hidden-file');
    await input.waitFor({ state: 'attached' });
    await page.waitForFunction(() => window.__V9_MOUNT__?.mounted.includes('05'));
    await input.setInputFiles(font);
    await page.getByText(/自定义字体已启用/).last().waitFor();
  }
  const fontId = await active();
  assert.ok(fontId);
  await awaitFont('body');
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await active(), fontId);
  await awaitFont('body');

  await open('/index.html');
  await awaitFont('body');
  await page.evaluate(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'font-probe', name: '字体样本' }]));
    localStorage.setItem('chat_history_font-probe', JSON.stringify([
      { mid: 'font-1', role: 'assistant', type: 'text', text: '字体样本 A', time: Date.now() - 1000 }
    ]));
  });
  await open('/chat/v21/r21.html?chat=font-probe&type=role');
  await awaitFont('#p-chat.active .msg-body');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await awaitFont('#p-chat.active .msg-body');
  await open('/wallet/finance.html');
  await awaitFont('body');
  assert.equal(await active(), fontId);
  console.log('PASS ordinary account: ' + (fontUrlMode ? 'font URL preset → Settings 05' : 'Settings 05 font upload') +
    ' → reload → desktop → R21 real chat body → wallet on ' + (apple ? 'iPhone WebKit' : 'Android Chromium'));
} finally {
  try {
    if (context) await context.close();
  } finally {
    await server.close();
    await rm(profile, { recursive: true, force: true });
  }
}
