// 信封定版补测：真实点击左右半边/左右滑动翻页、逐张原文段落分隔与长无标点段完整、
// 回信/编辑/删除/草稿旧入口、SW 资源登记与离线重开。双内核同一脚本。
// Run: ENGINE=chromium|webkit node tests/envelope-final-interactions.browser.mjs
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engineName = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
const engine = engineName === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
let browser;

const P1 = '【段一】' + '清晨的雾还没有散，河面像一张没有写完的纸。'.repeat(6) +
  '我把想说的话一句一句排好，排到最后才发现，最重要的那句一直站在最前面。'.repeat(3);
const P2 = '【段二】第一行写给今天\n第二行写给明天，中间只隔一个换行，不该被拆成两段。';
const P3 = '【段三】' + Array.from({ length: 60 }, (_, i) =>
  '无标点长段第' + String(i).padStart(3, '0') + '片').join('');
const P4 = '【段四】最后一段安安静静收尾，落款要在最后一张完整出现。';
const PARAS = [P1, P2, P3, P4];
const CONTENT = PARAS.join('\n\n');

async function newPage() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', serviceWorkers: 'allow',
  });
  await context.addInitScript(() => localStorage.setItem('ai_custom_characters',
    JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
  return context.newPage();
}

async function writeAndOpen(page, title, content) {
  await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
  await page.locator('#writeButton').tap();
  await page.locator('#letterTitle').fill(title);
  await page.locator('#letterContent').fill(content);
  await page.locator('#sendLetterButton').tap();
  await page.locator('[data-is-draft="0"]').first().tap();
  await page.locator('#envFinalEnvelope').waitFor({ state: 'visible' });
  await page.locator('#envFinalEnvelope').tap();
  await page.waitForFunction(() =>
    document.getElementById('detailView').classList.contains('env-final-opened') &&
    !window.__envelopeFinal.busy);
}

const pageIdx = page => page.evaluate(() => window.__envelopeFinal.pageIdx);
const pageCount = page => page.evaluate(() => window.__envelopeFinal.pages);

async function letterBox(page) {
  const box = await page.locator('#envFinalLetter').boundingBox();
  assert.ok(box, 'letter paper has a box');
  return box;
}

// 真实触摸点按（touchscreen.tap），落在纸面左/右半边。
async function tapHalf(page, side) {
  const box = await letterBox(page);
  const x = box.x + box.width * (side === 'right' ? 0.78 : 0.22);
  const y = box.y + box.height * 0.5;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(650);
}

// 真实滑动：Chromium 走 CDP 触摸序列；WebKit 无 CDP，走真实鼠标拖拽的
// pointerdown/move/up 输入管线（产品只听 pointer 事件，两条路都验同一处理）。
async function swipe(page, dx) {
  const box = await letterBox(page);
  const y = box.y + box.height * 0.5;
  const x0 = box.x + box.width * (dx < 0 ? 0.8 : 0.2);
  const x1 = x0 + dx;
  if (engineName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
    });
    await touch('touchStart', x0);
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', x0 + (dx * i) / 6);
      await page.waitForTimeout(30);
    }
    await touch('touchEnd', x1);
    await cdp.detach();
  } else {
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x1, y, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(650);
}

async function currentPageParas(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.env-panel-bottom [data-env-page]');
    return [...root.querySelectorAll(':scope > p')].map(el => el.textContent);
  });
}

