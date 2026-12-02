import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

/**
 * R38-A：论坛分享、商店、外卖、亲属卡四个聊天通知入口的真实浏览器验证。
 *
 * 1) 两个页面同时对同一帖子分享，只产生一条聊天消息；
 * 2) 同一分享重复执行保持幂等；
 * 3) 商店/外卖亲密付通知写入成功，余额、额度与订单同时保存；
 * 4) 聊天写入失败时，支付与订单不回滚，并显示明确的“通知未保存”提示；
 * 5) 亲属卡操作先保存卡片状态，聊天通知失败只单独提示。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? '/index.html' : urlPath;
      const filePath = path.join(root, rel);
      if (!filePath.startsWith(root)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  });
  return new Promise(resolvePromise => {
    server.listen(0, '127.0.0.1', () => resolvePromise(server));
  });
}

let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' ' + JSON.stringify(detail)));
}

async function settle(page) {
  await page.waitForTimeout(250);
}

async function seed(page, values) {
  await page.evaluate(input => {
    for (const [key, value] of Object.entries(input)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
  }, values);
}

async function readJson(page, key, fallback) {
  return page.evaluate(([name, def]) => {
    try {
      const raw = localStorage.getItem(name);
      return raw === null ? def : JSON.parse(raw);
    } catch {
      return def;
    }
  }, [key, fallback]);
}

const server = await startServer();
const baseUrl = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });

  // ── 论坛分享：并发与重复 ──
  await page.goto(`${baseUrl}/forum/forum.html`, { waitUntil: 'load' });
  await settle(page);
  const postId = 'qa_post_r38a';
  await seed(page, {
    ai_custom_characters: [{ id: 'role1', name: 'Lin' }],
    chat_history_role1: '[]',
    forum_posts: [{
      id: postId, owner: 'me', name: 'QA', title: 'R38-A 测试帖子', body: '论坛分享原子写入',
      time: Date.now(), likes: 0, comments: [], tag: 'me'
    }]
  });
  check('论坛存在可分享帖子', !!postId, { postId });
  const detailUrl = `${baseUrl}/forum/forum-detail.html?id=${encodeURIComponent(postId)}`;
  await page.goto(detailUrl, { waitUntil: 'load' });
  await settle(page);
  const second = await context.newPage();
  second.on('dialog', async dialog => { await dialog.accept(); });
  await second.goto(detailUrl, { waitUntil: 'load' });
  await settle(second);

  await Promise.all([
    page.evaluate(() => sharePost()),
    second.evaluate(() => sharePost())
  ]);
  await settle(page);
  let history = await readJson(page, 'chat_history_role1', []);
  check('两个标签并发分享后只产生一条聊天消息', history.length === 1, { length: history.length });
  check('分享消息保留原字段并带稳定 mid',
    history.length === 1 && history[0].role === 'user' && history[0].type === 'text' &&
    typeof history[0].text === 'string' && history[0].text.indexOf('【分享帖子】') === 0 &&
    history[0].mid === `forum_share_${postId}_role1`,
    history[0] && { role: history[0].role, type: history[0].type, mid: history[0].mid });

  await page.evaluate(() => sharePost());
  await settle(page);
  history = await readJson(page, 'chat_history_role1', []);
  check('重复分享保持幂等', history.length === 1, { length: history.length });
  await second.close();

  // ── 商店：支付成功 + 通知成功 / 失败隔离 ──
  const shopUrl = `${baseUrl}/wallet/shop.html`;
  const seedShop = async (withNoticeFailure) => {
    await page.goto(shopUrl, { waitUntil: 'load' });
    await seed(page, {
      ai_custom_characters: [{ id: 'role1', name: 'Lin' }],
      chat_history_role1: JSON.stringify([{ role: 'ai', text: '旧消息', time: 1 }]),
      close_pay: { enabled: true, roleId: 'role1', roleName: 'Lin', used: 0, limit: 500, history: [] },
      workData: { balance: 1000, history: [] },
      shop_orders: []
    });
    await page.reload({ waitUntil: 'load' });
    await settle(page);
    if (withNoticeFailure) {
      await page.evaluate(() => {
        window.ChatHistoryAtomic.appendManyIf = async () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
      });
    }
  };

  await seedShop(false);
  await page.evaluate(async () => {
    payItems = [{ cn: '咖啡', price: 16 }];
    payFromCart = false;
    payMethod = 'close_pay';
    await doPay();
  });
  await settle(page);
  let shopHistory = await readJson(page, 'chat_history_role1', []);
  let shopWallet = await readJson(page, 'workData', {});
  let shopClosePay = await readJson(page, 'close_pay', {});
  let shopOrders = await readJson(page, 'shop_orders', []);
  check('商店亲密付通知写入聊天', shopHistory.length === 2 &&
    String(shopHistory[1].text || '').indexOf('刚刚帮你付了 ¥16') !== -1,
    { length: shopHistory.length, last: shopHistory[shopHistory.length - 1] });
  check('商店支付状态已保存', shopWallet.balance === 984 && shopClosePay.used === 16 && shopOrders.length === 1,
    { balance: shopWallet.balance, used: shopClosePay.used, orders: shopOrders.length });

  await seedShop(true);
  await page.evaluate(async () => {
    payItems = [{ cn: '咖啡', price: 16 }];
    payFromCart = false;
    payMethod = 'close_pay';
    await doPay();
  });
  await settle(page);
  shopHistory = await readJson(page, 'chat_history_role1', []);
  shopWallet = await readJson(page, 'workData', {});
  shopClosePay = await readJson(page, 'close_pay', {});
  shopOrders = await readJson(page, 'shop_orders', []);
  const shopToast = await page.evaluate(() => document.getElementById('toast').textContent);
  check('商店通知失败时聊天不写入', shopHistory.length === 1, { length: shopHistory.length });
  check('商店通知失败不回滚支付与订单',
    shopWallet.balance === 984 && shopClosePay.used === 16 && shopOrders.length === 1,
    { balance: shopWallet.balance, used: shopClosePay.used, orders: shopOrders.length });
  check('商店通知失败有明确提示', /订单已完成，但聊天通知未保存/.test(shopToast), { toast: shopToast });

  // ── 外卖：下单成功 + 通知成功 / 失败隔离 ──
  const takeoutUrl = `${baseUrl}/wallet/takeout.html`;
  const seedTakeout = async (withNoticeFailure) => {
    await page.goto(takeoutUrl, { waitUntil: 'load' });
    await seed(page, {
      ai_custom_characters: [{ id: 'role1', name: 'Lin' }],
      chat_history_role1: JSON.stringify([{ role: 'ai', text: '旧消息', time: 1 }]),
      close_pay: { enabled: true, roleId: 'role1', roleName: 'Lin', used: 0, limit: 500, history: [] },
      workData: { balance: 1000, history: [] },
      takeout_orders: []
    });
    await page.reload({ waitUntil: 'load' });
    await settle(page);
    if (withNoticeFailure) {
      await page.evaluate(() => {
        window.ChatHistoryAtomic.appendManyIf = async () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
      });
    }
    await page.locator('.shop-card').first().click();
    await page.waitForSelector('#viewDishes.active .dish-card');
    await page.locator('#dishList .add-btn').first().click();
    await page.waitForSelector('#dishList .qty-ctrl');
    await page.evaluate(async () => {
      openCheckout();
      payMethod = 'close_pay';
      await doPay();
    });
    await settle(page);
  };

  await seedTakeout(false);
  let takeoutHistory = await readJson(page, 'chat_history_role1', []);
  let takeoutWallet = await readJson(page, 'workData', {});
  let takeoutOrders = await readJson(page, 'takeout_orders', []);
  check('外卖亲密付通知写入聊天', takeoutHistory.length === 2 &&
    String(takeoutHistory[1].text || '').indexOf('刚刚帮你点了外卖') !== -1,
    { length: takeoutHistory.length, last: takeoutHistory[takeoutHistory.length - 1] });
  check('外卖订单与钱包已保存', takeoutWallet.balance < 1000 && takeoutOrders.length === 1,
    { balance: takeoutWallet.balance, orders: takeoutOrders.length });

  await seedTakeout(true);
  takeoutHistory = await readJson(page, 'chat_history_role1', []);
  takeoutWallet = await readJson(page, 'workData', {});
  takeoutOrders = await readJson(page, 'takeout_orders', []);
  const takeoutToast = await page.evaluate(() => document.getElementById('toast').textContent);
  check('外卖通知失败时聊天不写入', takeoutHistory.length === 1, { length: takeoutHistory.length });
  check('外卖通知失败不回滚订单与钱包', takeoutWallet.balance < 1000 && takeoutOrders.length === 1,
    { balance: takeoutWallet.balance, orders: takeoutOrders.length });
  check('外卖通知失败有明确提示', /下单成功，但聊天通知未保存/.test(takeoutToast), { toast: takeoutToast });

  // ── 亲属卡：卡片状态先保存，通知失败单独提示 ──
  const familyUrl = `${baseUrl}/wallet/family-cards.html`;
  const card = {
    id: 'rfc_test', roleId: 'role1', roleName: 'Lin', kind: 'family',
    monthlyLimit: 500, singleLimit: 200, note: '', status: 'pending',
    createdAt: Date.now(), acceptedAt: 0, history: []
  };
  const seedFamily = async (withNoticeFailure) => {
    await page.goto(familyUrl, { waitUntil: 'load' });
    await seed(page, {
      ai_custom_characters: [{ id: 'role1', name: 'Lin' }],
      chat_history_role1: '[]',
      maomao_role_family_cards_v1: [card]
    });
    await page.reload({ waitUntil: 'load' });
    await settle(page);
    if (withNoticeFailure) {
      await page.evaluate(() => {
        window.ChatHistoryAtomic.appendManyIf = async () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
      });
    }
    await page.locator('[data-action="accept"][data-id="rfc_test"]').click();
    await page.waitForTimeout(400);
  };

  await seedFamily(false);
  let cards = await readJson(page, 'maomao_role_family_cards_v1', []);
  let familyHistory = await readJson(page, 'chat_history_role1', []);
  const familyToastOk = await page.evaluate(() => document.getElementById('toast').textContent);
  check('亲属卡操作后卡片状态已保存', cards.length === 1 && cards[0].status === 'active', cards[0] && cards[0].status);
  check('亲属卡操作通知写入聊天', familyHistory.length === 1 &&
    familyHistory[0].mid === 'family_card_rfc_test_accept', familyHistory[0]);
  check('亲属卡操作成功提示', /已领取/.test(familyToastOk), { toast: familyToastOk });

  await seedFamily(true);
  cards = await readJson(page, 'maomao_role_family_cards_v1', []);
  familyHistory = await readJson(page, 'chat_history_role1', []);
  const familyToastFail = await page.evaluate(() => document.getElementById('toast').textContent);
  check('亲属卡通知失败时卡片状态仍保存', cards.length === 1 && cards[0].status === 'active', cards[0] && cards[0].status);
  check('亲属卡通知失败时聊天不写入', familyHistory.length === 0, { length: familyHistory.length });
  check('亲属卡通知失败有明确提示', /卡片操作已保存，但聊天通知未写入/.test(familyToastFail), { toast: familyToastFail });

  await context.close();
  console.log('\nDIALOGS ' + JSON.stringify(dialogs));
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}

if (failures) {
  console.error('\n存在失败断言：' + failures);
  process.exitCode = 1;
} else {
  console.log('\n全部断言通过');
}
