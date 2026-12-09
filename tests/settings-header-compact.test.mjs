import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const html = readFileSync(resolve(root, 'settings/settings.html'), 'utf8');
const css = readFileSync(resolve(root, 'settings/css/terminal-settings.css'), 'utf8');
const js = readFileSync(resolve(root, 'settings/js/settings-shell.js'), 'utf8');

test('Settings directory exposes exactly seven full-screen modules', () => {
  assert.match(html, /<body class="settings-home settings-terminal">/);
  assert.equal((html.match(/data-open-index="/g) || []).length, 7);
  assert.equal((html.match(/class="terminal-page" data-page="/g) || []).length, 7);
  for (const title of ['账户与安全', 'AI 与连接', '云端与设备', '外观与显示', '对话体验', '数据与备份', '高级工具']) {
    assert.ok(html.includes(title), 'missing settings module: ' + title);
  }
  assert.doesNotMatch(html, /class="side-nav"|class="status-bar"/);
  assert.doesNotMatch(html, /[›→‹←↑↓↗↘]/u, 'settings shell must not show directional arrows');
});

test('Terminal design and navigation preserve the approved interaction model', () => {
  assert.ok(css.includes('left:100px'));
  assert.ok(css.includes('background:rgba(247,247,247,.65)'));
  assert.ok(css.includes('backdrop-filter:blur(24px)'));
  assert.ok(css.includes('scroll-snap-type:x mandatory'));
  assert.ok(css.includes('skewX(-13deg)'));
  assert.ok(js.includes('function openPage('));
  assert.ok(js.includes('function closePages('));
  assert.ok(js.includes('function animateNumber('));
  assert.ok(js.includes('scrollLeft'));
});

test('Existing settings features remain connected to their original pages and stores', () => {
  const routes = [...html.matchAll(/data-route="([^"]+)"/g)].map(match => match[1]);
  assert.ok(routes.length >= 20);
  for (const route of routes) {
    const path = resolve(root, 'settings', route.split('#')[0]);
    assert.ok(existsSync(path), 'missing route target: ' + route);
  }
  for (const id of [
    'api-panel', 'settingsForm', 'profilePills', 'btnProfileNew',
    'rowExportData', 'rowImportData', 'importFileInput',
    'backupModuleSelect', 'rowExportModule', 'rowImportModule',
    'importModuleFileInput', 'dark-mode-toggle', 'statusbar-toggle',
    'homeIndicatorToggle', 'dockNavigationToggle', 'phone-api-monitor-toggle'
  ]) {
    assert.ok(html.includes('id="' + id + '"'), 'missing retained control: ' + id);
  }
  assert.ok(html.includes('js/settings.js'));
  assert.ok(html.includes('js/backup.js'));
  assert.ok(html.includes('js/backup-modules.js'));
  assert.ok(html.includes('account/settings-link.js'));
  assert.ok(html.includes('cloud-push.html'));
});

test('Settings HTML has unique IDs and no fake status strip', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs break real controls');
  assert.doesNotMatch(html, /<div class="status-bar">/);
});
