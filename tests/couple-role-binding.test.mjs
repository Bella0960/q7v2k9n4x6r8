import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/* APP-COUPLE-001 · 情侣空间（couple/couple.html）
 * 最终原稿：our-space-enhanced-preview-v2.html（2026-12-18 指定原稿）
 * 本文件做源码级守卫；真实浏览器行为验收见 tests/couple-original-v2-adapter.browser.mjs
 * 重点回归：
 *  1. 必须绑正式角色（PhoneStorage 当前角色），不同角色不共用一份数据
 *  2. 写失败不能假报成功；损坏/其他标签页数据不得覆盖
 *  3. 邀请必须走聊天主键原子写入，且不得覆盖损坏历史
 *  4. 头像地址不得把用户数据当 HTML 注入，也不得显示系统内置动物头像
 */

const root = fileURLToPath(new URL('../', import.meta.url));
const page = readFileSync(resolve(root, 'couple/couple.html'), 'utf8');
const adapter = readFileSync(resolve(root, 'couple/couple-adapter.js'), 'utf8');
const archivedOriginal = readFileSync(resolve(root, 'docs/architecture/round5-core-integration/sources/our-space-enhanced-preview-v2.html'), 'utf8');

test('情侣空间直接使用最终增强原稿：仅允许已登记的适配接入与平板流式覆盖', () => {
  const archivedHash = createHash('sha256').update(archivedOriginal, 'utf8').digest('hex').toUpperCase();
  assert.equal(archivedHash, '92A04EA2B8A5CD2B81258B09B417A54C95617EE494283F813DE83E88DB4EA0AE',
    '归档原稿必须与用户指定的最终增强原稿一致');

  // 把正式页按允许的差异还原后，必须与原稿逐字一致。
  let normalized = page;
  normalized = normalized.replace('<script src="../shared/js/phone/phone_storage.js?v=20261218a"></script>\n', '');
  normalized = normalized.replace('<script src="../shared/js/phone/chat-history-atomic.js?v=20261129atomic1"></script>\n', '');
  normalized = normalized.replace('\n<script src="./couple-adapter.js?v=20261218a"></script>', '');
  // 全站统一的平板流式适配覆盖（600×960 验收），只在 480–1100px 生效，不改原稿内容。
  normalized = normalized.replace('<style id="tablet-fluid-fit">@media (min-width:480px) and (max-width:1100px){html,body{background:#f7f7f7!important}.phone{width:100%!important;max-width:none!important;box-shadow:none!important}}</style>\n', '');
  normalized = normalized.replace('<div class="portrait" style="background-color:#dedede;background-image:none"></div>\n        <div class="card-meta">AKI / 2026</div>',
    "<div class=\"portrait\" style=\"background-image:url('https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=400')\"></div>\n        <div class=\"card-meta\">AKI / 2026</div>");
  normalized = normalized.replace('<div class="portrait" style="background-color:#dedede;background-image:none"></div>\n        <div class="card-meta right">UNA / 2026</div>',
    "<div class=\"portrait\" style=\"background-image:url('https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=80&w=400')\"></div>\n        <div class=\"card-meta right\">UNA / 2026</div>");
  assert.equal(normalized, archivedOriginal, '除脚本接入与去除未授权外链占位图外，不得改动最终原稿 HTML/CSS/JS');
  assert.doesNotMatch(page, /images\.unsplash\.com/, '不得保留未经授权的外链占位图');
});

