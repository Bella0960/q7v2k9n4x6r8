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
        const row = page.locator('.archive-swipe[data-conversation="v11-role"] button.conversation');
        await row.waitFor();
        assert.match(await row.getAttribute('aria-label'), /未读消息/);
        assert.equal(await row.locator('.portrait img,.portrait svg').count(),0,'default portrait is plain gray');
        await page.locator('header.rootnav').waitFor();
        assert.equal(await page.locator('.chat-theme-header:visible,.floating-nav').count(),0);
        assert.equal(await page.locator('button.homebanner').isVisible(), true);
        assert.equal(await page.locator('.r21-desktop-return').isVisible(), true);
        if(colorScheme==='dark') {
          await assertReadable(row.locator('.name'), 'night conversation title');
          await assertReadable(row.locator('.preview'), 'night conversation preview');
          await assertReadable(page.locator('header.rootnav .tabs button.active'), 'night active tab');
        }
        if (shots) await page.screenshot({ path: shots + '/home-' + width + '-' + colorScheme + '.png' });
        await row.click();
        await page.waitForURL(/r21\.html\?chat=v11-role/);
        const text = page.locator('#chatStream .msg-body', { hasText: '今天过得怎么样？' });
        const voice = page.locator('#chatStream .voice-note').first();
        await voice.waitFor();
        if(colorScheme==='dark') {
          await assertReadable(page.locator('#chatName'), 'night detail header');
          await assertReadable(page.locator('#messageInput'), 'night composer');
        }
        for(const message of [text,voice]){
          await message.waitFor({state:'visible'});
          const style=await message.evaluate(el=>{const s=getComputedStyle(el);const tail=getComputedStyle(el,'::after');return {classes:el.className,bg:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow,tail:tail.content,tailDisplay:tail.display,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height};});
          assert.equal(style.bg,'rgba(0, 0, 0, 0)','V19 message has no old fill: '+JSON.stringify(style));
          assert.ok(style.tail==='none','legacy bubble tail must not render: '+JSON.stringify(style));
          assert.equal(style.radius,'0px');
          assert.equal(style.shadow,'none');
          assert.ok(style.width>0&&style.height>0,'actual message content stays visible');
        }
        await page.locator('#plusBtn').click();
        const matrix = page.locator('#matrix.active');
        await matrix.waitFor({ state: 'visible' });
        assert.equal(await matrix.locator('button').filter({ hasText: 'GROUP TOOLS' }).count(),0,'private chat has no group capabilities');
        const more=matrix.locator('button').filter({ hasText: 'MORE' });
        await more.click();
        await matrix.locator('button').filter({ hasText: 'MUSIC' }).waitFor({ state: 'visible' });
        await matrix.locator('button').filter({ hasText: 'CALL' }).first().waitFor({ state: 'visible' });
        if (shots) await page.screenshot({ path: shots + '/plus-' + width + '-' + colorScheme + '.png' });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('#matrix.active'));
        await page.locator('#plusBtn').click();
        await matrix.waitFor({ state: 'visible' });
        assert.equal(await matrix.locator('button').filter({ hasText: 'MUSIC' }).isVisible(), false,
          'reopening the matrix resets the extended actions');
        const file = page.waitForEvent('filechooser');
        await matrix.locator('button').filter({ hasText: 'PHOTO' }).first().click();
        assert.equal((await file).isMultiple(), false);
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
        await page.waitForURL(/r21[.]html[?]id=v11-role&hl=0$/);
        await page.goto(origin + '/chat/v21/r21.html?id=g-v11&type=group');
        await page.locator('#plusBtn').click();
        const groupMatrix=page.locator('#matrix.active');
        await groupMatrix.waitFor({ state: 'visible' });
        await groupMatrix.locator('button').filter({ hasText: 'GROUP TOOLS' }).click();
        for (const feature of ['POLL', 'CHAIN', 'GROUP CALL']) {
          const action=groupMatrix.locator('button').filter({ hasText: feature }).first();
          await action.waitFor({ state: 'visible' });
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
    viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block',
    // Match test 1: folder/switch animations must not gate click actionability
    // on fast CI runners without CJK fonts (layout metrics differ there).
    reducedMotion:'reduce'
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
      await page.waitForFunction(()=>document.querySelector('#archiveSettingsIndex')?.open);
      // Wait for the adapter-built folders before snapshotting them with all().
      await page.waitForFunction(()=>
        document.querySelectorAll('#archiveSettingsIndex > .archive-settings-folder-body > details.archive-settings-folder').length>0);
      for(const folder of await index.locator(':scope > .archive-settings-folder-body > details.archive-settings-folder').all()){
        if(!await folder.evaluate(el=>el.open)) await folder.locator(':scope > summary').click();
      }
      await page.waitForFunction(()=>
        [...document.querySelectorAll('#archiveSettingsIndex details')].every(el=>el.open));
    }
    await openSettingsFolders();
    // Settings init signal: bubble mode aria state is only set once the
    // settings script has bound its handlers and restored saved values.
    await page.waitForFunction(()=>
      document.querySelector('#bubbleModeOptions [aria-checked="true"]'));
    for (const [action,control,key] of controls) {
      assert.equal(await page.locator('#'+control).isChecked(),false,control+' default');
      await page.locator('#'+action).click();
      // Click handlers persist asynchronously on some paths; wait for the
      // observable end state instead of reading localStorage immediately.
      await page.waitForFunction(([controlId,storageKey])=>
        document.getElementById(controlId)?.checked &&
        localStorage.getItem(storageKey)==='true',[control,key+'fixture-a']);
      assert.equal(await page.locator('#'+control).isChecked(),true,control+' toggles');
      assert.equal(await read(key+'fixture-a'),'true',key+' persisted');
      assert.equal(await read(key+'fixture-b'),null,key+' other role untouched');
    }
    await page.locator('#proactiveContactInterval').selectOption('48');
    await page.waitForFunction(()=>
      localStorage.getItem('chat_proactive_interval_fixture-a')==='48');
    assert.equal(await read('chat_proactive_interval_fixture-a'),'48');
    await page.locator('#bubbleModeOptions [data-mode="multi"]').click();
    await page.waitForFunction(()=>{
      if(document.querySelector('#bubbleModeOptions [data-mode="multi"]')
        ?.getAttribute('aria-checked')!=='true')return false;
      const roles=JSON.parse(localStorage.getItem('ai_custom_characters')||'[]');
      return roles.find(r=>r.id==='fixture-a')?.replyBubbleMode==='multi' &&
        roles.find(r=>r.id==='fixture-b')?.replyBubbleMode==='single';
    });
    assert.equal(await page.locator('#bubbleModeOptions [data-mode="multi"]').getAttribute('aria-checked'),'true');
    const roles = JSON.parse(await read('ai_custom_characters'));
    assert.equal(roles.find(r=>r.id==='fixture-a').replyBubbleMode,'multi');
    assert.equal(roles.find(r=>r.id==='fixture-b').replyBubbleMode,'single');
    await page.locator('#actionMemoryLimit').click();
    await page.locator('#memOptList [data-limit="30"]').click();
    await page.waitForFunction(()=>
      localStorage.getItem('chat_memory_limit_fixture-a')==='30');
    assert.equal(await read('chat_memory_limit_fixture-a'),'30');
    await page.reload();
    await openSettingsFolders();
    await page.waitForFunction(controlIds=>
      controlIds.every(id=>document.getElementById(id)?.checked) &&
      document.getElementById('proactiveContactInterval')?.value==='48' &&
      document.querySelector('#bubbleModeOptions [data-mode="multi"]')
        ?.getAttribute('aria-checked')==='true' &&
      document.getElementById('memLimitSub')?.textContent==='30条',
      controls.map(([,control])=>control));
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
    // Negative assertion needs a settle signal: the failure toast proves the
    // click handler ran and rejected the write before we check nothing flipped.
    await page.waitForFunction(()=>
      document.getElementById('csToast')?.classList.contains('show') &&
      document.getElementById('csToast')?.textContent==='保存失败，请重试');
    assert.equal(await page.locator('#followUpToggle').isChecked(),true,'failed save does not flip the control');
    assert.equal(await read('chat_followup_enabled_fixture-a'),'true');
    assert.equal(await read('chat_followup_state_private_fixture-a'),'fixture');
    await page.goto(origin + '/chat/chat/chat-settings.html?roleId=fixture-b');
    // Wait for fixture-b settings init (its own bubble mode restored) so the
    // unchecked assertions cannot pass on pre-init defaults.
    await page.waitForFunction(()=>
      document.querySelector('#bubbleModeOptions [data-mode="single"]')
        ?.getAttribute('aria-checked')==='true');
    for (const [,control] of controls) assert.equal(await page.locator('#'+control).isChecked(),false,control+' isolated');
    assert.equal(await page.locator('#bubbleModeOptions [data-mode="single"]').getAttribute('aria-checked'),'true');
    // The settings route links its stylesheet directly; Vite may bundle
    // or strip the original link attribute. Verify actual rendered tokens.
    await page.waitForFunction(() => !!getComputedStyle(document.body).getPropertyValue('--r91-surface').trim());
    assert.equal(await page.locator('.cs-title').evaluate(el=>getComputedStyle(el).fontSize),'9px');
    assert.equal(await page.locator('#archiveSettingsIndex').count(),1);
    // Chat home is the V21 route; reloading must not duplicate nav or rows.
    await page.goto(origin + '/chat/chat/chat.html');
    await page.locator('header.rootnav').waitFor();
    // Rows render after the nav; wait for every seeded conversation row so
    // the captured count is the settled list, not a mid-render snapshot.
    const seededRows=['fixture-a','g-missing','g-seen','g-legacy','g-manual','g-muted'];
    await page.waitForFunction(ids=>ids.every(id=>
      document.querySelector('.archive-swipe[data-conversation="'+id+'"] button.conversation')),seededRows);
    const rows = await page.locator('button.conversation').count();
    assert.ok(rows > 0, 'conversation rows render on V21 home');
    await page.reload();
    await page.locator('header.rootnav').waitFor();
    await page.waitForFunction(expected=>
      document.querySelectorAll('header.rootnav').length===1 &&
      document.querySelectorAll('button.conversation').length===expected,rows);
    assert.equal(await page.locator('header.rootnav').count(),1,'home nav must not duplicate');
    assert.equal(await page.locator('button.conversation').count(),rows,'reload does not create extra rows');
    await ctx.close();
  } finally { await browser.close(); }
});

