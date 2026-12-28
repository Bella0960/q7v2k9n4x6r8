import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = 4187;
const origin = 'http://127.0.0.1:' + port;
const vite = spawn(process.execPath, [
  resolve(root, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', String(port),
  '--strictPort'
], { cwd: root, stdio: 'ignore' });

async function waitForServer() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error('Vite exited before ready');
    try {
      const response = await fetch(origin + '/index.html');
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Vite server did not become ready');
}

const pages = [
  ['chat home', '/chat/chat/chat.html'],
  ['chat detail', '/chat/chat/chat-detail.html?id=wechat-theme-smoke&type=role'],
  ['contacts', '/chat/contacts/contacts.html'],
  ['Moments', '/chat/moments/moments.html'],
  ['Me profile', '/profile/profile.html']
];

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const width of [375, 390, 430]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true
      });
      await context.addInitScript(() => {
        localStorage.setItem('maomao_chat_theme_preset', 'wechat');
        localStorage.setItem('maomao_chat_list_theme_preset_v1', 'editorial');
        localStorage.setItem('ai_custom_characters', JSON.stringify([
          { id: 'wechat-theme-smoke', name: '主题冒烟角色', persona: '测试', createdAt: 1 }
        ]));
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));

      for (const [label, path] of pages) {
        await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
        // V21 home/detail/contacts/moments use main#phone.phone with no
        // theme-preset attribute; the profile page still uses
        // .phone-mockup[data-chat-theme-preset="default"].
        await page.waitForSelector('.phone-mockup, main#phone.phone', { timeout: 15000 });
        await page.waitForTimeout(600);
        // native-feel animates the document root for 120ms on page entry.
        // Measure the stable phone layout, not the temporary translated frame.
        await page.waitForFunction(() => {
          const root = document.documentElement;
          return !root.classList.contains('nf-enter')
            && !root.classList.contains('nf-hide');
        }, null, { timeout: 2000 });
        const metrics = await page.evaluate(() => {
          const shell = document.querySelector('.phone-mockup, main#phone.phone');
          const viewportWidth = document.documentElement.clientWidth;
          const overflowElements = Array.from(document.querySelectorAll('body *'))
            .map((element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || '',
                className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
                left: Math.round(rect.left * 10) / 10,
                right: Math.round(rect.right * 10) / 10,
                width: Math.round(rect.width * 10) / 10,
                cssWidth: style.width,
                minWidth: style.minWidth,
                padding: style.padding,
                margin: style.margin,
                position: style.position,
                transform: style.transform,
                display: style.display,
                visibility: style.visibility
              };
            })
            .filter((item) => item.display !== 'none' && item.visibility !== 'hidden'
              && (item.right > viewportWidth + 1 || item.left < -1))
            .sort((a, b) => b.right - a.right)
            .slice(0, 25);
          const overflowContainers = Array.from(document.querySelectorAll('*'))
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || '',
                className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
                clientWidth: element.clientWidth,
                scrollWidth: element.scrollWidth,
                left: Math.round(rect.left * 10) / 10,
                right: Math.round(rect.right * 10) / 10,
                overflowX: getComputedStyle(element).overflowX
              };
            })
            .slice(0, 30);
          const pseudoElements = ['html::before', 'html::after', 'body::before', 'body::after']
            .map((selector) => {
              const element = selector.startsWith('html') ? document.documentElement : document.body;
              const pseudo = getComputedStyle(element, selector.endsWith('before') ? '::before' : '::after');
              return {
                selector,
                content: pseudo.content,
                display: pseudo.display,
                position: pseudo.position,
                left: pseudo.left,
                right: pseudo.right,
                width: pseudo.width,
                transform: pseudo.transform
              };
            });
          const rootChildren = Array.from(document.documentElement.children).map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName.toLowerCase(),
              id: element.id || '',
              className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
              left: Math.round(rect.left * 10) / 10,
              right: Math.round(rect.right * 10) / 10,
              width: Math.round(rect.width * 10) / 10,
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth
            };
          });
          return {
            stylesheetCount: document.querySelectorAll('link[href*="wechat-theme-refinements.css"]').length,
            preset: shell.getAttribute('data-chat-theme-preset'),
            listPreset: shell.getAttribute('data-chat-list-theme'),
            oldPreset: localStorage.getItem('maomao_chat_theme_preset'),
            oldListPreset: localStorage.getItem('maomao_chat_list_theme_preset_v1'),
            documentWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            viewportWidth,
            rootLeft: document.documentElement.getBoundingClientRect().left,
            rootRight: document.documentElement.getBoundingClientRect().right,
            overflowElements,
            overflowContainers,
            pseudoElements,
            rootChildren
          };
        });
        assert.equal(metrics.stylesheetCount, 0, label + ' does not load the retired WeChat layer');
        assert.ok(metrics.preset === null || metrics.preset === 'default',
          label + ' does not activate a legacy preset (got ' + metrics.preset + ')');
        assert.equal(metrics.listPreset, null, label + ' does not restore the old editorial list');
        assert.equal(metrics.oldPreset, 'wechat', label + ' preserves historical preference data');
        assert.equal(metrics.oldListPreset, 'editorial', label + ' preserves historical list preference data');
        assert.ok(metrics.documentWidth <= width + 1, label + ' document overflow: ' + JSON.stringify(metrics));
        assert.ok(metrics.bodyWidth <= width + 1, label + ' body overflow: ' + JSON.stringify(metrics));

        if (label === 'chat detail') {
          const native = page.locator('#p-chat .send-pair .send[type="submit"]');
          await native.waitFor({ state: 'visible', timeout: 10000 });
          assert.equal(await page.locator('#myFloatSend').count(), 0, 'retired floating send button must not return');
          const send = await native.evaluate(el => ({
            background: getComputedStyle(el).backgroundColor,
            label: el.textContent.trim()
          }));
          assert.equal(send.background, 'rgba(0, 0, 0, 0)', 'send control stays transparent');
          assert.equal(send.label, 'SEND');
          const pair = page.locator('#p-chat .send-pair');
          assert.equal((await pair.innerText()).replace(/\s/g, ''), '[GEN|SEND]');
          assert.ok(await pair.locator('.gen[type="button"]').isVisible());
          assert.equal(await page.locator('#p-chat .send-icon-btn:visible').count(), 0);
        }

        for (const oldTheme of ['imessage', 'silver-butterfly', 'atmosphere', 'wechat']) {
          const state = await page.evaluate(theme => {
            const accepted = window.ChatBeauty?.setThemePreset?.(theme);
            localStorage.setItem('maomao_chat_theme_preset', theme);
            window.dispatchEvent(new Event('maomao:chat-theme-change'));
            window.dispatchEvent(new Event('pageshow'));
            return {accepted, stored: localStorage.getItem('maomao_chat_theme_preset')};
          }, oldTheme);
          assert.notEqual(state.accepted, true, label + ' refuses legacy theme activation: ' + oldTheme);
          assert.equal(state.stored, oldTheme, label + ' does not delete legacy preference data');
          await page.waitForFunction(() => {
            const shell = document.querySelector('.phone-mockup, main#phone.phone');
            const preset = shell?.getAttribute('data-chat-theme-preset');
            return preset === null || preset === 'default';
          });
          const presetAfter = await page.locator('.phone-mockup, main#phone.phone').first()
            .getAttribute('data-chat-theme-preset');
          assert.ok(presetAfter === null || presetAfter === 'default',
            label + ' shell preset stays retired after ' + oldTheme);
        }
        process.stdout.write('PASS legacy theme retirement ' + label + ' @ ' + width + 'px\n');
      }

      assert.deepEqual(pageErrors, [], width + 'px pages should not throw runtime errors');
      await context.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  vite.kill('SIGTERM');
}
