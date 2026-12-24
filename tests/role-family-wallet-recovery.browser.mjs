import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
let account={id:'MAO-TSTACCOUNT001',role:'user',status:'active'};
try {
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==server.origin)return route.abort();
    if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account}});
    if(u.pathname.endsWith('.html')){
      const response=await route.fetch();
      return route.fulfill({response,body:(await response.text()).replace(/<head>/i,'$&<meta name="mao-account-id" content="'+account.id+'"><meta name="mao-account-role" content="'+account.role+'"><script src="/shared/js/mao-account-scope.js"><'+'/script>')});
    }
    return route.continue();
  });
  const p=await context.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const route=server.origin+'/wallet/family-cards.html';
  await p.goto(route);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  await p.evaluate(()=>{
    const roleId='A', now=Date.now();
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:roleId,name:'角色甲'}]));
    const linked=(id,accepted=false)=>({mid:id,role:'assistant',type:'family',senderName:'角色甲',actionId:id,time:now,accepted,familyWallet:{id:'rfc_r21:'+JSON.stringify([roleId,id]),amount:125}});
    const old=RoleFamilyCards.createInvite({roleId,roleName:'角色甲',kind:'intimate',monthlyLimit:90,singleLimit:20});
    localStorage.setItem('chat_history_A',JSON.stringify([linked('real-pending'),linked('missing-accepted',true),{mid:'legacy',role:'assistant',type:'family',text:'[亲属卡] 9999',time:now},{mid:'old',role:'assistant',type:'role_family_card',cardId:old.id,time:now}]));
  });
  await p.reload();await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  assert.equal(await p.locator('.family-card').count(),1);
  await p.locator('#refreshBtn').tap();
  await p.getByText('已恢复 1 张待领取卡片',{exact:true}).waitFor();
  assert.equal(await p.locator('.family-card').count(),2);
  let cards=await p.evaluate(()=>RoleFamilyCards.readAll());
  const recovered=cards.find(c=>c.id.includes('real-pending'));
  assert.equal(recovered?.status,'pending');
  assert.ok(cards.every(c=>!c.id.includes('missing-accepted')));
  await p.locator('.family-card').filter({hasText:'125.00'}).locator('[data-action="accept"]').tap();
  await p.waitForFunction(()=>RoleFamilyCards.readAll().some(c=>c.id.includes('real-pending')&&c.status==='active'));
  await p.locator('#refreshBtn').tap();
  await p.getByText('卡包已刷新',{exact:true}).waitFor();
  await p.reload();await p.waitForFunction(()=>RoleFamilyCards.readAll().length===2);
  assert.equal(await p.locator('.family-card').count(),2);
  assert.equal(await p.locator('#activeCount').textContent(),'1');
  for(const width of [360,375,390,393,412,430,600,768]){
    await p.setViewportSize({width,height:844});
    const box=await p.locator('.phone-mockup').boundingBox();
    assert.ok(box && Math.abs(box.x)<=1 && Math.abs(box.width-width)<=1, 'full-viewport shell '+width+': '+JSON.stringify(box));
    assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('.phone-mockup')).borderTopWidth),'0px');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await p.setViewportSize({width:390,height:844});
  await p.goto(server.origin+'/chat/v21/r21.html?id=A&type=role',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A');
  const legacyTicket=p.locator('#chatStream .ticket.family').filter({hasText:'90.00'});
  await legacyTicket.waitFor({timeout:15000});
  await legacyTicket.tap();
  await p.locator('#overlay button',{hasText:'激活'}).tap();
  await p.waitForFunction(()=>RoleFamilyCards.readAll().some(c=>c.kind==='intimate'&&c.status==='active'));
  assert.equal(await p.evaluate(()=>RoleFamilyCards.readAll().length),2);
  assert.match(await legacyTicket.innerText(),/已激活/);
  const realTicket=p.locator('#chatStream .ticket.family').filter({hasText:'125.00'}).filter({hasText:'已激活'});
  await realTicket.waitFor({timeout:10000});
  assert.equal(await realTicket.count(),1);
  assert.deepEqual(errors,[]);
  await p.close();
  account={id:'MAO-TSTACCOUNT002',role:'user',status:'active'};
  const second=await context.newPage();
  await second.goto(route);await second.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  assert.equal(await second.evaluate(()=>RoleFamilyCards.readAll().length),0);
  await second.locator('#refreshBtn').tap();
  assert.equal(await second.locator('.family-card').count(),0);
  await context.close();
  console.log('PASS wallet real linked recovery once, unlinked and accepted-missing excluded, active retained, 8 viewport widths, other account separate',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close();}
