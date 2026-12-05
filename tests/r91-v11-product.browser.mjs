import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

const origin = process.env.R91_TEST_ORIGIN || 'http://127.0.0.1:5174';
const shots = process.env.R91_SCREENSHOTS;

test('V11 uses real chat routes, read pointers, settings and attachment handlers', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    if (shots) await mkdir(shots, { recursive: true });
    for (const width of [375, 390, 430, 1280]) {
      for (const colorScheme of ['light', 'dark']) {
        const page = await browser.newPage({ viewport: { width, height: 850 }, colorScheme, reducedMotion: 'reduce' });
        await page.addInitScript(() => {
          if (sessionStorage.getItem('v11-seeded')) return;
          sessionStorage.setItem('v11-seeded', '1');
          localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'v11-role', name: '小满' }]));
          localStorage.setItem('phone_groups', JSON.stringify([
            { id: 'g-v11', name: '周末碰面', ownerId: '__user', members: [{ id: 'v11-role', name: '小满' }] }
          ]));
          localStorage.setItem('chat_history_v11-role', JSON.stringify([
            { role: 'assistant', type: 'text', text: '今天过得怎么样？', time: Date.now() - 1000 },
            { role: 'assistant', type: 'voice', text: '', duration: 3, time: Date.now() }
          ]));
        });
        await page.goto(origin + '/chat/chat/chat.html');
        const row = page.locator('[data-id="v11-role"]');
        await row.waitFor();
        await row.locator('.chat-time [aria-label="新消息"]').waitFor();
        await row.locator('.chat-avatar img[src*="avatar-bunny"]').waitFor();
        assert.equal(await page.getByRole('heading', { name: '最近对话' }).count(), 1);
        assert.equal(await page.getByRole('button', { name: '更换封面' }).isVisible(), true);
        if (shots) await page.screenshot({ path: shots + '/home-' + width + '-' + colorScheme + '.png' });
        await row.click();
        await page.waitForURL(/chat-detail\.html.*id=v11-role/);
        const text = page.locator('.r91-text-bubble', { hasText: '今天过得怎么样？' });
        const voice = page.locator('.bubble-voice').first();
        await voice.waitFor();
        assert.equal(Math.round((await text.boundingBox()).height), 40);
        assert.equal(Math.round((await voice.boundingBox()).height), 40);
        await page.locator('#plus-action-btn').click();
        const menu = page.locator('#plusPanelOverlay.active #plusPanelSheet');
        await menu.waitFor();
        assert.equal(await menu.locator('[data-plus-section="group"]').isDisabled(), true);
        await menu.locator('[data-plus-section="more"]').click();
        await menu.locator('[data-feat="video"]').waitFor();
        if (shots) await page.screenshot({ path: shots + '/plus-' + width + '-' + colorScheme + '.png' });
        await menu.locator('[data-plus-section="more"]').click();
        await menu.locator('[data-feat="video"]').waitFor({ state: 'hidden' });
        await menu.locator('[data-feat="img"]').click();
        const consent = page.locator('#chatImagePrivacyContinue');
        await consent.waitFor();
        const file = page.waitForEvent('filechooser');
        await consent.click();
        assert.equal((await file).isMultiple(), true);
        await page.goto(origin + '/chat/chat/chat-settings.html?roleId=v11-role');
        for (const id of ['proactiveContactToggle', 'followUpToggle', 'autoCallToggle', 'autoInteractToggle', 'autoMomentToggle', 'autoCommentToggle', 'bubbleModeOptions', 'memOptList']) {
          assert.equal(await page.locator('#' + id).count(), 1, id);
        }
        await page.goto(origin + '/chat/chat/chat-detail.html?id=g-v11');
        await page.locator('#plus-action-btn').click();
        await page.locator('#plusPanelSheet [data-plus-section="group"]').click();
        for (const feature of ['group-poll', 'group-chain', 'group-call']) {
          await page.locator('#plusPanelSheet [data-feat="' + feature + '"]').waitFor();
        }
        await page.goto(origin + '/chat/chat/chat-settings.html?roleId=g-v11');
        await page.waitForURL(/group-play[.]html[?]id=g-v11/);
        const expand = page.locator('[data-group-action="expand"]');
        await expand.click();
        const tools = page.locator('.group-home-tools button');
        await tools.first().waitFor();
        assert.equal(await tools.count(), 3);
        assert.equal(await page.getByRole('button', { name: '邀请成员' }).isEnabled(), true);
        if (shots) await page.screenshot({ path: shots + '/group-settings-' + width + '-' + colorScheme + '.png' });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
