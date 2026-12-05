#!/usr/bin/env node
/*
 * ARCH-003 V2.0 / UI-000 — real-browser entry audit.
 *
 * The 106 HTML build candidates come from the existing Vite entry discovery.
 * This tool deliberately does not redefine them as user-reachable pages.
 * It records runtime evidence and leaves reachability/access role explicit.
 *
 * Usage:
 *   node tools/ui-audit/runtime-audit.mjs --base=http://127.0.0.1:4173 \
 *     --sha=<candidate> --out=artifacts/ui-audit [--viewport=390x844]
 *     [--only=index.html,settings/settings.html] [--no-screenshots]
 *
 * No credentials are injected and no real conversation is read. Each context
 * starts empty; network requests are logged by URL only. Dangerous maintenance
 * pages are navigated read-only without clicking destructive controls.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
function arg(name, fallback = null) {
  const prefix = '--' + name + '=';
  const hit = process.argv.slice(2).find(x => x.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}
const base = arg('base', 'http://127.0.0.1:4173').replace(/\/$/, '');
const out = path.resolve(arg('out', 'artifacts/ui-audit'));
const sha = arg('sha', 'NOT_RECORDED');
const timeout = Number(arg('timeout', '12000'));
const viewportSpec = arg('viewport', '390x844');
const [width, height] = viewportSpec.split('x').map(Number);
if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) throw new Error('Invalid --viewport');
const only = arg('only') ? new Set(arg('only').split(',').map(x => x.trim()).filter(Boolean)) : null;
const screenshots = arg('screenshots', '1') !== '0';
fs.mkdirSync(out, { recursive: true });

// Keep this list in sync with vite.config.js exclusions. It is a measurement
// inventory, not a claim that all these URLs are public/user-reachable.
const html = [];
function collect(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'dist', '.wrangler', 'tests', 'test-results'].includes(entry.name)) continue;
    if (!prefix && ['worker', 'scripts'].includes(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(abs, prefix + entry.name + '/');
    else if (entry.name.endsWith('.html')) html.push(prefix + entry.name);
  }
}
collect(root);
const pages = html.sort().filter(p => !only || only.has(p));
if (!pages.length) throw new Error('No HTML candidates selected');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block'
});
await context.addInitScript(() => {
  // Explicitly synthetic, non-authenticated audit context. Do not seed roles
  // or messages: pages that require them must report their empty/blocked state.
  try { localStorage.setItem('maomao_ui_audit_synthetic', '1'); } catch {}
  window.__maoAuditErrors = [];
  addEventListener('error', e => window.__maoAuditErrors.push(String(e.message || e.error || 'error')));
  addEventListener('unhandledrejection', e => window.__maoAuditErrors.push('rejection: ' + String(e.reason?.message || e.reason || 'unknown')));
});

const results = [];
for (let i = 0; i < pages.length; i++) {
  const sourcePath = pages[i];
  const started = Date.now();
  const page = await context.newPage();
  const pageErrors = [];
  const failedRequests = [];
  page.on('pageerror', e => pageErrors.push(String(e.message || e)));
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText || 'failed';
    if (!/ERR_ABORTED|net::ERR_ABORTED/.test(failure)) {
      failedRequests.push(`${request.url().slice(0, 180)} :: ${failure}`);
    }
  });
  let status = 'PASS', category = 'rendered', metrics = null, error = null;
  try {
    const response = await page.goto(`${base}/${sourcePath}`, { waitUntil: 'domcontentloaded', timeout });
    if (!response || response.status() >= 400) throw new Error(`HTTP ${response?.status()}`);
    await page.waitForTimeout(500);
    await page.waitForLoadState('networkidle', { timeout: 2200 }).catch(() => {});
    metrics = await page.evaluate(() => {
      const de = document.documentElement, body = document.body;
      const visible = [...document.querySelectorAll('body *')].filter(el => {
        const style = getComputedStyle(el), rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0 &&
          rect.width > 0 && rect.height > 0;
      });
      const overflow = visible.filter(el => {
        const style = getComputedStyle(el), rect = el.getBoundingClientRect();
        if (style.position === 'fixed' && Number(style.zIndex) < 0) return false;
        // Off-canvas drawers and horizontal tracks can intentionally extend
        // beyond the viewport without making the document scrollable.
        return rect.right > innerWidth + 2 || rect.left < -2;
      }).slice(0, 12).map(el => ({
        tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 100),
        left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right),
        width: Math.round(el.getBoundingClientRect().width)
      }));
      const interactive = visible.filter(el => ['BUTTON','A','INPUT','TEXTAREA','SELECT'].includes(el.tagName) ||
        el.getAttribute('role') === 'button');
      const smallTargets = interactive.filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 36 || r.height < 36);
      }).length;
      const fontSizes = visible.map(el => parseFloat(getComputedStyle(el).fontSize)).filter(Number.isFinite);
      const text = (body?.innerText || '').trim();
      return {
        title: document.title,
        viewportMeta: document.querySelector('meta[name="viewport"]')?.content || null,
        bodyTextLength: text.length, bodyTextStart: text.slice(0, 140),
        scrollWidth: de.scrollWidth, clientWidth: de.clientWidth,
        scrollHeight: de.scrollHeight, clientHeight: de.clientHeight,
        innerWidth, innerHeight,
        visualViewport: visualViewport ? { width: visualViewport.width, height: visualViewport.height } : null,
        documentHorizontalOverflow: de.scrollWidth > de.clientWidth + 2 || (body?.scrollWidth || 0) > de.clientWidth + 2,
        offscreenVisibleNodes: overflow,
        fixed: visible.filter(el => getComputedStyle(el).position === 'fixed').slice(0, 20).map(el => {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return { tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 80),
            z: s.zIndex, top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
        }),
        smallTargets, interactiveCount: interactive.length,
        minFont: fontSizes.length ? Math.min(...fontSizes) : null,
        bodyZoom: body ? getComputedStyle(body).zoom : null,
        app: de.dataset.app || body?.dataset.app || null,
        runtimeErrors: window.__maoAuditErrors || []
      };
    });
    if (metrics.documentHorizontalOverflow) { status = 'FAIL'; category = 'document-horizontal-overflow'; }
    else if (metrics.offscreenVisibleNodes.length) { status = 'REVIEW'; category = 'offscreen-nodes-need-owner-review'; }
    if (metrics.bodyTextLength < 10 && metrics.interactiveCount === 0) {
      status = 'REVIEW'; category += '+blank-or-shell-only';
    }
    const runtimeErrors = [...new Set([...pageErrors, ...metrics.runtimeErrors])];
    if (runtimeErrors.length) { status = 'FAIL'; category += '+runtime-error'; }
    if (screenshots) {
      const safeName = sourcePath.replace(/[\/.]/g, '_');
      await page.screenshot({ path: path.join(out, safeName + '.png'), fullPage: false, timeout: 5000 }).catch(() => {});
    }
  } catch (e) {
    status = 'BLOCKED'; category = 'navigation-or-runtime'; error = String(e.message || e).slice(0, 800);
  }
  results.push({
    pageId: crypto.createHash('sha1').update(sourcePath).digest('hex').slice(0, 10),
    appId: sourcePath.split('/')[0] === sourcePath ? 'desktop' : sourcePath.split('/')[0],
    sourcePath, route: '/' + sourcePath, accessRole: 'UNVERIFIED', reachability: 'UNVERIFIED',
    featureMap: 'INHERITED_UI000_CANDIDATE_LIST', shellStatus: 'UNVERIFIED',
    baselineSHA: sha, status, category, viewports: [viewportSpec], deviceEvidence: ['chromium-emulation-not-real-device'],
    testEvidence: [`${sourcePath}@${viewportSpec}`], metrics,
    pageErrors: [...new Set(pageErrors)].slice(0, 10),
    failedRequests: [...new Set(failedRequests)].slice(0, 8), error,
    durationMs: Date.now() - started
  });
  console.log(`${i + 1}/${pages.length} ${status} ${sourcePath} ${category}`);
  await page.close();
}
await browser.close();
const report = {
  schema: 'maomao-ui-runtime-audit/v1', base, candidateSHA: sha,
  generatedAt: new Date().toISOString(), viewport: viewportSpec,
  evidenceBoundary: 'Chromium first-load only; not user-reachable denominator, functional pass or real-device evidence.',
  total: results.length,
  counts: results.reduce((acc, r) => (acc[r.status] = (acc[r.status] || 0) + 1, acc), {}),
  results
};
fs.writeFileSync(path.join(out, `ui-runtime-${width}x${height}.json`), JSON.stringify(report, null, 2));
console.log('SUMMARY', JSON.stringify(report.counts), 'OUT', out);
