import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const css = readFileSync(resolve(root, 'settings/css/settings.css'), 'utf8');
// V9 R3 签收后 settings/settings.html 为 System Terminal 单 DOM 版；
// 旧版设置（状态栏/API 表单/备份入口）真实功能保留在 backup-center.html，由本组旧契约继续守护。
const html = readFileSync(resolve(root, 'settings/backup-center.html'), 'utf8');
const compact = css.slice(css.lastIndexOf('/* Settings home only: compact header'));

test('Settings uses a native status bar without an extra simulated top strip', () => {
  assert.match(html, /<body class="settings-home">/);
  assert.doesNotMatch(html, /<div class="status-bar">/, 'no fake status strip, including nested API view');
  assert.match(compact, /body\.settings-home \.phone-mockup > \.status-bar/);
  assert.ok(compact, 'compact Settings styles should exist');
  assert.match(compact, /\.phone-mockup\s*>\s*\.status-bar\s*\{\s*display:\s*none\s*!important\s*;?\s*\}/);
  assert.match(html, /<header class="header">/);
  assert.match(html, /<h1 class="header-title">Settings<\/h1>/);
});

test('Settings back button and title are side by side in compact header', () => {
  assert.match(compact, /\.phone-mockup\s*>\s*\.header\s+\.header-left\s*\{[^}]*flex-direction:\s*row\s*;/s);
  assert.match(compact, /\.phone-mockup\s*>\s*\.header\s*\{[^}]*min-height:\s*56px\s*;/s);
  assert.match(compact, /\.phone-mockup\s*>\s*\.header\s*\{[^}]*env\(safe-area-inset-top/s);
  assert.doesNotMatch(compact, /\.header-left\s*\{[^}]*flex-direction:\s*column/s);
});

test('Settings remains a working scrollable menu with existing routes and account row', () => {
  assert.match(css, /\.content\s*\{[^}]*overflow-y:\s*auto\s*;/s);
  for (const fragment of ['class="menu-row user-row"', "window.location.href='settings.html?page=05'", "window.location.href='settings.html?page=05&sub=icon-manager'", 'id="rowExportData"', 'id="rowImportData"']) {
    assert.ok(html.includes(fragment), 'existing entry missing: ' + fragment);
  }
  assert.match(compact, /\.phone-mockup\s*>\s*\.content\s+\.menu-row\s*\{/);
});

test('Settings compact overrides stay scoped, while the nested API header also stays compact', () => {
  assert.match(compact, /#api-panel > \.header \{/);
  assert.match(compact, /\.phone-mockup\s*>\s*\.header/);
  assert.match(compact, /\.phone-mockup\s*>\s*\.content/);
  assert.doesNotMatch(compact, /(^|\n)\s*\.header\s*\{/);
  assert.doesNotMatch(compact, /(^|\n)\s*\.content\s*\{/);
});
