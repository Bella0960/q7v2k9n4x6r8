/**
 * V19 增量收尾｜ME 页「07 个人功能」编号间距最小回归。
 *
 * 背景：总控 #10 评论 7615776941 仅授权处理该处数字间距。
 * 折叠 summary 的前导编号原先沿用 8px 右距，与同组内层行（gap:10px）
 * 及外层条目尾编号（margin-left:10px）不一致，视觉上编号贴字。
 * 修复为前导编号单独 10px，不重排 markup、不改其它条目。
 *
 * 运行：node --test tests/profile-me-personal-spacing.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const profile = readFileSync(new URL('../profile/profile.html', import.meta.url), 'utf8');

test('ME personal summary leading number keeps the 10px sibling spacing', () => {
  assert.match(
    profile,
    /\.archive-me-personal summary span>small:first-child\{margin-right:10px\}/,
    'leading 07 must use the same 10px gap as sibling rows'
  );
});

test('ME personal summary markup keeps the number leading and text intact', () => {
  assert.match(
    profile,
    /<summary><span><small>07<\/small>个人功能 <small>PERSONAL<\/small><\/span><b>\+<\/b><\/summary>/,
    'summary structure must not be rearranged'
  );
});

test('inner personal rows and trailing link numbers keep their original 10px spacing', () => {
  assert.match(profile, /\.archive-me-personal-rows a,\.archive-me-personal-rows button\{display:flex;align-items:baseline;gap:10px;/);
  assert.match(profile, /\.archive-me-link small\{font:8px 'Courier New',monospace;margin-left:10px;color:#aaa\}/);
});
