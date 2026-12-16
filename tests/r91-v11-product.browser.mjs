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
        await row.locator('.chat-avatar.archive-gray-avatar').waitFor();
        assert.equal(await row.locator('.chat-avatar img,.chat-avatar svg').count(),0,'default portrait is plain gray');
        await page.locator('.archive-v19-rootnav').waitFor();
        assert.equal(await page.locator('.chat-theme-header:visible,.floating-nav').count(),0);
        assert.equal(await page.getByRole('button', { name: '更换封面' }).isVisible(), true);
        if(colorScheme==='dark') {
          await assertReadable(row.locator('.chat-name'), 'night conversation title');
          await assertReadable(row.locator('.chat-last-msg'), 'night conversation preview');
          await assertReadable(page.locator('.archive-v19-rootnav [aria-current="page"]'), 'night active tab');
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
        for(const message of [text,voice]){
          await message.waitFor({state:'visible'});
          const style=await message.evaluate(el=>{const s=getComputedStyle(el);const tail=getComputedStyle(el,'::after');return {classes:el.className,bg:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow,tail:tail.content,tailDisplay:tail.display,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height};});
          assert.equal(style.bg,'rgba(0, 0, 0, 0)','V19 message has no old fill: '+JSON.stringify(style));
          assert.ok(style.tail==='none'&&style.tailDisplay==='none','legacy bubble tail must not render: '+JSON.stringify(style));
          assert.equal(style.radius,'0px');
          assert.equal(style.shadow,'none');
          assert.ok(style.width>0&&style.height>0,'actual message content stays visible');
        }
        await page.locator('#plus-action-btn').click();
        const menu = page.locator('#plusPanelOverlay.active #plusPanelSheet');
        await menu.waitFor();
        assert.equal(await menu.locator('[data-plus-section="group"]').isDisabled(), true);
        const matrix=menu.locator('#archiveV19Matrix');
        await matrix.waitFor();
        assert.equal(await matrix.locator('[data-archive-action^="group-"]').count(),0,'private chat has no group capabilities');
        const more=matrix.locator('details > summary');
        await more.click();
        await matrix.locator('[data-archive-action="sticker"]').waitFor();
        await matrix.locator('[data-archive-action="video"]').waitFor();
        if (shots) await page.screenshot({ path: shots + '/plus-' + width + '-' + colorScheme + '.png' });
        await more.click();
        await matrix.locator('[data-archive-action="sticker"]').waitFor({ state: 'hidden' });
        await matrix.locator('[data-archive-action="img"]').click();
        const consent = page.locator('#chatImagePrivacyContinue');
        await consent.waitFor();
        const file = page.waitForEvent('filechooser');
        await consent.click();
        assert.equal((await file).isMultiple(), true);
        await page.goto(origin + '/chat/chat/chat-settings.html?roleId=v11-role');
        for (const id of ['proactiveContactToggle', 'followUpToggle', 'autoCallToggle', 'autoInteractToggle', 'autoMomentToggle', 'autoCommentToggle', 'bubbleModeOptions', 'memOptList']) {
          assert.equal(await page.locator('#' + id).count(), 1, id);
        }
        // The dedicated search archive must preserve real role-specific search and message navigation.
        await page.goto(origin + '/chat/chat/chat-search.html?roleId=v11-role');
        await page.locator('body.archive-v19-search').waitFor();
        assert.equal(await page.locator('.status-bar,.floating-nav,.sr-avatar').count(),0);
        assert.equal(await page.locator('.cs-title').innerText(),'SEARCH');
        await page.locator('#searchInput').fill('今天过得怎么样');
        const hit=page.locator('#searchResults button.sr-card').filter({hasText:'今天过得怎么样？'});
        await hit.waitFor();
        assert.equal(await hit.count(),1);
        assert.equal(await hit.locator('mark').innerText(),'今天过得怎么样');
        assert.equal(await hit.evaluate(el=>getComputedStyle(el).borderRadius),'0px');
        assert.equal(await hit.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
        if(colorScheme==='dark') await assertReadable(hit.locator('.sr-text'),'night search result');
        if(shots) await page.screenshot({path:shots+'/search-'+width+'-'+colorScheme+'.png'});
        await hit.click();
        await page.waitForURL(/chat-detail[.]html[?]id=v11-role&hl=0$/);
        await page.goto(origin + '/chat/chat/chat-detail.html?id=g-v11');
        await page.locator('#plus-action-btn').click();
        const groupMatrix=page.locator('#plusPanelSheet #archiveV19Matrix');
        await groupMatrix.waitFor();
        await groupMatrix.locator('details > summary').click();
        for (const feature of ['group-poll', 'group-chain', 'group-call']) {
          const action=groupMatrix.locator('[data-archive-action="' + feature + '"]');
          await action.waitFor();
          assert.equal(await action.isEnabled(),true);
        }
        await page.goto(origin + '/chat/chat/chat-settings.html?roleId=g-v11');
        await page.waitForURL(/group-play[.]html[?]id=g-v11/);
        const expand = page.locator('[data-group-action="expand"]');
        await expand.click();
        assert.equal(await page.getByRole('button', { name: '邀请成员' }).isEnabled(), true);
        assert.equal(await page.getByRole('button', { name: '移除成员' }).isEnabled(), true);
        await page.locator('.archive-group-folder[data-archive-folder="03"] > summary').click();
        for(const feature of ['notice','search','background']){
          const tool=page.locator('.group-home-row[data-group-action="'+feature+'"]');
          await tool.waitFor();
          assert.equal(await tool.isEnabled(),true);
          if(colorScheme==='dark') await assertReadable(tool,'night group tool '+feature);
        }
        await page.locator('.archive-group-folder[data-archive-folder="02"] > summary').click();
        if(colorScheme==='dark') {
          for(const button of await page.locator('.archive-group-folder[data-archive-folder="02"] .group-home-toggle').all()) await assertReadable(button,'night group quick setting');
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
    async function openSettingsFolders(){
      const index=page.locator('#archiveSettingsIndex');
      await index.waitFor();
      if(!await index.evaluate(el=>el.open)) await index.locator(':scope > summary').click();
      for(const folder of await index.locator(':scope > .archive-settings-folder-body > details.archive-settings-folder').all()){
        if(!await folder.evaluate(el=>el.open)) await folder.locator(':scope > summary').click();
      }
    }
    await openSettingsFolders();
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
    await openSettingsFolders();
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
    assert.equal(await page.locator('.cs-title').evaluate(el=>getComputedStyle(el).fontSize),'9px');
    assert.equal(await page.locator('#archiveSettingsIndex').count(),1);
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

test('archive search follows role history changes and cancels stale result batches', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const writer = await context.newPage();
    const page = await context.newPage();
    const url = origin + '/chat/chat/chat-search.html?roleId=archive';
    await writer.goto(url + '-other');
    await page.goto(url);
    const input = page.locator('#searchInput');
    const cards = page.locator('#searchResults .sr-card');
    assert.equal(await input.isDisabled(), true);
    await writer.evaluate(() => {
      localStorage.setItem('chat_history_archive-other', JSON.stringify([{ text: '别的角色' }]));
      const rows = Array.from({ length: 500 }, (_, i) => ({ role: 'user', text: '记录 ' + i }));
      rows.unshift({ type: 'recalled', text: '记录 旧' }, { mode: 'date', text: '记录 线下' });
      localStorage.setItem('chat_history_archive', JSON.stringify(rows));
    });
    await input.fill('记录');
    await page.locator('.sr-card[data-idx="1"]').waitFor();
    assert.equal(await cards.count(), 500);
    assert.equal(await cards.first().getAttribute('data-idx'), '500');
    await input.evaluate(el => {
      for (const query of ['记录 2', '记录 241']) {
        el.value = query;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.first().getAttribute('data-idx'), '242');
    await writer.evaluate(() => localStorage.setItem('chat_history_archive', JSON.stringify([
      { type: 'recalled', text: '记录 241' }, { role: 'system_error', text: '错误' }
    ])));
    await page.locator('#searchInput:disabled').waitFor();
    assert.equal(await cards.count(), 0);
    assert.equal(await page.locator('.sr-empty').innerText(), '暂无聊天记录');
    await writer.evaluate(() => localStorage.setItem('chat_history_archive', JSON.stringify([
      { role: 'user', text: '记录 241' }
    ])));
    await cards.first().waitFor();
    assert.equal(await input.isEnabled(), true);
    assert.equal(await cards.first().getAttribute('data-idx'), '0');
  } finally {
    await browser.close();
  }
});

test('Archive home navigation respects explicit mode over the device scheme', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const mode of ['light', 'dark']) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        colorScheme: mode === 'light' ? 'dark' : 'light'
      });
      await page.addInitScript(value => localStorage.setItem('maomao_color_mode', value), mode);
      await page.goto(origin + '/chat/chat/chat.html');
      const active = page.locator('.archive-v19-rootnav [aria-current="page"]');
      await active.waitFor();
      assert.equal(await page.locator('html').getAttribute('data-mao-color-mode'), mode);
      await assertReadable(active, mode + ' active tab');
      await assertReadable(page.locator('.archive-v19-rootnav .archive-action').first(), mode + ' action');
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
