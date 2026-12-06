import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

const origin = process.env.R91_TEST_ORIGIN || 'http://127.0.0.1:5174';
const shots = process.env.R91_SCREENSHOTS;

async function assertReadable(locator, label) {
  const contrast=await locator.evaluate(el=>{
    const parse=s=>{const n=s.match(/[\d.]+/g)?.map(Number)||[];return [n[0]||0,n[1]||0,n[2]||0,n.length>3?n[3]:1];};
    const over=(a,b)=>[0,1,2].map(i=>a[i]*a[3]+b[i]*(1-a[3])).concat(1);
    const luminance=c=>c.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
    const ancestors=[];for(let p=el;p;p=p.parentElement)ancestors.push(p);
    let bg=[255,255,255,1];
    for(const p of ancestors.reverse())bg=over(parse(getComputedStyle(p).backgroundColor),bg);
    const fg=over(parse(getComputedStyle(el).color),bg);
    const l=[luminance(fg),luminance(bg)].sort((a,b)=>a-b);
    return {ratio:(l[1]+.05)/(l[0]+.05),fg,bg};
  });
  assert.ok(contrast.ratio>=4.5,label+' contrast '+JSON.stringify(contrast));
}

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
        if(colorScheme==='dark') {
          await assertReadable(row.locator('.chat-name'), 'night conversation title');
          await assertReadable(row.locator('.chat-last-msg'), 'night conversation preview');
          await assertReadable(page.locator('.floating-nav .active'), 'night active tab');
        }
        if (shots) await page.screenshot({ path: shots + '/home-' + width + '-' + colorScheme + '.png' });
        await row.click();
        await page.waitForURL(/chat-detail\.html.*id=v11-role/);
        const text = page.locator('.r91-text-bubble', { hasText: '今天过得怎么样？' });
        const voice = page.locator('.bubble-voice').first();
        await voice.waitFor();
        if(colorScheme==='dark') {
          await assertReadable(page.locator('#chat-title'), 'night detail header');
          await assertReadable(page.locator('#chat-input'), 'night composer');
        }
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
        if(colorScheme==='dark') {
          for(const button of await tools.all()) await assertReadable(button,'night group tool');
          for(const button of await page.locator('.group-home-quick button').all()) await assertReadable(button,'night group quick setting');
          await assertReadable(page.locator('.group-home-row').first(),'night group settings row');
        }
        if (shots) await page.screenshot({ path: shots + '/group-settings-' + width + '-' + colorScheme + '.png' });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});


// Use the built real pages, synthetic local data, and no external requests.
async function isolatedV11Page(browser) {
  const ctx = await browser.newContext({
    viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'
  });
  await ctx.route('**/*', route => route.request().url().startsWith(origin + '/') ?
    route.continue() : route.abort());
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('r91-acceptance-seeded')) return;
    sessionStorage.setItem('r91-acceptance-seeded','1');
    const time = Date.now()-1000;
    const roles = [{id:'fixture-a',name:'测试甲',replyBubbleMode:'auto'},
      {id:'fixture-b',name:'测试乙',replyBubbleMode:'single'}];
    localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
    const groups = ['g-missing','g-seen','g-legacy','g-manual','g-muted'].map(id => ({
      id,name:id,ownerId:'__user',members:[{id:'fixture-a',name:'测试甲'}],
      preferences:{muted:id==='g-muted'}
    }));
    localStorage.setItem('phone_groups',JSON.stringify(groups));
    for (const id of groups.map(g=>g.id).concat(['fixture-a'])) {
      localStorage.setItem('chat_history_'+id,JSON.stringify([
        {role:'assistant',text:'合成测试消息',time,memberId:'fixture-a'}]));
    }
    localStorage.setItem('chat_lastread_g-seen',String(time+1));
    localStorage.setItem('chat_group_read_g-seen',String(time-1));
    localStorage.setItem('chat_group_read_g-legacy',String(time+1));
    localStorage.setItem('chat_lastread_g-manual','0');
    localStorage.setItem('chat_group_read_g-manual','0');
    localStorage.setItem('r91_unread_g-manual','1');
    localStorage.setItem('chat_lastread_fixture-a','0');
    localStorage.setItem('r91_unread_fixture-a','1');
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  return {ctx,page};
}

