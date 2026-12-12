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
  for (const width of [375, 390, 430, 1280]) {
    for (const theme of ['default', 'imessage', 'wechat', 'qq', 'silver-butterfly', 'atmosphere']) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: width <= 430, hasTouch: width <= 430,
        serviceWorkers: 'block'
      });
      // Never call any production/QA AI, account, push or wallet endpoint.
      await context.route('**/*', route =>
        route.request().url().startsWith(parsedBase.origin + '/')
          ? route.continue() : route.abort());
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
        for (const path of ['chat/chat/chat.html', 'chat/chat/chat-detail.html?id=light-qa']) {
          await page.goto(new URL(path, base).href);
          await page.waitForTimeout(650);
          const shell = page.locator('.phone-mockup');
          assert.equal(await shell.evaluate(e => getComputedStyle(e).borderTopWidth), '0px');
          assert.equal(await shell.evaluate(e => getComputedStyle(e).boxShadow), 'none');
          assert.equal(await page.locator('.phone-mockup > .status-bar').evaluate(e => getComputedStyle(e).display), 'none', 'native system chrome, not a fake status bar');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
          await page.waitForFunction(()=>window.ChatBeauty?.isArchiveV19?.()===true);
          assert.equal(await page.evaluate(()=>window.ChatBeauty.getThemePreset()),'default');
          assert.equal(await page.evaluate(()=>localStorage.getItem('maomao_chat_theme_preset')),theme);
          if(path.endsWith('chat.html')){
            await page.locator('.archive-v19-rootnav').waitFor();
            assert.equal(await page.locator('.chat-theme-header:visible,.floating-nav:visible,.bottom-nav:visible').count(),0);
          }
        }

        // A page shell alone is not sufficient: verify the actual character and both directions of history.
        await page.waitForFunction(() => {
          const title = document.getElementById('chat-title');
          return title && title.textContent.trim() === '测试角色' && document.querySelectorAll('#chat-messages .msg-row').length >= 20;
        }, null, { timeout: 5000 });
        assert.ok(await page.locator('#chat-messages .msg-row.sent').count() >= 8, 'seeded sent messages must render');
        assert.ok(await page.locator('#chat-messages .msg-row.received').count() >= 8, 'seeded received messages must render');
        const shellBox = await page.locator('.phone-mockup').boundingBox();
        const header = await page.locator('.chat-header').boundingBox();
        assert.ok(header.y - shellBox.y < 30, 'header must start near top, not under fake status area');
        assert.ok(header.height < 96, 'header must stay slim');
        assert.equal(await page.locator('#chat-header-avatar').evaluate(e=>getComputedStyle(e).display),'none');
        // Exercise the real dismiss control if the seeded history opens the memory prompt.
        if (await page.locator('#sumOverlay').isVisible()) {
          await page.locator('#sumDismiss').click();
          await page.locator('#sumOverlay').waitFor({state:'hidden'});
        }
        await page.locator('#chat-title').click();
        await page.locator('.chat-mode-overlay.archive-v19-mode').waitFor({state:'visible'});
        await page.locator('.chat-mode-close').click();
        await page.locator('.chat-mode-overlay.archive-v19-mode').waitFor({state:'hidden'});
        assert.ok((await page.locator('#btn-more-menu').boundingBox()).width >= 40, 'more menu has a generous touch area');
        const stagePadding = await page.locator('#chat-messages').evaluate(e => parseFloat(getComputedStyle(e).paddingBottom));
        assert.ok(stagePadding < 48, 'stage must not keep the legacy 82px composer overlay gap');

        assert.equal(await page.locator('#myFloatSend').count(), 0, 'no duplicate floating send');
        const send = page.locator('#chat-form .send-icon-btn');
        await page.locator('#chat-input').fill('检查输入框换行\n第二行\n第三行');
        assert.equal(await send.evaluate(e => getComputedStyle(e).display), 'flex', 'native send must appear on text input');
        const stage = await page.locator('#chat-messages').boundingBox();
        const form = await page.locator('#chat-form').boundingBox();
        const plus = await page.locator('#plus-action-btn').boundingBox();
        assert.equal(await page.locator('#plus-action-btn').evaluate(e => getComputedStyle(e).borderLeftWidth), '0px', 'no legacy left separator next to plus');
        assert.ok(stage.y + stage.height <= form.y + 1, 'composer must not cover messages');
        assert.ok(form.y <= plus.y && plus.y + plus.height <= form.y + form.height + 1, 'plus button stays inside the input row');
        assert.ok(plus.width >= 44, 'plus target must be at least 44px wide');
        assert.ok((await send.boundingBox()).width >= 44, 'send target must be at least 44px wide');
        await page.locator('#plus-action-btn').click();
        await page.locator('.plus-panel-sheet').waitFor({ state: 'visible' });
        const panel = page.locator('.plus-panel-sheet');
        await panel.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
        const sheet = await panel.boundingBox();
        const matrix=panel.locator('#archiveV19Matrix');
        await matrix.waitFor({state:'visible'});
        assert.equal(await panel.locator('.plus-action-row:visible').count(),0,'retired grid stays hidden');
        assert.equal(await page.locator('#plusPanelOverlay').evaluate(el=>getComputedStyle(el).backdropFilter),'blur(15px)');
        assert.ok(Math.abs(sheet.x+sheet.width/2-shellBox.x-shellBox.width/2)<=2,'matrix centered');
        assert.ok(sheet.y>=shellBox.y&&sheet.y+sheet.height<=shellBox.y+shellBox.height-safeBottom+1,'matrix clears safe area');
        const primary=matrix.locator(':scope > .archive-matrix-grid > button');
        assert.deepEqual(await primary.evaluateAll(nodes=>nodes.map(e=>e.dataset.archiveAction)),['img','camera','file','music-app','favorites','voice','video','location','card','redpacket']);
        assert.equal(await matrix.locator('[data-archive-action^="group-"]').count(),0);
        assert.equal(await panel.locator('[data-plus-section="group"]').isDisabled(),true);
        // Section headers span both columns and can split a group after an odd item count.
        // Measure actual rendered rows instead of assuming global button-index parity.
        const layout=await primary.evaluateAll(nodes=>{
          const rects=nodes.map(e=>e.getBoundingClientRect()).sort((a,b)=>a.top-b.top||a.left-b.left);
          const rows=[];
          for(const rect of rects){
            let row=rows.find(item=>Math.abs(item.top-rect.top)<=1);
            if(!row){row={top:rect.top,items:[]};rows.push(row);}
            row.items.push(rect);
          }
          const grid=rows.every(row=>row.items.length>=1&&row.items.length<=2&&row.items.every((v,i)=>!i||v.left>=row.items[i-1].right-1));
          return {grid,fits:nodes.every(e=>e.scrollWidth<=e.clientWidth+1),touch:rects.every(v=>v.height>=44&&v.width>=44),rowSizes:rows.map(row=>row.items.length)};
        });
        assert.ok(layout.grid&&layout.fits&&layout.touch,'grouped two-column matrix fits and preserves 44px targets: '+JSON.stringify(layout));
        async function assertReachable(action){
          await action.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
          assert.ok(await action.evaluate(el=>{
            const r=el.getBoundingClientRect(),p=el.closest('#plusPanelSheet').getBoundingClientRect();
            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1&&!!hit&&el.contains(hit);
          }),'action physically reachable');
        }
        for(const action of await primary.all())await assertReachable(action);
        const translate=matrix.locator('.archive-matrix-language');
        await translate.click();
        assert.equal(await matrix.getAttribute('data-language'),'zh');
        assert.equal(await primary.first().locator('.archive-matrix-label').innerText(),'[ 相册 ]');
        await translate.click();
        assert.equal(await primary.first().locator('.archive-matrix-label').innerText(),'PHOTO');
        await matrix.locator('details > summary').click();
        const regenerate=matrix.locator('[data-archive-action="regenerate"]');
        await regenerate.waitFor({state:'visible'});
        await assertReachable(regenerate);
        if(await panel.evaluate(el=>el.scrollHeight>el.clientHeight+1)){
          const scroll=await panel.evaluate(el=>{el.scrollTop=0;const start=el.scrollTop;el.scrollTop=el.scrollHeight;return {start,end:el.scrollTop}});
          assert.ok(scroll.end>scroll.start,'expanded matrix scrolls');
        }
        await page.keyboard.press('Escape');
        await panel.waitFor({state:'hidden'});
        assert.equal(await page.locator('#plus-action-btn').getAttribute('aria-expanded'),'false');
        assert.equal(await page.locator('#chat-input').inputValue(),'检查输入框换行\n第二行\n第三行');
        await page.locator('#plus-action-btn').click();
        await matrix.locator('[data-archive-action="favorites"]').click();
        await page.locator('#stickerPanelOverlay.is-show').waitFor({state:'visible'});
        assert.equal(await page.locator('#stickerRoleTab').getAttribute('aria-pressed'),'true');
        await panel.waitFor({state:'hidden'});
        // Actual build markers used to be flex siblings of the phone shell.
        // Reproduce the stamped document even when BASE_URL points at a dev server.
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
          await page.goto(new URL('profile/profile.html',base).href);
          await waitForEntry();
          await page.locator('.archive-me-personal > summary').click();
          assert.equal(await page.locator('.archive-me-personal').getAttribute('open'),'');
          assert.ok(await page.locator('#menuWallet').isVisible(),'personal folder still opens');
          await page.goto(new URL('forum/post-create.html',base).href);
          await waitForEntry();
          await page.locator('#contentInput').fill('V19 mobile compose fixture');
          assert.equal(await page.locator('#charNum').innerText(),String('V19 mobile compose fixture'.length));
          await page.locator('#rowVisibility').click();
          await page.locator('#permSheet.show').waitFor();
          await page.waitForFunction(() => document.querySelector('#permSheet')
            .getAnimations().every(a => a.playState === 'finished'), null, { timeout: 3000 });
          const perm=await page.locator('#permSheet').boundingBox();
          assert.ok(perm && perm.x>=0 && perm.x+perm.width<=width+1 && Math.abs(perm.y+perm.height/2-422)<4,'visibility chooser is centered and fits');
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
  }
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) server.kill('SIGTERM');
}
