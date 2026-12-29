// 信封长信不裁切回归（定版逐张翻语义）。
// 旧版断言原三折长滚动舞台（#detailEnvelope/#letterStage 展开高度>视口、折回高度随封面）；
// 定版阅读层接管后旧舞台隐藏、长信改为一叠信纸逐张翻，旧断言已过时。
// 本版保留原意图：长文不缩小、不裁切、完整可达，且返回后可重新密封回看。
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engineName = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
const engine = engineName === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await engine.launch(engineName === 'chromium'
    ? { executablePath: process.env.CHROMIUM_PATH || undefined } : {});
  for (const width of [360, 411, 600]) {
    const page = await browser.newPage({ viewport: { width, height: 818 }, isMobile: true, hasTouch: true });
    await page.addInitScript(() => localStorage.setItem('ai_custom_characters',
      JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
    await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
    await page.locator('#writeButton').tap();
    await page.locator('#letterTitle').fill('原稿三折信纸');
    await page.locator('#letterContent').fill('第一段。\n' + '这是一封写给你很长很长的信。\n'.repeat(40) + '最后一段。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    // 定版层接管：旧信封/旧舞台隐藏，定版信封可见
    await page.locator('#envFinalEnvelope').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#detailEnvelope').isVisible(), false, 'legacy envelope hidden by final layer');
    assert.equal(await page.locator('#letterStage').isVisible(), false, 'legacy fold stage hidden by final layer');
    await page.locator('#envFinalEnvelope').tap();
    await page.waitForFunction(() => document.getElementById('detailView').classList.contains('env-final-opened'));
    // 长文不缩小不裁切：多页逐张审计底部留白与纸底完整
    const audit = await page.evaluate(() => window.__envelopeFinal.audit());
    assert.ok(audit.length > 1, 'long text paginates into a stack, not shrunk onto one page');
    for (const row of audit) {
      assert.ok(row.bottomReservePx >= 39, `page ${row.page}: bottom reserve ${row.bottomReservePx}px >= 39`);
      assert.ok(row.paperFullyVisible, `page ${row.page}: paper fully inside viewport`);
    }
    // 全文完整可达：逐张正文拼接含首尾段与全部重复句
    let joined = '';
    for (let i = 0; i < audit.length; i++) {
      await page.evaluate(n => window.__envelopeFinal.flipTo(n), i);
      await page.waitForTimeout(560);
      joined += await page.evaluate(() =>
        [...document.querySelectorAll('.env-panel-bottom [data-env-page] > p')]
          .map(el => el.textContent).join(''));
    }
    const flat = joined.replace(/\s+/g, '');
    assert.ok(flat.startsWith('第一段。'), 'first paragraph preserved');
    assert.ok(flat.endsWith('最后一段。'), 'last paragraph preserved on final page');
    assert.equal(flat.split('这是一封写给你很长很长的信。').length - 1, 40,
      'all 40 repeated sentences preserved, none clipped');
    // 返回后重新密封，可回看原文（等价旧版折回再展开）
    await page.locator('#detailBack').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#envFinalEnvelope').waitFor({ state: 'visible' });
    await page.locator('#envFinalEnvelope').tap();
    await page.waitForFunction(() => document.getElementById('detailView').classList.contains('env-final-opened'));
    assert.equal(await page.evaluate(() => window.__envelopeFinal.pages), audit.length,
      'reopened letter repaginates to the same page count');
    await page.close();
    console.log('Envelope fold pass:', engineName, width, 'pages', audit.length);
  }
} finally {
  await browser?.close();
  await server.close();
}
