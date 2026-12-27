import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xw0J0QAAAABJRU5ErkJggg==';
const server = await startPwaBuiltServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, serviceWorkers: 'block'});
  page.setDefaultTimeout(8000);
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 120)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname.endsWith('/chat/completions')) {
      requests.push({kind: 'text', body: route.request().postDataJSON()});
      return route.fulfill({json: {choices: [{message: {content: 'A quiet library at dusk, soft window light'}}]}});
    }
    if (url.pathname.endsWith('/images/generations')) {
      requests.push({kind: 'image', body: route.request().postDataJSON()});
      return route.fulfill({json: {data: [{b64_json: PNG_1X1}]}});
    }
    return route.continue();
  });
  const settings = server.origin + '/settings/settings.html';
  await page.goto(settings);
  await page.evaluate(origin => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([{id: 'r3-role', name: '测试角色', persona: '不变的人设'}]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{id: 'p1', name: '主方案', model: 'text-model', baseUrl: origin + '/v1', apiKey: 'example-key'}]));
    localStorage.setItem('api_active_profile', JSON.stringify('p1'));
    localStorage.setItem('api_settings', JSON.stringify({apiKey: 'example-key', baseUrl: origin + '/v1', model: 'text-model'}));
  }, server.origin);
  await page.reload();

  async function openGroup(groupIndex, label) {
    await page.locator('.lp-item[data-idx="' + groupIndex + '"]').press('Shift+Enter');
    const item = page.locator('#holoOverlay .holo-item', {hasText: label}).first();
    await item.waitFor();
    await item.click();
  }

  async function run(name, fn) {
    try {
      await fn();
      console.log('PASS', name);
    } catch (error) {
      console.log('FAIL', name, error.message.slice(0, 220));
      process.exitCode = 1;
    }
  }

  await run('role-images-save-generate-gallery-export', async () => {
    await openGroup(1, '角色生图与图库');
    await page.waitForFunction(() => /READY/.test(document.getElementById('roleImageStatus').textContent));
    const pageEl = page.locator('#sub-role-images');
    assert.ok(await pageEl.evaluate(el => el.classList.contains('active')));
    assert.equal(await page.locator('#roleImageGenerate').textContent(), '[ GENERATE ]');
    await page.locator('#imageAppearance').fill('黑色短发，浅灰眼睛');
    await page.locator('#imageStyle').fill('灰白胶片, 柔焦');
    await page.locator('#imageModel').fill('img-model-x');
    await page.locator('#imageScene').fill('黄昏的旧书店');
    await page.locator('#imagePrivate').check();
    await page.locator('#roleImageGenerate').click();
    await page.waitForFunction(() => /已生成并保存 1 张/.test(document.getElementById('roleImageStatus').textContent));
    const saved = await page.evaluate(() => {
      const role = JSON.parse(localStorage.getItem('ai_custom_characters'))[0];
      const profile = JSON.parse(localStorage.getItem('api_profiles_v1'))[0];
      const mirror = JSON.parse(localStorage.getItem('api_settings'));
      return {
        appearance: role.appearanceDescription,
        styles: role.styleKeywords,
        persona: role.persona,
        imageModel: profile.imageModel,
        mirrorImageModel: mirror.imageModel,
        selection: localStorage.getItem('system-terminal-role-image-selection')
      };
    });
    assert.equal(saved.appearance, '黑色短发，浅灰眼睛');
    assert.deepEqual(saved.styles, ['灰白胶片', '柔焦']);
    assert.equal(saved.persona, '不变的人设');
    assert.equal(saved.imageModel, 'img-model-x');
    assert.equal(saved.mirrorImageModel, 'img-model-x');
    assert.equal(saved.selection, '"r3-role"');
    assert.equal(requests.filter(item => item.kind === 'image').length, 1);
    assert.equal(requests.find(item => item.kind === 'image').body.model, 'img-model-x');
    assert.ok(requests.find(item => item.kind === 'image').body.prompt.includes('黑色短发，浅灰眼睛'));
    await page.waitForFunction(() => document.querySelector('#sub-role-images .preview-image').classList.contains('has-image'));
    const gallery = await page.evaluate(async () => {
      const media = new PhoneStorage.MediaRepository();
      const repo = new PhoneStorage.ImageRepository(media);
      const result = await repo.listByCharacter('r3-role', 'all');
      return {ok: result.ok, count: result.value.length, private: result.value[0].isPrivate};
    });
    assert.deepEqual(gallery, {ok: true, count: 1, private: true});
    const downloaded = page.waitForEvent('download');
    await page.locator('#sub-role-images .sub-actions').nth(1).locator('button').nth(1).click();
    const file = await downloaded;
    assert.match(file.suggestedFilename(), /^character-gallery-r3-role\.json$/);
    assert.ok(/已导出 1 条图库索引/.test(await page.locator('#roleImageStatus').textContent()));
    await page.locator('#sub-role-images [data-sub-back]').click();
  });

  await run('chat-beauty-real-config', async () => {
    await openGroup(8, '聊天美化');
    await page.waitForFunction(() => window.ChatBeauty && /PX/.test(document.getElementById('beautyRadiusValue').textContent));
    assert.match(await page.locator('#sub-chat-beauty .sub-intro').textContent(), /beauty_chat_global_v1/);
    await page.locator('#beautyRadius').fill('20');
    await page.locator('#beautyOpacity').fill('85');
    await page.locator('#beautyPreset .sub-chip', {hasText: '纯黑'}).click();
    assert.equal(await page.locator('#beautyRadiusValue').textContent(), '20 PX');
    assert.equal(await page.locator('#beautyOpacityValue').textContent(), '85%');
    await page.locator('#sub-chat-beauty .sub-save').click();
    const resolved = await page.evaluate(() => {
      const value = MaoBubbleStyle.selected('global');
      return {tl: value.myBubbleRadiusTL, br: value.partnerBubbleRadiusBR, opacity: value.myBubbleOpacity,
        mine: value.myBubbleBg.toLowerCase(), other: value.partnerBubbleBg.toLowerCase()};
    });
    assert.deepEqual(resolved, {tl: 20, br: 20, opacity: 85, mine: '#000000', other: '#1c1c1e'});
    assert.ok(await page.evaluate(() => !document.getElementById('sub-chat-beauty').classList.contains('active')));
  });

  await run('call-audio-persist-and-honest-hardware', async () => {
    await openGroup(9, '通话声音');
    const pageEl = page.locator('#sub-call-audio');
    assert.match(await pageEl.locator('.sub-intro').textContent(), /硬件/);
    await pageEl.locator('.sub-row select').nth(0).selectOption('device-mic');
    await pageEl.locator('.sub-row select').nth(1).selectOption('speaker');
    await pageEl.locator('.sub-row input[type="range"]').fill('40');
    await page.locator('#callAudioSave').click();
    const stored = await page.evaluate(() => ({
      input: localStorage.getItem('call_audio_input'),
      output: localStorage.getItem('call_audio_output'),
      volume: localStorage.getItem('call_volume')
    }));
    assert.deepEqual(stored, {input: 'device-mic', output: 'speaker', volume: '40'});
    await openGroup(9, '通话声音');
    assert.equal(await pageEl.locator('.sub-row select').nth(0).inputValue(), 'device-mic');
    assert.equal(await pageEl.locator('.sub-row select').nth(1).inputValue(), 'speaker');
    assert.equal(await pageEl.locator('.sub-row input[type="range"]').inputValue(), '40');
    await pageEl.locator('[data-sub-back]').click();
  });

  await run('legacy-page09-preferences-cannot-trigger-pulses', async () => {
    await page.goto(server.origin + '/chat/v21/r21.html?chat=r3-role');
    await page.waitForFunction(() => !!window.MAOMAOHaptics && !!window.SoundSystem);
    const result = await page.evaluate(async () => {
      localStorage.setItem('chat_experience_settings', JSON.stringify({hapticStrength: 'strong', hapticTriggers: {send: false, buttons: true}}));
      const pulses = [];
      const original = navigator.vibrate;
      navigator.vibrate = value => { pulses.push(value); return true; };
      try {
        MAOMAOHaptics.trigger('send');
        const blockedSend = pulses.length === 0;
        const allowed = MAOMAOHaptics.trigger('navigate');
        const duration = pulses[0];
        await new Promise(resolve => setTimeout(resolve, 220));
        localStorage.setItem('chat_experience_settings', JSON.stringify({hapticStrength: 'standard', hapticTriggers: {longpress: false, menu: true}}));
        const blockedByLongpress = MAOMAOHaptics.trigger('longpress') === false;
        localStorage.setItem('chat_experience_settings', JSON.stringify({hapticStrength: 'standard', hapticTriggers: {longpress: true, menu: false}}));
        const blockedByMenu = MAOMAOHaptics.trigger('longpress') === false;
        localStorage.setItem('chat_experience_settings', JSON.stringify({hapticStrength: 'standard', hapticTriggers: {longpress: true, menu: true}}));
        const allowedLongpress = MAOMAOHaptics.trigger('longpress');
        const longpressDuration = pulses[1];
        await new Promise(resolve => setTimeout(resolve, 220));
        localStorage.setItem('chat_experience_settings', JSON.stringify({hapticStrength: 'light', hapticTriggers: {buttons: true, send: true}}));
        MAOMAOHaptics.trigger('send');
        return {pulseCount:pulses.length, blockedSend, allowed, duration, blockedByLongpress, blockedByMenu, allowedLongpress, longpressDuration, lightSend: pulses[2]};
      } finally {
        navigator.vibrate = original;
      }
    });
    assert.equal(result.blockedSend, true);
    assert.equal(result.pulseCount, 0);
    assert.equal(result.allowed, false);
    assert.equal(result.duration, undefined);
    assert.equal(result.blockedByLongpress, true);
    assert.equal(result.blockedByMenu, true);
    assert.equal(result.allowedLongpress, false);
    assert.equal(result.longpressDuration, undefined);
    assert.equal(result.lightSend, undefined);
  });

  await run('long-actions-quote-consumed', async () => {
    await page.evaluate(() => {
      localStorage.setItem('chat_history_r3-role', JSON.stringify([
        {mid: 'quote-test-1', role: 'user', from: 'me', type: 'text', text: '测试消息', time: Date.now()}
      ]));
    });
    await page.goto(server.origin + '/chat/v21/r21.html?chat=r3-role');
    await page.waitForFunction(() => !!window.__MAO_V21_R21_STATE__ && !!window.MaoV21Chat && !!window.messageMenu && !!window.r12Allowed);
    const result = await page.evaluate(() => {
      localStorage.chat_longpress_mode = 'menu';
      delete localStorage['chat_longpress_r3-role'];
      localStorage.setItem('chat_experience_settings', JSON.stringify({longActions: {quote: false}}));
      const s = window.__MAO_V21_R21_STATE__, msgs = s.messages[s.contact] || [];
      const idx = msgs.findIndex(m => m && m.text && m.type !== 'date' && m.type !== 'sys');
      const m = msgs[idx];
      const allowedWhenOff = window.r12Allowed(m, 1);
      const originalAction = window.messageAction;
      let clicked = null;
      window.messageAction = (i, a) => { clicked = a; };
      try {
        window.messageMenu(idx);
        const buttons = [...document.querySelectorAll('#r12Menu .add-option')].map(b => b.textContent);
        const quoteHidden = !buttons.some(t => t.includes('引用'));
        const copyShown = buttons.some(t => t.includes('复制'));
        if (window.closeOverlay) window.closeOverlay();
        localStorage.setItem('chat_experience_settings', JSON.stringify({longActions: {quote: true}}));
        const allowedWhenOn = window.r12Allowed(m, 1);
        window.messageMenu(idx);
        const quoteShown = [...document.querySelectorAll('#r12Menu .add-option')].some(b => b.textContent.includes('引用'));
        if (window.closeOverlay) window.closeOverlay();
        return {idx, allowedWhenOff, quoteHidden, copyShown, allowedWhenOn, quoteShown, clicked};
      } finally {
        window.messageAction = originalAction;
        localStorage.setItem('chat_experience_settings', JSON.stringify({}));
      }
    });
    assert.ok(result.idx >= 0);
    assert.equal(result.allowedWhenOff, false);
    assert.equal(result.quoteHidden, true);
    assert.equal(result.copyShown, true);
    assert.equal(result.allowedWhenOn, true);
    assert.equal(result.quoteShown, true);
    assert.equal(result.clicked, null);
  });

  await run('sound-system-call-volume', async () => {
    const result = await page.evaluate(() => {
      localStorage.setItem('call_volume', '0');
      const played = [];
      const original = SoundSystem.playKey;
      SoundSystem.playKey = function (key, scale) { played.push([key, scale]); };
      try {
        SoundSystem.play('call');
        localStorage.setItem('call_volume', '40');
        SoundSystem.play('call');
        return {
          zero: played[0][1] === 0,
          scaled: played[1][1] === 0.4,
          key: played[1][0]
        };
      } finally { SoundSystem.playKey = original; }
    });
    assert.deepEqual(result, {zero: true, scaled: true, key: 'ring'});
  });

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}