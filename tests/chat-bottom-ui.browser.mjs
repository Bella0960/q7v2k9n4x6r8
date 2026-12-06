import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const shots = process.env.CHAT_BOTTOM_UI_SCREENSHOTS;
if (shots) await mkdir(shots,{recursive:true});

const root = '/chat/chat/chat.html';
const contacts = '/chat/contacts/contacts.html';
const server = await preview({preview:{host:'127.0.0.1',port:0}});
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;

async function checkDock(page, active, stage, rows) {
  const nav = page.locator('.floating-nav');
  await nav.waitFor();
  assert.equal(await nav.count(),1);
  assert.equal(await nav.locator('a').count(),4);
  assert.equal(await nav.locator('.active').innerText(),active);
  if (page.viewportSize().width < 500) {
    const indicator = page.locator('.maomao-global-home-indicator-hit-target');
    await indicator.waitFor({state:'visible'});
    const line = await indicator.boundingBox();
    for (const link of await nav.locator('a').all()) {
      const target = await link.boundingBox();
      assert.ok(target.y + target.height <= line.y + 1,
        'return-to-desktop indicator must not overlap dock buttons');
    }
  }
  const box = await nav.boundingBox();
  const shell = await page.locator('.phone-mockup').boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - shell.x - shell.width / 2) < 2);
  assert.ok(box.x >= shell.x && box.x + box.width <= shell.x + shell.width + 1);
  assert.ok(box.y + box.height <= shell.y + shell.height + 1);
  const theme = await page.locator('.phone-mockup').getAttribute('data-chat-theme-preset');
  if (page.viewportSize().width < 500 && theme !== 'wechat') {
    assert.ok(shell.y + shell.height - box.y - box.height >= 33, 'dock clears the simulated home safe area');
    const band = await nav.evaluate(el=>{const s=getComputedStyle(el,'::after');return {height:parseFloat(s.height),background:s.backgroundColor,dock:getComputedStyle(el).backgroundColor};});
    assert.ok(band.height>=shell.y+shell.height-box.y-box.height-1,'solid dock extends to the bottom of the shell');
    assert.equal(band.background,band.dock,'gesture band uses the dock surface');

  }
  for (const link of await nav.locator('a').all()) {
    const target = await link.boundingBox();
    assert.ok(target.width >= 43.5 && target.height >= 43.5, `navigation target must be at least 44 × 44 CSS pixels, got ${target.width} × ${target.height}`);
  }
  assert.equal(await nav.locator('[aria-current="page"]').innerText({timeout:1000}),active);
  if (!stage) return;
  const scroll = page.locator(stage);
  const before = await scroll.evaluate(el => ({height:el.clientHeight, content:el.scrollHeight}));
  assert.ok(before.content > before.height);
  await scroll.evaluate(el => {el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });});
  const last = await page.locator(rows).last().boundingBox();
  assert.ok(last.y + last.height <= box.y + 1,`last row can scroll above the dock (${theme}, row bottom ${last.y + last.height}, dock top ${box.y})`);
  assert.deepEqual(await nav.boundingBox(),box);
}

