#!/usr/bin/env node
/* UI-001 deterministic design lock + intentional-change red-light check. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';
import pixelmatchModule from 'pixelmatch';
const pixelmatch = pixelmatchModule.default || pixelmatchModule;
import { PNG } from 'pngjs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => process.argv.includes('--' + name) ? process.argv[process.argv.indexOf('--' + name) + 1] : fallback;
const base = arg('base', 'http://127.0.0.1:4173').replace(/\/$/, '');
const out = path.resolve(arg('out', 'artifacts/design-freeze'));
const mode = process.argv.includes('--verify') ? 'verify' : process.argv.includes('--probe-font') ? 'probe' : 'record';
const sha = arg('sha', 'NOT_RECORDED');
const viewports = [[375, 812], [390, 844], [430, 932]];
const targets = [
  { appId: 'settings', sourcePath: 'settings/settings.html', allowedThemes: ['light'] },
  { appId: 'chat', sourcePath: 'chat/chat/chat.html', allowedThemes: ['default'] },
  { appId: 'forum', sourcePath: 'forum/forum.html', allowedThemes: ['forum-default'] }
];
fs.mkdirSync(out, { recursive: true });
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const lockPath = path.join(root, 'tests/visual/design.lock.json');
let lock = mode !== 'record' && fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : null;
if (mode !== 'record' && !lock) throw new Error('Missing tests/visual/design.lock.json');

const browser = await chromium.launch({ headless: true });
const records = [];
for (const target of targets) {
  for (const [width, height] of viewports) {
    const key = `${target.appId}:${width}x${height}`;
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block', reducedMotion: 'reduce'
    });
    await context.addInitScript(() => {
      try {
        localStorage.setItem('maomao_ui_audit_synthetic', '1');
        localStorage.setItem('settings_statusbar', '0');
      } catch {}
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${base}/${target.sourcePath}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => document.fonts?.ready || Promise.resolve()).catch(() => {});
    if (mode === 'probe' && target.appId === 'settings' && width === 390) {
      await page.addStyleTag({ content: '.menu-title{font-size:17px !important}' });
    }
    const snapshot = await page.evaluate(() => {
      const selectors = ['.header', '.header-title', '.settings-content', '.group-title', '.settings-card',
        '.menu-row', '.menu-title', '.phone-mockup', '.forum-app', '.chat-header', '.r91-home'];
      const styles = {};
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        styles[selector] = {
          fontSize: s.fontSize, lineHeight: s.lineHeight, fontFamily: s.fontFamily,
          color: s.color, background: s.backgroundColor, borderRadius: s.borderRadius,
          paddingTop: s.paddingTop, paddingRight: s.paddingRight, paddingBottom: s.paddingBottom,
          paddingLeft: s.paddingLeft, height: Math.round(r.height * 100) / 100,
          width: Math.round(r.width * 100) / 100
        };
      }
      return { title: document.title, styles, bodyClass: document.body.className };
    });
    const screenshot = await page.screenshot({ fullPage: false, animations: 'disabled', caret: 'hide' });
    const screenshotHash = hash(screenshot);
    const styleHash = hash(JSON.stringify(snapshot));
    const screenshotPath = path.join(out, `${target.appId}-${width}.png`);
    const baselinePath = path.join(out, 'baseline', `${target.appId}-${width}.png`);
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    if (mode === 'record' || !fs.existsSync(baselinePath)) fs.writeFileSync(baselinePath, screenshot);
    fs.writeFileSync(screenshotPath, screenshot);
    const previous = lock?.targets?.[target.appId]?.variants?.[`${width}x${height}`];
    let pixelDifferenceRatio = null;
    if (previous && fs.existsSync(baselinePath) && mode !== 'record') {
      const before = PNG.sync.read(fs.readFileSync(baselinePath));
      const after = PNG.sync.read(screenshot);
      if (before.width === after.width && before.height === after.height) {
        const diff = new PNG({ width: before.width, height: before.height });
        const pixels = pixelmatch(before.data, after.data, diff.data, before.width, before.height, { threshold: 0.1 });
        pixelDifferenceRatio = pixels / (before.width * before.height);
        if (pixelDifferenceRatio > (lock.screenshotDifferenceThreshold || 0.002)) {
          fs.writeFileSync(path.join(out, `${target.appId}-${width}.diff.png`), PNG.sync.write(diff));
        }
      } else pixelDifferenceRatio = 1;
    }
    const diff = previous ? {
      screenshotChanged: pixelDifferenceRatio === null ? previous.screenshotHash !== screenshotHash : pixelDifferenceRatio > (lock.screenshotDifferenceThreshold || 0.002),
      pixelDifferenceRatio,
      stylesChanged: previous.styleHash !== styleHash
    } : null;
    records.push({ ...target, viewport: `${width}x${height}`, key, screenshotHash, styleHash, snapshot, errors, diff });
    console.log(mode, key, diff ? JSON.stringify(diff) : 'recorded', errors.length ? 'ERRORS' : '');
    await context.close();
  }
}
await browser.close();

if (mode === 'record') {
  const next = {
    schema: 'maomao-design-lock/v1',
    status: 'CANDIDATE_BASELINE_NOT_OWNER_APPROVED',
    sourceSHA: sha,
    recordedAt: new Date().toISOString(),
    environment: 'Chromium; DPR1; reduced-motion; empty synthetic storage; service workers blocked',
    screenshotDifferenceThreshold: 0.002,
    thresholdPolicy: 'Initial inherited threshold. Changes require owner approval and preserved comparison artifacts.',
    approval: { chatV11: 'INHERITED_PROTECTION_NOT_PIXEL_REAPPROVED', forum: 'INHERITED_PROTECTION_NOT_PIXEL_REAPPROVED', settingsUpper: 'CANDIDATE_FROM_20261205_CONFIRMED_DIRECTION' },
    targets: {}
  };
  for (const r of records) {
    next.targets[r.appId] ||= { sourcePath: r.sourcePath, allowedThemes: r.allowedThemes, variants: {} };
    next.targets[r.appId].variants[r.viewport] = { screenshotHash: r.screenshotHash, styleHash: r.styleHash };
  }
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  fs.writeFileSync(lockPath, JSON.stringify(next, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'design-freeze-evidence.json'), JSON.stringify({ lock: next, records }, null, 2));
  console.log('WROTE CANDIDATE LOCK', lockPath);
} else if (mode === 'verify') {
  const changed = records.filter(r => r.diff?.screenshotChanged || r.diff?.stylesChanged || r.errors.length);
  fs.writeFileSync(path.join(out, 'design-verify.json'), JSON.stringify({ sourceSHA: sha, records }, null, 2));
  if (changed.length) {
    console.error('DESIGN REGRESSION', changed.map(r => r.key).join(', '));
    process.exit(2);
  }
  console.log('DESIGN_FREEZE_VERIFY_PASS', records.length);
} else {
  const probe = records.find(r => r.appId === 'settings' && r.viewport === '390x844');
  if (!probe?.diff?.stylesChanged && !probe?.diff?.screenshotChanged) {
    console.error('FONT_PROBE_FAILED: intentional font change did not alter locked evidence');
    process.exit(1);
  }
  console.log('FONT_PROBE_PASS: intentional 17px menu font change is red against baseline');
}