test('V11 real unread semantics: missing and legacy pointers, seen messages, one badge', {timeout:60000}, async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const {ctx,page} = await isolatedV11Page(browser);
    await page.goto(origin + '/chat/chat/chat.html');
    await page.locator('.archive-swipe[data-conversation="g-missing"] button.conversation').waitFor();
    // Unread classes are applied as rows settle; wait for the full expected
    // map (all seeded rows present with their final unread state) before
    // asserting row by row, instead of reading classes mid-render.
    await page.waitForFunction(expected=>Object.entries(expected).every(([id,unread])=>{
      const row=document.querySelector(
        '.archive-swipe[data-conversation="'+id+'"] button.conversation');
      return row && row.classList.contains('unread')===unread;
    }),{'g-missing':true,'g-seen':false,'g-legacy':false,
        'g-manual':true,'g-muted':false,'fixture-a':true});
    const badges = async id => {
      const row = page.locator('.archive-swipe[data-conversation="'+id+'"] button.conversation');
      return (await row.evaluate(el => el.classList.contains('unread'))) ? 1 : 0;
    };
    assert.equal(await badges('g-missing'),1,'new incoming group message without read pointer must be unread');
    assert.equal(await badges('g-seen'),0,'canonical seen pointer must override older group compatibility pointer');
    assert.equal(await badges('g-legacy'),0,'legacy read pointer is preserved');
    assert.equal(await badges('g-manual'),1,'manual and automatic unread must share one indicator');
    assert.equal(await badges('g-muted'),0,'muted group retains existing suppression behavior');
    assert.equal(await badges('fixture-a'),1,'single-chat manual and real unread must not duplicate');
    await ctx.close();
  } finally { await browser.close(); }
});

