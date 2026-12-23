import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = fs.readFileSync(path.join(root, 'shared/js/r91-chat-ui.js'), 'utf8');
function createServer({ realHome = false } = {}) {
  return http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const candidate = path.resolve(root, '.' + pathname);
    if (!candidate.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    if (realHome && pathname === '/index.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(fs.readFileSync(candidate, 'utf8').replaceAll('%BASE_URL%', '/'));
      return;
    }
    if (pathname.endsWith('.html')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><base href="/shared/js/"></head><body></body></html>');
      return;
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const type = ext === '.css' ? 'text/css' : ext === '.svg' ? 'image/svg+xml' : ext === '.js' ? 'text/javascript' : 'application/octet-stream';
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      fs.createReadStream(candidate).pipe(response);
      return;
    }
    response.writeHead(404).end();
  });
}

async function openPage(browser, origin, pathName, html) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(origin + pathName);
  await page.setContent('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><base href="/shared/js/"></head><body>' + html + '</body></html>');
  await page.evaluate(() => { window.confirm = () => true; });
  await page.addScriptTag({ content: runtime });
  await page.waitForFunction(() => !!document.querySelector('link[data-r91-chat-ui-css]')?.sheet);
  return page;
}

async function assertGrayFallback(page, selector) {
  const host = page.locator(selector);
  assert.equal(await host.evaluate(el => el.classList.contains('archive-gray-avatar')), true);
  assert.equal(await host.locator('svg, img').count(), 0);
  assert.equal(await host.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(222, 222, 222)');
  const src = '/assets/mao-soft/round02/star-white.svg';
  await host.evaluate((el, url) => {
    const image = new Image();
    image.src = url;
    el.appendChild(image);
  }, src);
  await page.waitForFunction(sel => !document.querySelector(sel).classList.contains('archive-gray-avatar'), selector);
  assert.equal(await host.locator('img').getAttribute('src'), src);
}

async function swipeLeft(page, rowLocator) {
  const row = rowLocator;
  const box = await row.boundingBox();
  assert.ok(box, 'chat row must have a visible bounding box');
  const startX = box.x + box.width - 12;
  const endX = box.x + 22;
  const y = box.y + box.height / 2;
  await row.evaluate((element, points) => {
    const send = (type, clientX) => element.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch',
      isPrimary: true, clientX, clientY: points.y, button: 0, buttons: type === 'pointerup' ? 0 : 1
    }));
    send('pointerdown', points.startX);
    send('pointermove', points.startX - 30);
    send('pointermove', points.endX);
    send('pointerup', points.endX);
  }, { startX, endX, y });
  await page.waitForFunction(() => {
    const row = document.querySelector('.r91-chat-row');
    if (!row || !row.classList.contains('revealed')) return false;
    const card = row.querySelector('.chat-slim-card');
    return !!card && getComputedStyle(card).transform !== 'none';
  });
}

