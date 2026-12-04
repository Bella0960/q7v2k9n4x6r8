import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('R91 runtime parses and loads only through the existing chat beauty layer', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  assert.doesNotThrow(() => new Function(runtime));
  const loader = read('shared/js/chat-beauty.js');
  assert.match(loader, /r91-chat-ui\.js\?v=20261204r91v1/);
  assert.match(runtime, /new URL\('\.\.\/css\/r91-chat-ui\.css\?v=20261204r91v1'/);
  assert.doesNotMatch(runtime, /主题工作台|主题商城/);
  assert.match(runtime, /function isTargetPage/);
  assert.match(runtime, /pathname\.endsWith\('\/chat\.html'\)/);
});

test('default avatar is the original monochrome bunny and photo shortcut uses the white Mao Soft asset', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const bunny = read('assets/avatar-bunny.svg');
  const flower = read('assets/mao-soft/round02/flower-white.svg');
  assert.match(runtime, /avatar-bunny\.svg/);
  assert.match(runtime, /flower-white\.svg/);
  assert.match(bunny, /fill="#e8e8ea"/);
  assert.match(bunny, /fill="#f5f5f6"/);
  const fills = Array.from(bunny.matchAll(/fill="([^"]+)"/g), (match) => match[1]);
  assert.deepEqual(Array.from(new Set(fills)).sort(), ['#555', '#e8e8ea', '#f5f5f6'].sort());
  assert.match(flower, /color="#ffffff"/i);
  assert.match(flower, /fill="currentColor"/i);
  assert.match(runtime, /getElementById\('btn-header-video'\)[\s\S]*?videoButton\.remove\(\)/);
  assert.match(runtime, /plus-item\[data-feat="img"\]/);
});

test('home image slots are empty grey upload placeholders and save only to IndexedDB', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const css = read('shared/css/r91-chat-ui.css');
  const wallpaper = read('shared/js/wallpaper-store.js');
  assert.match(runtime, /今日碎片/);
  assert.match(runtime, /分享时刻/);
  assert.match(runtime, /r91_home_today_fragment_v1/);
  assert.match(runtime, /r91_home_share_moment_v1/);
  assert.match(runtime, /saveByKeyStrict/);
  assert.match(wallpaper, /function saveByKeyStrict/);
  const strictBody = wallpaper.match(/function saveByKeyStrict\([\s\S]*?\n  }/)?.[0] || '';
  assert.ok(strictBody.includes('writeDB'));
  assert.doesNotMatch(strictBody, /localStorage\.setItem/);
  assert.match(css, /--chat-placeholder-surface/);
  assert.match(css, /filter:none!important/);
  assert.doesNotMatch(css, /blur\(/i);
});

test('swipe actions include a restrained red delete action and preserve chat history', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const css = read('shared/css/r91-chat-ui.css');
  assert.match(runtime, /actionButton\('delete', '删除'/);
  assert.match(runtime, /聊天记录和原始数据会保留/);
  assert.match(runtime, /hidden_chat_dialog_ids/);
  assert.match(css, /--chat-danger-soft/);
  assert.match(css, /\.r91-delete-action/);
});

test('contacts get user-created groups only; no default group seed or redundant tagline', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const contacts = read('chat/contacts/contacts.html');
  assert.match(runtime, /contact_groups_v1/);
  assert.match(runtime, /新建分组/);
  assert.match(runtime, /未分组/);
  assert.match(runtime, /把重要的人放进自己的分组/);
  assert.doesNotMatch(contacts, /把重要的人放进自己的分组/);
});

test('profile cover remains a clear grey upload target and only the edit-profile action remains', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const css = read('shared/css/r91-chat-ui.css');
  const profile = read('profile/profile.html');
  assert.match(runtime, /profileSuffix/);
  assert.match(runtime, /stopImmediatePropagation/);
  assert.match(runtime, /r91-empty-cover/);
  assert.match(css, /profile-cover\.r91-empty-cover/);
  assert.match(css, /wallpaper-veil\{display:none!important\}/);
  assert.match(profile, /编辑资料/);
});

test('moments does not receive preview demo posts and PWA cache advances for new runtime', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const moments = read('chat/moments/moments.html');
  const serviceWorker = read('sw.js');
  assert.doesNotMatch(runtime, /示例动态|测试动态|默认动态/);
  assert.match(moments, /m_seed_/);
  assert.match(moments, /m_test_/);
  assert.match(serviceWorker, /phone-app-pwa-v313/);
});
