// 信封短句不拆折回归：短信整段在上折页，长信只在段落/句末边界分折。
// Run: ENGINE=chromium|webkit node tests/envelope-short-letter.browser.mjs
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await engine.launch();
  const cases = [
    { name: 'short', content: '我很好，别担心。', panels: ['我很好，别担心。', '', ''] },
    { name: 'one-line', content: '今天的风很轻，我想你了。', panels: ['今天的风很轻，我想你了。', '', ''] },
  ];
  for (const [width, height] of [[390, 844], [820, 1180]]) {
    for (const { name, content, panels } of cases) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
      await page.addInitScript(() => localStorage.setItem('ai_custom_characters',
        JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
      await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
      await page.locator('#writeButton').tap();
      await page.locator('#letterTitle').fill('测试信');
      await page.locator('#letterContent').fill(content);
      await page.locator('#sendLetterButton').tap();
      await page.locator('[data-is-draft="0"]').first().tap();
      await page.locator('#detailEnvelope').tap();
      await page.locator('#detailEnvelope[aria-disabled="false"]').waitFor({ state: 'attached' });
      const texts = await page.evaluate(() => ['paperTopText', 'paperMidText', 'paperBottomText']
        .map(id => document.getElementById(id).textContent));
      assert.deepEqual(texts, panels, `${name} @${width} must not split a short letter across folds`);
      await page.close();
    }
    // 长信：三折都有内容、末段在下折页、面板不重叠、折回后高度回到封面高
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    await page.addInitScript(() => localStorage.setItem('ai_custom_characters',
      JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
    await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
    await page.locator('#writeButton').tap();
    await page.locator('#letterTitle').fill('长信');
    await page.locator('#letterContent').fill(
      '第一段。\n' + '这是一封写给你很长很长的信，里面装着很多很多的话。\n'.repeat(30) + '最后一段，晚安。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#detailEnvelope').tap();
    await page.locator('#detailEnvelope[aria-disabled="false"]').waitFor({ state: 'attached' });
    const m = await page.evaluate(() => {
      const rect = id => document.getElementById(id).getBoundingClientRect();
      return {
        texts: ['paperTopText', 'paperMidText', 'paperBottomText']
          .map(id => document.getElementById(id).textContent),
        top: rect('panelTop'), mid: rect('panelMid'), bottom: rect('panelBottom'),
        stageH: document.getElementById('letterStage').offsetHeight,
      };
    });
    assert.ok(m.texts.every(t => t.length > 0), 'long letter fills all three folds');
    assert.ok(m.texts[2].includes('最后一段，晚安。'), 'last paragraph stays in bottom fold');
    assert.ok(m.mid.top >= m.top.bottom - 1 && m.bottom.top >= m.mid.bottom - 1, 'panels must not overlap');
    assert.ok(m.stageH > height * 0.9, 'long letter is not clipped');
    assert.equal(await page.evaluate(() =>
      getComputedStyle(document.querySelector('#panelTop .panel-back')).visibility), 'hidden',
      'unfolded top panel must not show its mirrored back (WebKit overlap)');
    await page.close();
    console.log('Envelope short-letter pass:', width);
  }
} finally {
  await browser?.close();
  await server.close();
}
