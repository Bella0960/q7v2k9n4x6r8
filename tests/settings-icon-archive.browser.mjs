import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const profile = apple ? await mkdtemp(join(tmpdir(), 'mao-icons-webkit-')) : null;
const browser = apple ? null : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
let context;
try {
  const descriptor = { ...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' };
  context = apple ? await webkit.launchPersistentContext(profile, descriptor) : await browser.newContext(descriptor);
  const ctx = context;
  // WebKit may expose browser-local blob image loads to route interception.
  await ctx.route(/^https?:\/\//, route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());
  await ctx.route('**/shared/js/wallpaper-store.js*',async route=>{
    const response=await route.fetch();const body=await response.text();
    await route.fulfill({response,body:body+`
;(function(){const s=window.MAOMAOWallpaperStore;const get=s.getByKey,keys=s.getExistingKeys;window.__maoIconImageReads=[];window.__maoIconKeyReads=[];s.getByKey=function(k){if(k.startsWith('home_icon_img_'))window.__maoIconImageReads.push(k);return get(k)};s.getExistingKeys=function(k){window.__maoIconKeyReads.push(k.filter(x=>x.startsWith('home_icon_img_')));return keys(k)};})();`});
  });
  const page = await ctx.newPage();
  async function realApplyTap(){
    if(!apple)return apply.tap();
    await apply.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'}));
    const sample=()=>apply.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,root=e.getRootNode(),hit=root.elementFromPoint(x,y);return !e.disabled&&r.width>0&&r.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&e.contains(hit)?{x,y,w:r.width,h:r.height}:null;});
    for(let i=0;i<90;i++){const a=await sample();if(a){await page.waitForTimeout(80);const b=await sample();if(b&&Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.w-b.w)<.5&&Math.abs(a.h-b.h)<.5){await page.touchscreen.tap(b.x,b.y);return;}}await page.waitForTimeout(60);}
    assert.fail('actual visible stable apply target absent');
  }

  page.setDefaultTimeout(12000);
  const settings = '/settings/settings.html?page=05&sub=icon-manager';
  const open = pathname => page.goto(server.origin + pathname, { waitUntil: 'load' });
  const readIcon = id => page.evaluate(id => MAOMAOWallpaperStore.getByKey('home_icon_img_' + id), id);
  const flags = () => page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth
  }));
  const target = label => page.getByRole('button', { name: '恢复' + label + '默认图标', exact: true });
  await open('/index.html');
  const original = await page.locator('[data-drag="app_chat"] .app-icon svg').first().evaluate(el => el.outerHTML);
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#555';
    ctx.fillRect(0, 0, 24, 24);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const img = name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  // Seed an older fallback key, using only a synthetic fixture.
  await page.evaluate(png => localStorage.setItem('home_icon_img_app_chat', 'data:image/png;base64,' + png), png);
  async function iconSettings() {
    await open(settings);
    await page.locator('#iconsPage.active').waitFor();
    await page.waitForFunction(() => window.__V9_MOUNT__?.mounted.includes('05'));
    await page.locator('[data-icon-item="记账"]').waitFor({ state: 'attached' });
  }
  await iconSettings();
  await page.waitForFunction(()=>window.__maoIconKeyReads?.some(keys=>keys.length===31));
  assert.deepEqual(await page.evaluate(()=>window.__maoIconImageReads),[],'opening original icon archive must not load desktop bitmap bytes');
  const catalog = page.locator('#desktopIconList [data-icon-item]:visible');
  assert.equal(await catalog.count(),31,'one visible replace row per real ordinary desktop app');
  assert.deepEqual(await catalog.locator('.icon-index').allTextContents(),Array.from({length:31},(_,i)=>String(i+1).padStart(2,'0')));
  for(const name of ['通讯录','动态','桌面','我的','聊天美化'])assert.equal(await page.locator('#desktopIconList [data-icon-item="'+name+'"]:visible').count(),0,'no false desktop replacement: '+name);
  assert.equal(await page.locator('[data-icon-item="管理中心"]').count(), 0);
  const feedback = page.locator('[data-mao-icon-feedback]');
  const picker = page.locator('[data-mao-icon-files]');
  const apply = page.locator('[data-mao-icon-apply]');
  // Preserve the old signed + button and its image/ZIP input. The new
  // review is intentionally a separate action, not a replacement of +.
  const oldChooserEvent = page.waitForEvent('filechooser');
  await page.locator('#iconImportButton').tap();
  const oldChooser = await oldChooserEvent;
  assert.equal(await oldChooser.element().getAttribute('id'), 'iconItemFile');
  assert.equal(await oldChooser.element().getAttribute('accept'), 'image/*,.zip');
  assert.equal(oldChooser.isMultiple(), false);
  await oldChooser.setFiles([]);
  await picker.setInputFiles([img('app_wallet.png'), img('记账.png'), img('untitled.png')]);
  await page.getByLabel('untitled.png 对应的应用').waitFor();
  assert.equal(await page.getByLabel('untitled.png 对应的应用').inputValue(), '');
  assert.equal(await page.getByLabel('app_wallet.png 对应的应用').inputValue(), 'app_wallet');
  assert.equal(await page.getByLabel('记账.png 对应的应用').inputValue(), 'app_finance');
  assert.equal(await readIcon('app_wallet'), '', 'preview must never write automatically');
  await page.getByLabel('untitled.png 对应的应用').selectOption('app_wallet');
  assert.ok(await apply.isDisabled(), 'a duplicate selected target must block the batch');
  await page.getByLabel('untitled.png 对应的应用').selectOption('');
  if (process.env.REVIEW_SCREENSHOT) await page.screenshot({ path: process.env.REVIEW_SCREENSHOT });
  await realApplyTap();
  await feedback.filter({ hasText: '已应用 2 项' }).waitFor().catch(async error => {
    console.log('Apply status:', await feedback.textContent());
    throw error;
  });
  assert.ok((await readIcon('app_wallet')).startsWith('data:image/jpeg'));
  assert.ok((await readIcon('app_finance')).startsWith('data:image/jpeg'));
  assert.equal(await readIcon('app_music'), '');
  const geometry = await flags();
  assert.ok(geometry.scroll <= geometry.viewport + 1, 'settings overflows horizontally');
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });
  await open('/index.html');
  await page.waitForFunction(()=>document.querySelector('[data-drag="app_wallet"] .app-icon')?.style.backgroundImage.includes('data:image/jpeg'));
  await iconSettings();
  await target('聊天').waitFor();
  await target('聊天').tap();
  await feedback.filter({ hasText: '「聊天」已恢复默认图标' }).waitFor({ state: 'attached' });
  assert.equal(await readIcon('app_chat'), '');
  assert.equal(await page.evaluate(() => localStorage.getItem('home_icon_img_app_chat')), null);
  await target('钱包').tap();
  await feedback.filter({ hasText: '「钱包」已恢复默认图标' }).waitFor({ state: 'attached' });
  assert.equal(await readIcon('app_wallet'), '');
  assert.ok(await readIcon('app_finance'), 'restore must not touch other icons');
  const row = page.locator('[data-icon-item="记账"]');
  const chooser = page.waitForEvent('filechooser');
  await row.tap();
  await (await chooser).setFiles(img('single.png'));
  await page.locator('#desktopIconGlass.open [data-icon-glass-save]').tap();
  await page.getByText('「记账」桌面图标已替换', { exact: true }).waitFor();
  const financeBeforeMaterialPreview = await readIcon('app_finance');
  const material = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const surface = canvas.getContext('2d');
    surface.fillStyle = '#151515';
    surface.fillRect(0, 0, 24, 24);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const materialChooserEvent = page.waitForEvent('filechooser');
  await page.locator('#iconImportButton').tap();
  await (await materialChooserEvent).setFiles({
    name: 'legacy-material.png', mimeType: 'image/png', buffer: Buffer.from(material, 'base64')
  });
  await page.getByText(/legacy-material.png；仅本页预览/).waitFor();
  await page.waitForTimeout(200);
  assert.equal(await readIcon('app_finance'), financeBeforeMaterialPreview, 'the signed + is a preview and must not reuse the previous single-row target');
  await open('/index.html');
  await page.evaluate(() => window.MAOMAORefreshCustomIcons());
  assert.equal(await page.locator('[data-drag="app_chat"] .app-icon svg').first().evaluate(el => el.outerHTML.replace(' style=""', '')), original.replace(' style=""', ''));
  // Icons load when their own page is visible; do not require page 2 bytes while still on page 1.
  await page.locator('.page-dots .dot[data-page="1"]').tap();
  await page.waitForFunction(()=>document.querySelector('.page-dots .dot.active')?.dataset.page==='1');
  await page.waitForFunction(()=>document.querySelector('[data-drag="app_finance"] .app-icon')?.style.backgroundImage.includes('data:image/jpeg'));
  await iconSettings();
  const ids = await page.locator('.mao-icon-line button[aria-label^="恢复"]').evaluateAll(rows =>
    rows.map(row => row.getAttribute('aria-label').slice(2, -4)));
  assert.equal(ids.length, 31, 'ordinary account has 31 active customisable entries after merging the old shortcut');
  assert.ok(!ids.includes('聊天美化') && ids.includes('美化工作台'));
  const legacyIcon=await page.evaluate(async png=>{const v='data:image/png;base64,'+png;await MAOMAOWallpaperStore.saveByKey('home_icon_img_app_beauty',v);return v;},png);
  await picker.setInputFiles(ids.map(name => img(name + '.png')));
  await apply.filter({ hasText: '应用 31 项' }).waitFor();
  await realApplyTap();
  await feedback.filter({ hasText: '已应用 31 项' }).waitFor({ timeout: 25000 });
  assert.equal(await page.locator('.mao-icon-line button[aria-label^="恢复"]:visible').count(), 31);
  assert.equal(await readIcon('app_beauty'),legacyIcon,'merged hidden historical icon is not overwritten');
  const prior = await readIcon('app_chat');
  const corrupt = { name: '聊天.png', mimeType: 'image/png', buffer: Buffer.from('invalid PNG fixture') };
  await picker.setInputFiles([corrupt, img('音乐.png')]);
  await apply.filter({ hasText: '应用 2 项' }).waitFor();
  await realApplyTap();
  await feedback.filter({ hasText: '原有图标未替换' }).waitFor();
  assert.equal(await readIcon('app_chat'), prior, 'failed batch must not partially overwrite an existing icon');
  const desktopPath = server.origin + '/index.html';
  let catalogHold;
  await ctx.route(desktopPath, async route => {
    if (route.request().resourceType() !== 'document' && catalogHold) {
      const active = catalogHold;
      active.started();
      await active.wait;
    }
    return route.continue();
  });
  async function delayedArchive(marker) {
    let started, release;
    const observed = new Promise(resolve => { started = resolve; });
    const wait = new Promise(resolve => { release = resolve; });
    catalogHold = { started, wait };
    await page.goto(server.origin + settings + '&testcase=' + marker, { waitUntil: 'domcontentloaded' });
    await page.locator('#iconsPage.active').waitFor();
    await Promise.race([observed, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(Error('desktop catalog request never started')), 8000);
      timer.unref?.();
    })]);
    return release;
  }
  const releaseRepick = await delayedArchive('repick');
  try {
    await picker.setInputFiles(img('聊天.png'));
    const chooserAgain = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '批量上传', exact: true }).tap();
    await (await chooserAgain).setFiles(img('记账.png'));
  } finally { catalogHold = null; releaseRepick(); }
  await page.getByLabel('记账.png 对应的应用').waitFor();
  assert.equal(await page.getByLabel('记账.png 对应的应用').inputValue(), 'app_finance');
  assert.equal(await page.locator('.mao-icon-review-row').count(), 1, 'only latest selection may render after catalog returns');
  assert.equal(await page.getByLabel('聊天.png 对应的应用').count(), 0);
  const releaseCancel = await delayedArchive('cancel');
  try {
    await picker.setInputFiles(img('聊天.png'));
    // File dialog cancellation itself has no Playwright API; dispatch the
    // standard native event while the real catalog GET remains blocked.
    await picker.dispatchEvent('cancel');
    await feedback.filter({ hasText: '批量预览已取消' }).waitFor();
    const received = page.waitForResponse(response => response.url() === desktopPath);
    catalogHold = null; releaseCancel();
    await received;
    await page.locator('[data-icon-item="记账"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.mao-icon-review-row').count(), 0, 'a cancelled selection must not reappear');
    assert.equal(await page.locator('#iconsPage .mao-icon-review').isVisible(), false);
    assert.equal(await readIcon('app_chat'), prior, 'stale/cancelled picks must not write');
  } finally { catalogHold = null; releaseCancel(); }
  await open('/settings/icon-settings.html');
  await page.locator('#iconList .icon-name').first().waitFor();
  assert.equal(await page.locator('#iconList .icon-name').filter({ hasText: '管理中心' }).count(), 0);
  // Synthetic creator fixture, same role metadata the existing Worker adds
  // after authentication. Do not make a real provider or owner session.
  await ctx.route(server.origin + '/settings/icon-settings.html?fixture=creator', async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(/<head>/i, '<head><meta name="mao-account-role" content="super_admin">')
    });
  });
  await open('/settings/icon-settings.html?fixture=creator');
  await page.locator('#iconList .icon-name').filter({ hasText: '管理中心' }).waitFor();
  console.log('PASS delayed catalog: reselect, cancel, and old archive role visibility');
  console.log('PASS Settings icon archive: desktop catalogue, bulk review and confirmation, unmatched and duplicate safety, single replace, current and legacy restore, launcher refresh, ' + (apple ? 'WebKit' : 'Chromium'));
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  if (profile) await rm(profile, { recursive: true, force: true });
  await server.close();
}
