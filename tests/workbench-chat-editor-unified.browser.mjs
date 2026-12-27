import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
const A='MAO-HOMEWORKBENCHA',B='MAO-HOMEWORKBENCHB';
const seed={ai_custom_characters:JSON.stringify([{id:'fixture-x',name:'原联系人名',persona:'fixture'}]),'chat_history_fixture-x':JSON.stringify([{mid:'1',role:'assistant',type:'text',text:'原来的最后一条消息',time:1700000000000}])};
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
 const errors=[];
 async function make(account){const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);await p.route('**/*',async r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();let rr=await r.fetch(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>for(const [k,v] of Object.entries('+JSON.stringify(seed)+'))if(localStorage.getItem(k)===null)localStorage.setItem(k,v)</script>';return r.fulfill({response:rr,body:(await rr.text()).replace(/<head\b[^>]*>/i,h=>h+tags)})});return p;}
 const p=await make(A), q=await make(B);
 const tab=async k=>p.locator('[data-tab='+k+']').tap();
 const ready=async()=>{await p.waitForFunction(()=>!!window.MaoUnifiedSkin&&document.querySelector('#skin-mode-back'));};
 const base=async()=>p.evaluate(()=>localStorage.getItem(MAOMAOThemeStudio.KEY)),skin=async()=>p.evaluate(()=>localStorage.getItem(MaoChatInterfaceSkin.KEY));
 const active=async()=>p.evaluate(()=>['mockList','mockDetail','skinPreview'].filter(k=>!document.getElementById(k).hidden));
 async function control(k){const item=p.locator('#edit-'+k),group=item.locator('xpath=ancestor::details[contains(@class,"field-folder")][1]');
   if(!(await group.evaluate(n=>n.open)))await p.locator('[data-section-target]').filter({hasText:await group.getAttribute('data-section')}).first().tap();
   const toggle=p.locator('.field-subfolder:has(#edit-'+k+') > .field-subtoggle');
   if(await toggle.count() && (await toggle.getAttribute('aria-expanded'))==='false')await toggle.tap();
   await item.waitFor();return item;}
 const label=async(k,v)=>(await control(k)).fill(v);

 await p.goto(server.origin+'/theme-studio/chat-interface.html?view=menu');await ready();assert.match(p.url(),/theme-studio\.html\?workbench=1&panel=detail&edit=menu$/);
 assert.equal(await p.locator('#skinSurfaceMenu').evaluate(e=>e.open),true);assert.deepEqual(await active(),['skinPreview']);
 await p.evaluate(()=>window.unifiedScreenToken='same-document');const depth=await p.evaluate(()=>history.length);await tab('list');
 await label('navChats','私信匣');assert.deepEqual(await active(),['mockList']);
 await tab('detail');await p.locator('#skinScope').selectOption('role:fixture-x');await p.locator('#skinTop > summary').tap();
 await p.locator('#skin-mode-back').selectOption('text');await p.locator('#skin-text-back').fill('回到好友');
 await tab('bubble');assert.equal(await p.locator('#skinScope').isVisible(),false);await tab('list');assert.equal(await (await control('navChats')).inputValue(),'私信匣');
 await tab('detail');assert.equal(await p.locator('#skinScope').inputValue(),'role:fixture-x');assert.equal(await p.locator('#skin-text-back').inputValue(),'回到好友');
 assert.equal(await base(),null);assert.equal(await skin(),null);await p.locator('#applyButton').tap();
 assert.equal(await base(),null,'local role apply cannot change global layout');assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.resolve('role','fixture-x').controls.back.text),'回到好友');
 assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.entry('global','')),null);
 await tab('list');const row=p.locator('.field:has(#edit-avatarSide)'),ov=row.locator('#skin-surface-enable-listAvatarSide');
 await control('avatarSide');await ov.check();assert.equal(await row.locator('#edit-avatarSide').isVisible(),false);assert.equal(await row.locator('#skin-surface-listAvatarSide').isVisible(),true);
 await row.locator('#skin-surface-listAvatarSide').selectOption('left');
 const fail=async()=>p.evaluate(()=>{window.savedSet=Storage.prototype.setItem;Storage.prototype.setItem=function(key,v){if(String(key).endsWith(MaoChatInterfaceSkin.KEY))throw new DOMException('fixture disk full','QuotaExceededError');return window.savedSet.call(this,key,v);};});
 const undo=async()=>p.evaluate(()=>{Storage.prototype.setItem=window.savedSet;});
 await fail();await p.locator('#applyButton').tap();assert.equal(await base(),null,'failed second owner rolls first write back');assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.entry('global','')),null);await undo();
 await p.locator('#applyButton').tap();assert.equal(await p.evaluate(()=>MAOMAOThemeStudio.read().list.navChats),'私信匣');assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.entry('global','').values.surface.listAvatarSide),'left');
 const before=await base(),sk=await skin();await fail();
 await p.locator('#disableButton').tap();assert.equal(await base(),before,'failed joint reset preserves saved layout');assert.equal(await skin(),sk);await undo();
 await p.locator('#disableButton').tap();assert.equal(await p.evaluate(()=>MAOMAOThemeStudio.read().liveEnabled.list),false);assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.resolve('global','')),null);assert.equal(await p.evaluate(()=>MaoChatInterfaceSkin.resolve('role','fixture-x').controls.back.text),'回到好友');
 await tab('detail');assert.equal(await p.locator('#skinScope').inputValue(),'role:fixture-x');assert.equal(await p.evaluate(()=>window.unifiedScreenToken),'same-document');assert.equal(await p.evaluate(()=>history.length),depth);
 await q.goto(server.origin+'/theme-studio/chat-interface.html?view=list');await q.waitForFunction(()=>!!window.MaoUnifiedSkin);assert.match(q.url(),/panel=list/);assert.equal(await q.evaluate(()=>MaoChatInterfaceSkin.entry('role','fixture-x')),null);
 assert.deepEqual(errors,[]);console.log('PASS canonical editor / old deep links / same document tab drafts / one preview / one field / local role with no global write / atomic Apply and Reset / account isolation',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