test('bottom controls on real chat, contacts and standalone pages', async t => {
  const browser = await chromium.launch();
  t.after(async () => {await browser.close(); await new Promise(resolve => server.httpServer.close(resolve));});
  for (const width of [375,390,430,1280]) {
    await t.test(String(width), async () => {
      const context = await browser.newContext({
        viewport:{width,height:844}, hasTouch:width<500, isMobile:width<500,
        serviceWorkers:'block', reducedMotion:'reduce'
      });
      try {
        await context.addInitScript(() => {
          if (location.origin === 'null' || localStorage.getItem('bottom-fixture')) return;
          localStorage.setItem('bottom-fixture','1');
          localStorage.setItem('ai_custom_characters',JSON.stringify(Array.from({length:35},(_,n) =>
            ({id:'fixture-'+n,name:'联系人 '+String(n+1).padStart(2,'0'),persona:'Synthetic'}))));
        });
        await context.route('**/*',route => route.request().url().startsWith(origin+'/') ? route.continue() : route.abort());
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        if (width < 500) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets:{bottom:34}});
        }
        await page.goto(origin+root);
        await checkDock(page,'聊天','.main-stage','.chat-slim-card');
        assert.equal(await page.locator('.r91-home-profile, .floating-music-card, #avatarBridge, #avatarInput, #userHandle, #playToggleBtn, #musicTitle').count(), 0, 'retired cards and entry points stay absent');
        assert.equal(await page.locator('.wechat-home-header, #wechatMenu').count(), 0, 'WeChat controls are not mounted in V11');
        assert.ok(await page.locator('#chatHomeBack').isVisible());
        const originalUrl = page.url();
        await page.locator('.main-stage').evaluate(el=>{el.scrollTop=0;});
        if (shots) await page.screenshot({path:shots+'/v11-'+width+'.png'});
        // Use a browser-generated PNG so the real upload/Canvas pipeline runs.
        const png = await page.evaluate(() => {
          const canvas=document.createElement('canvas');canvas.width=12;canvas.height=8;
          const ctx=canvas.getContext('2d');ctx.fillStyle='#777';ctx.fillRect(0,0,12,8);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        const beforeProfile = await page.evaluate(()=>localStorage.getItem('myProfile'));
        await page.locator('#coverInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
        await page.waitForFunction(()=>/^data:image\/jpeg;base64,/.test(localStorage.getItem('chat_list_cover_v1')||''));
        const savedCover=await page.evaluate(()=>localStorage.getItem('chat_list_cover_v1'));
        assert.equal(await page.evaluate(()=>localStorage.getItem('myProfile')),beforeProfile,'chat cover does not overwrite profile');
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#coverBox').style.backgroundImage.includes('data:image/jpeg'));
        assert.equal(await page.evaluate(()=>localStorage.getItem('chat_list_cover_v1')),savedCover);
        assert.equal(await page.locator('.r91-home-profile, .floating-music-card, #profileModal').count(),0);
        const group = page.locator('#silverGroupEntryBtn, #groupEntryBtn').filter({visible:true}).first();
        assert.equal(await group.count(), 1, 'default group entry must exist');
        {
          await group.click();
          if (await page.locator('#menuGroup').isVisible()) await page.locator('#menuGroup').click();
          await page.locator('#groupModalBackdrop.show').waitFor();
          assert.equal(page.url(), originalUrl, 'group entry opens the modal without navigating');
          const modalCoversDock = await page.locator('.floating-nav').evaluate(nav => {
            const box = nav.getBoundingClientRect();
            return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
              ?.closest('#groupModalBackdrop');
          });
          assert.ok(modalCoversDock, 'modal blocks clicks on the dock underneath');
          await page.locator('#groupModalCancel').click();
        }
        await page.locator('#chatHomeSearch').click();
        await page.waitForURL('**/chat/chat/chat-search.html');
        await page.goBack();
        await page.locator('#chatHomeBack').click();
        await page.waitForURL('**/index.html');
        await page.goBack();
        await page.locator('.floating-nav a').nth(1).click();
        await page.waitForURL('**'+contacts);
        await checkDock(page,'联系人','.contact-stage','.contact-item');
        await page.locator('#searchInput').fill('联系人 35');
        assert.equal(await page.locator('.contact-item').count(),1);
        await page.locator('#searchInput').clear();
        assert.equal(await page.locator('.contact-item').count(),35);
        const colors = () => page.evaluate(() => ['.phone-mockup','.contact-stage','.search-box','.contact-item']
          .map(selector=>getComputedStyle(document.querySelector(selector)).backgroundColor));
        const normal = await colors();
        assert.deepEqual(normal,['rgb(250, 250, 250)','rgb(250, 250, 250)','rgb(255, 255, 255)','rgb(255, 255, 255)']);
        for (const theme of ['silver-butterfly','wechat']) {
          await page.evaluate(theme=>localStorage.setItem('maomao_chat_theme_preset',theme),theme);
          await page.reload();
          assert.equal(await page.locator('.phone-mockup').getAttribute('data-chat-theme-preset'),theme);
          await checkDock(page,'联系人','.contact-stage','.contact-item');
          assert.notDeepEqual(await colors(),normal,theme+' retains its surfaces');
          await page.locator('.floating-nav a').first().click();
          await page.waitForURL('**'+root);
          await checkDock(page,'聊天','.main-stage','.chat-slim-card');
          assert.equal(await page.locator('.r91-home-profile, .floating-music-card, #avatarBridge, #avatarInput, #userHandle, #playToggleBtn, #musicTitle').count(), 0);
          if (theme === 'wechat') {
            assert.ok(await page.locator('.wechat-home-header h1').isVisible());
            assert.equal(await page.locator('.wechat-home-header h1').innerText(), '微信');
            assert.equal(await page.locator('.chat-theme-header').isVisible(), false);
            assert.ok(await page.locator('#wechatHomeSearch').isVisible());
            assert.ok(await page.locator('#wechatHomeBack').isVisible());
            await page.locator('.main-stage').evaluate(el=>{el.scrollTop=0;});
            if (shots) await page.screenshot({path:shots+'/wechat-'+width+'.png'});
            await page.locator('#wechatGroupEntryBtn').click();
            assert.ok(await page.locator('#wechatMenu').isVisible());
            assert.equal(await page.locator('#menuRealFriends').isVisible(), false, 'guest cannot access account-only menu');
            assert.equal(await page.locator('#menuRealScan').isVisible(), false);
            await page.locator('#menuGroup').click();
            await page.locator('#groupModalBackdrop.show').waitFor();
            assert.equal(await page.locator('#wechatMenu').isVisible(), false);
            if (shots) await page.screenshot({path:shots+'/wechat-group-'+width+'.png'});
            await page.locator('#groupNameInput').fill('验收群聊');
            await page.locator('#groupMembersList .group-member-item').first().click();
            await page.locator('#groupModalCreate').click();
            await page.locator('#groupModalBackdrop.show').waitFor({state:'hidden'});
            assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('phone_groups') || '[]').filter(g=>g.name==='验收群聊').length), 1);
            await page.locator('.chat-group-card').filter({hasText:'验收群聊'}).waitFor();
            await page.evaluate(() => {
              localStorage.setItem('maomao_chat_theme_preset','default');
              window.dispatchEvent(new Event('maomao:chat-theme-change'));
            });
            await page.locator('.wechat-home-header').waitFor({state:'detached'});
            assert.equal(await page.locator('#wechatMenu').count(), 0);
            assert.ok(await page.locator('#silverGroupEntryBtn').isVisible());
            assert.equal(await page.locator('.r91-home-profile, .floating-music-card, #avatarBridge, #avatarInput, #userHandle, #playToggleBtn, #musicTitle').count(), 0);
            await page.evaluate(() => {
              localStorage.setItem('maomao_chat_theme_preset','wechat');
              window.dispatchEvent(new Event('maomao:chat-theme-change'));
            });
            await page.locator('#wechatGroupEntryBtn').waitFor();
            assert.equal(await page.locator('#wechatGroupEntryBtn').count(), 1);
            assert.equal(await page.locator('#wechatMenu').isVisible(), false);
          } else {
            assert.equal(await page.locator('.wechat-home-header, #wechatMenu').count(), 0);
          }
          await page.goBack();
          await checkDock(page,'联系人');
        }
        for (const [index,route,label] of [[2,'/chat/moments/moments.html','空间'],[3,'/profile/profile.html','我的']]) {
          await page.locator('.floating-nav a').nth(index).click();
          await page.waitForURL('**'+route);
          assert.equal(await page.locator('.floating-nav [aria-current="page"]').innerText(),label);
          await checkDock(page,label);
          if (index===3) {
            await page.locator('a.profile-edit-btn').click();
            await page.waitForURL('**/profile/edit-profile.html');
            await page.locator('.ep-avatar-preset[data-avatar-src="../assets/avatar-bunny.svg"]').click();
            await page.locator('#btnSave').click();
            await page.waitForURL('**/profile/profile.html');
            await page.locator('#profileAvatar img').waitFor();
            assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).avatar.startsWith('data:image/svg+xml')));
            assert.equal(await page.evaluate(()=>localStorage.getItem('chat_list_cover_v1')),savedCover);
          }
          await page.goBack();
        }
        for (const standalone of ['/cafe/cafe.html','/games/games.html','/chat/chat/chat-detail.html?id=fixture-0']) {
          await page.goto(origin+standalone);
          assert.equal(await page.locator('.floating-nav').count(),0,standalone);
        }
      } finally {
        await context.close();
      }
    });
  }
  await t.test('WeChat authenticated friend and scan routes, and session expiry', async () => {
    const context = await browser.newContext({
      viewport:{width:390,height:844}, hasTouch:true, isMobile:true,
      serviceWorkers:'block', reducedMotion:'reduce'
    });
    const owner = 'MAO-AAAAAAAAAAAA';
    let signedIn = true;
    try {
      await context.addInitScript(() => {
        if (location.origin !== 'null' && location.pathname === '/chat/chat/chat.html')
          localStorage.setItem('maomao_chat_theme_preset','wechat');
      });
      // Exercise the real session-validation and menu code with synthetic API responses.
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/api/accounts/me') {
          return route.fulfill({status:signedIn?200:401,json:signedIn?
            {ok:true,account:{id:owner,status:'active',displayName:'验收账号'}}:{ok:false}});
        }
        if (url.pathname === '/api/social/e2ee/conversations') {
          assert.equal(route.request().headers()['x-mao-account-context'],owner);
          return route.fulfill({json:{ok:true,ownerAccountId:owner,conversations:[]}});
        }
        if (url.pathname.startsWith('/api/')) return route.fulfill({status:404,json:{ok:false}});
        return route.continue();
      });
      const page=await context.newPage();
      page.setDefaultTimeout(10000);
      await page.goto(origin+root);
      for (const [id,path] of [['menuRealFriends','/chat/contacts/real-friends.html'],['menuRealScan','/chat/contacts/scan-friend.html']]) {
        await page.waitForFunction(owner=>window.MAOMAORealChatList?.owner()===owner,owner);
        await page.locator('#wechatGroupEntryBtn').click();
        await page.locator('#'+id).waitFor();
        if (shots && id==='menuRealFriends') await page.screenshot({path:shots+'/wechat-auth-menu-390.png'});
        await page.locator('#'+id).click();
        await page.waitForURL('**'+path);
        await page.goBack();
        await page.waitForURL('**'+root);
      }
      await page.waitForFunction(owner=>window.MAOMAORealChatList?.owner()===owner,owner);
      signedIn=false;
      await page.evaluate(()=>window.MAOMAORealChatList.refresh());
      assert.equal(await page.evaluate(()=>window.MAOMAORealChatList.owner()),null);
      await page.locator('#wechatGroupEntryBtn').click();
      assert.equal(await page.locator('#menuRealFriends').isVisible(),false);
      assert.equal(await page.locator('#menuRealScan').isVisible(),false);
    } finally {
      await context.close();
    }
  });
});
