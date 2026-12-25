import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const fixture={id:'advanced-test-role',name:'用于真实预览的长角色名称'};
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:411,height:818},reducedMotion:'reduce',serviceWorkers:'block'});
 const p=await ctx.newPage();p.setDefaultTimeout(20000);let errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const resp=await r.fetch({maxRetries:2}),tags='<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';
   return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});
 });
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=visual');
 await p.waitForFunction(()=>window.MaoBubbleStyle&&window.__MAO_ACCOUNT_SCOPE__?.ready&&document.body.dataset.beautyPanel==='visual');
 // Compare complete original control inventory, including compatibility forms.
 const controls=()=>p.evaluate(()=>[...document.querySelectorAll('#tabVisual input[id],#tabVisual select[id],#tabVisual button[id]')].map(e=>e.id).sort());
 const modernIds=await controls();
 await p.evaluate(f=>{localStorage.setItem('ai_custom_characters',JSON.stringify([f]));localStorage.setItem('chat_history_'+f.id,JSON.stringify([{mid:'a',role:'assistant',type:'text',text:'用真实消息检查美化。这里是一段需要自然换行的长句，左右气泡的位置不能因为文字对齐而变化。',meta:'09:34:00',time:1700000000000},{mid:'b',role:'user',type:'text',text:'测试回复。这是一段足够长的文字，需要从同一个左侧起点自然换行，而不是每行右端对齐。',meta:'09:34:05',time:1700000005000}]));localStorage.setItem('v21_chat_settings_'+f.id,JSON.stringify({chatAvatar:true,chatPortraits:{role:true,self:true}}))},fixture);
 await p.goto(server.origin+'/beauty/beauty.html');
 await p.waitForFunction(()=>document.body.dataset.beautyPanel==='visual');
 assert.deepEqual(await controls(),modernIds,'all actual original form IDs remain intact, including archived transaction styles');
 assert.ok(modernIds.length>=70);
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=visual&roleId='+fixture.id);
 await p.waitForFunction(id=>document.getElementById('vbScope').value===id,fixture.id);
 const groups=['layout','colors','shape','text','tail','shadow','avatar','time','image','decor'];
 assert.deepEqual(await p.locator('[data-advanced-group]').evaluateAll(ds=>ds.map(d=>d.dataset.advancedGroup)),groups);
 assert.equal(await p.locator('#tabVisual details[open]').count(),0);
 assert.equal(await p.locator('#vbPreview').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(251, 251, 251)');
 assert.equal(await p.locator('#btnRight').evaluate(el=>el.parentElement.classList.contains('vb-workbench-dock')),true);
 assert.equal(await p.locator('#btnLeft').isVisible(),true);
 // Every active original control belongs to one visible fold or application scope.
 const outside=await p.evaluate(()=>[...document.querySelectorAll('#tabVisual input[id],#tabVisual select[id],#tabVisual button[id]')].filter(e=>!e.closest('[data-mode="redpacket"],[data-mode="transfer"],[data-advanced-group],.vb-workbench-scope,.vb-workbench-side')).map(e=>e.id));
 assert.deepEqual(outside,[]);
 const folder=g=>p.locator('[data-advanced-group="'+g+'"]');
 const open=async g=>{if(!await folder(g).evaluate(e=>e.open))await folder(g).locator('summary').tap()};
 const close=async g=>{if(await folder(g).evaluate(e=>e.open))await folder(g).locator('summary').tap()};
 // Real viewport checks: all controls remain reachable without horizontal scroll.
 for(const w of [360,375,390,393,412,430,600,768]){
   await p.setViewportSize({width:w,height:w>=600?960:818});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'root overflow '+w);
   const overflows=await p.locator('[data-advanced-group]').evaluateAll(folders=>folders.flatMap(e=>{e.open=true;const overflow=e.scrollWidth>e.clientWidth+1;e.open=false;return overflow?[e.dataset.advancedGroup]:[]}));
   assert.deepEqual(overflows,[],'fold overflow '+w);
   assert.ok(await p.evaluate(()=>{const bar=document.querySelector('.maomao-global-home-indicator-hit-target');return !bar||getComputedStyle(bar).display==='none'||document.getElementById('btnRight').getBoundingClientRect().bottom<=bar.getBoundingClientRect().top+1}),'home indicator overlap '+w);
 }
 await p.setViewportSize({width:411,height:818});
 await p.evaluate(()=>document.querySelector('.content').scrollTop=0);
 if(process.env.WB_ADV_SCREENSHOT)await p.screenshot({path:process.env.WB_ADV_SCREENSHOT});
 await open('shape');
 assert.equal(await folder('shape').locator('#vbSideRadiusTL').count(),1);
 if(process.env.WB_ADV_OPEN_SCREENSHOT){await folder('shape').evaluate(e=>e.scrollIntoView({block:'start'}));await p.screenshot({path:process.env.WB_ADV_OPEN_SCREENSHOT});}
 await close('shape');
 await p.locator('#vbEditSide').selectOption('my');
 await open('colors');
 const opacity=p.locator('#vbSideOpacity').locator('..').locator('..').locator('.wb-safe-value');
 await opacity.fill('67');await opacity.press('Tab');
 assert.equal(await p.locator('#vbSideOpacity').inputValue(),'67');
 assert.equal(await p.locator('#vbSideOpacityVal').textContent(),'67%');
 assert.ok(await p.locator('#vbSideOpacityVal').evaluate(e=>e.classList.contains('vb-range-mirror')&&e.getBoundingClientRect().width<=1));
 assert.equal(await p.locator('label[for="vbSideOpacity"] .vb-range-unit').textContent(),' %');
 // Browser CSS color serialization differs between modern color-mix and rgba.
 // Compare their rendered pixel (not the literal CSS string).
 const readPixel=el=>{const can=document.createElement('canvas');can.width=can.height=1;const c=can.getContext('2d');c.fillStyle=getComputedStyle(el).backgroundColor;c.fillRect(0,0,1,1);return Array.from(c.getImageData(0,0,1,1).data)};
 const color=await p.locator('#vbPreview .vbp-row.me .vbp-bubble').evaluate(readPixel);
 assert.ok(color[3]>165&&color[3]<180);
 await close('colors');await open('text');await p.locator('#vbSideTextAlign').selectOption('right');
 await p.locator('#vbBothAlignLeft').tap();
 await p.evaluate(()=>document.querySelector('.content').scrollTop=0);
 await p.waitForFunction(()=>[...document.querySelectorAll('#vbPreview .vbp-bubble')].every(e=>getComputedStyle(e).textAlign==='left'));
 await close('text');await open('tail');await p.locator('#vbSideTailShape').selectOption('curve');
 const tail=p.locator('#vbSideTailSize');await tail.fill('12');await tail.dispatchEvent('input');
 await p.locator('#vbSideTailX').fill('-7');await p.locator('#vbSideTailX').dispatchEvent('input');
 await p.locator('#vbEditSide').selectOption('partner');await p.locator('#vbSideTailShape').selectOption('curve');
 await p.locator('#vbSideTailSize').fill('12');await p.locator('#vbSideTailSize').dispatchEvent('input');
 await p.locator('#vbSideTailX').fill('-7');await p.locator('#vbSideTailX').dispatchEvent('input');
 await p.locator('#vbEditSide').selectOption('my');
 await close('tail');await open('avatar');await p.locator('#vbMyAvatarPos').selectOption('top');await p.locator('#vbPartnerAvatarPos').selectOption('top');
 await close('avatar');await open('time');await p.locator('#vbTimeVisible').check();await p.locator('#vbTimePosition').selectOption('above');
 await p.locator('#btnRight').tap();
 await p.waitForFunction(id=>window.MaoBubbleStyle.resolve('role',id)?.myBubbleOpacity===67,fixture.id);
 assert.equal(await p.evaluate(()=>MaoBubbleStyle.resolve('global','')),null,'role-only saved');
 const extras=await p.evaluate(id=>MaoBubbleStyle.entry('role',id).extras,fixture.id);
 assert.equal(extras.myBubbleTextAlign,'left');assert.equal(extras.partnerBubbleTextAlign,'left');
 assert.equal(extras.myBubbleTailSize,12);assert.equal(extras.myBubbleTailShape,'curve');assert.equal(extras.myBubbleTailX,-7);
 assert.equal(extras.myBubbleAvatarPosition,'top');assert.equal(extras.partnerBubbleAvatarPosition,'top');assert.equal(extras.messageTimePosition,'above');
 await p.reload();await p.waitForFunction(()=>document.getElementById('vbSideOpacity').value==='67');
 assert.equal(await p.locator('#tabVisual details[open]').count(),0);
 // Route to actual R21, not only the specimen.
 await p.goto(server.origin+'/chat/v21/r21.html?chat='+fixture.id);
 await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#chatStream .msg.me > [data-mao-text-bubble]'),fixture.id);
 assert.deepEqual(await p.locator('#chatStream .msg.me > [data-mao-text-bubble]').evaluate(readPixel),color);
 const layout=await p.evaluate(()=>[...document.querySelectorAll('#chatStream .msg > [data-mao-text-bubble]')].map(b=>{const row=b.parentElement,rect=b.getBoundingClientRect(),av=row.querySelector('.chat-avatar-mini'),meta=row.querySelector('.msg-meta:last-child'),tail=getComputedStyle(b,'::before');return {mine:row.classList.contains('me'),align:getComputedStyle(b).textAlign,left:rect.left,right:rect.right,top:rect.top,height:rect.height,line:parseFloat(getComputedStyle(b).lineHeight),avatarBottom:av?.getBoundingClientRect().bottom,metaBottom:meta?.getBoundingClientRect().bottom,metaHeight:meta?.getBoundingClientRect().height,metaLeft:meta?.getBoundingClientRect().left,metaRight:meta?.getBoundingClientRect().right,avatarLeft:av?.getBoundingClientRect().left,avatarRight:av?.getBoundingClientRect().right,tail:tail.width,clip:tail.clipPath,edge:tail.right,pe:tail.pointerEvents};}));
 console.log('actual long-message alignment, portrait headers, tail',JSON.stringify(layout));
 assert.equal(layout.length,2);assert.ok(layout.every(x=>x.align==='left'&&x.height>x.line*1.5));
 const m=layout.find(x=>x.mine),o=layout.find(x=>!x.mine);assert.ok(m.left>o.left&&m.right>o.right);
 assert.ok(layout.every(x=>x.avatarBottom<=x.top+1));assert.ok(layout.every(x=>x.metaHeight>0&&x.metaBottom<=x.top+1&&Math.abs(x.metaBottom-x.avatarBottom)<30&&(x.mine?x.avatarLeft-x.metaRight>=0&&x.avatarLeft-x.metaRight<=12:x.metaLeft-x.avatarRight>=0&&x.metaLeft-x.avatarRight<=12)));
 assert.deepEqual(await p.locator('#chatStream time.mao-opt-in-time').evaluateAll(es=>es.map(e=>e.getAttribute('datetime'))),['2023-11-14T22:13:20.000Z','2023-11-14T22:13:25.000Z']);
 assert.equal(m.tail,'12px');assert.equal(m.edge,'-7px');assert.equal(m.pe,'none');assert.match(m.clip,/polygon/);assert.equal(o.tail,'12px');assert.match(o.clip,/polygon/);assert.notEqual(m.clip,o.clip);
 if(process.env.WB_ADV_CHAT_SCREENSHOT)await p.screenshot({path:process.env.WB_ADV_CHAT_SCREENSHOT});
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=visual&roleId='+fixture.id);
 assert.ok((await p.locator('.vb-workbench-component a').getAttribute('href')).includes('roleId='+fixture.id));
 await p.locator('[data-preview-mode="redpacket"]').tap();await p.waitForURL('**/message-cards.html?**');
 assert.equal(await p.locator('#cardKind').inputValue(),'redpacket');assert.equal(await p.locator('#cardScope').inputValue(),'role:'+fixture.id);
 await p.locator('#cardWorkbenchBack').tap();await p.waitForURL('**/beauty/beauty.html?**');
 await p.locator('.btab[data-tab="css"]').tap();assert.ok(await p.locator('#tabCss').isVisible());assert.equal(await p.locator('#btnRight').evaluate(el=>el.parentElement.classList.contains('vb-workbench-dock')),false);
 await p.locator('.btab[data-tab="visual"]').tap();assert.equal(await p.locator('#btnRight').evaluate(el=>el.parentElement.classList.contains('vb-workbench-dock')),true);
 await p.locator('#btnPreset').tap();assert.ok(await p.locator('#vbPresetOverlay').isVisible());await p.locator('#vbPresetOverlay').click({position:{x:5,y:5}});
 assert.deepEqual(errors,[]);
 console.log('PASS 10 default folds, original '+modernIds.length+' form IDs retained, actual preview/save/role isolation/R21, component/return/deep CSS and presets, all folds x 8 widths',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close()}