test('archive search follows role history changes and cancels stale result batches', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, reducedMotion: 'reduce'
    });
    const writer = await context.newPage();
    const page = await context.newPage();
    const url = origin + '/chat/chat/chat-search.html?roleId=archive';
    await writer.goto(url + '-other');
    await page.goto(url);
    const input = page.locator('#searchInput');
    const cards = page.locator('#searchResults .sr-card');
    // Empty-history disabled state is applied by page init after goto
    // resolves; wait for it instead of reading the attribute immediately.
    await page.waitForFunction(()=>
      document.getElementById('searchInput')?.disabled===true);
    assert.equal(await input.isDisabled(), true);
    await writer.evaluate(() => {
      localStorage.setItem('chat_history_archive-other', JSON.stringify([{ text: '别的角色' }]));
      const rows = Array.from({ length: 500 }, (_, i) => ({ role: 'user', text: '记录 ' + i }));
      rows.unshift({ type: 'recalled', text: '记录 旧' }, { mode: 'date', text: '记录 线下' });
      localStorage.setItem('chat_history_archive', JSON.stringify(rows));
    });
    await input.fill('记录');
    await page.locator('.sr-card[data-idx="1"]').waitFor();
    // Result batches render incrementally; wait for the settled batch.
    await page.waitForFunction(()=>{
      const rendered=document.querySelectorAll('#searchResults .sr-card');
      return rendered.length===500 && rendered[0]?.dataset.idx==='500';
    });
    assert.equal(await cards.count(), 500);
    assert.equal(await cards.first().getAttribute('data-idx'), '500');
    await input.evaluate(el => {
      for (const query of ['记录 2', '记录 241']) {
        el.value = query;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    // Stale-batch cancellation settles asynchronously; a fixed double-rAF
    // is not a completion signal on a fast runner.
    await page.waitForFunction(()=>{
      const rendered=document.querySelectorAll('#searchResults .sr-card');
      return rendered.length===1 && rendered[0]?.dataset.idx==='242';
    });
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.first().getAttribute('data-idx'), '242');
    await writer.evaluate(() => localStorage.setItem('chat_history_archive', JSON.stringify([
      { type: 'recalled', text: '记录 241' }, { role: 'system_error', text: '错误' }
    ])));
    await page.locator('#searchInput:disabled').waitFor();
    await page.waitForFunction(()=>
      document.querySelectorAll('#searchResults .sr-card').length===0 &&
      document.querySelector('.sr-empty')?.textContent.trim()==='暂无聊天记录');
    assert.equal(await cards.count(), 0);
    assert.equal(await page.locator('.sr-empty').innerText(), '暂无聊天记录');
    await writer.evaluate(() => localStorage.setItem('chat_history_archive', JSON.stringify([
      { role: 'user', text: '记录 241' }
    ])));
    await cards.first().waitFor();
    await page.waitForFunction(()=>
      document.getElementById('searchInput')?.disabled===false &&
      document.querySelector('#searchResults .sr-card')?.dataset.idx==='0');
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
        colorScheme: mode === 'light' ? 'dark' : 'light',
        reducedMotion: 'reduce'
      });
      await page.addInitScript(value => localStorage.setItem('maomao_color_mode', value), mode);
      await page.goto(origin + '/chat/chat/chat.html');
      const active = page.locator('header.rootnav .tabs button.active');
      await active.waitFor();
      // Explicit mode is applied by page init; wait for the attribute to
      // settle to the stored mode before asserting and reading contrast.
      await page.waitForFunction(expected=>
        document.documentElement.getAttribute('data-mao-color-mode')===expected,mode);
      assert.equal(await page.locator('html').getAttribute('data-mao-color-mode'), mode);
      await assertReadable(active, mode + ' active tab');
      await assertReadable(page.locator('header.rootnav .rootactions button').first(), mode + ' action');
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
