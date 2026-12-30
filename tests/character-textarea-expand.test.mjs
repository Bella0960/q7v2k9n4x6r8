import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'worldbook/characters/characters.html'), 'utf8');
const fields = ['editRolePersona', 'editRoleTone', 'editRoleAppearance', 'editRoleStyleKeywords'];

test('四框都有展开按钮且脚本逐一绑定', () => {
  for (const id of fields) {
    assert.match(html, new RegExp(`editor-text-expand[^>]*aria-controls="${id}"`));
    assert.match(html, new RegExp(`\\['${id}',`));
  }
});

test('每框下方生成44px触摸手柄且不遮挡文档流', () => {
  assert.match(html, /\.editor-text-resize-handle \{[^}]*height:44px/);
  assert.match(html, /\.editor-text-resize-handle \{[^}]*touch-action:none/);
  assert.match(html, /insertAdjacentElement\('afterend', handle\)/);
  assert.doesNotMatch(html, /\.editor-text-resize-handle \{[^}]*position:(fixed|absolute)/);
});

test('拖动、双击、键盘与展开按钮同步', () => {
  assert.match(html, /addEventListener\('pointerdown'/);
  assert.match(html, /setPointerCapture\(event\.pointerId\)/);
  assert.match(html, /addEventListener\('dblclick'/);
  assert.match(html, /event\.key === 'ArrowDown'/);
  assert.match(html, /event\.key === 'ArrowUp'/);
  assert.match(html, /toggle\.addEventListener\('click', toggleExpanded\)/);
  assert.match(html, /toggle\.setAttribute\('aria-expanded'/);
  assert.match(html, /handle\.setAttribute\('aria-expanded'/);
});

test('高度有上下限且收起恢复默认', () => {
  assert.match(html, /Math\.min\(520, Math\.round\(window\.innerHeight \* 0\.7\)\)/);
  assert.match(html, /Math\.min\(lim\.max, Math\.max\(lim\.min, height\)\)/);
  assert.match(html, /textarea\.style\.height = ''/);
});
