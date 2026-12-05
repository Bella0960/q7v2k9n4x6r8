import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../settings/settings.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../settings/css/settings-home-editorial.css', import.meta.url), 'utf8');
const main = html.slice(html.indexOf('<main class="content settings-content">'), html.indexOf('</main>'));

test('settings home uses Chinese functional group labels without decorative English captions', () => {
  const headings = Array.from(main.matchAll(/class="group-title"[^>]*>([^<]+)</g), match => match[1].trim());
  assert.deepEqual(headings, ['账号', '智能服务', '聊天与关系', '外观与系统', '数据管理', '开发者选项']);
  assert.doesNotMatch(main, /class="t-en"/);
  assert.doesNotMatch(main, /class="group-title"[^>]*>[A-Z]/);
  assert.match(html, /<h1 class="header-title">设置<\/h1>/);
});

test('all data actions remain available as consistent menu rows before the explanatory footer', () => {
  const ids = ['rowExportData', 'rowImportData', 'backupModuleSelect', 'rowExportModule', 'rowImportModule'];
  for (const id of ids) assert.equal(main.split('id="' + id + '"').length - 1, 1, 'unique control: ' + id);
  const positions = ids.map(id => main.indexOf('id="' + id + '"'));
  assert.deepEqual(positions, positions.slice().sort((a, b) => a - b));
  assert.ok(main.indexOf('class="settings-footnote"') > main.indexOf('id="rowImportModule"'));
  assert.ok(main.indexOf('class="settings-footnote"') > main.indexOf('id="phone-api-monitor-toggle"'));
  assert.match(main, /id="backupModuleSelect" class="settings-module-select"/);
});

test('account, language, dark mode, status bar and developer monitor controls keep their existing IDs', () => {
  for (const id of [
    'settingsAvatar', 'settingsName', 'settingsId', 'chatLangValue',
    'dark-mode-toggle', 'statusbar-toggle', 'phone-api-monitor-setting-title',
    'phone-api-monitor-toggle', 'phone-api-monitor-setting-status',
    'importFileInput', 'importModuleFileInput'
  ]) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, 'unique control: ' + id);
  }
});

test('existing settings routes and backup actions are preserved', () => {
  for (const route of [
    "window.location.href='appearance.html'",
    "window.location.href='icon-settings.html'",
    "window.location.href='font-settings.html'",
    "window.location.href='../chat/call/call-settings.html'",
    "window.location.href='../worldbook/settings/rp-protocol.html'",
    "window.location.href='cloud-push.html'",
    "window.location.href='image-generation.html'",
    "window.location.href='sound-settings.html'",
    "window.location.href='../beauty/beauty.html'"
  ]) assert.ok(html.includes(route), 'route preserved: ' + route);
  assert.ok(html.indexOf('src="js/backup-modules.js"') < html.indexOf('src="js/backup.js"'));
  assert.ok(html.includes('分类恢复不会清空其他模块'));
  assert.ok(html.includes('本机导出成功，不代表云端账号已备份'));
});

test('settings editorial styles stay scoped, responsive and safe-area aware', () => {
  assert.match(css, /body\.settings-home \.phone-mockup > \.content/);
  assert.match(css, /settings-footnote/);
  assert.match(css, /settings-module-select/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /@media \(max-width: 380px\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /backdrop-filter|linear-gradient|radial-gradient/);
});