try {
  browser = await engine.launch();

  /* ---------- 1. 真实点击/滑动翻页 + 逐张段落分隔 + 长无标点完整 ---------- */
  {
    const page = await newPage();
    await writeAndOpen(page, '段落与翻页', CONTENT);
    const total = await pageCount(page);
    assert.ok(total >= 3, `long letter stacks pages, got ${total}`);
    assert.equal(await pageIdx(page), 0);

    await tapHalf(page, 'left');
    assert.equal(await pageIdx(page), 0, 'tap left half on first page stays');

    const perPage = [await currentPageParas(page)];
    while ((await pageIdx(page)) < total - 1) {
      const before = await pageIdx(page);
      await tapHalf(page, 'right');
      assert.equal(await pageIdx(page), before + 1, 'tap right half flips to next page');
      perPage.push(await currentPageParas(page));
    }
    await tapHalf(page, 'right');
    assert.equal(await pageIdx(page), total - 1, 'tap right half on last page stays');

    await tapHalf(page, 'left');
    assert.equal(await pageIdx(page), total - 2, 'tap left half flips back');
    await swipe(page, -140);
    assert.equal(await pageIdx(page), total - 1, 'swipe left flips to next page');
    await swipe(page, 140);
    assert.equal(await pageIdx(page), total - 2, 'swipe right flips back');
    await swipe(page, -140);
    assert.equal(await pageIdx(page), total - 1, 'swipe left again reaches last page');

    // 逐张段落分隔：同一张上相邻两个 <p> 不得属于同一原文段落（假分段），
    // 一个 <p> 不得混入两段原文（真分段被吞）。
    const owner = text => PARAS.findIndex(p => p.includes(text.slice(0, 24)) ||
      text.includes(p.slice(0, 6)));
    for (const [i, paras] of perPage.entries()) {
      for (const text of paras) {
        const hits = PARAS.filter(p => text.includes(p.slice(0, 6)));
        assert.ok(hits.length <= 1, `page ${i + 1}: one <p> mixes paragraphs: ${text.slice(0, 30)}`);
      }
      for (let j = 1; j < paras.length; j++) {
        assert.notEqual(owner(paras[j]), owner(paras[j - 1]),
          `page ${i + 1}: false paragraph break inside one original paragraph`);
      }
    }
    const allParas = perPage.flat();
    assert.ok(allParas.some(t => t.includes('第一行写给今天\n第二行写给明天')),
      'single newline inside a paragraph is preserved, not split');
    const joined = allParas.join('');
    assert.equal(joined, PARAS.join(''),
      'every page together reproduces the original text exactly (no loss, no insertion)');
    assert.ok(joined.includes(P3), 'long no-punctuation paragraph is complete');
    const audit = await page.evaluate(() => window.__envelopeFinal.audit());
    for (const row of audit) {
      assert.ok(row.bottomReservePx >= 39, `page ${row.page} bottom reserve ${row.bottomReservePx}`);
      assert.ok(row.paperFullyVisible, `page ${row.page} paper fully visible`);
    }
    console.log(`[${engineName}] gestures+paragraphs pass, pages=${total}`);
    await page.context().close();
  }

  /* ---------- 1b. 短长信：旧三折切点落在段内句末时不得假分段 ---------- */
  {
    const shortParas = [
      '【甲段】' + '甲段第一句把清晨写得很慢，慢到能听见风铃。'.repeat(3) +
        '甲段第二句接着写河边的雾，雾里有人慢慢走。'.repeat(3),
      '【乙段】' + '乙段第一句写小店的窗，窗里有旧书和干花。'.repeat(1) +
        '乙段第二句写玻璃上的水汽，和一个小小的圆。'.repeat(1),
      '【丙段】' + '丙段第一句写傍晚的天，云被风推着走。'.repeat(3) +
        '丙段第二句安安静静收尾，把日子放回原处。'.repeat(3),
    ];
    const page = await newPage();
    await writeAndOpen(page, '段落分隔', shortParas.join('\n\n'));
    const total = await pageCount(page);
    const perPage = [await currentPageParas(page)];
    while ((await pageIdx(page)) < total - 1) {
      await tapHalf(page, 'right');
      perPage.push(await currentPageParas(page));
    }
    const ownerOf = text => shortParas.findIndex(p => p.includes(text.slice(0, 20)));
    for (const [i, paras] of perPage.entries()) {
      for (let j = 1; j < paras.length; j++) {
        assert.notEqual(ownerOf(paras[j]), ownerOf(paras[j - 1]),
          `short page ${i + 1}: false paragraph break inside one original paragraph`);
      }
    }
    assert.equal(perPage.flat().join(''), shortParas.join(''),
      'short letter text reproduced exactly');
    console.log(`[${engineName}] paragraph separation (panel-cut) pass, pages=${total}`);
    await page.context().close();
  }

  /* ---------- 2. 回信旧入口（最后一张） ---------- */
  {
    const page = await newPage();
    await writeAndOpen(page, '回信入口', CONTENT);
    while ((await pageIdx(page)) < (await pageCount(page)) - 1) await tapHalf(page, 'right');
    assert.ok(await page.locator('#detailActions').isVisible(), 'actions on last page');
    assert.ok(await page.locator('#askReplyButton').isVisible(), 'ask-reply entry kept');
    await page.locator('#replyButton').tap();
    await page.locator('#composeView.active').waitFor();
    assert.equal(await page.locator('#letterTitle').inputValue(), 'Re: 回信入口');
    assert.ok((await page.locator('#letterRecipient').inputValue()).length > 0,
      'reply recipient prefilled from original letter');
    await page.locator('#letterContent').fill('这是回信正文，旧入口寄出。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('#homeView.active').waitFor();
    assert.equal(await page.locator('[data-is-draft="0"]').count(), 2, 'reply sent via old flow');
    console.log(`[${engineName}] reply entry pass`);
    await page.context().close();
  }

  /* ---------- 3. 编辑旧入口 ---------- */
  {
    const page = await newPage();
    await writeAndOpen(page, '编辑入口', '编辑前的正文，只有这一段。');
    assert.ok(await page.locator('#detailEdit').isVisible(), 'edit entry visible after opening');
    await page.locator('#detailEdit').tap();
    await page.locator('#composeView.active').waitFor();
    assert.equal(await page.locator('#letterContent').inputValue(), '编辑前的正文，只有这一段。');
    await page.locator('#letterContent').fill('编辑后的正文，带新标记【已改】。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('#homeView.active').waitFor();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#envFinalEnvelope').tap();
    await page.waitForFunction(() =>
      document.getElementById('detailView').classList.contains('env-final-opened'));
    const paras = await currentPageParas(page);
    assert.ok(paras.join('').includes('【已改】'), 'edited content shows in final layer');
    assert.ok(!paras.join('').includes('编辑前'), 'old content replaced');
    console.log(`[${engineName}] edit entry pass`);
    await page.context().close();
  }

  /* ---------- 4. 删除旧入口（最后一张） ---------- */
  {
    const page = await newPage();
    page.on('dialog', dialog => dialog.accept());
    await writeAndOpen(page, '删除入口', CONTENT);
    while ((await pageIdx(page)) < (await pageCount(page)) - 1) await tapHalf(page, 'right');
    await page.locator('#deleteLetterButton').tap();
    await page.locator('#homeView.active').waitFor();
    assert.equal(await page.locator('[data-is-draft="0"]').count(), 0, 'letter deleted via old flow');
    console.log(`[${engineName}] delete entry pass`);
    await page.context().close();
  }

  /* ---------- 5. 草稿旧入口 ---------- */
  {
    const page = await newPage();
    await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
    await page.locator('#writeButton').tap();
    await page.locator('#letterTitle').fill('草稿入口');
    await page.locator('#letterContent').fill('草稿正文，先存着。');
    await page.locator('#saveDraftButton').tap();
    await page.locator('#homeView.active').waitFor();
    await page.locator('[data-filter="draft"]').tap();
    await page.locator('[data-is-draft="1"]').first().tap();
    await page.locator('#composeView.active').waitFor();
    assert.equal(await page.locator('#letterContent').inputValue(), '草稿正文，先存着。',
      'draft reopened with content intact');
    await page.locator('#letterContent').fill('草稿补完后寄出。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('#homeView.active').waitFor();
    await page.locator('[data-filter="sent"]').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#envFinalEnvelope').tap();
    await page.waitForFunction(() =>
      document.getElementById('detailView').classList.contains('env-final-opened'));
    assert.ok((await currentPageParas(page)).join('').includes('草稿补完后寄出'),
      'sent draft opens in final layer');
    console.log(`[${engineName}] draft entry pass`);
    await page.context().close();
  }

  /* ---------- 6. SW 资源登记 + 离线重开 ---------- */
  {
    const page = await newPage();
    await page.goto(server.origin + '/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller),
      null, { timeout: 45000 });
    // 预缓存是限时批量，轮询等定版 css/js 进缓存（登记缺失则超时失败）。
    let cached = null;
    for (let attempt = 0; attempt < 60 && !cached; attempt++) {
      cached = await page.evaluate(async () => {
        const urls = [];
        for (const key of await caches.keys()) {
          const cache = await caches.open(key);
          for (const req of await cache.keys()) urls.push(req.url);
        }
        const css = urls.find(u => u.includes('/envelope/envelope-final.css'));
        const js = urls.find(u => u.includes('/envelope/envelope-final.js'));
        return css && js ? { css, js } : null;
      });
      if (!cached) await page.waitForTimeout(500);
    }
    assert.ok(cached, 'envelope-final css/js precached by SW (APP_SHELL registration)');
    assert.match(cached.css, /mao_rev=[a-f0-9]{24}/, 'css precached with release stamp');
    assert.match(cached.js, /mao_rev=[a-f0-9]{24}/, 'js precached with release stamp');

    await writeAndOpen(page, '离线重开', '离线也要能回来读的信。');
    await page.locator('#detailBack').tap();
    await page.locator('#homeView.active').waitFor();

    const context = page.context();
    await context.setOffline(true);
    // 定版资源离线必须命中缓存（登记了却取不到 = 没登记）。
    const offlineAssets = await page.evaluate(async ({ css, js }) => {
      const out = {};
      for (const [name, url] of [['css', css], ['js', js]]) {
        try {
          const res = await fetch(url);
          out[name] = { status: res.status, type: res.headers.get('content-type') || '',
            body: (await res.text()).slice(0, 30000) };
        } catch (e) { out[name] = { status: 0, type: '', body: String(e) }; }
      }
      return out;
    }, cached);
    assert.equal(offlineAssets.css.status, 200, 'envelope-final.css served offline from SW cache');
    assert.match(offlineAssets.css.type, /text\/css/);
    assert.ok(offlineAssets.css.body.includes('env-final'), 'offline css is the final layer sheet');
    assert.equal(offlineAssets.js.status, 200, 'envelope-final.js served offline from SW cache');
    assert.ok(offlineAssets.js.body.includes('__envelopeFinal'), 'offline js is the final layer logic');

    // 受保护页面离线整页重开按账号门禁失败关闭：离线壳，不串登录页/私信内容。
    const blocked = await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(blocked?.status(), 503, 'offline reopen fails closed (account gate design)');
    const shell = await page.locator('body').innerText();
    assert.match(shell, /连接暂时中断/);
    assert.doesNotMatch(shell, /离线也要能回来读的信|欢迎回来/);

    // 联网后自动恢复原页，信还在，定版层可重开。
    const recovered = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await context.setOffline(false);
    assert.equal((await recovered)?.status(), 200, 'reconnect auto-recovers the envelope page');
    await page.locator('#homeView.active').waitFor();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#envFinalEnvelope').tap();
    await page.waitForFunction(() =>
      document.getElementById('detailView').classList.contains('env-final-opened'));
    assert.ok((await currentPageParas(page)).join('').includes('离线也要能回来读的信'),
      'letter readable again after offline/online cycle');
    console.log(`[${engineName}] SW registration + offline reopen pass`);
    await context.close();
  }

  console.log('Envelope final interactions pass:', engineName);
} finally {
  await browser?.close();
  await server.close();
}