test('V11 real settings persistence, isolation and failed writes', {timeout:90000}, async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const {ctx,page} = await isolatedV11Page(browser);
    const controls = [
      ['actionPin','pinToggle','chat_pin_'],
      ['actionAutoCall','autoCallToggle','chat_auto_call_'],
      ['actionAutoMoment','autoMomentToggle','chat_auto_moment_'],
      ['actionProactiveContact','proactiveContactToggle','chat_proactive_contact_'],
      ['actionFollowUp','followUpToggle','chat_followup_enabled_'],
      ['actionAutoComment','autoCommentToggle','chat_auto_comment_'],
      ['actionAutoInteract','autoInteractToggle','chat_auto_interact_']
    ];
    const read = key => page.evaluate(k=>localStorage.getItem(k),key);
    await page.goto(origin + '/chat/chat/chat-settings.html?roleId=fixture-a');
    await page.locator('body.r91-v11-settings').waitFor();
    for (const [action,control,key] of controls) {
      assert.equal(await page.locator('#'+control).isChecked(),false,control+' default');
      await page.locator('#'+action).click();
      assert.equal(await page.locator('#'+control).isChecked(),true,control+' toggles');
      assert.equal(await read(key+'fixture-a'),'true',key+' persisted');
      assert.equal(await read(key+'fixture-b'),null,key+' other role untouched');
    }
    await page.locator('#proactiveContactInterval').selectOption('48');
    assert.equal(await read('chat_proactive_interval_fixture-a'),'48');
    await page.locator('#bubbleModeOptions [data-mode="multi"]').click();
    assert.equal(await page.locator('#bubbleModeOptions [data-mode="multi"]').getAttribute('aria-checked'),'true');
    const roles = JSON.parse(await read('ai_custom_characters'));
    assert.equal(roles.find(r=>r.id==='fixture-a').replyBubbleMode,'multi');
    assert.equal(roles.find(r=>r.id==='fixture-b').replyBubbleMode,'single');
    await page.locator('#actionMemoryLimit').click();
    await page.locator('#memOptList [data-limit="30"]').click();
    assert.equal(await read('chat_memory_limit_fixture-a'),'30');
    await page.reload();
    for (const [,control] of controls) assert.equal(await page.locator('#'+control).isChecked(),true,control+' restored');
    assert.equal(await page.locator('#proactiveContactInterval').inputValue(),'48');
    assert.equal(await page.locator('#bubbleModeOptions [data-mode="multi"]').getAttribute('aria-checked'),'true');
    assert.equal(await page.locator('#memLimitSub').textContent(),'30条');
    await page.evaluate(() => {
      localStorage.setItem('chat_followup_state_private_fixture-a','fixture');
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='chat_followup_enabled_fixture-a')throw new DOMException('synthetic','QuotaExceededError');
        return original.call(this,k,v);
      };
    });
    await page.locator('#actionFollowUp').click();
    assert.equal(await page.locator('#followUpToggle').isChecked(),true,'failed save does not flip the control');
    assert.equal(await read('chat_followup_enabled_fixture-a'),'true');
    assert.equal(await read('chat_followup_state_private_fixture-a'),'fixture');
    await page.goto(origin + '/chat/chat/chat-settings.html?roleId=fixture-b');
    for (const [,control] of controls) assert.equal(await page.locator('#'+control).isChecked(),false,control+' isolated');
    assert.equal(await page.locator('#bubbleModeOptions [data-mode="single"]').getAttribute('aria-checked'),'true');
    // The settings route links its stylesheet directly; Vite may bundle
    // or strip the original link attribute. Verify actual rendered tokens.
    await page.waitForFunction(() => !!getComputedStyle(document.body).getPropertyValue('--r91-surface').trim());
    assert.equal(await page.locator('.cs-title').evaluate(el=>getComputedStyle(el).fontSize),'16px');
    // Chat home is the route that actually uses the R91 runtime loader.
    await page.goto(origin + '/chat/chat/chat.html');
    await page.waitForFunction(()=>window.__MAOMAO_R91_CHAT_UI__ === true &&
      !!document.querySelector('link[data-r91-chat-ui-css]')?.sheet);
    const script = await page.locator('script[src*="r91-chat-ui.js"]').first().getAttribute('src');
    const rows = await page.locator('.r91-chat-row').count();
    await page.addScriptTag({url:new URL(script,page.url()).href});
    assert.equal(await page.locator('link[data-r91-chat-ui-css]').count(),1,'old/new loader must not initialize twice');
    assert.equal(await page.locator('.r91-chat-row').count(),rows,'repeat loader does not create extra rows');
    await ctx.close();
  } finally { await browser.close(); }
});

test('V11 real unread semantics: missing and legacy pointers, seen messages, one badge', {timeout:60000}, async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const {ctx,page} = await isolatedV11Page(browser);
    await page.goto(origin + '/chat/chat/chat.html');
    await page.locator('.r91-chat-row:has([data-gid="g-missing"])').waitFor();
    const badges = id => page.locator('[data-gid="'+id+'"] :is(.group-unread-dot,.r91-unread-badge)').count();
    assert.equal(await badges('g-missing'),1,'new incoming group message without read pointer must be unread');
    assert.equal(await badges('g-seen'),0,'canonical seen pointer must override older group compatibility pointer');
    assert.equal(await badges('g-legacy'),0,'legacy read pointer is preserved');
    assert.equal(await badges('g-manual'),1,'manual and automatic unread must share one indicator');
    assert.equal(await badges('g-muted'),0,'muted group retains existing suppression behavior');
    assert.equal(await page.locator('[data-id="fixture-a"] :is(.group-unread-dot,.r91-unread-badge)').count(),1,'single-chat manual and real unread must not duplicate');
    await ctx.close();
  } finally { await browser.close(); }
});