test('R91 mobile chat row actions: pin, unread, mute and safe remove', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await openPage(browser, origin, '/chat/chat/chat.html',
      '<div class="main-stage"><div class="cover-gradient-banner" id="coverBox"></div><button id="coverClickArea" class="cover-click-area" onclick="window.__coverClicked=true"><svg></svg></button><div class="cover-spacer"></div></div>' +
      '<div class="tier4-floating-stream"><div class="floating-music-card"></div></div>' +
      '<div id="chatListContainer">' +
        '<div class="chat-slim-card" data-id="role-a"><div class="chat-avatar"><svg></svg></div><div class="chat-meta"><span class="chat-name">角色甲</span></div></div>' +
        '<div class="chat-slim-card chat-group-card" data-gid="group-a"><div class="chat-avatar group-avatar"><svg></svg></div><div class="chat-meta"><span class="chat-name">群聊甲</span></div></div>' +
      '</div>');
    await page.evaluate(() => {
      localStorage.setItem('chat_history_role-a', JSON.stringify([{ role: 'assistant', time: 100, text: '历史消息' }]));
      localStorage.setItem('phone_groups', JSON.stringify([{ id: 'group-a', name: '群聊甲', members: [], preferences: {} }]));
    });
    await page.waitForSelector('.r91-chat-row');
    assert.equal(await page.locator('.r91-home-feature-grid').count(), 0);
    assert.equal(await page.locator('.main-stage').evaluate((el) => el.classList.contains('r91-empty-cover')), true);
    await page.locator('#coverClickArea').click();
    assert.equal(await page.evaluate(() => !!window.__coverClicked), true);

    const roleRow = page.locator('.r91-chat-row:has([data-id="role-a"])');
    await swipeLeft(page, roleRow);
    await roleRow.locator('[data-r91-action="mute"]').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_mute_role-a')), 'true');

    await swipeLeft(page, roleRow);
    await roleRow.locator('[data-r91-action="unread"]').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_lastread_role-a')), '0');
    assert.equal(await page.evaluate(() => localStorage.getItem('r91_unread_role-a')), '1');

    await swipeLeft(page, roleRow);
    await roleRow.locator('[data-r91-action="pin"]').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('chat_pin_role-a')), 'true');

    await swipeLeft(page, roleRow);
    const deleteBackground = await roleRow.locator('.r91-delete-action').evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(deleteBackground, 'rgb(246, 232, 231)');
    await roleRow.locator('[data-r91-action="delete"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-id="role-a"]'));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hidden_chat_dialog_ids'))), ['role-a']);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a'))), [{ role: 'assistant', time: 100, text: '历史消息' }]);

    const groupRow = page.locator('.r91-chat-row:has([data-gid="group-a"])');
    await swipeLeft(page, groupRow);
    await groupRow.locator('[data-r91-action="delete"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-gid="group-a"]'));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hidden_chat_group_ids'))), ['group-a']);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('phone_groups'))[0].id), 'group-a');
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('R91 keeps video and photo actions, replaces only their icons, and preserves avatar defaults', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await openPage(browser, origin, '/chat/chat/chat-detail.html',
      '<button id="btn-header-video" onclick="window.__videoClicked=true"><svg></svg></button>' +
      '<div class="plus-panel-overlay"><button class="plus-item" data-feat="img" type="button"><span class="plus-icon-circle"><svg></svg></span></button><button class="plus-item" data-feat="video" type="button"><span class="plus-icon-circle"><svg></svg></span></button></div>' +
      '<div id="chat-messages"><div class="msg-row received"><div class="msg-avatar"><svg></svg></div><div class="msg-bubble">你好</div></div></div>');
    assert.equal(await page.locator('#btn-header-video').count(), 1);
    assert.match(await page.locator('#btn-header-video img').getAttribute('src'), /star-white\.svg/);
    assert.match(await page.locator('.plus-item[data-feat="img"] img').getAttribute('src'), /flower-white\.svg/);
    assert.match(await page.locator('.plus-item[data-feat="video"] img').getAttribute('src'), /moon-white\.svg/);
    await assertGrayFallback(page, '.msg-avatar');
    await page.locator('#btn-header-video').click();
    assert.equal(await page.evaluate(() => !!window.__videoClicked), true);
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('R91 removes the exact redundant contact tagline, including late-rendered text', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await openPage(browser, origin, '/chat/contacts/contacts.html',
      '<div id="contactStage"><div id="contactList"></div></div>');
    await page.evaluate(() => {
      const p = document.createElement('p');
      p.textContent = '把重要的人放进自己的分组';
      document.body.appendChild(p);
    });
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('p,small,span,div')).some((el) => el.children.length === 0 && el.textContent.trim() === '把重要的人放进自己的分组'));
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('R91 keeps profile editing and makes an empty cover a clear grey upload target', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await openPage(browser, origin, '/profile/profile.html',
      '<style>.profile-cover{display:block;position:relative;width:100%;height:180px}</style><div class="profile-cover" id="profileCover" onclick="window.__coverClicked=true"></div>' +
      '<div class="profile-avatar" id="profileAvatar" onclick="window.__avatarClicked=true"><svg></svg></div>');
    assert.equal(await page.locator('#profileCover').evaluate((el) => el.classList.contains('r91-empty-cover')), true);
    await page.locator('#profileCover').click();
    assert.equal(await page.evaluate(() => !!window.__coverClicked), true);
    await assertGrayFallback(page, '#profileAvatar');
    await page.locator('#profileAvatar').click();
    assert.equal(await page.evaluate(() => !!window.__avatarClicked), true);
    assert.equal(await page.locator('#profileAvatar img').count(), 1);
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('R91 desktop photos preserve prior records in the real page, clear only explicit empty state, and accept uploads', { timeout: 90000 }, async () => {
  const server = createServer({ realHome: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, apple = process.env.ENGINE === 'webkit';
  const browser = await (apple ? webkit.launch() : chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']}));
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    await context.route('**/*', route => route.request().url().startsWith(origin+'/')&&!route.request().url().includes('/api/') ? route.continue() : route.abort());
    const page=await context.newPage();
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
    const upload=fs.readFileSync(path.join(root,'assets/mao-cat-192.png'));
    const oldPhoto='data:image/png;base64,'+png.toString('base64'),newPhoto='data:image/png;base64,'+upload.toString('base64');
    const postcard={bgTop:oldPhoto,avatar:newPhoto,name:'保留昵称',sign:'保留签名'},polaroid={img:newPhoto};
    // Synthetic seeded local account only; never read or clear a real account.
    await context.addInitScript(({postcard,polaroid})=>{
      if(sessionStorage.getItem('r91-photo-fixture-seeded'))return;
      sessionStorage.setItem('r91-photo-fixture-seeded','1');
      localStorage.setItem('ds_postcard_v1',JSON.stringify(postcard));
      localStorage.setItem('ds_polaroid_v1',JSON.stringify(polaroid));
      localStorage.setItem('r91-photo-unrelated','keep');
      // A saved layout where the user previously added both hidden-by-default widgets.
      localStorage.setItem('ds_layout_v14',JSON.stringify({v:14,pages:[['postcard','polaroid']],dock:['app_chat','app_shop'],removed:[]}));
    },{postcard,polaroid});
    async function showWidgets(){
      const item=page.locator('[data-drag="postcard"]');
      await item.waitFor({state:'attached'});
      const pageIndex=await item.evaluate(el=>Number(el.closest('.home-page').dataset.page));
      const dot=page.locator('#dots .dot,.page-dots .dot,.page-dot').nth(pageIndex);
      if(await dot.count()&&await dot.isVisible())await dot.click();
      await item.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
      await page.locator('[data-drag="polaroid"]').evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    }
    const records=()=>page.evaluate(()=>({postcard:JSON.parse(localStorage.getItem('ds_postcard_v1')),polaroid:JSON.parse(localStorage.getItem('ds_polaroid_v1'))}));
    async function assertPhotos(expectedPost,expectedPol){
      await page.waitForFunction(({a,b})=>{const p=document.getElementById('pcBgTop'),q=document.getElementById('poImg');return p?.classList.contains('has-image')&&q?.classList.contains('has-image')&&p.style.backgroundImage.includes(a)&&q.style.backgroundImage.includes(b);},{a:expectedPost.bgTop,b:expectedPol.img});
      assert.deepEqual(await records(),{postcard:expectedPost,polaroid:expectedPol});
      assert.equal(await page.locator('#pcName').textContent(),expectedPost.name);
      assert.equal(await page.locator('#pcSign').textContent(),expectedPost.sign);
      assert.ok(await page.locator('#pcAvatar').evaluate((el,v)=>el.style.backgroundImage.includes(v),expectedPost.avatar));
      assert.equal(await page.locator('#pcBgTop .r91-home-photo-placeholder').isVisible(),false);
      assert.equal(await page.locator('#poImg .r91-home-photo-placeholder').count(),0);
    }
    await page.goto(origin+'/index.html');await showWidgets();await assertPhotos(postcard,polaroid);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ds_r91_home_photo_reset_v1')),null,'no migration marker or first-open wipe');
    await page.reload();await showWidgets();await assertPhotos(postcard,polaroid);
    await page.evaluate(()=>localStorage.setItem('ds_r91_home_photo_reset_v1','1'));await page.reload();await showWidgets();await assertPhotos(postcard,polaroid);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ds_r91_home_photo_reset_v1')),'1','legacy marker is harmless and not rewritten');
    // Cancel the real file picker: existing data must survive unchanged.
    await page.locator('#pcBgTop').evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    let chooserWait=page.waitForEvent('filechooser');await page.locator('#pcBgTop').click({position:{x:12,y:12}});await (await chooserWait).setFiles([]);assert.deepEqual(await records(),{postcard,polaroid});
    // Explicitly clear just the photos in this isolated fixture, not via a migration.
    // The app has no individual photo reset button; this deliberately tests its empty record contract.
    await page.evaluate(({postcard,polaroid})=>{localStorage.setItem('ds_postcard_v1',JSON.stringify({...postcard,bgTop:''}));localStorage.setItem('ds_polaroid_v1',JSON.stringify({...polaroid,img:''}));},{postcard,polaroid});
    await page.reload();await showWidgets();
    assert.equal(await page.locator('#pcBgTop').evaluate(el=>el.classList.contains('has-image')),false);
    assert.equal(await page.locator('#poImg').evaluate(el=>el.classList.contains('has-image')),false);
    assert.equal(await page.locator('#pcBgTop .r91-home-photo-placeholder').isVisible(),true);
    assert.equal(await page.locator('#poImg .r91-home-photo-placeholder').isVisible(),true);
    assert.equal(await page.locator('.pc-bg-top').evaluate(el=>getComputedStyle(el).filter),'none');
    assert.equal(await page.locator('.po-img').evaluate(el=>getComputedStyle(el).filter),'none');
    assert.deepEqual(await records(),{postcard:{...postcard,bgTop:''},polaroid:{img:''}});
    // Both live upload controls can write a new real image and survive reload.
    await page.locator('#pcBgTop').evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    chooserWait=page.waitForEvent('filechooser');await page.locator('#pcBgTop').click({position:{x:12,y:12}});await (await chooserWait).setFiles({name:'today-fragment.png',mimeType:'image/png',buffer:upload});
    await page.waitForFunction(v=>JSON.parse(localStorage.getItem('ds_postcard_v1')).bgTop===v,newPhoto);
    await page.locator('#poImg').evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    chooserWait=page.waitForEvent('filechooser');await page.locator('#poImg').click();await (await chooserWait).setFiles({name:'share-moment.png',mimeType:'image/png',buffer:png});
    await page.waitForFunction(v=>JSON.parse(localStorage.getItem('ds_polaroid_v1')).img===v,oldPhoto);
    const updated={...postcard,bgTop:newPhoto},updatedPol={img:oldPhoto};
    await page.reload();await showWidgets();await assertPhotos(updated,updatedPol);
    assert.equal(await page.evaluate(()=>localStorage.getItem('r91-photo-unrelated')),'keep');
    await context.close();
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
});
