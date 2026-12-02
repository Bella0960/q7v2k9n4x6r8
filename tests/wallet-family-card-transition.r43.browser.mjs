/**
 * B02-03 R43 + R44：亲属卡状态转换通知 · 真实浏览器端到端回归
 *
 * 真实性保证：
 *   1. 直接加载当前 checkout 仓库根中真实的 wallet/family-cards.html、
 *      shared/js/phone/role_family_cards.js、shared/js/phone/chat-history-atomic.js；
 *      不 mock 被测业务函数，不用正则提取源码代替运行，不依赖仓库外目录。
 *   2. 只种入合成角色与合成卡片作为环境数据，数据与被测逻辑隔离。
 *   3. 聊天历史由真实 ChatHistoryAtomic（Web Locks + BroadcastChannel + 同源 localStorage）写入。
 *   4. 两标签场景使用同一 BrowserContext、同源 localStorage、浏览器原生 Web Locks 与
 *      BroadcastChannel；一个标签执行真实亲属卡操作，另一个标签用真实原子引擎并发写独立消息。
 *
 * 运行（仓库根）：npm run test:wallet:family-card:browser
 *             或 node tests/wallet-family-card-transition.r43.browser.mjs
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// R44：服务根目录就是当前 Git checkout 的仓库根（tests 的上一级），
// 不再指向 r43-runtime 或任何仓库外临时镜像。
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8931;
const BASE = 'http://127.0.0.1:' + PORT;
const ROLE = 'role_r43';
const CARD_KEY = 'maomao_role_family_cards_v1';
const HISTORY_KEY = 'chat_history_' + ROLE;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};

function startServer() {
  return new Promise(resolvePromise => {
    const server = createServer(async (req, res) => {
      try {
        let rel = decodeURIComponent((req.url || '/').split('?')[0]);
        if (rel === '/') rel = '/index.html';
        let path = normalize(resolve(ROOT, '.' + rel));
        if (!path.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        let info;
        try { info = await stat(path); } catch (e) { res.writeHead(404); res.end(); return; }
        if (info.isDirectory()) path = resolve(path, 'index.html');
        const body = await readFile(path);
        res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(body);
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    server.listen(PORT, '127.0.0.1', () => resolvePromise(server));
  });
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + JSON.stringify(detail)));
}

/** 种入合成卡片（环境数据），不触碰被测函数 */
function seedScript(cards, extra) {
  const payload = { cards, extra: extra || {} };
  return `(function(){try{` +
    `if(window.localStorage.getItem(${JSON.stringify(CARD_KEY)})===null)` +
    `window.localStorage.setItem(${JSON.stringify(CARD_KEY)},${JSON.stringify(JSON.stringify(cards))});` +
    `var e=${JSON.stringify(payload.extra)};for(var k in e){if(e.hasOwnProperty(k)&&` +
    `window.localStorage.getItem(k)===null)window.localStorage.setItem(k,e[k]);}` +
    `}catch(err){console.error('seed',err)}})();`;
}

function makeCard(id, status, extra) {
  return Object.assign({
    id, roleId: ROLE, roleName: '阿甲', kind: 'family',
    monthlyLimit: 500, singleLimit: 200, note: '测试卡',
    status, createdAt: 1700000000000, acceptedAt: 0, history: []
  }, extra || {});
}

async function newPage(ctx, cards, extra) {
  const page = await ctx.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:8931)/, r => r.abort());
  page.on('pageerror', e => console.log('  [pageerror]', e.message.slice(0, 160)));
  // 先导航建立同源上下文，再写种子并 reload，避免 addInitScript 在 opaque origin 阶段
  // 访问 localStorage 抛错导致种子未落地。
  await page.goto(BASE + '/wallet/family-cards.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ cards, extra, cardKey }) => {
    if (window.localStorage.getItem(cardKey) === null)
      window.localStorage.setItem(cardKey, JSON.stringify(cards));
    for (const k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k) && window.localStorage.getItem(k) === null)
        window.localStorage.setItem(k, extra[k]);
    }
  }, { cards, extra: extra || {}, cardKey: CARD_KEY });
  await page.reload({ waitUntil: 'domcontentloaded' });
  // 用显式轮询代替 waitForFunction：后者在本环境偶发无法观察页面全局对象。
  let ready = false;
  for (let i = 0; i < 100; i++) {
    ready = await page.evaluate(() => !!(window.RoleFamilyCards && window.ChatHistoryAtomic));
    if (ready) break;
    await page.waitForTimeout(100);
  }
  if (!ready) throw new Error('globals not ready: RoleFamilyCards/ChatHistoryAtomic');
  return page;
}

