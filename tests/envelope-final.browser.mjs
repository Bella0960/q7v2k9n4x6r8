// 信封定版接线回归：打开→抽信→三折展开→逐张翻；逐张验底部留白/纸底完整/落款完整。
// Run: ENGINE=chromium|webkit node tests/envelope-final.browser.mjs
// Screenshots per page: SCREENSHOT_DIR=/tmp/env-shots ENGINE=webkit node tests/envelope-final.browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engineName = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
const engine = engineName === 'webkit' ? webkit : chromium;
const shotDir = process.env.SCREENSHOT_DIR || '';
if (shotDir) await mkdir(shotDir, { recursive: true });
const server = await startPwaBuiltServer();
let browser;

const LONG = [
  '亲爱的你，',
  '今天路过那家小店，门口的风铃还在响。我站在那里想了很久，想把这一天慢慢写给你听。',
  '早上醒来的时候天还没亮透，窗帘边漏进来一点灰蓝色的光。我把今天看到的画面一张一张在心里拼起来，拼成一封长长的信。',
  '第一张是河边的雾。雾把桥藏了一半，只剩下栏杆和几个慢慢走的人，像一张没印完的照片，边角还带着一点潮气。',
  '第二张是小店的窗。窗里摆着旧书和干花，玻璃上有一层薄薄的水汽，有人用手指在上面画了一个小小的圆，圆里透出暖黄色的光。',
  '第三张是傍晚的天。云被风推着走，颜色从浅金变成雾粉，最后安安静静地沉下去，整条街都慢了下来。',
  '写到这里，信纸已经叠了好几张。没关系，长就长吧，一张一张翻着看，像把日子一页一页翻过去，每一页都有呼吸。',
  '等你回来，我们一起去吃那家小店，再沿着河边慢慢走回家。路上你慢慢说，我慢慢听，不催你，也不催时间。',
  '这封信先替我抱抱你。晚安，好梦。',
].join('\n\n');

async function openLetter(page, title, content) {
  await page.addInitScript(() => localStorage.setItem('ai_custom_characters',
    JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
  await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
  await page.locator('#writeButton').tap();
  await page.locator('#letterTitle').fill(title);
  await page.locator('#letterContent').fill(content);
  await page.locator('#sendLetterButton').tap();
  await page.locator('[data-is-draft="0"]').first().tap();
  await page.locator('#envFinalEnvelope').waitFor({ state: 'visible' });
  await page.locator('#envFinalEnvelope').tap();
  await page.waitForFunction(() => document.getElementById('detailView').classList.contains('env-final-opened'));
}

async function auditEveryPage(page, label) {
  const audit = await page.evaluate(() => window.__envelopeFinal.audit());
  assert.ok(audit.length >= 1, label + ': at least one page');
  for (const row of audit) {
    assert.ok(row.bottomReservePx >= 39,
      `${label} page ${row.page}: bottom reserve ${row.bottomReservePx}px must be >=39 (no clipped text)`);
    assert.ok(row.paperFullyVisible,
      `${label} page ${row.page}: paper ${row.paperTop}..${row.paperBottom} must fit viewport ${row.viewportH} (no missing paper)`);
  }
  console.log(label, 'audit', JSON.stringify(audit));
  return audit;
}

async function screenshotEveryPage(page, label) {
  const total = await page.evaluate(() => window.__envelopeFinal.pages);
  const texts = [];
  for (let i = 0; i < total; i++) {
    await page.evaluate(n => window.__envelopeFinal.flipTo(n), i);
    await page.waitForTimeout(560);
    // 只拼正文段落+落款：每页重复的页眉（No./日期）与首张标题不属于正文，
    // 否则段落跨页时页眉插入拼接处会误判段落丢失。
    texts.push(await page.evaluate(() => {
      const root = document.querySelector('.env-panel-bottom [data-env-page]');
      const body = [...root.querySelectorAll(':scope > p')].map(el => el.textContent).join('');
      const signoff = root.querySelector('.env-signoff')?.textContent || '';
      return body + signoff;
    }));
    if (shotDir) await page.screenshot({ path: `${shotDir}/${engineName}-${label}-p${i + 1}.png` });
  }
  return texts;
}

try {
  browser = await engine.launch();
  for (const [width, height] of [[390, 844], [390, 667], [360, 640], [430, 932], [390, 568]]) {
    const label = `${width}x${height}`;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    await openLetter(page, '一封长信', LONG);
    const audit = await auditEveryPage(page, label + ' long');
    assert.ok(audit.length > 1, label + ': long letter is a stack of pages');
    const pager = await page.locator('#envFinalPager').textContent();
    assert.match(pager, /\/ \d+/, label + ': faint page number shown');
    const texts = await screenshotEveryPage(page, label);
    const joined = texts.join('').replace(/\s+/g, '');
    for (const para of LONG.split('\n\n')) {
      assert.ok(joined.includes(para.replace(/\s+/g, '')), label + ': paragraph preserved: ' + para.slice(0, 12));
    }
    assert.ok(texts[texts.length - 1].includes('Warmly'), label + ': signoff complete on last page');
    assert.ok(!texts.slice(0, -1).some(t => t.includes('Warmly')), label + ': signoff only on last page');
    // 原有操作保留在最后一张；返回后可回看原文（重新密封再打开）
    assert.ok(await page.locator('#detailActions').isVisible(), label + ': reply/delete actions on last page');
    await page.locator('#detailBack').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#envFinalEnvelope').waitFor({ state: 'visible' });
    await page.close();
    console.log('Envelope final long pass:', label);
  }

  // 短信一页：无页码，落款同页完整
  const short = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await openLetter(short, '短信', '我很好，别担心。');
  assert.equal(await short.evaluate(() => window.__envelopeFinal.pages), 1, 'short letter is one page');
  assert.equal(await short.locator('#envFinalPager').textContent(), '', 'short letter shows no page number');
  await auditEveryPage(short, '390x844 short');
  const shortTexts = await screenshotEveryPage(short, '390x844-short');
  assert.ok(shortTexts[0].includes('我很好，别担心。') && shortTexts[0].includes('Warmly'),
    'short letter body and signoff complete on the single page');
  await short.close();

  // 大字体：注入 16px 正文后触发重分页，逐张仍无裁切
  const big = await browser.newPage({ viewport: { width: 390, height: 667 }, isMobile: true, hasTouch: true });
  await openLetter(big, '大字体长信', LONG);
  await big.addStyleTag({ content: '.env-final-page p{font-size:16px;line-height:1.9}' });
  await big.evaluate(() => window.dispatchEvent(new Event('resize')));
  await big.waitForTimeout(400);
  await auditEveryPage(big, '390x667 font16');
  await screenshotEveryPage(big, '390x667-font16');
  await big.close();
  console.log('Envelope final pass:', engineName);
} finally {
  await browser?.close();
  await server.close();
}
