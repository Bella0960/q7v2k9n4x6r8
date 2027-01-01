/** Real Chromium smoke against the built Vite app (not a stand-alone fixture).
 * Run after npm run build. The script starts its own local preview; no live API/data.
 * BASE_URL may override only with a pre-existing localhost server.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.CHAT_UI_QA_PORT || 34279);
const base = process.env.BASE_URL || 'http://127.0.0.1:' + PORT + '/';
const parsedBase = new URL(base);
if (parsedBase.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(parsedBase.hostname)) {
  throw new Error('CHAT-UI-001 browser smoke only accepts a local preview origin');
}

let server, browser;
async function startPreview() {
  if (process.env.BASE_URL) return;
  const vite = new URL('../node_modules/vite/bin/vite.js', import.meta.url);
  server = spawn(process.execPath,
    [vite.pathname, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  const endpoint = new URL('chat/chat/chat.html', base);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Local Vite preview exited early');
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(600) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Local Vite preview did not become ready');
}

try {
  await startPreview();
  browser = await chromium.launch({ headless: true,
    ...(process.env.MAOMAO_CHROMIUM_PATH
      ? { executablePath: process.env.MAOMAO_CHROMIUM_PATH } : {}),
    args: ['--no-sandbox'] });
  // Bound active contexts to two. Each case retains independent storage and routing.
  const cases = [];
  for (const width of [375, 390, 430, 1280]) {
    for (const theme of ['default', 'imessage', 'wechat', 'qq', 'silver-butterfly', 'atmosphere']) {
      cases.push({width, theme});
    }
  }
  async function checkSurface({width, theme}) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: width <= 430, hasTouch: width <= 430,
        serviceWorkers: 'block'
      });
      // Never call any production/QA AI, account, push or wallet endpoint.
      await context.route('**/*', route =>
        route.request().url().startsWith(parsedBase.origin + '/')
          ? route.continue() : route.abort());
      await context.route('**/api/accounts/me',route=>route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}}));
      await context.route(parsedBase.origin+'/chat/**/*.html*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});

      await context.addInitScript(themePreset => {
        localStorage.setItem('maomao_chat_theme_preset', themePreset);
        localStorage.setItem('chat_summary_auto_light-qa', '0');
        localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'light-qa', name: '测试角色' }]));
        localStorage.setItem('chat_history_light-qa', JSON.stringify(Array.from({ length: 30 }, (_, i) => ({
          role: i % 2 ? 'user' : 'received',
          text: i === 28 ? '长消息用于检查换行。'.repeat(20) : '测试消息 ' + i,
          time: Date.now() - 60000 + i * 1000
        }))));
      }, theme);
      const page = await context.newPage();
      // Measure after native-feel releases its root translate/scale on entry.
      const waitForEntry = () => page.waitForFunction(
        () => !document.documentElement.classList.contains('nf-enter'), null, { timeout: 3000 });
      const safeBottom = width <= 430 ? 34 : 0;
      if (safeBottom) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: safeBottom } });
      }
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let sealedPhase = width === 1280 ? 0 : width;
      try {
        // R34 conversation list: the retired chat.html must land on the signed home page.
        await page.goto(new URL('chat/chat/chat.html', base).href);
        await page.waitForURL(url => url.pathname.endsWith('/chat/v21/home.html'));
        await waitForEntry();
        await page.locator('#phone .rootnav').waitFor();
        const homeShell = page.locator('#phone');
        assert.equal(await homeShell.evaluate(e => getComputedStyle(e).borderTopWidth), '0px');
        assert.equal(await homeShell.evaluate(e => getComputedStyle(e).boxShadow), 'none');
        assert.equal(await page.locator('.status-bar').count(), 0, 'native system chrome, not a fake status bar');
        assert.equal(await page.locator('.archive-v19-rootnav').count(), 0, 'retired V19 navigation is gone');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
        await page.locator('#conversationList .conversation').filter({ hasText: '测试角色' }).waitFor();
        assert.match(await page.locator('#conversationList .conversation').first().innerText(), /测试消息 29/);
        assert.equal(await page.evaluate(() => localStorage.getItem('maomao_chat_theme_preset')), theme);
        assert.equal(await page.locator('.chat-theme-header:visible,.floating-nav:visible,.bottom-nav:visible').count(), 0);

        // R21 conversation detail: shell, seeded history, header, composer and matrix.
        await page.goto(new URL('chat/chat/chat-detail.html?id=light-qa', base).href);
        await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('id') === 'light-qa');
        await waitForEntry();
        const shell = page.locator('#phone');
        await shell.waitFor();
        assert.equal(await shell.evaluate(e => getComputedStyle(e).borderTopWidth), '0px');
        assert.equal(await shell.evaluate(e => getComputedStyle(e).boxShadow), 'none');
        assert.equal(await page.locator('.status-bar').count(), 0, 'native system chrome, not a fake status bar');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
        await page.waitForFunction(() => window.ChatBeauty?.isArchiveV19?.() === true);
        assert.equal(await page.evaluate(() => window.ChatBeauty.getThemePreset()), 'default');
        assert.equal(await page.evaluate(() => localStorage.getItem('maomao_chat_theme_preset')), theme);

        await page.waitForFunction(() => {
          const title = document.getElementById('chatName');
          return title && title.textContent.trim() === '测试角色' && document.querySelectorAll('#chatStream .msg').length >= 20;
        }, null, { timeout: 5000 });
        assert.ok(await page.locator('#chatStream .msg.me').count() >= 8, 'seeded sent messages must render');
        assert.ok(await page.locator('#chatStream .msg.them').count() >= 8, 'seeded received messages must render');
        const shellBox = await shell.boundingBox();
        const header = await page.locator('.chat-head').boundingBox();
        assert.ok(header.y - shellBox.y < 30, 'header must start near top, not under fake status area');
        assert.ok(header.height < 96, 'header must stay slim');
        assert.equal(await page.locator('#chat-header-avatar').count(), 0);
        assert.equal(await page.locator('#sumOverlay').count(), 0);
        const menuButton = page.locator('.chat-head > button').last();
        assert.ok((await menuButton.boundingBox()).width >= 40, 'more menu has a generous touch area');
        const stagePadding = await page.locator('#chatStream').evaluate(e => parseFloat(getComputedStyle(e).paddingBottom));
        assert.ok(stagePadding < 48, 'stage must not keep the legacy 82px composer overlay gap');

        // The header name opens the signed chat-mode selector; its offline entry
        // is the real path into the separate formal date app.
        assert.equal(await page.evaluate(() => typeof window.__MAO_CHAT_NAME_ACTION__), 'function');
        if (theme === 'default') {
          await page.locator('#chatName').click();
          await page.locator('#chatModeSheet').waitFor({ state: 'visible', timeout: 5000 });
          assert.equal(await page.locator('#chatModeSheet [data-chat-mode]').count(), 4, 'name menu keeps online/offline/profile/avatar choices');
          await page.locator('#chatModeSheet [data-chat-mode="offline"]').click();
          await page.waitForURL(url => url.pathname.endsWith('/chat/date/date.html') && url.searchParams.get('id') === 'light-qa');
          await page.locator('body').filter({ hasText: '测试角色' }).waitFor();
          await page.goBack();
          await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('id') === 'light-qa');
          await page.waitForFunction(() => document.getElementById('chatName')?.textContent.trim() === '测试角色');
        }

        assert.equal(await page.locator('#myFloatSend').count(), 0, 'no duplicate floating send');
        const send = page.locator('.send-pair .send');
        const gen = page.locator('.send-pair .gen');
        await page.locator('#messageInput').fill('检查输入框');
        assert.ok(await send.isVisible(), 'send control stays visible');
        assert.ok(await gen.isVisible(), 'generate control stays visible');
        const stage = await page.locator('#chatStream').boundingBox();
        const form = await page.locator('#p-chat .composer form').boundingBox();
        const plus = await page.locator('#plusBtn').boundingBox();
        const sendBox = await send.boundingBox();
        assert.ok(stage.y + stage.height <= form.y + 1, 'composer must not cover messages');
        assert.ok(form.y <= plus.y && plus.y + plus.height <= form.y + form.height + 1, 'plus button stays inside the input row');
        assert.ok(plus.width >= 36 && plus.height >= 40, 'plus target stays comfortably tappable');
        assert.ok(sendBox.width >= 28 && sendBox.height >= 40, 'send target stays comfortably tappable');
        const beforeSend = await page.locator('#chatStream .msg').count();
        await send.click();
        await page.waitForFunction(count => document.querySelectorAll('#chatStream .msg').length > count, beforeSend);
        assert.match(await page.locator('#chatStream .msg').last().innerText(), /检查输入框/);
        await page.locator('#overlay.active').waitFor({ state: 'visible' });
        assert.match(await page.locator('#overlayContent').innerText(), /还没有配置可用的 API Key/);
        await page.locator('#overlayContent .primary').click();
        await page.locator('#overlay').waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#messageInput').inputValue(), '');
        await page.locator('#messageInput').fill('检查输入框');

        await page.locator('#plusBtn').click();
        const matrix = page.locator('#matrix');
        await matrix.waitFor({ state: 'visible' });
        assert.equal(await page.locator('#plusBtn').getAttribute('aria-expanded'), 'true');
        assert.equal(await matrix.evaluate(el => getComputedStyle(el).backdropFilter), 'blur(15px)');
        const panel = await matrix.locator('.overlay-content').boundingBox();
        assert.ok(panel.x >= shellBox.x - 1 && panel.x + panel.width <= shellBox.x + shellBox.width + 1, 'matrix fits the phone width');
        assert.ok(panel.y >= shellBox.y && panel.y + panel.height <= shellBox.y + shellBox.height - safeBottom + 1, 'matrix clears safe area');
        assert.equal(await page.locator('.plus-action-row:visible').count(), 0, 'retired grid stays hidden');
        const primaryCount = await matrix.locator('#matrixGrid button').count();
        assert.equal(primaryCount, 12, 'six common action rows, with no empty slots');
        const layout = await matrix.locator('#matrixGrid button').evaluateAll(nodes => {
          const panel = nodes[0].closest('.overlay-content').getBoundingClientRect();
          const rects = nodes.map(e => e.getBoundingClientRect());
          const reachable = nodes.every((el, i) => {
            const r = rects[i];
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return r.width >= 80 && r.height >= 30 &&
              r.left >= panel.left - 1 && r.right <= panel.right + 1 &&
              r.top >= panel.top - 1 && r.bottom <= panel.bottom + 1 &&
              !!hit && el.contains(hit);
          });
          return { reachable, fits: nodes.every(e => e.scrollWidth <= e.clientWidth + 1) };
        });
        assert.ok(layout.reachable && layout.fits, 'matrix actions fit and remain reachable: ' + JSON.stringify(layout));
        await page.locator('#matrixLang').click();
        assert.match(await matrix.locator('#matrixGrid button').first().innerText(), /相册/);
        await page.locator('#matrixLang').click();
        assert.match(await matrix.locator('#matrixGrid button').first().innerText(), /PHOTO/);
        await page.keyboard.press('Escape');
        await matrix.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#plusBtn').getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('#messageInput').inputValue(), '检查输入框');

        // 第四轮：红包已接入项目内部虚拟钱包（不再是占位提示）；打开浮层不写聊天记录。
        await page.locator('#plusBtn').click();
        await matrix.locator('#matrixGrid button[onclick="matrixAction(9)"]').click();
        await page.locator('#overlay.active').waitFor({ state: 'visible' });
        assert.match(await page.locator('#overlayContent').innerText(), /虚拟余额/);
        assert.equal(await page.locator('#moneyAmount').count(), 1);
        await page.keyboard.press('Escape');
        await page.locator('#overlay').waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#messageInput').inputValue(), '检查输入框');

        // Signed compact mobile pages still keep full-width single-column layouts.
        if (theme === 'default' && width <= 430) {
          await page.addInitScript(() => { window.__MAOMAO_BUILD_INFO__ ||= {release:'fixture-v19-mobile',gitShort:'fixture'}; });
          await page.goto(new URL('chat/chat/chat-settings.html?roleId=light-qa',base).href);
          await waitForEntry();
          await page.locator('#archiveSettingsIndex > summary').waitFor();
          const fit = await page.evaluate(() => {
            const shell = document.querySelector('.phone-mockup');
            const stage = document.querySelector('.cs-stage');
            const marker = document.querySelector('#__maomaoBuildLine');
            const header = document.querySelector('.cs-title');
            return {width:shell.getBoundingClientRect().width,viewport:innerWidth,
              markerInside:!!marker && marker.parentElement === stage && stage.lastElementChild === marker,
              titleFits:header.scrollWidth <= header.clientWidth + 1,
              noOverflow:document.documentElement.scrollWidth <= innerWidth};
          });
          assert.ok(fit.width >= fit.viewport - 1 && fit.markerInside && fit.titleFits && fit.noOverflow,
            'stamped settings retain a single full-width column: '+JSON.stringify(fit));
          await page.locator('#archiveSettingsIndex > summary').click();
          assert.equal(await page.locator('#archiveSettingsIndex').getAttribute('open'),'');
          await page.locator('#archiveSettingsIndex > summary').click();
          await page.goto(new URL('chat/chat/cloud-inbox.html?id=light-qa',base).href);
          await waitForEntry();
          const cloudFit=await page.evaluate(()=>{
            const a=document.querySelector('[name=start]').getBoundingClientRect();
            const b=document.querySelector('[name=end]').getBoundingClientRect();
            return {aligned:Math.abs(a.top-b.top)<=1, fits:a.left>=0 && b.right<=innerWidth, scroll:document.documentElement.scrollWidth<=innerWidth};
          });
          assert.ok(cloudFit.aligned&&cloudFit.fits&&cloudFit.scroll,'cloud time range fits the mobile screen');
          assert.equal(await page.locator('#consent textarea').count(),1);
          assert.equal(await page.locator('#disable,#subscribe,#unsubscribe,#sync').count(),4);
          // ME 导航已恢复为维护版 profile/profile.html（见 a0234620），不再跳转；
          // R21 ME 面板仍随 r21 包发布，这里直接进入以保留其文件夹/资料浮层契约。
          await page.goto(new URL('chat/v21/r21.html?page=me',base).href);
          await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('page') === 'me');
          await waitForEntry();
          await page.locator('#p-me.active').waitFor();
          await page.locator('#p-me .folder-head').first().click();
          assert.equal(await page.locator('#p-me .folder-head').first().getAttribute('aria-expanded'),'true');
          await page.locator('#p-me .folder .drawer').first().waitFor({ state: 'visible' });
          await page.locator('#p-me .folder .setting-row').first().click();
          await page.locator('#overlay.active .profile-sheet').waitFor({ state: 'visible' });
          await page.keyboard.press('Escape');
          await page.locator('#overlay').waitFor({ state: 'hidden' });

          // 恢复后的正式 ME 页 profile/profile.html：单列不溢出，头像入口进入编辑链。
          await page.goto(new URL('profile/profile.html',base).href);
          await waitForEntry();
          const profileFit = await page.evaluate(() => ({
            noOverflow: document.documentElement.scrollWidth <= innerWidth,
            avatarEntry: !!document.querySelector('#profileAvatar'),
            editTarget: Array.from(document.querySelectorAll('button')).filter(b=>b.textContent.trim()==='[ 个人资料 ]').length
          }));
          assert.ok(profileFit.noOverflow && profileFit.avatarEntry &&
            profileFit.editTarget===1,
            'restored archive ME keeps a single column and the edit-profile entry: ' +
            JSON.stringify(profileFit));
          await page.getByRole('button',{name:'[ 个人资料 ]',exact:true}).click();
          await page.waitForURL(url=>url.pathname.endsWith('/chat/v21/r21.html')&&url.searchParams.get('page')==='editRecord');
          await waitForEntry();

          await page.goto(new URL('forum/post-create.html',base).href);
          await waitForEntry();
          await page.locator('#contentInput').fill('V19 mobile compose fixture');
          assert.equal(await page.locator('#charNum').innerText(),String('V19 mobile compose fixture'.length));
          await page.locator('#rowVisibility').click();
          await page.locator('#permSheet.show').waitFor();
          await page.waitForFunction(() => document.querySelector('#permSheet')
            .getAnimations().every(a => a.playState === 'finished'), null, { timeout: 3000 });
          const perm=await page.locator('#permSheet').boundingBox();
          assert.ok(perm && perm.x>=0 && perm.x+perm.width<=width+1 && Math.abs(perm.y+perm.height/2-422)<6,'visibility chooser is centered and fits');
          await page.locator('#permClose').click();
          await page.locator('#rowMentions').click();
          await page.locator('#mentionSheet.show').waitFor();
          await page.locator('#mentionClose').click();
        }
        assert.equal(errors.length, 0, errors.join('\n'));
        console.log(width + 'px / ' + theme + ': header, status bar, overflow, input and features passed');
      } catch (error) {
        const message = String(error && error.message || '');
        const code = /timeout/i.test(message) ? 'timeout' : /Executable doesn't exist|browserType\.launch|Failed to launch|shared libraries/i.test(message) ? 'browser-environment' : 'assertion';
        console.log('SEALED_BROWSER_FAILURE:' + sealedPhase + ':' + code);
        throw error;
      } finally {
        await context.close();
      }
  }
  for (let i = 0; i < cases.length; i += 2) {
    const results = await Promise.allSettled(cases.slice(i, i + 2).map(checkSurface));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) server.kill('SIGTERM');
}