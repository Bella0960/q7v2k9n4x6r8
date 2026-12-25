import {chromium, webkit} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

// R3 设置 05「外观与显示」中的聊天背景 / 单聊背景必须在 r21 真实生效，
// 且 p0 背景选择器的 preload / renderRoute 空值清理不得覆盖设置侧写入的背景。
const server = await startPwaBuiltServer();
const browser = process.env.ENGINE==='webkit' ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const errors = [];
let checks = 0;
function check(condition, label) {
  checks += 1;
  assert.ok(condition, label);
}
try {
  const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, serviceWorkers: 'block'});
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 160)));
  await p.route('**/*', r => r.request().url().startsWith(server.origin + '/') ? r.continue() : r.abort());
  const settings = server.origin + '/settings/settings.html';
  const chat = server.origin + '/chat/v21/r21.html?chat=aa';

  await p.goto(settings);
  await p.evaluate(async () => {
    localStorage.ai_custom_characters = JSON.stringify([{id: 'aa', name: 'R3 背景测试', persona: 'persona'}]);
    localStorage.chat_history_aa = JSON.stringify([{mid: 'm1', role: 'user', type: 'text', text: 'hello', time: Date.now()}]);
    const make = color => {
      const canvas = document.createElement('canvas');
      canvas.width = 24; canvas.height = 24;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = color; ctx.fillRect(0, 0, 24, 24);
      return canvas.toDataURL('image/png');
    };
    localStorage.beauty_chat_global_v1 = JSON.stringify({vars: {chatBg: 'idb-image:beauty_chat_bg_global',chatBgDim:.35}});
    await MAOMAOWallpaperStore.saveByKey('beauty_chat_bg_global', make('#d0d0d0'));
  });
  const globalImage = await p.evaluate(() => MAOMAOWallpaperStore.getByKey('beauty_chat_bg_global'));
  check(/^data:image\/png;base64,/.test(globalImage || ''), 'global beauty image stored');

  // 1) 仅设置全局 R3 聊天背景：进入 r21 后应应用，且 preload/重复渲染不得清掉。
  await p.goto(chat);
  await p.waitForFunction(() => document.getElementById('p-chat')?.style.backgroundImage.includes('data:image'));
  let bg = await p.locator('#p-chat').evaluate(el => el.style.backgroundImage);
  check(bg.includes(globalImage), 'R3 global chat background applies in r21');
  await p.waitForTimeout(900);
  bg = await p.locator('#p-chat').evaluate(el => el.style.backgroundImage);
  check(bg.includes(globalImage), 'R3 global chat background survives p0 preload');
  check(/rgba\(0,\s*0,\s*0,\s*0\.35\)/.test(bg), 'explicit workbench dim retained instead of default white overlay');
  check(await p.locator('#p-chat').evaluate(el => el.classList.contains('r3-wallpaper-active')), 'wallpaper class kept');

  // 2) 单聊单独设置的背景优先于全局背景，且刷新后仍保持。
  await p.goto(settings);
  const perChatImage = await p.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 24; canvas.height = 24;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, 24, 24);
    const data = canvas.toDataURL('image/png');
    await MAOMAOWallpaperStore.saveByKey('chat_bg_aa', data);
    localStorage.beauty_chat_global_v1 = JSON.stringify({vars: {chatBg: 'idb-image:beauty_chat_bg_global'}});
    return data;
  });
  await p.goto(chat);
  await p.waitForFunction(() => document.getElementById('p-chat')?.style.backgroundImage.includes('data:image'));
  await p.waitForTimeout(500);
  await p.reload();
  await p.waitForFunction(() => document.getElementById('p-chat')?.style.backgroundImage.includes('data:image'));
  await p.waitForTimeout(700);
  bg = await p.locator('#p-chat').evaluate(el => el.style.backgroundImage);
  check(bg.includes(perChatImage), 'per-chat background wins over global in r21');
  check(!bg.includes(globalImage), 'global background does not overwrite per-chat pick');
  const actual=await p.locator('#p-chat').evaluate(el=>getComputedStyle(el).backgroundImage);
  check(/rgba\(247,\s*247,\s*247,\s*0\.24\)/.test(actual),'custom conversation background has 24% default white wash');
  check(await p.locator('#p-chat').evaluate(el => el.dataset.r4ChatBgApplied === '1'), 'per-chat pick is marked as owned by picker');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  console.log(`RESULT pass=${checks} fail=0`);
} finally {
  await browser.close();
  await server.close();
}