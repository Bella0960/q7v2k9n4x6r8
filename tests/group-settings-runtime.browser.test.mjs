// P0-05 群聊设置运行时接线回归：正式 phone_groups 设置、秘密身份、旁观模式、私聊、共享历史、自动轮转≤3、记忆空间、管理员/禁言。
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { installChatAccountFixture } from './helpers/r8-chat-ext.mjs';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK_BASE = 'https://mock-maomao.test/v1';
const GROUP_ID = 'g_p0_group_settings';

function sseFor(text) {
  return String(text).match(/[\s\S]{1,6}/g)
    .map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = process.env.ENGINE === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await installChatAccountFixture(context, server.origin, true);
  const requests = [];
  const replyQueue = [];
  let defaultReplyIndex = 0;
  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
      });
    }
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    requests.push({ url: req.url(), payload });
    const reply = replyQueue.length ? replyQueue.shift() : '群聊回复' + (++defaultReplyIndex);
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sseFor(reply)
    });
  });
  await context.addInitScript((seed) => {
    if (localStorage.getItem('__p0_group_settings_seeded')) return;
    localStorage.setItem('__p0_group_settings_seeded', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify(seed.roles));
    localStorage.setItem('phone_groups', JSON.stringify([seed.group]));
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('v21_group_settings_' + seed.group.id, JSON.stringify({
      spectatorMode: true,
      allowRolePrivate: false,
      roleAutoReply: false,
      maxAutoTurns: '3 轮',
      syncPrivateMemory: true,
      roleManage: false,
      dynamicRelation: false,
      groupFollowUp: false
    }));
    localStorage.setItem('chat_history_' + seed.group.id, '[]');
    localStorage.setItem('chat_history_A', '[]');
    localStorage.setItem('chat_history_B', '[]');
  }, {
    roles: [
      { id: 'A', name: '测试角色', persona: 'A persona', createdAt: 1 },
      { id: 'B', name: '成员乙', persona: 'B persona', createdAt: 1 }
    ],
    group: {
      id: GROUP_ID,
      name: 'P0设置群',
      groupName: 'P0设置群',
      type: 'group',
      ownerId: '__user',
      userMembership: 'joined',
      members: [
        { id: 'A', name: '测试角色', type: 'character' },
        { id: 'B', name: '成员乙', type: 'character' }
      ],
      settings: {}
    },
    profile: {
      id: 'gp_settings_1', name: '群设置测试方案', provider: 'custom', baseUrl: MOCK_BASE,
      apiKey: 'synthetic-settings-key', model: 'mock-settings-model', temperature: 0.7, maxTokens: 512
    }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  async function openGroup() {
    await page.goto(server.origin + '/chat/v21/r21.html?id=' + GROUP_ID, { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    await page.evaluate((gid) => {
      try { window.MaoV21Chat.open({ id: gid, name: 'P0设置群', type: 'group' }); window.MaoV21Chat.refresh(); } catch (_) {}
      try { window.openChat('P0设置群', 'group', gid); } catch (_) {}
      try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
    }, GROUP_ID);
    await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    await page.locator('#chatStream').waitFor({ timeout: 8000 });
  }
  async function goPage(name, selector) {
    await page.evaluate((target) => {
      try { window.closeOverlay(); } catch (_) {}
      try { if (typeof window.go === 'function') window.go(target); else if (typeof window.changeRoute === 'function') window.changeRoute(target); } catch (_) {}
    }, name);
    await page.locator(selector + '.active').waitFor({ timeout: 8000 });
  }
  async function openGroupSettings() { await goPage('groupSettings', '#p-groupSettings'); }
  async function openChat() { await goPage('chat', '#p-chat'); }
  async function sendText(text) {
    await page.fill('#messageInput', text);
    await page.evaluate(() => {
      const input = document.querySelector('#messageInput');
      const form = input && input.closest('form');
      if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
    });
  }
  async function assistantTurns() {
    return page.evaluate((gid) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      const turns = [];
      for (const message of history) {
        if (!message || message.role !== 'assistant' || message.type === 'group_private') continue;
        const key = String(message.turnId || message.mid);
        if (!turns.some((item) => item.key === key)) turns.push({ key });
      }
      return turns;
    }, GROUP_ID);
  }
  async function waitTurnCount(count, timeout = 20000) {
    await page.waitForFunction(({ gid, count: expected }) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      const keys = new Set(history.filter((m) => m && m.role === 'assistant' && m.type !== 'group_private').map((m) => String(m.turnId || m.mid)));
      return keys.size >= expected;
    }, { gid: GROUP_ID, count }, { timeout });
    return assistantTurns();
  }
  const rawGroup = () => page.evaluate((gid) => JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'), GROUP_ID);
  const rawRole = (id) => page.evaluate((rid) => JSON.parse(localStorage.getItem('chat_history_' + rid) || '[]'), id);
  const readGroup = () => page.evaluate((gid) => JSON.parse(localStorage.getItem('phone_groups') || '[]').find((g) => String(g.id) === gid), GROUP_ID);
  const lastPrompt = () => String(requests[requests.length - 1]?.payload?.messages?.[0]?.content || '');
  const toggleMemberField = async (roleId, key) => {
    await page.evaluate(({ rid, key: field }) => window.v21R4GroupMemberFields(rid, false), { rid: roleId, key });
    await page.locator('[data-r4-member-toggle="' + key + '"]').click();
    await page.waitForTimeout(150);
  };
  const openMechanism = async () => {
    await openGroupSettings();
    await page.evaluate(() => window.groupPlay('mechanism'));
    await page.locator('#r4GroupPlaySheet').waitFor({ timeout: 5000 });
  };
  const clickMechanismRow = async (label) => {
    const row = page.locator('#r4GroupPlaySheet .setting-row').filter({ hasText: label }).first();
    await row.waitFor({ timeout: 5000 });
    await row.click();
    await page.waitForTimeout(200);
  };

  await openGroup();
  assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__?.ready && window.__MAO_ACCOUNT_SCOPE__.accountId), 'MAO-FOUNDER000001');

  // 1) 旧 r21 独立设置键兼容展示，切换后写入正式 phone_groups.group.settings 并镜像旧键。
  await openMechanism();
  assert.equal(await page.locator('#r4GroupPlaySheet .setting-row').filter({ hasText: '旁观模式' }).locator('.value').innerText(), '[ 开 ]', '旧键回退：旁观模式显示开');
  assert.equal(await page.locator('#r4GroupPlaySheet .setting-row').filter({ hasText: '允许角色私聊' }).locator('.value').innerText(), '[ 关 ]', '旧键回退：允许角色私聊显示关');
  assert.match(await page.locator('#r4GroupPlaySheet').innerText(), /最多自动接话次数[\s\S]*\[ 3 轮 \]/, '旧 maxAutoTurns 回退显示 3 轮');
  assert.match(await page.locator('#r4GroupPlaySheet').innerText(), /秘密身份/, '群机制包含秘密身份');
  assert.match(await page.locator('#r4GroupPlaySheet').innerText(), /共享群聊历史/, '群机制包含共享群聊历史');

  await clickMechanismRow('旁观模式');
  let group = await readGroup();
  assert.equal(group.settings.spectatorMode, false, '旁观模式关闭写入正式 group.settings');
  assert.equal(await page.evaluate((gid) => JSON.parse(localStorage.getItem('v21_group_settings_' + gid) || '{}').spectatorMode, GROUP_ID), false, '旧键同步镜像');
  await clickMechanismRow('允许角色私聊');
  group = await readGroup();
  assert.equal(group.settings.allowPrivateMessages, true, '私聊开关写入正式 group.settings');
  await clickMechanismRow('最多自动接话次数');
  await page.locator('.overlay .setting-row').filter({ hasText: '3 轮' }).click();
  await page.waitForTimeout(200);
  group = await readGroup();
  assert.equal(group.settings.autoTalkTotalRounds, 3, '最多自动接话次数写入正式 autoTalkTotalRounds');
  assert.equal(group.settings.autoTalkRounds, 2, '兼容旧群设置页追加轮次字段');
  await page.evaluate(() => window.closeOverlay());
  await page.waitForTimeout(100);

  // 2) 正式设置（等同 group-play / 设置页写入 phone_groups）由运行时消费：旁观 + 共享历史 + 本人单聊记忆。
  await page.evaluate(({ gid }) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    Object.assign(g.settings, {
      spectatorMode: true, sharedHistory: true, memorySharing: true, allowPrivateMessages: true,
      allowRoleActions: false, autoTalkEnabled: false, secretIdentity: false, autoTalkTotalRounds: 3
    });
    localStorage.setItem('phone_groups', JSON.stringify(list));
    localStorage.setItem('chat_memories_' + gid, JSON.stringify([
      { id: 'gm_public', content: '群里一起看展的公开记忆', category: 'plot', status: 'fixed', source: 'group_manual', createdAt: Date.now() - 10000 },
      { id: 'gm_private', content: '不应泄露的私密群记忆', category: 'plot', status: 'fixed', source: 'group_manual', visibility: 'private', createdAt: Date.now() - 5000 }
    ]));
    localStorage.setItem('chat_memories_A', JSON.stringify([
      { id: 'ma_1', content: '单聊记忆A', category: 'plot', status: 'fixed', importance: 4, source: 'manual', createdAt: Date.now() - 3000 }
    ]));
  }, { gid: GROUP_ID });
  await openChat();
  const before1 = (await assistantTurns()).length;
  await sendText('@测试角色 大家还记得吗');
  await waitTurnCount(before1 + 1);
  let prompt = lastPrompt();
  assert.ok(prompt.includes('[旁观模式]'), '运行时读取正式旁观模式并注入提示词');
  assert.ok(prompt.includes('[群聊共同记忆]') && prompt.includes('群里一起看展的公开记忆'), '共享群聊历史注入本群公开记忆');
  assert.equal(prompt.includes('不应泄露的私密群记忆'), false, '共享历史不能注入 visibility=private 的记忆');
  assert.ok(prompt.includes('[当前发言者本人可参考的单聊长期记忆]') && prompt.includes('单聊记忆A'), 'memorySharing 开启时注入当前发言者本人单聊记忆');
  assert.ok(prompt.includes('不是其他群成员已知的事'), '单聊记忆带跨成员隔离提示');
  assert.ok(prompt.includes('[群成员私聊能力]'), '允许角色私聊开启时注入私聊能力提示');

  // 3) 允许角色私聊关闭：不注入提示、模型隐藏标记被拒绝且不写单聊；开启后私聊落单聊并只在群聊留指针。
  await openMechanism();
  await clickMechanismRow('允许角色私聊');
  group = await readGroup();
  assert.equal(group.settings.allowPrivateMessages, false);
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  replyQueue.push('群里正常说[群私聊:A:不该发送的私聊]');
  let turnN = (await assistantTurns()).length;
  await sendText('@测试角色 第二条');
  await waitTurnCount(turnN + 1);
  prompt = lastPrompt();
  assert.equal(prompt.includes('[群成员私聊能力]'), false, '关闭私聊后不注入私聊提示');
  let publicHistory = (await rawGroup()).filter((m) => m.role === 'assistant' && m.type !== 'group_private');
  assert.equal(publicHistory.some((m) => /群私聊|不该发送的私聊/.test(m.text || '')), false, '关闭时隐藏私聊标记不进入群聊正文');
  let roleAHistory = await rawRole('A');
  assert.equal(roleAHistory.some((m) => /不该发送的私聊/.test(m.text || '')), false, '关闭时不得写入角色单聊');

  await openMechanism();
  await clickMechanismRow('允许角色私聊');
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  replyQueue.push('晚点单独聊[群私聊:A:晚点单独聊]');
  turnN = (await assistantTurns()).length;
  await sendText('@测试角色 第三条');
  await waitTurnCount(turnN + 1);
  await page.waitForTimeout(400);
  assert.ok(lastPrompt().includes('[群成员私聊能力]'), '重新开启私聊后恢复提示');
  publicHistory = (await rawGroup()).filter((m) => m.role === 'assistant' && m.type !== 'group_private');
  const lastPublic = publicHistory[publicHistory.length - 1];
  assert.equal(lastPublic.text, '晚点单独聊', '群聊公开正文移除私聊标记');
  roleAHistory = await rawRole('A');
  const privateMsg = roleAHistory.find((m) => m && m.text === '晚点单独聊' && m.privateFromGroup === true);
  assert.ok(privateMsg, '群私聊正文真实写入角色单聊历史');
  assert.equal(String(privateMsg.fromGroupId), GROUP_ID, '私聊记录归属群与角色');
  const privatePointer = (await rawGroup()).find((m) => m && m.type === 'group_private');
  assert.ok(privatePointer, '群聊历史保存私聊入口指针而非正文');
  assert.equal(privatePointer.privateRoleId, 'A');
  assert.equal(privatePointer.text, '');
  assert.ok(await page.locator('#chatStream [data-group-private="A"]').count() >= 1, '群聊流显示原稿私聊入口按钮');

  // 4) 秘密身份：成员级写入正式字段，视图别名隐藏真实姓名与资料，私聊入口拒绝，刷新保持。
  await openGroupSettings();
  await toggleMemberField('A', 'secretIdentity');
  group = await readGroup();
  let memberA = group.members.find((m) => m.id === 'A');
  assert.equal(memberA.secretIdentity, true, '秘密身份同步顶层成员字段');
  assert.equal(memberA.meta.secretIdentity, true, '秘密身份同步 meta');
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  await page.waitForTimeout(300);
  let viewState = await page.evaluate(() => {
    const st = window.__MAO_V21_R21_STATE__;
    const messages = st.messages[st.contact] || [];
    const fromA = messages.filter((m) => m && m.senderName).slice(-3);
    return { senderNames: fromA.map((m) => m.senderName), text: document.querySelector('#chatStream')?.innerText || '' };
  });
  assert.ok(viewState.senderNames.some((name) => name === '成员 01'), '秘密身份视图使用成员编号别名');
  assert.equal(viewState.senderNames.some((name) => name === '测试角色'), false, '秘密身份视图不暴露真实姓名');
  assert.ok(viewState.text.includes('成员 01'), 'DOM 渲染别名');
  const privateBlocked = await page.evaluate(() => window.v21OpenGroupPrivate('A'));
  assert.equal(privateBlocked, false, '秘密身份成员私聊入口不可用');
  await page.evaluate(() => window.v21GroupMemberSheet('A'));
  await page.locator('#overlay.active').waitFor();
  assert.match(await page.locator('#overlay .sysheader').innerText(), /HIDDEN/);
  assert.equal(await page.locator('#overlay button', { hasText: '私聊' }).count(), 0, '秘密身份资料层不显示私聊按钮');
  await page.evaluate(() => window.closeOverlay());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await page.evaluate((gid) => { window.MaoV21Chat.open({ id: gid, name: 'P0设置群', type: 'group' }); window.MaoV21Chat.refresh(); window.openChat('P0设置群', 'group', gid); }, GROUP_ID);
  await page.waitForTimeout(300);
  viewState = await page.evaluate(() => {
    const st = window.__MAO_V21_R21_STATE__;
    const messages = st.messages[st.contact] || [];
    return messages.filter((m) => m && m.senderName).map((m) => m.senderName);
  });
  assert.ok(viewState.includes('成员 01') && !viewState.includes('测试角色'), '秘密身份刷新后仍保持别名');

  // 5) 群级秘密身份引擎开关也写入正式设置并隐藏全部成员；关闭后恢复。
  await openMechanism();
  await clickMechanismRow('秘密身份');
  group = await readGroup();
  assert.equal(group.settings.secretIdentity, true, '群级秘密身份写入正式设置');
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  await page.waitForTimeout(300);
  viewState = await page.evaluate(() => (window.__MAO_V21_R21_STATE__.messages[window.__MAO_V21_R21_STATE__.contact] || []).filter((m) => m && m.senderName).map((m) => m.senderName));
  assert.ok(viewState.includes('成员 01'), '群级秘密身份显示成员编号');
  await openMechanism();
  await clickMechanismRow('秘密身份');
  await page.evaluate(() => window.closeOverlay());
  await openGroupSettings();
  await toggleMemberField('A', 'secretIdentity');
  await page.evaluate(() => window.closeOverlay());
  await openChat();

  // 6) 群聊记忆空间：真实浮层切换共享历史/单聊记忆，打开既有 memory-legacy 群视图。
  await openGroupSettings();
  await page.evaluate(() => window.v21R4GroupMemory());
  await page.locator('#r4GroupMemorySheet').waitFor();
  assert.equal(await page.locator('#r4GroupMemorySheet [data-r4-memory-toggle="sharedHistory"]').filter({ hasText: '共享群聊历史' }).locator('.value').innerText(), '[ 开 ]');
  assert.equal(await page.locator('#r4GroupMemorySheet [data-r4-memory-toggle="memorySharing"]').filter({ hasText: '同步成员的单聊记忆' }).locator('.value').innerText(), '[ 开 ]');
  await page.locator('[data-r4-memory-toggle="sharedHistory"]').click();
  await page.waitForTimeout(150);
  group = await readGroup();
  assert.equal(group.settings.sharedHistory, false, '共享群聊历史开关写入正式设置');
  await page.locator('[data-r4-memory-toggle="memorySharing"]').click();
  await page.waitForTimeout(150);
  group = await readGroup();
  assert.equal(group.settings.memorySharing, false, '同步成员单聊记忆开关写入正式设置');
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  turnN = (await assistantTurns()).length;
  await sendText('@测试角色 关闭共享后');
  await waitTurnCount(turnN + 1);
  prompt = lastPrompt();
  assert.equal(prompt.includes('[群聊共同记忆]'), false, '关闭共享群聊历史后不注入群记忆');
  assert.equal(prompt.includes('单聊记忆A'), false, '关闭同步单聊记忆后不注入成员单聊记忆');
  await openGroupSettings();
  await page.evaluate(() => window.v21R4GroupMemory());
  await page.locator('[data-r4-open-memory="1"]').click();
  await page.waitForURL(/\/worldbook\/memory\/memory-legacy\.html\?view=groups&groupId=g_p0_group_settings/, { timeout: 10000 });
  assert.ok(page.url().includes('view=groups'), '群聊记忆空间打开既有群视图');
  await openGroup();

  // 7) 管理员/禁言：成员字段写回正式标签；禁言成员不参与发言；管理者隐藏动作经治理校验后生效。
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    Object.assign(g.settings, { allowPrivateMessages: true, allowRoleActions: true, autoTalkEnabled: false, spectatorMode: false });
    g.members.forEach((m) => { if (m.id === 'A') { m.muted = false; m.isMuted = false; m.mutedUntil = 0; m.meta = Object.assign({}, m.meta, { muted: false }); } });
    localStorage.setItem('phone_groups', JSON.stringify(list));
  }, GROUP_ID);
  await openGroupSettings();
  await page.evaluate(() => window.v21R4GroupMemberFields('B', false));
  await page.locator('[data-r4-member-toggle="admin"]').click();
  await page.waitForTimeout(150);
  group = await readGroup();
  let memberB = group.members.find((m) => m.id === 'B');
  assert.equal(memberB.isAdmin, true, '管理员状态写入正式 isAdmin');
  assert.equal(memberB.memberRole, 'admin', '管理员状态写入正式 memberRole');
  assert.equal(memberB.meta.admin, true, '管理员状态兼容 meta');
  assert.equal(group.settings.allowRoleActions, true, '任命管理员同步开启允许角色自主管理群聊');
  assert.equal(await page.evaluate((gid) => {
    const g = JSON.parse(localStorage.getItem('phone_groups') || '[]').find((x) => String(x.id) === gid);
    return window.GroupGovernance.rank(g, 'B');
  }, GROUP_ID), 2, '群治理识别正式管理员等级');
  await page.evaluate(() => window.closeOverlay());
  await page.evaluate(() => window.v21R4GroupMemberFields('A', false));
  await page.locator('[data-r4-member-toggle="muted"]').click();
  await page.waitForTimeout(150);
  group = await readGroup();
  memberA = group.members.find((m) => m.id === 'A');
  assert.equal(memberA.muted, true, '禁言写入正式 muted');
  assert.equal(memberA.isMuted, true, '禁言写入正式 isMuted');
  assert.equal(memberA.meta.muted, true, '禁言兼容 meta');
  assert.equal(await page.evaluate((gid) => {
    const g = JSON.parse(localStorage.getItem('phone_groups') || '[]').find((x) => String(x.id) === gid);
    return window.GroupGovernance.isMuted(g.members.find((m) => m.id === 'A'));
  }, GROUP_ID), true, '群治理识别禁言状态');
  await page.locator('[data-r4-member-toggle="muted"]').click();
  await page.waitForTimeout(150);
  assert.equal((await readGroup()).members.find((m) => m.id === 'A').muted, false, '解除禁言清除正式状态');
  await page.evaluate(() => window.closeOverlay());
  await openChat();
  replyQueue.push('好的[群动作:禁言:测试角色]');
  turnN = (await assistantTurns()).length;
  await sendText('@成员乙 处理一下');
  await waitTurnCount(turnN + 1);
  prompt = lastPrompt();
  assert.ok(prompt.includes('[群管理行动]'), '允许角色自主管理群聊时注入群管理行动提示');
  assert.ok(prompt.includes('由你（成员乙）'), '管理员成员被选为本轮发言者');
  await page.waitForTimeout(300);
  group = await readGroup();
  assert.equal(group.members.find((m) => m.id === 'A').muted, true, '角色管理员隐藏动作经治理校验后真实禁言');
  publicHistory = (await rawGroup()).filter((m) => m.role === 'assistant' && m.type !== 'group_private');
  assert.equal(publicHistory[publicHistory.length - 1].text, '好的', '群动作隐藏标记不进入公开正文');
  // 禁言成员即使被 @ 也不得被选为发言者。明确点名不可用成员
  // 不应花额度让无关角色代答；保留用户消息，并明确提示原因。
  turnN = (await assistantTurns()).length;
  const mutedRequests = requests.length;
  await sendText('@测试角色 还能说话吗');
  await page.waitForFunction(gid => JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').some(m=>m.role==='user'&&m.text==='@测试角色 还能说话吗'),GROUP_ID);
  await page.locator('#overlayContent').getByText(/不可发言/).waitFor({timeout:8000});
  await page.waitForFunction(gid=>!window.MaoV21Chat.isBusy(gid),GROUP_ID);
  assert.equal(requests.length, mutedRequests, '点名禁言成员不得触发其他成员请求');
  assert.equal((await assistantTurns()).length, turnN, '点名禁言成员无代答写入');
  await page.locator('#overlayContent').getByRole('button',{name:/知道了|稍后/}).click();
  await sendText('@成员乙 请你回答');
  await waitTurnCount(turnN + 1);
  prompt = lastPrompt();
  assert.equal(requests.length, mutedRequests + 1, '可用成员仍正常响应一次');
  assert.ok(prompt.includes('由你（成员乙）'), '可用成员被选为本轮实际发言者');
  // 解除禁言并验证旧 meta-only 禁言也能被运行时读取。
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    const a = g.members.find((m) => m.id === 'A');
    a.muted = false; a.isMuted = false; a.mutedUntil = 0; if (a.meta) a.meta.muted = false;
    const b = g.members.find((m) => m.id === 'B');
    b.meta = Object.assign({}, b.meta, { muted: true });
    localStorage.setItem('phone_groups', JSON.stringify(list));
    return window.MaoV21Chat.isGroupMemberMuted(b);
  }, GROUP_ID).then((value) => assert.equal(value, true, '旧 meta.muted 也能被运行时识别'));
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    const b = g.members.find((m) => m.id === 'B');
    b.meta.muted = false;
    localStorage.setItem('phone_groups', JSON.stringify(list));
  }, GROUP_ID);

  // 8) 自动轮转 ≤3 轮：正式设置开启后一次用户发言最多 3 个角色回合，数值超限也硬顶 3。
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    Object.assign(g.settings, { autoTalkEnabled: true, autoTalkTotalRounds: 9, autoTalkDelayMs: 0, allowPrivateMessages: true });
    g.members.forEach((m) => { m.muted = false; m.isMuted = false; m.mutedUntil = 0; if (m.meta) m.meta.muted = false; });
    localStorage.setItem('phone_groups', JSON.stringify(list));
  }, GROUP_ID);
  await openChat();
  const turnsBefore = (await assistantTurns()).length;
  const requestsBefore = requests.length;
  await sendText('开始自动轮转');
  await waitTurnCount(turnsBefore + 3, 25000);
  await page.waitForTimeout(700);
  const turnsAfter = (await assistantTurns()).length;
  assert.equal(turnsAfter - turnsBefore, 3, '自动轮转包含首次回应最多三个角色回合');
  assert.equal(requests.length - requestsBefore, 3, '自动轮转最多发起三次模型请求');
  assert.equal((await rawGroup()).filter((m) => m.role === 'user').length >= 1, true);

  // 9) 私聊入口：关闭私聊时拒绝并提示；开启时从群成员资料进入对应角色单聊。
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    Object.assign(g.settings, { autoTalkEnabled: false, allowPrivateMessages: false });
    localStorage.setItem('phone_groups', JSON.stringify(list));
  }, GROUP_ID);
  await openGroup();
  const blockedBySetting = await page.evaluate(() => window.v21OpenGroupPrivate('A'));
  assert.equal(blockedBySetting, false, '关闭允许角色私聊时私聊入口不可用');
  await page.evaluate((gid) => {
    const list = JSON.parse(localStorage.getItem('phone_groups') || '[]');
    const g = list.find((item) => String(item.id) === gid);
    g.settings.allowPrivateMessages = true;
    localStorage.setItem('phone_groups', JSON.stringify(list));
  }, GROUP_ID);
  await page.locator('#chatStream [data-group-private="A"]').first().click();
  await page.waitForTimeout(300);
  const activeAfterPrivate = await page.evaluate(() => { const c = window.MaoV21Chat.current(); return c && { id: c.id, type: c.type }; });
  assert.deepEqual(activeAfterPrivate, { id: 'A', type: 'role' }, '点击群内私聊入口按钮进入对应角色会话');

  assert.equal(pageErrors.length, 0, '零页面 JS 错误: ' + pageErrors.join(' | '));
  console.log('P0_05_GROUP_SETTINGS_PASS', JSON.stringify({ requests: requests.length, turns: turnsAfter, groupId: GROUP_ID }));
} finally {
  await browser?.close();
  await server?.close();
}
