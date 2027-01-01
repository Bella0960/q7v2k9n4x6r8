import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.PROFILE_ENGINE==='webkit'?'webkit':'chromium';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (engine==='webkit'?webkit.launch():chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined}));
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
try{
 const account='MAO-PROFILERECORD01',prefix='__mao_account_v1__'+account+'__';
 await ctx.route('**/*',r=>{const url=new URL(r.request().url());if(url.origin!==server.origin)return r.abort();if(url.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(url.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 await ctx.route(server.origin+'/chat/**/*.html*',async r=>{const response=await r.fetch(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';return r.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});});
 await ctx.addInitScript(({prefix})=>{if(localStorage.getItem('__profile_unified_seed'))return;localStorage.setItem('__profile_unified_seed','1');const a={id:'a',name:'默认',nickname:'合成甲',sign:'旧简介',persona:'甲人设',region:'甲地区',wechatId:'@alpha',updatedAt:1};const b={id:'b',name:'第二身份',nickname:'合成乙',persona:'乙人设',region:'乙地区',wechatId:'@beta',updatedAt:2};localStorage.setItem(prefix+'myProfile',JSON.stringify({...a,about:a.persona}));localStorage.setItem(prefix+'user_masks',JSON.stringify([a,b]));localStorage.setItem(prefix+'active_mask_id','a');localStorage.setItem(prefix+'ai_custom_characters',JSON.stringify([{id:'fixture-role',name:'合成角色'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'不应读取裸键'}));},{prefix});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/chat/v21/home.html');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&document.querySelector('#p-home.active'));await p.locator('#p-home.active .tabs button',{hasText:/^ME$/}).tap();await p.locator('#p-me.active [data-personal-record-entry]').waitFor({timeout:20000});
 assert.equal(await p.locator('#p-me.active .section-label button').count(),0);
 await p.locator('#p-me.active [data-personal-record-entry]').tap();await p.locator('#p-editRecord.active').waitFor({timeout:20000});
 assert.equal(await p.locator('#record-name').inputValue(),'合成甲');assert.equal(await p.locator('#record-region').inputValue(),'甲地区');assert.equal(await p.locator('#record-handle').inputValue(),'@alpha');
 assert.equal(await p.locator('#p-editRecord.active .nav-title').innerText(),'个人资料');assert.ok(await p.locator('.record-header #recordCover').count());
 for(const w of [360,390,430,600]){await p.setViewportSize({width:w,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 await p.setViewportSize({width:390,height:844});await p.locator('#record-name').fill('甲已更新');await p.locator('#record-region').fill('新地区');await p.locator('#record-handle').fill('@updated');
 await p.locator('#recordPersonaEntry').tap();await p.locator('#recordPersonaField').fill('新本人设定');await p.locator('#recordPersonaForm button').filter({hasText:'SAVE'}).tap();
 await p.locator('#p-editRecord.active .nav button').filter({hasText:'SAVE'}).tap();await p.waitForURL('**/chat/v21/home.html?page=me');await p.locator('#p-me.active [data-personal-record-entry]').waitFor();
 assert.match(await p.locator('#p-me.active .name').innerText(),/甲已更新/);
 const actual=await p.evaluate(()=>({profile:JSON.parse(localStorage.myProfile),masks:JSON.parse(localStorage.user_masks),roles:JSON.parse(localStorage.ai_custom_characters)}));assert.equal(actual.profile.about,'新本人设定');assert.equal(actual.profile.region,'新地区');assert.equal(actual.profile.wechatId,'@updated');assert.equal(actual.masks[1].persona,'乙人设');assert.equal(actual.roles[0].id,'fixture-role');
 await p.goto(server.origin+'/worldbook/mask/mask.html');await p.locator('#recordMaskManager').waitFor({timeout:20000});assert.equal(await p.locator('#recordMaskManager .record-mask-line').count(),2);assert.equal(await p.locator('#recordMaskManager .record-mask-line').first().getByRole('button',{name:'删除面具'}).count(),0);
 assert.deepEqual(await p.locator('#overlay.active').evaluate(el=>[getComputedStyle(el).alignItems,getComputedStyle(el).backgroundColor]),['center','rgba(255, 255, 255, 0.08)']);
 await p.locator('#recordMaskManager .record-mask-line').last().getByRole('button',{name:'[ 编辑 ]'}).tap();await p.locator('#recordMaskName').fill('第二身份新名');await p.locator('#recordMaskForm button').filter({hasText:'SAVE'}).tap();await p.locator('#recordMaskManager').waitFor();assert.match(await p.locator('#recordMaskManager').innerText(),/第二身份新名/);
 await p.goto(server.origin+'/profile/edit-profile.html');await p.locator('#p-editRecord.active').waitFor({timeout:20000});assert.equal(await p.locator('#record-handle').inputValue(),'@updated');assert.equal(await p.locator('#f-about').count(),0);
 assert.deepEqual(errors,[]);console.log(engine+' new profile entry, edits, aliases, original data and former URL redirects verified');
}finally{await ctx.close();await browser.close();await server.close();}
