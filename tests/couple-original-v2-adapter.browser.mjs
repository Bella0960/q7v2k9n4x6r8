/* 情侣空间最终原稿 v2 + 独立适配层：真实浏览器验收
 * 覆盖：原稿渲染与交互、资料编辑/纪念日、共同心愿、双人同频邀请、返回桌面、
 * 角色隔离/深链、写失败/损坏存档/其他标签页保护、聊天历史损坏保护、头像安全与纯灰默认。
 * 运行：npm run build && node tests/couple-original-v2-adapter.browser.mjs
 * 可用 EDGE_TEST=1 改用本机 Edge。
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const browser = await chromium.launch(process.env.EDGE_TEST ? { channel: 'msedge' } : {});
const origin = server.origin;
const IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lF1KAAAAAElFTkSuQmCC';
const IMG_ME = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#111"/></svg>');
const RETIRED_BUNNY = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><ellipse cx="68.75" cy="50" rx="15.625" ry="43.75" fill="#e8e8ea"/><ellipse cx="131.25" cy="50" rx="15.625" ry="43.75" fill="#e8e8ea"/><ellipse cx="100" cy="118.75" rx="62.5" ry="56.25" fill="#f5f5f6"/></svg>');
const ROLES = [
  { id: 'qa-A', name: '林夏', nickname: '夏夏', avatar: IMG_A },
  { id: 'qa-B', name: '角色乙' }
];

function pad(n) { return String(n).padStart(2, '0'); }
function iso(base, deltaDays) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
const now = new Date();
const today = iso(now, 0);
const startDate = iso(now, -9);      // 含首日 = 10 天
const anniversary = iso(now, 20);

let passed = 0;
function pass(name) { passed += 1; console.log('PASS ' + name); }

async function openWithSeed(seed) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  const dialogs = [];
  await ctx.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((data) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
  }, seed);
  return { ctx, page, errors, dialogs };
}

async function gotoCouple(page, query = '') {
  await page.goto(origin + '/couple/couple.html' + query, { waitUntil: 'load' });
  await page.waitForSelector('.poster-stage');
}

try {
  /* ---------- 1. 最终原稿渲染、原稿交互、持久化、邀请、返回桌面 ---------- */
  {
    const seed = {
      ai_custom_characters: JSON.stringify(ROLES),
      phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ name: '我', nickname: '小满', avatar: IMG_ME }),
      'maoer_couple_profile_qa-A': JSON.stringify({
        nameA: '阿岚', nameB: '白露', startDate, partnerId: 'qa-A', myAvatar: '', taAvatar: '',
        legacyField: 'keep-me', bioA: '旧简介'
      }),
      'maoer_couple_bucket_qa-A': JSON.stringify([{ id: 'b1', text: '一起去看雪', done: false, created: '2026-12-02' }]),
      'maoer_couple_moments_qa-A': JSON.stringify([{ id: 'm1', text: '第一次一起看海', created: '2026-12-10' }]),
      'maoer_couple_msgs_qa-A': JSON.stringify([{ who: 'me', text: '晚安，明天见', time: '23:10', ts: 1 }]),
      'maoer_couple_checkin_qa-A': JSON.stringify(['2026-12-11', '2026-12-12']),
      'maoer_couple_mood_qa-A': JSON.stringify({ [today]: ['今天很开心', '我也是'] }),
      'chat_history_qa-A': JSON.stringify([{ role: 'assistant', text: 'hi', time: 1, type: 'text' }])
    };
    const { ctx, page, errors, dialogs } = await openWithSeed(seed);
    await gotoCouple(page);

    const view = await page.evaluate(() => ({
      title: document.title,
      nameA: document.querySelector('.name-aki').textContent,
      nameB: document.querySelector('.name-una').textContent,
      metaA: document.querySelector('.p-aki .card-meta').textContent,
      metaB: document.querySelector('.p-una .card-meta').textContent,
      days: document.querySelector('.days-left strong').textContent.trim(),
      next: document.querySelector('.info-text > div:last-child').textContent.replace(/\s+/g, ' ').trim(),
      portraits: [...document.querySelectorAll('.portrait')].map(e => ({ bg: e.style.backgroundImage, color: e.style.backgroundColor })),
      wishes: [...document.querySelectorAll('.todo-item')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
      logs: [...document.querySelectorAll('.log-item')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
      unsplash: document.documentElement.innerHTML.includes('unsplash'),
      phoneStyle: getComputedStyle(document.querySelector('.phone')).backgroundColor
    }));
    assert.equal(view.title, 'Modern Luxury Invitation');
    assert.equal(view.nameA, '阿岚');
    assert.equal(view.nameB, '白露');
    assert.equal(view.metaA, '阿岚 / ' + startDate.slice(0, 4));
    assert.equal(view.metaB, '白露 / ' + startDate.slice(0, 4));
    assert.ok(view.days.startsWith('10 '), '相伴天数必须按在一起的日期计算，实际: ' + view.days);
    assert.match(view.next, /NEXT TARGET 520 DAYS/);
    assert.match(view.portraits[0].bg, /^url\("data:image\/svg\+xml/);
    assert.match(view.portraits[1].bg, /^url\("data:image\/png/);
    assert.ok(view.wishes.some(w => w.includes('一起去看雪')));
    assert.equal(view.wishes.some(w => w.includes('去北海道') || w.includes('咖啡馆')), false, '不得显示原稿假心愿样例');
    assert.ok(view.logs.some(l => l.includes('发送双人同频邀请')), '邀请入口必须保留');
    assert.ok(view.logs.some(l => l.includes('双人同频状态 已绑定 · 夏夏')));
    assert.ok(view.logs.some(l => l.includes('第一次一起看海') && l.includes('2026.12.10')));
    assert.ok(view.logs.some(l => l.includes('晚安，明天见') && l.includes('23:10')));
    assert.ok(view.logs.some(l => l.includes('累计 2 次') && l.includes('2026.12.12')));
    assert.ok(view.logs.some(l => l.includes('今天很开心 / 我也是')));
    assert.equal(view.logs.some(l => l.includes('初雪的日子') || l.includes('在听歌')), false, '不得显示原稿假档案');
    assert.equal(view.unsplash, false);
    pass('final-original-render-real-data');

    // 打字机语录 + 光标
    await page.waitForFunction(() => {
      const el = document.getElementById('typingQuote');
      return el && el.textContent.trim().length > 0 && !!el.querySelector('.cursor');
    }, { timeout: 4000 });
    pass('typing-quote-animation');

    // 主视觉点击展开
    await page.locator('#posterStage').click();
    assert.equal(await page.locator('#posterStage').evaluate(el => el.classList.contains('active')), true);
    assert.match(await page.locator('.p-aki').evaluate(el => getComputedStyle(el).transform), /matrix/);
    pass('poster-stage-toggle');

    // 520 DAYS 隐藏档案入口 → 抽屉
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.locator('.drawer-header span').click();
    await page.waitForFunction(() => !document.getElementById('drawer').classList.contains('open'));
    pass('next-target-drawer-open-close');

    // 双人资料编辑：预填、保存合并旧字段、纪念日倒计时、刷新持久
    await page.locator('.nav button:last-child').click();
    await page.waitForFunction(() => document.getElementById('editOverlay').classList.contains('active'));
    const prefill = await page.evaluate(() => ({
      a: profileNameA.value, b: profileNameB.value, d: profileStartDate.value, bioA: profileBioA.value
    }));
    assert.deepEqual(prefill, { a: '阿岚', b: '白露', d: startDate, bioA: '旧简介' });
    await page.locator('#profileNickA').fill('小岚');
    await page.locator('#profileBioA').fill('新简介');
    await page.locator('#profileAnniversary').fill(anniversary);
    await page.locator('#profileSave').click();
    await page.waitForFunction(() => !document.getElementById('editOverlay').classList.contains('active'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('maoer_couple_profile_qa-A')));
    assert.equal(saved.nameA, '阿岚');
    assert.equal(saved.nickA, '小岚');
    assert.equal(saved.bioA, '新简介');
    assert.equal(saved.anniversary, anniversary);
    assert.equal(saved.startDate, startDate);
    assert.equal(saved.partnerId, 'qa-A');
    assert.equal(saved.myAvatar, '');
    assert.equal(saved.taAvatar, '');
    assert.equal(saved.legacyField, 'keep-me', '保存资料不得丢弃历史档案里的未知字段');
    assert.equal(await page.locator('.p-aki .card-meta').textContent(), '小岚 / ' + startDate.slice(0, 4));
    assert.match((await page.locator('.info-text > div:last-child').textContent()).replace(/\s+/g, ' '), /ANNIVERSARY · \d+ DAYS/);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_our_space_profile_v1')), null, '正式资料不得写入全局预览键');
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.poster-stage');
    assert.equal(await page.locator('.p-aki .card-meta').textContent(), '小岚 / ' + startDate.slice(0, 4));
    assert.match((await page.locator('.info-text > div:last-child').textContent()).replace(/\s+/g, ' '), /ANNIVERSARY · \d+ DAYS/);
    pass('profile-edit-anniversary-persist');

    // 未来日期校验
    const beforeProfile = await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A'));
    await page.locator('.nav button:last-child').click();
    await page.locator('#profileStartDate').fill(iso(now, 1));
    await page.locator('#profileSave').click();
    await page.waitForTimeout(120);
    assert.ok(dialogs.includes('在一起的日期不能晚于今天。'));
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A')), beforeProfile);
    assert.equal(await page.locator('#editOverlay').evaluate(el => el.classList.contains('active')), true);
    await page.locator('#editClose').click();
    pass('profile-future-date-guard');

    // 共同心愿：新增、勾选、刷新持久；成长页读取同一 bucket
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').fill('一起看烟火');
    await page.locator('#saveNewWish').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]').length === 2);
    let bucket = await page.evaluate(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A')));
    assert.equal(bucket[0].id, 'b1', '旧心愿 id/created 必须保留');
    assert.equal(bucket[0].created, '2026-12-02');
    assert.equal(bucket[1].text, '一起看烟火');
    assert.equal(bucket[1].done, false);
    assert.ok(bucket[1].id && bucket[1].created, '新心愿必须带 id 与 created 以兼容成长页');
    await page.locator('.todo-item', { hasText: '一起看烟火' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]')[1]?.done === true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.poster-stage');
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    const wishAfterReload = await page.locator('.todo-item', { hasText: '一起看烟火' }).evaluate(el => ({ cls: el.className, box: el.querySelector('.todo-box').textContent }));
    assert.equal(wishAfterReload.cls.includes('done'), true);
    assert.equal(wishAfterReload.box, '[ ✓ ]');
    pass('wishes-add-toggle-persist');

    await page.goto(origin + '/growth/growth.html?id=qa-A', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('planStat')?.textContent?.trim() === '1', { timeout: 8000 });
    assert.equal(await page.locator('#planStat').textContent(), '1', '成长页必须读到同一个完成心愿桶');
    pass('growth-reads-same-bucket');

    // 双人同频邀请：真实身份、发送到聊天主键、关闭/重开还原
    await gotoCouple(page);
    await page.locator('.info-text > div:last-child').click();
    await page.waitForFunction(() => document.getElementById('drawer').classList.contains('open'));
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    assert.equal(await page.locator('#drawer').evaluate(el => el.classList.contains('open')), false, '打开请柬时抽屉需收起');
    const invite = await page.evaluate(() => ({
      me: inviteNameMe.textContent, partner: inviteNamePartner.textContent,
      avMe: inviteAvatarMe.style.backgroundImage, avPartner: inviteAvatarPartner.style.backgroundImage,
      status: inviteStatus.textContent, btn: transmitBtn.textContent
    }));
    assert.equal(invite.me, '小岚');
    assert.equal(invite.partner, '白露');
    assert.match(invite.avMe, /data:image\/svg\+xml/);
    assert.match(invite.avPartner, /data:image\/png/);
    assert.equal(invite.status, 'INVITATION READY · WAITING TO SEND');
    assert.equal(invite.btn, '[ SEAL & SEND ]');
    await page.locator('#transmitBtn').click();
    await page.waitForFunction(() => document.getElementById('inviteStatus').textContent === 'SENT TO CHAT · WAITING FOR ACCEPTANCE');
    assert.equal(await page.locator('#transmitBtn').textContent(), '[ SENT ]');
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_qa-A')));
    assert.equal(history.length, 2);
    assert.equal(history[0].text, 'hi');
    assert.equal(history[1].role, 'user');
    assert.match(history[1].text, /邀请你绑定我们的情侣空间/);
    await page.locator('.invite-close').click();
    await page.waitForFunction(() => !document.getElementById('inviteOverlay').classList.contains('active'));
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    assert.equal(await page.locator('#transmitBtn').textContent(), '[ SEAL & SEND ]');
    assert.equal(await page.locator('#inviteStatus').textContent(), 'INVITATION READY · WAITING TO SEND');
    await page.locator('.invite-close').click();
    pass('invite-identity-atomic-chat-send');

    // 返回桌面
    await page.locator('.nav button:first-child').click();
    await page.waitForURL(u => u.pathname === '/index.html');
    pass('back-to-real-desktop');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  /* ---------- 2. 角色隔离、URL 深链、冲突参数、默认纯灰头像 ---------- */
  {
    const seed = {
      ai_custom_characters: JSON.stringify(ROLES),
      phone_current_contact: 'qa-B',
      myProfile: JSON.stringify({ name: '我', nickname: '小满', avatar: '' }),
      'maoer_couple_bucket_qa-A': JSON.stringify([{ id: 'a1', text: 'A 的心愿', done: false, created: '2026-12-02' }]),
      'maoer_couple_bucket_qa-B': JSON.stringify([])
    };
    const { ctx, page, errors } = await openWithSeed(seed);
    await gotoCouple(page, '?id=qa-A');
    assert.equal(await page.locator('.todo-item').count(), 1, '?id=qa-A 必须展示 A 的心愿');
    assert.match(await page.locator('.todo-item').first().textContent(), /A 的心愿/);
    // URL 指定 A 时，?id=qa-A 优先于当前角色 qa-B
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').fill('深链写入');
    await page.locator('#saveNewWish').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]').length === 2);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-B'))), [], 'B 的桶不得被写入');

    // 无角色数据时的纯灰默认头像 + 空档案不显示假样例
    await gotoCouple(page, '?id=qa-B');
    const bView = await page.evaluate(() => ({
      names: [document.querySelector('.name-aki').textContent, document.querySelector('.name-una').textContent],
      portraits: [...document.querySelectorAll('.portrait')].map(e => ({ bg: e.style.backgroundImage, color: e.style.backgroundColor })),
      wishes: [...document.querySelectorAll('.todo-item')].map(e => e.textContent.trim()),
      logs: [...document.querySelectorAll('.log-item')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
      myProfile: localStorage.getItem('myProfile')
    }));
    assert.deepEqual(bView.portraits.map(p => p.bg), ['none', 'none'], '无头像必须纯灰，不得出现系统动物头像');
    assert.ok(bView.portraits.every(p => p.color === 'rgb(222, 222, 222)'));
    assert.equal(bView.wishes.length, 0, 'B 不能看到 A 的心愿或原稿假心愿');
    assert.equal(bView.logs.some(l => l.includes('初雪的日子') || l.includes('在听歌')), false);
    assert.ok(bView.logs.some(l => l.includes('双人同频状态')));
    // 邀请默认头像是纯灰占位，不是兔子或首字
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    const invDefault = await page.evaluate(() => ({
      avMe: inviteAvatarMe.style.backgroundImage, avMeText: inviteAvatarMe.textContent,
      avPartner: inviteAvatarPartner.style.backgroundImage, avPartnerText: inviteAvatarPartner.textContent,
      avMeBg: getComputedStyle(inviteAvatarMe).backgroundColor,
      avPartnerBg: getComputedStyle(inviteAvatarPartner).backgroundColor
    }));
    assert.equal(invDefault.avMe, '');
    assert.equal(invDefault.avPartner, '');
    assert.equal(invDefault.avMeText, '');
    assert.equal(invDefault.avPartnerText, '');
    assert.equal(invDefault.avMeBg, 'rgb(222, 222, 222)');
    assert.equal(invDefault.avPartnerBg, 'rgb(222, 222, 222)');
    await page.locator('.invite-close').click();

    // 无效深链与冲突参数：禁止落库，禁止回退到 default
    for (const q of ['?id=ghost', '?id=qa-A&roleId=qa-B', '?id=qa-A&id=qa-B']) {
      await gotoCouple(page, q);
      const before = await page.evaluate(() => ({
        a: localStorage.getItem('maoer_couple_bucket_qa-A'),
        b: localStorage.getItem('maoer_couple_bucket_qa-B')
      }));
      await page.locator('.info-text > div:last-child').click();
      await page.locator('.add-todo').click();
      await page.locator('#newWishText').fill('禁止落库');
      await page.locator('#saveNewWish').click();
      await page.waitForTimeout(200);
      const after = await page.evaluate(() => ({
        a: localStorage.getItem('maoer_couple_bucket_qa-A'),
        b: localStorage.getItem('maoer_couple_bucket_qa-B'),
        ghost: localStorage.getItem('maoer_couple_bucket_ghost'),
        def: localStorage.getItem('maoer_couple_bucket_default'),
        toast: document.getElementById('coupleToast')?.textContent || ''
      }));
      assert.equal(after.a, before.a);
      assert.equal(after.b, before.b);
      assert.equal(after.ghost, null);
      assert.equal(after.def, null);
      assert.match(after.toast, /未绑定有效角色/);
      await page.locator('#drawer .drawer-header span').click().catch(() => {});
    }
    pass('role-isolation-deeplink-gray-default');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  /* ---------- 3. 写失败 / 损坏存档 / 其他标签页保护 ---------- */
  {
    // 3a 损坏的 bucket：拒绝覆盖原始字节；profile 仍可保存
    const { ctx, page, errors } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: IMG_ME }),
      'maoer_couple_bucket_qa-A': '{damaged-original'
    });
    await gotoCouple(page);
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').fill('新的清单');
    await page.locator('#saveNewWish').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-A')), '{damaged-original');
    assert.match(await page.locator('#coupleToast').textContent(), /禁止覆盖/);
    await page.locator('#drawer .drawer-header span').click();
    await page.locator('#drawerOverlay').click({ force: true }).catch(() => {});
    await page.locator('.nav button:last-child').click();
    await page.locator('#profileNickA').fill('可保存');
    await page.locator('#profileSave').click();
    await page.waitForFunction(() => !document.getElementById('editOverlay').classList.contains('active'));
    assert.match(await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A')), /可保存/);
    pass('corrupt-bucket-protected');
    assert.deepEqual(errors, []);

    // 3b 其他标签页更新：拒绝旧页面覆盖
    await page.evaluate(() => localStorage.setItem('maoer_couple_bucket_qa-A', '[]'));
    await gotoCouple(page);
    const newer = JSON.stringify([{ id: 'other-tab', text: '另一标签的清单', done: false }]);
    await page.evaluate((v) => localStorage.setItem('maoer_couple_bucket_qa-A', v), newer);
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').fill('旧标签的新内容');
    await page.locator('#saveNewWish').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-A')), newer);
    assert.match(await page.locator('#coupleToast').textContent(), /其他标签页/);
    pass('stale-tab-conflict-protected');
    await ctx.close();
  }
  {
    // 3c 存储空间不足：资料与心愿都不得假成功
    const { ctx, page } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: '' }),
      'maoer_couple_profile_qa-A': JSON.stringify({ nameA: '阿岚', nameB: '白露', startDate, partnerId: 'qa-A' }),
      'maoer_couple_bucket_qa-A': '[]'
    });
    await gotoCouple(page);
    await page.evaluate(() => {
      const orig = Storage.prototype.setItem;
      window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
      Storage.prototype.setItem = function (k, v) {
        if (k === 'maoer_couple_profile_qa-A' || k === 'maoer_couple_bucket_qa-A') {
          throw new DOMException('quota', 'QuotaExceededError');
        }
        return orig.call(this, k, v);
      };
    });
    const profileBefore = await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A'));
    await page.locator('.nav button:last-child').click();
    await page.locator('#profileNickA').fill('写不进去');
    await page.locator('#profileSave').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A')), profileBefore);
    assert.equal(await page.locator('#editOverlay').evaluate(el => el.classList.contains('active')), true, '写失败不得关闭编辑面板');
    assert.match(await page.locator('#coupleToast').textContent(), /存储空间不足/);
    await page.locator('#editClose').click();
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.add-todo').click();
    await page.locator('#newWishText').fill('写不进去的心愿');
    await page.locator('#saveNewWish').click();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-A')), '[]');
    assert.equal(await page.locator('.todo-item').count(), 0, '写失败后界面不得留下假成功条目');
    pass('quota-failure-no-fake-success');
    await ctx.close();
  }
  {
    // 3d 损坏的 profile：拒绝覆盖
    const { ctx, page } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: '' }),
      'maoer_couple_profile_qa-A': '{corrupt-profile'
    });
    await gotoCouple(page);
    await page.locator('.nav button:last-child').click();
    await page.locator('#profileNickA').fill('不能覆盖');
    await page.locator('#profileSave').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_profile_qa-A')), '{corrupt-profile');
    assert.match(await page.locator('#coupleToast').textContent(), /禁止覆盖/);
    pass('corrupt-profile-protected');
    await ctx.close();
  }

  /* ---------- 4. 聊天历史损坏保护与正常追加不伤其他角色 ---------- */
  {
    const { ctx, page } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: '' }),
      'maoer_couple_profile_qa-A': JSON.stringify({ nameA: '玩家', nameB: '角色乙', startDate, partnerId: 'qa-B' }),
      'chat_history_qa-A': JSON.stringify([{ role: 'user', text: 'A-keep', time: 1, type: 'text' }]),
      'chat_history_qa-B': '{corrupted-chat'
    });
    await gotoCouple(page);
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    await page.locator('#transmitBtn').click();
    await page.waitForFunction(() => document.getElementById('inviteStatus').textContent === 'NOT SENT · CHAT DELIVERY FAILED');
    assert.equal(await page.locator('#transmitBtn').textContent(), '[ RETRY ]');
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_history_qa-B')), '{corrupted-chat', '损坏历史绝不能被替换成空数组');
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_history_qa-A')), JSON.stringify([{ role: 'user', text: 'A-keep', time: 1, type: 'text' }]));
    pass('corrupt-history-invitation-fails-closed');
    await ctx.close();
  }
  {
    const existingB = JSON.stringify([{ role: 'user', text: 'B-keep', time: 2, type: 'text' }]);
    const { ctx, page } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: '' }),
      'maoer_couple_profile_qa-A': JSON.stringify({ nameA: '玩家', nameB: '角色乙', startDate, partnerId: 'qa-B' }),
      'chat_history_qa-A': JSON.stringify([{ role: 'user', text: 'A-keep', time: 1, type: 'text' }]),
      'chat_history_qa-B': existingB
    });
    await gotoCouple(page);
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    assert.equal(await page.locator('#inviteNamePartner').textContent(), '角色乙');
    await page.locator('#transmitBtn').click();
    await page.waitForFunction(() => document.getElementById('inviteStatus').textContent === 'SENT TO CHAT · WAITING FOR ACCEPTANCE');
    const historyB = JSON.parse(await page.evaluate(() => localStorage.getItem('chat_history_qa-B')));
    assert.equal(historyB.length, 2);
    assert.equal(historyB[0].text, 'B-keep');
    assert.equal(historyB[1].role, 'user');
    assert.match(historyB[1].text, /邀请你绑定我们的情侣空间/);
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_history_qa-A')), JSON.stringify([{ role: 'user', text: 'A-keep', time: 1, type: 'text' }]), '邀请只追加绑定对象，不改其他角色');
    pass('invitation-appends-only-bound-partner');
    await ctx.close();
  }

  /* ---------- 5. 头像注入拦截与旧内置兔子过滤 ---------- */
  {
    const { ctx, page, errors, dialogs } = await openWithSeed({
      ai_custom_characters: JSON.stringify(ROLES), phone_current_contact: 'qa-A',
      myProfile: JSON.stringify({ nickname: '小满', avatar: 'javascript:alert(1)' }),
      'maoer_couple_profile_qa-A': JSON.stringify({
        nameA: '甲', nameB: '乙', partnerId: 'qa-A',
        myAvatar: RETIRED_BUNNY, taAvatar: 'x" onerror="alert(1)'
      })
    });
    await gotoCouple(page);
    const xss = await page.evaluate(() => ({
      portraits: [...document.querySelectorAll('.portrait')].map(e => ({ bg: e.style.backgroundImage, color: e.style.backgroundColor })),
      imgs: document.querySelectorAll('img[onerror]').length,
      scripts: document.querySelectorAll('script').length,
      injected: typeof window.__xss
    }));
    assert.deepEqual(xss.portraits.map(p => p.bg), ['none', 'none'], '旧内置兔子/非法协议头像必须回退纯灰');
    assert.ok(xss.portraits.every(p => p.color === 'rgb(222, 222, 222)'));
    assert.equal(xss.imgs, 0);
    await page.locator('.info-text > div:last-child').click();
    await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
    await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
    const av = await page.evaluate(() => ({
      a: inviteAvatarMe.style.backgroundImage, aText: inviteAvatarMe.textContent,
      b: inviteAvatarPartner.style.backgroundImage, bText: inviteAvatarPartner.textContent,
      aBg: getComputedStyle(inviteAvatarMe).backgroundColor,
      bBg: getComputedStyle(inviteAvatarPartner).backgroundColor
    }));
    assert.equal(av.a, '');
    assert.equal(av.b, '');
    assert.equal(av.aText, '');
    assert.equal(av.bText, '');
    assert.equal(av.aBg, 'rgb(222, 222, 222)');
    assert.equal(av.bBg, 'rgb(222, 222, 222)');
    assert.deepEqual(dialogs, [], '注入内容不得触发任何弹窗');
    assert.deepEqual(errors, []);
    pass('avatar-injection-and-retired-bunny-blocked');
    await ctx.close();
  }

  console.log('COUPLE_ORIGINAL_V2_ADAPTER_PASS ' + passed);
} finally {
  await browser.close();
  await server.close();
}