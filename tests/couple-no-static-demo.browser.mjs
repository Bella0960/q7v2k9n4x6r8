/* Actual built page before or without the production adapter. The archived
 * prototype is not executed as relationship authority. No live account or API. */
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const id='MAO-AAAAAAAAAAAA',role='fixture-role',roleB='fixture-role-b';
const fixture={ai_custom_characters:JSON.stringify([{id:role,name:'合成角色',persona:'合成人设'},{id:roleB,name:'另一合成角色',persona:'另一人设'}]),myProfile:JSON.stringify({name:'合成用户'}),phone_current_contact:role,maoer_our_space_profile_v1:JSON.stringify({nameA:'FAKE_PERSON_A',nameB:'FAKE_PERSON_B',startDate:'2020-01-01',anniversary:'2020-02-02'}),maoer_our_space_wishes_v1:JSON.stringify([{text:'FAKE_WISH',done:true}]),maoer_our_space_invite_v1:JSON.stringify({status:'accepted'}),'maoer_couple_profile_fixture-role':JSON.stringify({partnerId:role,startDate:'2020-01-01'})};
const context=async js=>{let ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},javaScriptEnabled:js,serviceWorkers:'block',reducedMotion:'reduce'});await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html')||!js)return r.continue();const response=await r.fetch(),body=await response.text(),tags='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(fixture)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response,body:body.replace(/<head\b[^>]*>/i,h=>h+tags)});});return ctx};
async function neutral(p){
 await p.locator('.poster-stage').waitFor();assert.equal(await p.locator('.name-aki').textContent(),'我');assert.equal(await p.locator('.name-una').textContent(),'未绑定');assert.equal(await p.locator('.days-left strong').textContent(),'—');
 assert.match(await p.locator('.top-deco').textContent(),/UNBOUND/);assert.equal(await p.locator('.progress-fill').getAttribute('style'),'width:0%');assert.match(await p.locator('.info-text > div:last-child').textContent(),/未绑定/);
 assert.equal(await p.locator('#typingQuote').textContent(),'');assert.equal(await p.locator('.todo-item').count(),0);assert.equal(await p.locator('#transmitBtn').isDisabled(),true);
 const text=await p.locator('.phone').textContent();assert.doesNotMatch(text,/AKI|UNA|128\s*DAYS|520 DAYS|EST\. 2026|2026\.11\.12|初雪的日子|去北海道|在街角咖啡馆|在听歌|FAKE_PERSON|FAKE_WISH|ANNIVERSARY TODAY/);
 assert.deepEqual(await p.locator('.portrait').evaluateAll(els=>els.map(e=>({bg:e.style.backgroundImage,color:e.style.backgroundColor}))),[{bg:'none',color:'rgb(222, 222, 222)'},{bg:'none',color:'rgb(222, 222, 222)'}]);
}
try{
 const noJS=await context(false),a=await noJS.newPage();await a.goto(server.origin+'/couple/couple.html',{waitUntil:'domcontentloaded'});await neutral(a);if(process.env.PROOF_DIR)await a.screenshot({path:process.env.PROOF_DIR+'/no-js.png',scale:'css'});await noJS.close();console.log('PASS no JavaScript: neutral static original layout');
 // Adapter request deliberately held after prototype inline script executes.
 const slow=await context(true),b=await slow.newPage();let release,started=false;const hold=new Promise(r=>release=r);
 await b.route(u=>u.pathname.endsWith('/couple/couple-adapter.js'),async r=>{started=true;await hold;return r.continue()});
 await b.goto(server.origin+'/couple/couple.html?id='+role,{waitUntil:'commit'});await b.waitForFunction(()=>typeof window.openInvite==='function'&&!window.__maoCoupleAdapterReady);for(let i=0;!started&&i<250;i++)await new Promise(r=>setTimeout(r,20));assert.equal(started,true,'real adapter request must be held');
 await neutral(b);await b.waitForTimeout(1300);await neutral(b);if(process.env.PROOF_DIR)await b.screenshot({path:process.env.PROOF_DIR+'/slow-before.png',scale:'css'});
 await b.locator('.info-text > div:last-child').tap();await b.locator('.log-item',{hasText:'发送双人同频邀请'}).tap();await b.locator('#inviteOverlay.active').waitFor();assert.equal(await b.locator('#inviteStatus').textContent(),'邀请暂不可用，未发送');assert.equal(await b.locator('#transmitBtn').isDisabled(),true);
 await b.evaluate(()=>window.transmitInvite(document.querySelector('#transmitBtn')));assert.equal(await b.evaluate(()=>localStorage.getItem('maoer_our_space_invite_preview_v1')),null);assert.equal(await b.evaluate(id=>localStorage.getItem('chat_history_'+id),role),null);
 release();await b.waitForFunction(()=>window.__maoCoupleAdapterReady===true);assert.equal(await b.locator('.name-aki').textContent(),'合成用户');assert.equal(await b.locator('.name-una').textContent(),'未绑定');assert.equal(await b.locator('#inviteNamePartner').textContent(),'合成角色');assert.equal(await b.locator('#transmitBtn').isEnabled(),true);await b.locator('.invite-close').tap();if(process.env.PROOF_DIR)await b.screenshot({path:process.env.PROOF_DIR+'/slow-resolved.png',scale:'css'});// Actual old global preview keys must remain byte-identical when real role UI edits occur.
 const previewKeys=['maoer_our_space_profile_v1','maoer_our_space_wishes_v1','maoer_our_space_invite_v1','maoer_our_space_invite_preview_v1'];
 const oldBytes=await b.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),previewKeys);
 assert.equal(oldBytes.maoer_our_space_wishes_v1,fixture.maoer_our_space_wishes_v1);
 await b.locator('.nav button:last-child').tap();await b.locator('#profileNickA').fill('仅角色A资料');await b.locator('#profileSave').tap();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_profile_fixture-role')||'{}').nickA==='仅角色A资料');
 await b.locator('.info-text > div:last-child').tap();await b.locator('.add-todo').tap();await b.locator('#newWishText').fill('角色A真实心愿');await b.locator('#saveNewWish').tap();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_bucket_fixture-role')||'[]').some(x=>x.text==='角色A真实心愿'));
 await b.locator('.todo-item',{hasText:'角色A真实心愿'}).tap();await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_bucket_fixture-role')||'[]').some(x=>x.text==='角色A真实心愿'&&x.done));
 const archive=b.locator('.couple-archive-tools');
 const anniversaryRow=archive.locator(':scope > .archive-record');
 await anniversaryRow.scrollIntoViewIfNeeded();
 assert.equal(await anniversaryRow.count(),1);
 assert.equal(await anniversaryRow.textContent(),'纪念日 / 尚未设置');
 const typography=await anniversaryRow.evaluate(row=>{
   const name=document.querySelector('#drawer .log-item[data-adapter-log="1"] .log-name');
   const style=el=>{const s=getComputedStyle(el);return Object.fromEntries(['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color'].map(k=>[k,s[k]]));};
   const spacing=el=>{const s=getComputedStyle(el);return [s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft];};
   return {actual:style(row),original:style(name),padding:spacing(row),originalPadding:spacing(name.closest('.log-item')),border:getComputedStyle(row).borderTopWidth};
 });
 assert.deepEqual(typography.actual,typography.original,'anniversary typography must match original drawer archive rows');
 assert.equal(typography.actual.fontSize,'13px');assert.equal(typography.actual.fontWeight,'400');assert.equal(typography.actual.letterSpacing,'1px');
 assert.match(typography.actual.fontFamily,/Songti SC/);
 assert.deepEqual(typography.padding,typography.originalPadding);assert.deepEqual(typography.padding,['16px','0px','16px','0px']);
 assert.equal(typography.border,'0px','no duplicate border after the archive sections');
 console.log('PASS anniversary row uses original archive typography and spacing');
 await archive.locator('[data-archive-kind=moments] summary').tap();await archive.getByLabel('记录值得记住的事').fill('合成回忆A');await archive.getByText('[ SAVE MEMORY ]',{exact:true}).tap();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_moments_fixture-role')||'[]').some(x=>x.text==='合成回忆A'));
 await archive.locator('[data-archive-kind=whispers] summary').tap();await archive.getByLabel('我的悄悄话（本地记录，不发聊天）').fill('合成悄悄话A');await archive.getByText('[ SAVE WHISPER ]',{exact:true}).tap();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_msgs_fixture-role')||'[]').some(x=>x.text==='合成悄悄话A'&&x.who==='me'));
 await archive.locator('[data-archive-kind=checkin] summary').tap();await archive.getByText('[ CHECK IN ]',{exact:true}).tap();assert.equal(await archive.getByText('[ CHECK IN ]',{exact:true}).isDisabled(),true);
 await archive.locator('[data-archive-kind=mood] summary').tap();await archive.getByLabel('我的心情',{exact:true}).fill('合成心情A');await archive.getByText('[ SAVE MOOD ]',{exact:true}).tap();
 assert.equal(await b.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('maoer_couple_mood_fixture-role')||'{}')).at(-1)[0]),'合成心情A');
 assert.equal(await b.evaluate(()=>localStorage.getItem('chat_history_fixture-role')),null);
 const beforeRoleA=await b.evaluate(()=>localStorage.getItem('maoer_couple_bucket_fixture-role'));
 await b.goto(server.origin+'/couple/couple.html?id='+roleB);await b.waitForFunction(()=>window.__maoCoupleAdapterReady===true);await b.locator('.info-text > div:last-child').tap();assert.equal(await b.locator('.todo-item',{hasText:'角色A真实心愿'}).count(),0);assert.doesNotMatch(await b.locator('.drawer-content').textContent(),/合成回忆A|合成悄悄话A|合成心情A/);
 await b.locator('.add-todo').tap();await b.locator('#newWishText').fill('角色B真实心愿');await b.locator('#saveNewWish').tap();await b.waitForFunction(()=>JSON.parse(localStorage.getItem('maoer_couple_bucket_fixture-role-b')||'[]').some(x=>x.text==='角色B真实心愿'&&!x.done));
 assert.deepEqual(await b.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),previewKeys),oldBytes);
 assert.equal(await b.evaluate(()=>localStorage.getItem('maoer_couple_bucket_fixture-role')),beforeRoleA);
 console.log('PASS actual role A/B separate wish edit and toggle, profile edit, all legacy prototype storage bytes unchanged');
 await slow.close();
 console.log('PASS actual delayed adapter: no fake flash, stale prototype storage ignored, unavailable invite no writes, then real initialization');
 // Broken/unavailable script must remain honest permanently.
 const failed=await context(true),c=await failed.newPage();await c.route(u=>u.pathname.endsWith('/couple/couple-adapter.js'),r=>r.abort());await c.goto(server.origin+'/couple/couple.html?id='+role);await neutral(c);await c.waitForTimeout(1300);await neutral(c);await c.locator('.info-text > div:last-child').tap();await c.locator('.log-item',{hasText:'发送双人同频邀请'}).tap();await c.locator('#inviteOverlay.active').waitFor();assert.equal(await c.locator('#inviteStatus').textContent(),'邀请暂不可用，未发送');assert.equal(await c.evaluate(()=>localStorage.getItem('maoer_our_space_invite_preview_v1')),null);assert.equal(await c.evaluate(id=>localStorage.getItem('chat_history_'+id),role),null);await failed.close();
 console.log('PASS adapter failure: no fake names/date/relationship, no preview invitation write',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
