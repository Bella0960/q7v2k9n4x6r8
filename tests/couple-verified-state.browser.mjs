import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE||'chromium', apple=engine==='webkit';
const server=await startPwaBuiltServer({root:process.env.BUILT_ROOT||'dist'});
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const account='MAO-FOUNDER000001', other='MAO-SYNTHETIC0002';
const role='couple-fixture-a', unrelated='couple-fixture-b';
const avatar='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lF1KAAAAAElFTkSuQmCC';
async function openFixture(mode) {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  const external=[];
  await ctx.route(/^https?:\/\//,r=>{
    if(r.request().url().startsWith(server.origin+'/')) return r.continue();
    external.push(r.request().url()); return r.abort();
  });
  await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
  await ctx.addInitScript(({mode,account,other,role,unrelated,avatar})=>{
    if(localStorage.getItem('couple-synthetic-seeded')) return;
    localStorage.setItem('couple-synthetic-seeded','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'合成当前角色',persona:'角色资料甲',avatar},{id:unrelated,name:'不相关角色',persona:'角色资料乙',avatar}]));
    localStorage.setItem('phone_current_contact',role);
    localStorage.setItem('myProfile',JSON.stringify({nickname:'合成当前用户',avatar}));
    let history=[{mid:'untouched-a',role:'assistant',type:'text',text:'保留聊天',time:1}];
    if(mode!=='clean'){
      localStorage.setItem('maoer_couple_profile_'+role,JSON.stringify({nameA:'历史本人',nameB:'假绑定名',partnerId:unrelated,startDate:'2020-01-01',archiveFlag:'preserve'}));
      localStorage.setItem('maoer_couple_bucket_'+role,JSON.stringify([{id:'wish-a',text:'合成的本地心愿',done:false}]));
      localStorage.setItem('maoer_our_space_invite_v1',JSON.stringify({type:'couple_invitation',status:'accepted'}));
      if(mode!=='archive-only') history.push({mid:'not-authority',type:'couple_invitation',role:'assistant',status:['expired','wrong-actor'].includes(mode)?'pending':mode,
        senderId:other,recipientId:mode==='wrong-actor'?'MAO-WRONGACTOR000':account,senderRoleId:unrelated,recipientRoleId:role,
        senderName:'不相关角色',recipientName:'当前用户',invitationId:'unverified-fixture',expiresAt:Date.now()+(mode==='expired'?-60000:60000),time:2});
    }
    localStorage.setItem('chat_history_'+role,JSON.stringify(history));
    localStorage.setItem('chat_history_'+unrelated,JSON.stringify([{mid:'untouched-b',role:'assistant',type:'text',text:'另一角色的聊天',time:1}]));
  },{mode,account,other,role,unrelated,avatar});
  return {ctx,page:await ctx.newPage(),external};
}
const activate=locator=>apple?locator.evaluate(e=>e.click()):locator.tap();
const bytes=page=>page.evaluate(()=>Object.fromEntries(Object.keys(localStorage).filter(k=>/^(maoer_couple_|maoer_our_space_invite_|chat_history_)/.test(k)).sort().map(k=>[k,localStorage.getItem(k)])));
try {
  for(const mode of ['clean','archive-only','pending','accepted','declined','expired','wrong-actor']) {
    const {ctx,page}=await openFixture(mode);
    page.setDefaultTimeout(12000);
    await page.goto(server.origin+'/index.html');
    const before=await bytes(page);
    if(mode==='clean'){
      const tile=page.locator('[data-drag=app_couple]');
      await page.waitForFunction(()=>document.querySelector('.page-dots .dot[data-page]'));
      const tilePage=await tile.evaluate(e=>e.closest('.home-page')?.dataset.page||null);
      if(tilePage) {
        await page.locator('.page-dots .dot[data-page="'+tilePage+'"]').click();
        await page.waitForFunction(p=>document.querySelector('.page-dots .dot.active')?.dataset.page===p,tilePage);
      }
      if(!apple) await tile.scrollIntoViewIfNeeded();
      // Trigger the genuine desktop button handler with standard pointer click
      // on mobile WebKit emulation, independent of its synthetic touch stability.
      if(apple) await tile.evaluate(e=>e.click());
      else await tile.click();
      await page.waitForURL('**/couple/couple.html');
    } else {
      // R21 has no couple action. Deep link uses the exact official document
      // and tests that local chat/history rows cannot authorize it.
      await page.goto(server.origin+'/couple/couple.html?id='+role);
    }
    await page.locator('.poster-stage').waitFor();
    const name=await page.locator('.name-una').textContent();
    if(process.env.BASELINE==='1'){
      assert.equal(name,mode==='clean'?'合成当前角色':'假绑定名');
      assert.match(await page.locator('.drawer-content').textContent(),/已绑定/);
      console.log('BASELINE',engine,mode,'fake-bound from selected role/archive without authority');
      await ctx.close();continue;
    }
    assert.equal(name,'未绑定');
    assert.equal(await page.locator('.p-una .portrait').evaluate(e=>e.style.backgroundImage),'none');
    assert.equal(await page.locator('.days-left strong').textContent(),'—');
    assert.doesNotMatch(await page.locator('.info-text').textContent(),/520 DAYS/);
    assert.doesNotMatch(await page.locator('.drawer-content').textContent(),/已绑定/);
    if(mode!=='clean') assert.match(await page.locator('.drawer-content').textContent(),/合成的本地心愿/);
    assert.deepEqual(await bytes(page),before);
    await activate(page.locator('.info-text > div:last-child'));
    await activate(page.locator('.log-item',{hasText:'发送双人同频邀请'}));
    await page.locator('#inviteOverlay.active').waitFor();
    assert.equal(await page.locator('#inviteNamePartner').textContent(),'合成当前角色');
    assert.equal(await page.locator('#inviteStatus').textContent(),'邀请草稿 · 未发送');
    if (mode==='declined') {
      await activate(page.locator('.invite-close'));
    } else {
      await activate(page.locator('#transmitBtn'));
      assert.equal(await page.locator('#inviteStatus').textContent(),'邀请暂不可用，未发送');
      await activate(page.locator('#transmitBtn'));
      assert.equal(await page.locator('#inviteStatus').textContent(),'邀请暂不可用，未发送');
    }
    assert.deepEqual(await bytes(page),before);
    await page.reload();
    assert.equal(await page.locator('.name-una').textContent(),'未绑定');
    assert.deepEqual(await bytes(page),before);
    await page.goto(server.origin+'/chat/v21/r21.html?type=role&chat='+role+'&name='+encodeURIComponent('合成当前角色'));
    await page.getByText('保留聊天',{exact:true}).first().waitFor();
    assert.equal(await page.getByText('邀请你绑定我们的情侣空间',{exact:false}).count(),0);
    await ctx.close();
    console.log('PASS',engine,mode,'no couple authorization or history/storage mutation');
  }
}finally{await browser.close();await server.close();}
