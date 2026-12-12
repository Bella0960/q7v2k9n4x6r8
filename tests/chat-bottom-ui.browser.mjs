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

// The V19 header replaces the retired dock. Preserve navigation, hit targets,
 // scroll reachability and modal isolation through actual visible controls.
async function checkDock(page, active, stage, rows) {
  const nav = page.locator('.archive-v19-rootnav');
  await nav.waitFor({state:'visible'});
  assert.equal(await nav.count(),1);
  assert.equal(await nav.locator('a.archive-tab').count(),4);
  assert.deepEqual(await nav.locator('a.archive-tab').allTextContents(),['CHATS','CONTACTS','MOMENTS','ME']);
  assert.equal(await nav.locator('[aria-current="page"]').getAttribute('aria-label'),active);
  assert.equal(await page.locator('.floating-nav,.bottom-nav,.chat-bottom-bar').count(),0,'retired navigation must not mount');
  const box = await nav.boundingBox();
  const shell = await page.locator('.phone-mockup').boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - shell.x - shell.width / 2) < 2);
  assert.ok(box.x >= shell.x && box.x + box.width <= shell.x + shell.width + 1);
  assert.ok(box.y >= shell.y - 1 && box.y + box.height <= shell.y + shell.height + 1);
  const controls = await nav.locator('a,button').all();
  let previous;
  for (const link of controls) {
    const target = await link.boundingBox();
    assert.ok(target.width >= 43.5 && target.height >= 43.5, 'navigation target must be at least 44 × 44 CSS pixels');
    assert.ok(target.x >= box.x - 1 && target.x + target.width <= box.x + box.width + 1,'navigation must stay inside the shell');
    if(previous) assert.ok(previous.x+previous.width <= target.x+1,'navigation controls must not overlap');
    previous=target;
  }
  if (page.viewportSize().width < 500) {
    const indicator = page.locator('.maomao-global-home-indicator-hit-target');
    await indicator.waitFor({state:'visible'});
    const line = await indicator.boundingBox();
    assert.ok(box.y+box.height <= line.y+1,'desktop return target must not overlap header');
  }
  if (!stage) return;
  const scroll = page.locator(stage);
  const before = await scroll.evaluate(el => ({height:el.clientHeight, content:el.scrollHeight}));
  assert.ok(before.content > before.height);
  await scroll.evaluate(el => {el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });});
  const last = await page.locator(rows).last().boundingBox();
  const view = await scroll.boundingBox();
  assert.ok(last.y >= box.y+box.height-1 && last.y+last.height <= view.y+view.height+1,'last row must be fully reachable below the header');
  assert.deepEqual(await nav.boundingBox(),box);
}
async function openAdd(page) {
  await page.locator('.archive-action').filter({hasText:'[ ADD ]'}).click();
  await page.locator('.archive-v19-add [role="dialog"]').waitFor();
}
function archiveOption(page,label) {
  return page.locator('.archive-v19-add-option').filter({hasText:label});
}
async function openGroup(page) {
  await openAdd(page);
  await archiveOption(page,'NEW GROUP').click();
  await page.locator('#groupModalBackdrop.show').waitFor();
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
        assert.ok(await page.locator('.archive-home-index summary').isVisible());
        const originalUrl = page.url();
        await page.locator('.main-stage').evaluate(el=>{el.scrollTop=0;});
        if (shots) await page.screenshot({path:shots+'/archive-v19-'+width+'.png'});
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
        await openGroup(page);
        assert.equal(page.url(), originalUrl,'group entry opens the modal without navigating');
        const modalCoversNav = await page.locator('.archive-v19-rootnav').evaluate(nav => {
          const box=nav.getBoundingClientRect();
          return !!document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('#groupModalBackdrop');
        });
        assert.ok(modalCoversNav,'modal blocks clicks on the header underneath');
        await page.locator('#groupModalCancel').click();
        // Original in-place transparent V19 search; no navigation until a real hit is chosen.
        const searchTrigger=page.locator('.archive-action').filter({hasText:'[ SEARCH ]'});
        await searchTrigger.click();
        const searchOverlay=page.locator('.archive-v19-search-overlay.active');
        await searchOverlay.waitFor();
        assert.equal(page.url(),originalUrl);
        assert.equal(await searchOverlay.locator('.sysheader').innerText(),'SEARCH\nARCHIVE INDEX');
        assert.equal(await searchOverlay.evaluate(el=>getComputedStyle(el).backdropFilter),'blur(20px)');
        assert.equal(await searchOverlay.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(247, 247, 247, 0.75)');
        assert.equal(await page.locator('.main-stage').evaluate(el=>el.inert),true);
        const searchInput=searchOverlay.locator('#overlaySearch');
        await searchInput.fill('联系人 35');
        const searchHit=searchOverlay.locator('.search-result');
        await searchHit.waitFor();
        assert.equal(await searchHit.count(),1);
        assert.equal(await searchHit.innerText(),'联系人 35\nCONTACT');
        if(shots)await page.screenshot({path:shots+'/archive-search-'+width+'.png'});
        await searchInput.fill('不存在的档案');
        assert.equal(await searchOverlay.locator('.search-result').count(),0);
        await searchOverlay.locator('.list-empty').waitFor();
        await searchOverlay.locator('.close').click();
        assert.equal(await page.locator('.archive-v19-search-overlay').count(),0);
        assert.equal(await page.locator('.main-stage').evaluate(el=>el.inert),false);
        assert.equal(page.url(),originalUrl);
        await searchTrigger.click();
        await searchOverlay.waitFor();
        await searchOverlay.locator('#overlaySearch').fill('联系人 35');
        await searchOverlay.locator('.search-result').click();
        await page.waitForURL(/chat-detail[.]html[?]id=fixture-34$/);
        await page.goBack();
        assert.equal(await page.locator('.archive-v19-search-overlay').count(),0);
        await page.locator('.archive-home-index summary').click();
        await page.locator('.archive-quiet-links a[href$="index.html"]').click();
        await page.waitForURL('**/index.html');
        await page.goBack();
        await page.locator('.archive-v19-rootnav a.archive-tab').nth(1).click();
        await page.waitForURL('**'+contacts);
        await checkDock(page,'联系人','.contact-stage','.contact-item');
        await page.locator('#searchInput').fill('联系人 35');
        assert.equal(await page.locator('.contact-item').count(),1);
        await page.locator('#searchInput').clear();
        assert.equal(await page.locator('.contact-item').count(),35);
        const colors = () => page.evaluate(() => ['.phone-mockup','.contact-stage','.search-box','.contact-item']
          .map(selector=>getComputedStyle(document.querySelector(selector)).backgroundColor));
        const normal = await colors();
        assert.equal(normal[0],'rgb(247, 247, 247)','V19 contact surface');
        assert.equal(normal[3],'rgba(0, 0, 0, 0)','V19 contact rows have no filled cards');
        for (const theme of ['silver-butterfly','wechat']) {
          await page.evaluate(theme=>localStorage.setItem('maomao_chat_theme_preset',theme),theme);
          await page.reload();
          assert.equal(await page.locator('.phone-mockup').getAttribute('data-chat-theme-preset'),'default');
          assert.equal(await page.evaluate(()=>localStorage.getItem('maomao_chat_theme_preset')),theme,'preserve archived preference');
          await checkDock(page,'联系人','.contact-stage','.contact-item');
          assert.deepEqual(await colors(),normal,'retired theme cannot override V19');
          await page.locator('.archive-v19-rootnav a.archive-tab').first().click();
          await page.waitForURL('**'+root);
          await checkDock(page,'聊天','.main-stage','.chat-slim-card');
          assert.equal(await page.locator('.r91-home-profile, .floating-music-card, #avatarBridge, #avatarInput, #userHandle, #playToggleBtn, #musicTitle').count(),0);
          assert.equal(await page.locator('.wechat-home-header:visible, #wechatMenu:visible').count(),0);
          if(theme==='wechat'){
            await openAdd(page);
            assert.equal(await archiveOption(page,'SCAN QR').isDisabled(),true,'guest cannot scan');
            await archiveOption(page,'NEW CONTACT').click();
            assert.equal(await archiveOption(page,'IDENTITY CHECK').isDisabled(),true,'guest cannot access account-only friends');
            await page.locator('.archive-v19-add-close').click();
            await openGroup(page);
            if(shots) await page.screenshot({path:shots+'/archive-group-'+width+'.png'});
            await page.locator('#groupNameInput').fill('验收群聊');
            await page.locator('#groupMembersList .group-member-item').first().click();
            await page.locator('#groupModalCreate').click();
            await page.locator('#groupModalBackdrop.show').waitFor({state:'hidden'});
            assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups')||'[]').filter(g=>g.name==='验收群聊').length),1);
            await page.locator('.chat-group-card').filter({hasText:'验收群聊'}).waitFor();
            await page.evaluate(()=>{localStorage.setItem('maomao_chat_theme_preset','wechat');window.dispatchEvent(new Event('maomao:chat-theme-change'));});
            assert.equal(await page.locator('.phone-mockup').getAttribute('data-chat-theme-preset'),'default');
            assert.equal(await page.locator('.wechat-home-header:visible,#wechatMenu:visible').count(),0);
          }
          await page.goBack();
          await checkDock(page,'联系人');
        }
        for (const [index,route,label] of [[2,'/chat/moments/moments.html','空间'],[3,'/profile/profile.html','我的']]) {
          await page.locator('.archive-v19-rootnav a.archive-tab').nth(index).click();
          await page.waitForURL('**'+route);
          assert.equal(await page.locator('.archive-v19-rootnav [aria-current="page"]').getAttribute('aria-label'),label);
          await checkDock(page,label);
          if (index===3) {
            await page.locator('.archive-me-section a[href="edit-profile.html"]').click();
            await page.waitForURL('**/profile/edit-profile.html');
            assert.equal(await page.locator('.ep-avatar-preset').count(),1);
            await page.locator('.ep-avatar-preset[data-avatar-src="gray"]').click();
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
          assert.equal(await page.locator('.floating-nav,.archive-v19-rootnav').count(),0,standalone);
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
      for (const [id,path] of [['IDENTITY CHECK','/chat/contacts/real-friends.html'],['SCAN QR','/chat/contacts/scan-friend.html']]) {
        await page.waitForFunction(owner=>window.MAOMAORealChatList?.owner()===owner,owner);
        await openAdd(page);
        if(id==='IDENTITY CHECK') await archiveOption(page,'NEW CONTACT').click();
        assert.equal(await archiveOption(page,id).isEnabled(),true);
        if (shots && id==='IDENTITY CHECK') await page.screenshot({path:shots+'/archive-auth-menu-390.png'});
        await archiveOption(page,id).click();
        await page.waitForURL('**'+path);
        await page.goBack();
        await page.waitForURL('**'+root);
      }
      await page.waitForFunction(owner=>window.MAOMAORealChatList?.owner()===owner,owner);
      signedIn=false;
      await page.evaluate(()=>window.MAOMAORealChatList.refresh());
      assert.equal(await page.evaluate(()=>window.MAOMAORealChatList.owner()),null);
      await openAdd(page);
      assert.equal(await archiveOption(page,'SCAN QR').isDisabled(),true);
      await archiveOption(page,'NEW CONTACT').click();
      assert.equal(await archiveOption(page,'IDENTITY CHECK').isDisabled(),true);
    } finally {
      await context.close();
    }
  });
});