test('原稿关键结构、动效与交互全部保留', () => {
  for (const token of [
    'class="phone"', 'class="ambient-bg"', 'class="blob-1"', 'class="blob-2"',
    'class="poster-stage"', 'id="posterStage"', 'class="card-wrap p-aki"', 'class="card-wrap p-una"',
    'class="name-line name-aki"', 'class="ecg-svg"', 'id="typingQuote"', 'id="drawer"', 'id="drawerOverlay"',
    '发送双人同频邀请', 'WISH LIST / 共同心愿', 'ARCHIVE LOG / 档案记录', 'class="add-todo"',
    'id="editOverlay"', 'id="profileNameA"', 'id="profileNameB"', 'id="profileStartDate"', 'id="profileAnniversary"',
    'id="inviteOverlay"', 'id="inviteAvatarMe"', 'id="inviteAvatarPartner"', 'id="transmitBtn"',
    'onclick="openInvite()"', 'onclick="transmitInvite(this)"', 'onclick="closeInvite()"',
    'onclick="toggleDrawer(event)"', "onclick=\"this.classList.toggle('active')\"",
    '@keyframes float1', '@keyframes float2', '@keyframes pulse'
  ]) assert.ok(page.includes(token), '最终原稿元素/交互缺失: ' + token);

  // 内联 onclick 调用的函数必须是全局可解析的
  const names = [...page.matchAll(/onclick="([a-zA-Z_$][\w$]*)\(/g)].map((m) => m[1]);
  const unique = [...new Set(names)].filter((n) => !['if', 'for', 'while', 'return', 'window', 'alert'].includes(n));
  for (const name of unique) {
    assert.ok(new RegExp('function\\s+' + name + '\\s*\\(').test(page), '原稿缺少全局内联函数: ' + name);
  }
  assert.ok(unique.includes('toggleDrawer') && unique.includes('openInvite') && unique.includes('closeInvite'));
});

test('适配层：绑定正式角色、角色隔离键与旧存储键全部保留', () => {
  for (const key of [
    'maoer_couple_profile_', 'maoer_couple_bucket_', 'maoer_couple_moments_',
    'maoer_couple_msgs_', 'maoer_couple_checkin_', 'maoer_couple_mood_'
  ]) assert.ok(adapter.includes(key), 'existing storage key must remain: ' + key);
  assert.ok(adapter.includes('getCurrentContactId'), '必须优先用共享当前角色');
  assert.ok(adapter.includes('validatedRoleId'), 'URL/当前角色必须校验正式角色');
  assert.equal(/roleId\s*=\s*.*\|\|\s*'default'/.test(adapter), false, '不得回落到共享 default');
  assert.ok(adapter.includes('已绑定 · '), '档案抽屉应显示真实绑定状态，不显示原稿假样例');
  assert.doesNotMatch(adapter, /初雪的日子|在听歌|对方已签下誓约/);
});

test('适配层：写失败有返回、损坏与其他标签页数据不覆盖、无模型调用', () => {
  assert.ok(adapter.includes('originalRaw'), '必须具备其他标签页写入冲突检测');
  assert.ok(adapter.includes('invalidStoredKeys'), '必须保护损坏存档不被覆盖');
  assert.ok(adapter.includes('return true;') && adapter.includes('storeWarned'), '写入必须返回布尔并可提示');
  assert.ok(adapter.includes('readback mismatch'), '必须回读校验');
  assert.equal(/fetch\(|PhoneAPI/.test(adapter), false, '本页不应有任何模型调用');
  assert.equal(/Made by|作者：/.test(page + adapter), false, 'no developer signature');
});

test('适配层：邀请走聊天历史原子写入并拦截损坏历史', () => {
  assert.ok(adapter.includes('window.maomaoSendChatMessage'), '需接入原稿的聊天桥接约定');
  assert.ok(adapter.includes('ChatHistoryAtomic'), '必须使用共享原子写入');
  assert.ok(adapter.includes('chatHistorySafe'), '写入前必须做聊天历史安全检查');
  assert.ok(adapter.includes('appendIf'), '必须通过 appendIf 追加，不得整段覆盖');
  assert.ok(adapter.includes('chat_history_'), '必须检查目标角色聊天主键');
  assert.ok(adapter.includes('邀请你绑定我们的情侣空间'), '邀请文案保持既有聊天邀请语义');
});

test('适配层：头像白名单与旧内置动物头像过滤', () => {
  assert.ok(adapter.includes('safeAvatar'), '头像地址必须过白名单');
  assert.ok(adapter.includes('isRetiredBuiltinAvatar'), '必须拦截系统内置动物头像');
  assert.match(adapter, /data:image\\\/\(\?:png\|jpe\?g\|gif\|webp/);
  assert.ok(adapter.includes('#dedede'), '无头像时必须是纯灰占位');
  assert.ok(adapter.includes("backgroundImage = 'none'"), '默认头像不得显示图片/兔子');
  assert.ok(adapter.includes('data:image'), '必须支持用户上传的 data:image 头像');
});