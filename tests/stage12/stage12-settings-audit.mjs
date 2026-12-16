// Stage 12 global settings 01-13 mobile geometry audit.
// Env: STAGE12_BASE (default http://127.0.0.1:4188). Args: outDir, viewportsJson.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.STAGE12_BASE || process.env.STAGE11_BASE || 'http://127.0.0.1:4188';
const OUT = process.argv[2] || 'D:/MAOMAO/cache/stage12-settings-audit';
const VIEWPORTS = JSON.parse(process.argv[3] || '[[320,568],[360,800],[375,812],[390,844],[414,896],[430,932]]');
fs.mkdirSync(OUT, { recursive: true });

const SEED = {
  myProfile: JSON.stringify({ name: '阿毛', nickname: '阿毛' }),
  api_settings: JSON.stringify({ apiKey: '', baseUrl: '', model: '' })
};

async function auditScreen(page, idx) {
  return page.evaluate((idx) => {
    function visible(el) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
    }
    const pad = String(idx + 1).padStart(2, '0');
    const host = document.querySelector(`.v9-shadow-host[data-v9-page="${pad}"]`);
    const result = { idx: idx + 1, found: !!host };
    if (!host) return result;
    const hr = host.getBoundingClientRect();
    result.host = { l: Math.round(hr.left), t: Math.round(hr.top), w: Math.round(hr.width), h: Math.round(hr.height), b: Math.round(hr.bottom) };
    result.docSW = document.documentElement.scrollWidth;
    result.bodySW = document.body.scrollWidth;
    const root = host.shadowRoot;
    result.hostSW = host.scrollWidth;
    if (!root) {
      result.shadowMissing = true;
      return result;
    }
    const scroller = root.querySelector('.v9-page, .page, .screen, main, .content, .settings-body, .panel-body');
    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      result.scroller = { cls: String(scroller.className).slice(0, 80), l: Math.round(sr.left), t: Math.round(sr.top), w: Math.round(sr.width), h: Math.round(sr.height), b: Math.round(sr.bottom), sw: scroller.scrollWidth, cw: scroller.clientWidth };
    }
    const offenders = [];
    const nodes = root.querySelectorAll('*');
    for (const el of nodes) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const visibleLeft = Math.max(r.left, 0);
      const visibleRight = Math.min(r.right, innerWidth);
      if (visibleRight - visibleLeft < 2) continue;
      if (r.left < -1 || r.right > innerWidth + 1) {
        // Internal horizontal scrollers may intentionally contain off-screen cards;
        // record only leaf-ish controls/text to avoid flagging every track child.
        if (el.children.length <= 3) {
          offenders.push({ tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 70), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) });
        }
      }
      if (offenders.length >= 12) break;
    }
    result.horizontalOffenders = offenders;
    return result;
  }, idx);
}

const browser = await chromium.launch({ headless: true });
const results = [];
for (const [width, height] of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await context.addInitScript((seed) => {
    try {
      if (!sessionStorage.getItem('__stage12_settings_seed')) {
        sessionStorage.setItem('__stage12_settings_seed', '1');
        for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
      }
    } catch (_) {}
  }, SEED);
  const page = await context.newPage();
  const errors = [];
  const badResponses = [];
  page.on('pageerror', e => errors.push('pageerror:' + e.message.slice(0, 220)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console:' + m.text().slice(0, 180)); });
  page.on('response', response => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${new URL(response.url()).pathname}`.slice(0, 220));
  });

  for (let idx = 0; idx < 13; idx++) {
    let item = { width, height, idx: idx + 1, errors: [], badResponses: [] };
    try {
      await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(500);
      const row = page.locator(`.lp-item[data-idx="${idx}"]`);
      await row.click({ timeout: 5000 });
      await page.waitForTimeout(650);
      item.audit = await auditScreen(page, idx);
      item.url = page.url();
      await page.screenshot({ path: path.join(OUT, `${width}x${height}-settings-${String(idx + 1).padStart(2, '0')}.png`), fullPage: false });
    } catch (error) {
      item.error = String(error).slice(0, 300);
      try { await page.screenshot({ path: path.join(OUT, `${width}x${height}-settings-${String(idx + 1).padStart(2, '0')}-ERR.png`) }); } catch (_) {}
    }
    item.errors = errors.splice(0, 6);
    item.badResponses = [...new Set(badResponses.splice(0, 10))];
    results.push(item);
    const a = item.audit || {};
    const bad = item.error || a.shadowMissing || (a.docSW || 0) > width + 1 || (a.horizontalOffenders || []).length > 0 || item.errors.some(x => x.startsWith('pageerror:'));
    console.log(`${bad ? 'ISSUE' : 'OK   '} ${width} settings-${String(idx + 1).padStart(2, '0')} docSW=${a.docSW} host=${JSON.stringify(a.host)} offenders=${(a.horizontalOffenders || []).length} errs=${item.errors.length}${item.error ? ' ' + item.error : ''}`);
  }
  await context.close();
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
const issueCount = results.filter(r => r.error || r.audit?.shadowMissing || (r.audit?.docSW || 0) > r.width + 1 || (r.audit?.horizontalOffenders || []).length || r.errors.some(e => e.startsWith('pageerror:'))).length;
console.log(`STAGE12_SETTINGS_AUDIT total=${results.length} issues=${issueCount} out=${OUT}`);
process.exit(issueCount ? 2 : 0);
