import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const port = Number(process.env.SETTINGS_HOME_QA_PORT || 34926);
const base = process.env.BASE_URL || 'http://127.0.0.1:' + port + '/';
const root = new URL(base);
if (root.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(root.hostname)) {
  throw new Error('Only a local Vite preview is allowed');
}

let server = null;
let browser = null;
try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [
      new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'
    ], { stdio: 'ignore' });
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if (server.exitCode !== null) throw new Error('Vite preview exited');
      try {
        const response = await fetch(new URL('settings/settings.html', base), {
          signal: AbortSignal.timeout(650)
        });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 160));
    }
    assert.ok(ready, 'Vite preview must be running');
  }

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block'
    });
    await context.route('**/*', route =>
      route.request().url().startsWith(root.origin + '/') ? route.continue() : route.abort()
    );

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(new URL('settings/settings.html', base).href);
      await page.locator('.settings-content').waitFor({ state: 'visible' });
      await page.waitForFunction(() => document.querySelectorAll('#backupModuleSelect option').length >= 5);

      const initial = await page.evaluate(() => {
        const content = document.querySelector('.settings-content');
        const footer = document.querySelector('.settings-footnote');
        const groupTitles = Array.from(content.querySelectorAll(':scope > .group-title'), el => el.textContent.trim());
        const rows = Array.from(content.querySelectorAll('.settings-card .menu-row'));
        return {
          title: document.querySelector('.header-title')?.textContent.trim(),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth ||
            content.scrollWidth > content.clientWidth,
          groupTitles,
          footerIsLast: content.lastElementChild === footer,
          dataRowsBeforeFooter:
            document.querySelector('#rowImportModule').compareDocumentPosition(footer) &
              Node.DOCUMENT_POSITION_FOLLOWING ? true : false,
          rowHeights: rows.map(row => row.getBoundingClientRect().height),
          selectWidth: document.querySelector('#backupModuleSelect').getBoundingClientRect().width
        };
      });

      assert.equal(initial.title, '设置');
      assert.equal(initial.horizontalOverflow, false, 'no horizontal overflow at ' + width);
      assert.deepEqual(initial.groupTitles, ['账号', '智能服务', '聊天与关系', '外观与系统', '数据管理', '开发者选项']);
      assert.equal(initial.footerIsLast, true, 'security notes stay at the end');
      assert.equal(initial.dataRowsBeforeFooter, true, 'all backup actions precede explanatory text');
      assert.ok(initial.rowHeights.every(height => height >= 45 && height <= 72), 'menu rows share a compact rhythm');
      assert.ok(initial.selectWidth >= 100, 'module selector remains usable');

      await page.locator('#backupModuleSelect').selectOption('chats');
      assert.equal(await page.locator('#backupModuleSelect').inputValue(), 'chats');

      await page.locator('#dark-mode-toggle + .slider').click();
      assert.equal(await page.locator('html').evaluate(el => el.classList.contains('dark')), true);
      await page.locator('#dark-mode-toggle + .slider').click();
      assert.equal(await page.locator('html').evaluate(el => el.classList.contains('dark')), false);

      const monitorRow = page.locator('label.menu-row.phone-api-monitor-setting');
      await monitorRow.click();
      assert.equal(await page.evaluate(() => localStorage.getItem('phone_api_monitor_enabled_v1')), '1');
      await monitorRow.click();
      assert.equal(await page.evaluate(() => localStorage.getItem('phone_api_monitor_enabled_v1')), '0');

      await page.locator('.settings-footnote').scrollIntoViewIfNeeded();
      const footerVisible = await page.locator('.settings-footnote').evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
      });
      assert.equal(footerVisible, true);
      assert.deepEqual(errors, []);
      console.log('SETTINGS_HOME_CHROMIUM_VIEWPORT_PASS:' + width);
    } finally {
      await page.close();
      await context.close();
    }
  }
} finally {
  if (browser) await browser.close();
  if (server) server.kill('SIGTERM');
}