async function readHistory(page) {
  return page.evaluate(key => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  }, HISTORY_KEY);
}

/** 点击真实按钮，等待历史条数增长 */
async function clickAction(page, action, cardId, expectCount) {
  await page.click(`[data-action="${action}"][data-id="${cardId}"]`, { force: true });
  await page.waitForFunction(({ key, count }) => {
    const raw = window.localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return arr.length >= count;
  }, { key: HISTORY_KEY, count: expectCount }, { timeout: 15000 });
}

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    /* ========== 场景 1：pause → resume → pause 三次真实操作，三条消息三个不同 mid ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('c1', 'active')]);
      await clickAction(page, 'pause', 'c1', 1);
      await page.waitForFunction(() => window.RoleFamilyCards.find('c1').status === 'paused');
      await clickAction(page, 'resume', 'c1', 2);
      await page.waitForFunction(() => window.RoleFamilyCards.find('c1').status === 'active');
      await clickAction(page, 'pause', 'c1', 3);
      const history = await readHistory(page);
      const mids = history.map(m => m.mid);
      check('1a 三次操作产生三条消息', history.length === 3, history.length);
      check('1b 三个 mid 全部不同', new Set(mids).size === 3, mids);
      check('1c 卡片状态为 paused', await page.evaluate(() => window.RoleFamilyCards.find('c1').status) === 'paused');
      const card = await page.evaluate(() => window.RoleFamilyCards.find('c1'));
      check('1d operationSeq 累计为 3', card.operationSeq === 3, card.operationSeq);
      await ctx.close();
    }

    /* ========== 场景 2：同一操作重试复用原 operationId，聊天历史只保留一条 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('c2', 'active')]);
      const result = await page.evaluate(() => {
        const api = window.RoleFamilyCards;
        const first = api.update('c2', 'pause');
        const retry = api.update('c2', 'pause');
        return {
          firstId: first.operationId, retryId: retry.operationId,
          firstRetried: first.retried, retryRetried: retry.retried,
          status: api.find('c2').status, seq: api.find('c2').operationSeq
        };
      });
      check('2a 首次 pause 为真实转换', result.firstRetried === false, result);
      check('2b 重试 pause 被识别为 retry', result.retryRetried === true, result);
      check('2c 重试复用同一 operationId', result.firstId === result.retryId, result);
      check('2d 重试不改状态、不递增序号', result.status === 'paused' && result.seq === 1, result);
      // 用真实原子引擎以相同 mid 写两次 → 幂等去重，只保留一条
      const wrote = await page.evaluate(async key => {
        const mid = 'family_card_c2_' + window.RoleFamilyCards.find('c2').operationId;
        const msg = { role: 'user', type: 'text', text: 'x', time: Date.now(), mid };
        const r1 = await window.ChatHistoryAtomic.appendManyIf('role_r43', [msg], null, []);
        const r2 = await window.ChatHistoryAtomic.appendManyIf('role_r43', [msg], null, []);
        const raw = window.localStorage.getItem(key);
        return { r1: r1.ok, r2: r2.ok, count: raw ? JSON.parse(raw).length : 0, mid };
      }, HISTORY_KEY);
      check('2e 同一 mid 两次写入历史只保留一条', wrote.count === 1, wrote);
      await ctx.close();
    }

    /* ========== 场景 3：通知首次失败，随后补发；卡片状态始终正确，无重复消息 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('c3', 'active')]);
      // 让引擎首次失败：拦截 appendManyIf 仅第一次返回 LOCK_UNAVAILABLE（不 mock 被测业务函数，
      // 仅模拟原子引擎的瞬时锁失败；卡片状态与通知状态仍由真实页面逻辑处理）。
      await page.evaluate(() => {
        const atomic = window.ChatHistoryAtomic;
        const original = atomic.appendManyIf.bind(atomic);
        let first = true;
        atomic.appendManyIf = (...args) => {
          if (first) { first = false; return Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } }); }
          return original(...args);
        };
      });
      await page.click('[data-action="pause"][data-id="c3"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.find('c3').status === 'paused');
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('c3')).length > 0, null, { timeout: 5000 });
      const before = await readHistory(page);
      check('3a 通知失败时卡片状态已保存为 paused', await page.evaluate(() => window.RoleFamilyCards.find('c3').status) === 'paused');
      check('3b 通知失败时保留可重试状态', await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('c3')).length > 0));
      check('3c 通知失败时聊天历史为空', before.length === 0, before.length);
      // 点击真实补发按钮
      await page.click('[data-action="resend-notice"][data-id="c3"]', { force: true });
      await page.waitForFunction(key => {
        const raw = window.localStorage.getItem(key);
        return raw && JSON.parse(raw).length >= 1;
      }, HISTORY_KEY, { timeout: 15000 });
      const after = await readHistory(page);
      check('3d 补发成功后聊天历史有一条', after.length === 1, after.length);
      check('3e 补发成功后清除待补发状态', await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('c3')).length === 0));
      check('3f 补发不生成新 mid（与原 pending 一致）', after[0].mid === 'family_card_c3_' + await page.evaluate(() => window.RoleFamilyCards.find('c3').operationId), after[0].mid);
      await ctx.close();
    }

    /* ========== 场景 4：原子引擎缺失 / LOCK_UNAVAILABLE 时不走无锁覆盖，卡片状态与通知状态分离 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.addInitScript(seedScript([makeCard('c4', 'active')]));
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:8931)/, r => r.abort());
      // 阻断 chat-history-atomic.js 加载 → 引擎缺失
      await page.route('**/chat-history-atomic.js*', r => r.abort());
      await page.goto(BASE + '/wallet/family-cards.html', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.RoleFamilyCards, null, { timeout: 15000 });
      const hasAtomic = await page.evaluate(() => !!(window.ChatHistoryAtomic && typeof window.ChatHistoryAtomic.appendManyIf === 'function'));
      check('4a 原子引擎确实缺失', hasAtomic === false, hasAtomic);
      await page.click('[data-action="pause"][data-id="c4"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.find('c4').status === 'paused');
      const hist = await readHistory(page);
      check('4b 引擎缺失时卡片状态仍保存', await page.evaluate(() => window.RoleFamilyCards.find('c4').status) === 'paused');
      check('4c 引擎缺失时不写聊天历史（无无锁覆盖）', hist.length === 0, hist.length);
      check('4d 引擎缺失时保留可重试状态', await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('c4')).length > 0));
      await ctx.close();
    }

    /* ========== 场景 5：两个真实标签页并发写同一聊天历史，互不覆盖 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pageA = await newPage(ctx, [makeCard('c5', 'active')]);
      // 标签 B 同源加载同一页面（不同卡片种子，不覆盖已有数据）
      const pageB = await ctx.newPage();
      await pageB.addInitScript(seedScript([makeCard('c5b', 'active')]));
      await pageB.goto(BASE + '/wallet/family-cards.html', { waitUntil: 'domcontentloaded' });
      await pageB.waitForFunction(() => !!(window.RoleFamilyCards && window.ChatHistoryAtomic), null, { timeout: 15000 });

      // 两个标签同时写同一 roleId 的历史：A 走真实亲属卡操作，B 走真实原子引擎写独立消息
      const independent = { role: 'user', type: 'text', text: '来自另一标签的独立消息', time: Date.now(), mid: 'independent_b_' + Date.now() };
      const [writeB] = await Promise.all([
        pageB.evaluate(async (msg) => {
          const r = await window.ChatHistoryAtomic.appendManyIf('role_r43', [msg], null, []);
          return { ok: r.ok, code: r.error && r.error.code };
        }, independent),
        (async () => {
          await pageA.click('[data-action="pause"][data-id="c5"]', { force: true });
          await pageA.waitForFunction(() => window.RoleFamilyCards.find('c5').status === 'paused');
          return true;
        })()
      ]);
      // 等待两边都同步
      await pageA.waitForTimeout(600);
      await pageB.waitForTimeout(600);
      const historyA = await readHistory(pageA);
      const historyB = await readHistory(pageB);
      const midsA = historyA.map(m => m.mid).filter(Boolean);
      const midsB = historyB.map(m => m.mid).filter(Boolean);
      check('5a 标签 B 独立消息写入成功', writeB.ok === true, writeB);
      check('5b 标签 A 看到两条消息（自己的通知 + B 的独立消息）', historyA.length === 2, historyA.map(m => m.text));
      check('5c 标签 B 也看到两条消息', historyB.length === 2, historyB.map(m => m.text));
      check('5d 两个 mid 都保留，互不覆盖', midsA.length === 2 && midsA.includes(independent.mid) && midsA.some(m => m.startsWith('family_card_c5_')), midsA);
      await ctx.close();
    }

    /* ========== 场景 6：旧卡片数据（无 operationId 字段）仍可读可操作 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const legacy = makeCard('legacy1', 'active');
      delete legacy.operationId; delete legacy.operationSeq;
      legacy.history = [{ amount: 30, note: '旧消费', appId: 'shop', time: 1699999999999 }];
      const page = await newPage(ctx, [legacy]);
      const readBefore = await page.evaluate(() => {
        const c = window.RoleFamilyCards.find('legacy1');
        return { status: c.status, limit: c.monthlyLimit, historyLen: c.history.length };
      });
      check('6a 旧卡片可正常读取', readBefore.status === 'active' && readBefore.limit === 500 && readBefore.historyLen === 1, readBefore);
      await page.click('[data-action="pause"][data-id="legacy1"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.find('legacy1').status === 'paused');
      const after = await page.evaluate(() => {
        const c = window.RoleFamilyCards.find('legacy1');
        return { status: c.status, historyLen: c.history.length, hasOp: !!c.operationId };
      });
      check('6b 旧卡片可正常操作且不丢失消费记录', after.status === 'paused' && after.historyLen === 1, after);
      check('6c 旧卡片真实转换后获得新 operationId', after.hasOp === true, after);
      await ctx.close();
    }

    /* ========== R44 场景 7：pause 失败不补发 → resume 成功；pause 队列项不丢 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('q7', 'active')]);
      // 原子引擎按 action 反馈失败：只有 pause 那次失败（模拟瞬时锁失败）
      await page.evaluate(() => {
        const atomic = window.ChatHistoryAtomic;
        const original = atomic.appendManyIf.bind(atomic);
        atomic.appendManyIf = (roleId, msgs, guard, initial) => {
          const isPause = msgs.some(m => /_pause_/.test(String(m.mid || '')));
          if (isPause) return Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } });
          return original(roleId, msgs, guard, initial);
        };
      });
      await page.click('[data-action="pause"][data-id="q7"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q7')).length === 1);
      await page.click('[data-action="resume"][data-id="q7"]', { force: true });
      await page.waitForFunction(key => {
        const raw = window.localStorage.getItem(key);
        return raw && JSON.parse(raw).length >= 1;
      }, HISTORY_KEY, { timeout: 15000 });
      const state = await page.evaluate(() => ({
        pending: window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q7')),
        status: window.RoleFamilyCards.find('q7').status
      }));
      const hist = await readHistory(page);
      check('7a 后续 resume 成功不覆盖未补发的 pause 通知', state.pending.length === 1 && /_pause_/.test(state.pending[0].mid), state.pending);
      check('7b resume 通知已正常写入历史', hist.length === 1 && /_resume_/.test(hist[0].mid), hist.map(m => m.mid));
      check('7c 卡片状态为 active', state.status === 'active', state.status);
      await ctx.close();
    }

    /* ========== R44 场景 8：pause 失败 + resume 失败 → 两条 pending，补发各写一条 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('q8', 'active')]);
      await page.evaluate(() => {
        const atomic = window.ChatHistoryAtomic;
        atomic.appendManyIf = () => Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } });
      });
      await page.click('[data-action="pause"][data-id="q8"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q8')).length === 1);
      await page.click('[data-action="resume"][data-id="q8"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q8')).length === 2);
      const pending = await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q8')));
      check('8a 两条失败通知独立入队互不覆盖', pending.length === 2 && pending.some(p => /_pause_/.test(p.mid)) && pending.some(p => /_resume_/.test(p.mid)), pending.map(p => p.mid));
      // 恢复真实原子引擎后补发
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 100; i++) { if (await page.evaluate(() => !!window.RoleFamilyCards)) break; await page.waitForTimeout(100); }
      await page.click('[data-action="resend-notice"][data-id="q8"]', { force: true });
      await page.waitForFunction(key => {
        const raw = window.localStorage.getItem(key);
        return raw && JSON.parse(raw).length >= 2;
      }, HISTORY_KEY, { timeout: 15000 });
      const hist = await readHistory(page);
      const left = await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q8')).length);
      check('8b 补发两条各写入一条消息', hist.length === 2, hist.map(m => m.mid));
      check('8c 补发成功后队列清空', left === 0, left);
      await ctx.close();
    }

    /* ========== R44 场景 9：部分补发成功只删除成功项，失败项保留 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('q9', 'active')]);
      await page.evaluate(() => {
        const atomic = window.ChatHistoryAtomic;
        atomic.appendManyIf = () => Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } });
      });
      await page.click('[data-action="pause"][data-id="q9"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q9')).length === 1);
      await page.click('[data-action="resume"][data-id="q9"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q9')).length === 2);
      // reload 恢复真实引擎，再让 pause 那 mid 成功、resume 那 mid 继续失败
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 100; i++) { if (await page.evaluate(() => !!window.RoleFamilyCards)) break; await page.waitForTimeout(100); }
      await page.evaluate(() => {
        const atomic = window.ChatHistoryAtomic;
        const original = atomic.appendManyIf.bind(atomic);
        atomic.appendManyIf = (roleId, msgs, guard, initial) => {
          const isResume = msgs.some(m => /_resume_/.test(String(m.mid || '')));
          if (isResume) return Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } });
          return original(roleId, msgs, guard, initial);
        };
      });
      await page.click('[data-action="resend-notice"][data-id="q9"]', { force: true });
      await page.waitForFunction(key => {
        const raw = window.localStorage.getItem(key);
        return raw && JSON.parse(raw).length >= 1;
      }, HISTORY_KEY, { timeout: 15000 });
      const state = await page.evaluate(() => ({
        pending: window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q9'))
      }));
      const hist = await readHistory(page);
      check('9a 成功的 pause 消息已写入', hist.length === 1 && /_pause_/.test(hist[0].mid), hist.map(m => m.mid));
      check('9b 只删除成功项，resume 失败项保留', state.pending.length === 1 && /_resume_/.test(state.pending[0].mid), state.pending.map(p => p.mid));
      await ctx.close();
    }

    /* ========== R44 场景 10：重复点击补发，同一 mid 幂等不重复消息 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('q10', 'active')]);
      await page.evaluate(() => { window.ChatHistoryAtomic.appendManyIf = () => Promise.resolve({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } }); });
      await page.click('[data-action="pause"][data-id="q10"]', { force: true });
      await page.waitForFunction(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q10')).length === 1);
      // reload 恢复真实原子引擎（此前被覆盖为永远失败），再用同一 mid 真实写入两次
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 100; i++) { if (await page.evaluate(() => !!window.ChatHistoryAtomic)) break; await page.waitForTimeout(100); }
      const mid = await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q10'))[0].mid);
      const dup = await page.evaluate(async ({ key, mid }) => {
        const msg = { role: 'user', type: 'text', text: '补发', time: Date.now(), mid };
        const r1 = await window.ChatHistoryAtomic.appendManyIf('role_r43', [msg], null, []);
        await window.ChatHistoryAtomic.appendManyIf('role_r43', [msg], null, []);
        const raw = window.localStorage.getItem(key);
        return { ok: r1.ok, count: raw ? JSON.parse(raw).length : 0 };
      }, { key: HISTORY_KEY, mid });
      check('10a 同一 mid 两次写入只保留一条消息', dup.ok === true && dup.count === 1, dup);
      await ctx.close();
    }

    /* ========== R44 场景 11：旧单条 pendingNotice 无损迁移并补发 ========== */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await newPage(ctx, [makeCard('q11', 'paused', { operationId: 'op_q11_pause_1', operationSeq: 1 })]);
      // 直接写入 R43 旧格式单条 pendingNotice
      await page.evaluate(() => {
        const cards = window.RoleFamilyCards.readAll();
        cards[0].pendingNotice = {
          operationId: 'op_q11_pause_1', mid: 'family_card_q11_op_q11_pause_1',
          action: 'pause', message: '旧版暂停通知', status: 'paused'
        };
        window.RoleFamilyCards.writeAll(cards);
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 100; i++) { if (await page.evaluate(() => !!window.RoleFamilyCards)) break; await page.waitForTimeout(100); }
      const migrated = await page.evaluate(() => window.RoleFamilyCards.readPendingNotices(window.RoleFamilyCards.find('q11')));
      check('11a 旧单条字段无损进入队列视图', migrated.length === 1 && migrated[0].mid === 'family_card_q11_op_q11_pause_1' && migrated[0].message === '旧版暂停通知', migrated);
      const btnText = await page.textContent('[data-action="resend-notice"][data-id="q11"]');
      check('11b UI 显示待补发数量', /1/.test(btnText || ''), btnText);
      await page.click('[data-action="resend-notice"][data-id="q11"]', { force: true });
      await page.waitForFunction(key => {
        const raw = window.localStorage.getItem(key);
        return raw && JSON.parse(raw).length >= 1;
      }, HISTORY_KEY, { timeout: 15000 });
      const hist = await readHistory(page);
      check('11c 旧字段通知补发成功且 mid 不变', hist.length === 1 && hist[0].mid === 'family_card_q11_op_q11_pause_1', hist.map(m => m.mid));
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }

  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
