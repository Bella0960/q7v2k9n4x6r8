import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import { fixture, ACTORS, submission, persona, worldbook, bubble } from './helpers/creator-market-fixture.mjs';
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const server=await startPwaBuiltServer({root:process.env.NATIVE_SOURCE_TEST?'.':'dist'});
const fx=await fixture({origin:server.origin}), {F,A,B,C}=ACTORS;
const url=server.origin+'/theme-store/creator-market.html';
const errors=[];
async function actor(id){
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
 await ctx.addCookies([{name:'MAO_SESSION',value:fx.tokens.get(id),url:server.origin,httpOnly:true,sameSite:'Lax'}]);
 const p=await ctx.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',dlg=>dlg.accept());
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url());if(u.origin!==server.origin){await r.abort();return;}
  if(u.pathname.startsWith('/api/')){
   const headers=await req.allHeaders();
   // WPE route interception may omit HTTP-only fixture cookies from allHeaders.
   // Bind each synthetic browser context to its pre-created, hashed test session;
   // the actual createApp and authority still enforce identity and context.
   headers.cookie='MAO_SESSION='+fx.tokens.get(id);
   const data=req.postDataBuffer();
   const response=await fx.app(new Request(req.url(),{method:req.method(),headers,...(data?{body:data}:{})}));
   await r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});return;
  }
  if(u.pathname.endsWith('.html')){
   const response=await r.fetch();const html=await response.text(),tag='<meta name="mao-account-id" content="'+id+'"><meta name="mao-account-role" content="'+(id===F?'super_admin':'user')+'"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';
   await r.fulfill({response,body:html.replace(/<head\b[^>]*>/i,h=>h+tag)});return;
  }
  await r.continue();
 });
 await p.goto(url);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 return {ctx,p};
}
async function waitStatus(p,text){await p.getByText(text,{exact:false}).first().waitFor({timeout:20000});}
async function publish(p,category,name,payload){
 await p.locator('#publishOpen').tap();await p.locator('#publishCategory').selectOption(category);
 await p.locator('#publishName').fill(name);await p.locator('#publishAuthor').fill('静物创作');await p.locator('#publishDesc').fill('原创内测素材');
 if(!await p.locator('#payloadFold').evaluate(e=>e.open))await p.locator('#payloadFold summary').tap();
 if(category==='bubble'){await p.locator('#publishFile').setInputFiles({name:'my-bubble.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});await waitStatus(p,'文件仅在本机载入');}
 else await p.locator('#publishPayload').fill(JSON.stringify(payload));
 assert.equal(await p.locator('#publishSubmit').isDisabled(),true);
 await p.locator('#previewCheck').tap();await p.getByText('校验通过。请逐项核对公开内容。',{exact:true}).waitFor();
 assert.equal(await p.locator('#publishSubmit').isDisabled(),true);
 await p.locator('#publishConsent').check();await p.locator('#publishSubmit').tap();
 await p.getByText('已提交审核，审核通过前其他成员不可见。',{exact:true}).waitFor();
 const card=p.locator('.market-card').filter({hasText:name});await card.waitFor();
 return card.getAttribute('data-item-id');
}
async function publishLocal(p,category,name){
 await p.locator('#publishOpen').tap();await p.locator('#publishCategory').selectOption(category);
 await p.locator('#publishName').fill(name);await p.locator('#publishAuthor').fill('静物创作');
 if(!await p.locator('#selectFold').evaluate(e=>e.open))await p.locator('#selectFold summary').tap();await p.locator('#selectLocal').tap();await p.locator('#localList').selectOption('1');
 await p.locator('#localUse').tap();await waitStatus(p,'已放入本机预览');
 const raw=await p.locator('#publishPayload').inputValue();assert.ok(!raw.includes('fixture-private')&&!raw.includes('original-role-id')&&!raw.includes('original-book-id'));
 assert.equal(await p.locator('#publishSubmit').isDisabled(),true);
 await p.locator('#previewCheck').tap();await waitStatus(p,'校验通过');if(process.env.MARKET_SCREENSHOT&&category==='persona')await p.screenshot({path:process.env.MARKET_SCREENSHOT+'-publish.png'});assert.equal(await p.locator('#publishSubmit').isDisabled(),true);
 await p.locator('#publishConsent').check();await p.locator('#publishSubmit').tap();await waitStatus(p,'已提交审核，审核通过前其他成员不可见');
 return p.locator('.market-card').filter({hasText:name}).getAttribute('data-item-id');
}
try{
 const founder=await actor(F), owner=await actor(A), peer=await actor(B), outsider=await actor(C), f=founder.p,a=owner.p,b=peer.p,c=outsider.p;
 await waitStatus(c,'目前仅向已获共享权限');assert.equal(await c.locator('#marketContent').isVisible(),false);
 await f.locator('#membership summary').tap();
 for(const id of [A,B]){
  await f.locator('#memberId').fill(id);await f.locator('#memberGrant').tap();await f.getByText(id,{exact:true}).waitFor();
 }
 await a.reload();await b.reload();await a.locator('#publishOpen').waitFor();await b.locator('#marketContent').waitFor();
 // Existing original storefront link and tabs: do not mutate original visual structure.
 await a.goto(server.origin+'/theme-store/theme-store.html');await a.waitForURL('**/creator-market.html?home=1');await a.locator('#publishOpen').waitFor();await a.locator('.store-bottom a[href$="category=discover"]').tap();await a.locator('.creator-market-entry').waitFor();
 assert.equal(await a.locator('#categoryNav .category-tab').count(),4);
 await a.locator('.creator-market-entry').tap();await a.locator('#publishOpen').waitFor();
 await a.evaluate(value=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'original-role-id',...value,avatar:'fixture-private-avatar',worldBookIds:['fixture-private-book'],memo:'fixture-private-memory'}])),persona());
 const p1=await publishLocal(a,'persona','夜行图书管理员');
 assert.deepEqual(JSON.parse(fx.exec('SELECT payload FROM creator_market_items WHERE id=?',p1)[0].payload),persona());
 await b.locator('#reload').tap();await b.getByText('还没有已审核的共享作品',{exact:true}).waitFor();assert.equal(await b.locator('.market-card.featured').count(),0);
 await f.locator('#myMenu summary').tap();await f.locator('[data-view="review"]').tap();await f.locator('.market-card').filter({hasText:'夜行图书管理员'}).tap();
 await f.getByRole('textbox',{name:'审核意见'}).fill('作者授权已确认');await f.getByRole('button',{name:'审核通过',exact:true}).tap();await waitStatus(f,'已发布');
 await f.locator('#detailClose').tap();
 await b.locator('#reload').tap();await b.locator('.market-card').filter({hasText:'夜行图书管理员'}).tap();
 await b.locator('#marketDetail').getByRole('button',{name:'收藏',exact:true}).tap();await b.locator('#marketDetail').getByRole('button',{name:'取消收藏',exact:true}).waitFor();
 await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await waitStatus(b,'已新增一份独立人设');
 const role=await b.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters'))[0]);assert.equal(role.persona,'原创故事设定');assert.deepEqual(role.worldBookIds,[]);assert.equal(role.creatorMarketSource.id,p1);assert.equal(await a.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters'))[0].id),'original-role-id');
 await b.locator('#detailClose').tap();await b.locator('#myMenu summary').tap();await b.locator('[data-view="favorites"]').tap();await b.locator('.market-card').filter({hasText:'夜行图书管理员'}).waitFor();
 await a.evaluate(value=>localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'original-book-id',...value,scope:'local',boundRole:'fixture-private-id',entries:value.entries.map(e=>({...e,id:'fixture-private-entry',type:'text',enabled:true,injectMode:'keyword'}))}])),worldbook());
 const p2=await publishLocal(a,'worldbook','静夜图书馆');
 assert.deepEqual(JSON.parse(fx.exec('SELECT payload FROM creator_market_items WHERE id=?',p2)[0].payload),worldbook());
 // Server-reviewed examples are synthetic; route still exercises actual createApp/SQLite, not mocked API results.
 await fx.call(F,'/items/'+p2+'/review','POST',{decision:'approve',reason:'原创已确认'});
 const p3=await publish(a,'bubble','浅雾气泡',bubble());await fx.call(F,'/items/'+p3+'/review','POST',{decision:'approve',reason:'原创已确认'});
 const theme={list:await a.evaluate(()=>MAOMAOThemeStudio.defaults('list')),detail:await a.evaluate(()=>MAOMAOThemeStudio.defaults('detail')),bubble:bubble()};
 // Explicit local work selection; saved existing compatible theme is read ONLY after click.
 await a.evaluate(theme=>{localStorage.setItem('maomao_theme_packages_v2',JSON.stringify({v:2,packages:[{id:'tp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',name:'静物主题',createdAt:Math.max(1,Date.now()),parts:theme,assetIds:[]}]}));},theme);
 await a.locator('#publishOpen').tap();await a.locator('#publishCategory').selectOption('theme');await a.locator('#publishName').fill('静物主题');await a.locator('#publishAuthor').fill('静物创作');if(!await a.locator('#selectFold').evaluate(e=>e.open))await a.locator('#selectFold summary').tap();await a.locator('#selectLocal').tap();await a.locator('#localList').selectOption('1');await a.locator('#localUse').tap();await waitStatus(a,'已放入本机预览');
 await a.locator('#previewCheck').tap();await a.locator('#publishConsent').check();await a.locator('#publishSubmit').tap();await waitStatus(a,'已提交审核，审核通过前其他成员不可见');
 const p4=await a.locator('.market-card').filter({hasText:'静物主题'}).getAttribute('data-item-id');await fx.call(F,'/items/'+p4+'/review','POST',{decision:'approve',reason:'原创已确认'});
 await b.locator('#myMenu summary').tap();await b.locator('[data-view="items"]').tap();await b.locator('.market-card').filter({hasText:'静夜图书馆'}).tap();await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await waitStatus(b,'已新增本地世界书');
 const wb=await b.evaluate(()=>JSON.parse(localStorage.getItem('phone_worldbooks'))[0]);assert.equal(wb.scope,'local');assert.equal(wb.entries[0].enabled,false);assert.equal(wb.entries[0].injectMode,'keyword');
 await b.locator('#detailClose').tap();await b.locator('.market-card').filter({hasText:'浅雾气泡'}).tap();await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await waitStatus(b,'已收录到本机作品档案');assert.equal(await b.evaluate(()=>MaoBubbleStyle.selected('global','')),null);
 await b.locator('#detailClose').tap();await b.locator('.market-card').filter({hasText:'静物主题'}).tap();await b.getByRole('button',{name:'导入我的本机',exact:true}).tap();await waitStatus(b,'已收录到本机作品档案');
 assert.equal(await b.evaluate(()=>MaoThemePackage.list().value.length),2);
 await b.locator('#detailClose').tap();
 await b.locator('[data-category="persona"]').tap();await b.locator('.market-card[data-kind="persona"]').waitFor();assert.equal(await b.locator('.market-card').count(),1);assert.equal(await b.locator('.market-card.featured').count(),0);
 await b.locator('[data-category="all"]').tap();await b.locator('.market-card').filter({hasText:'静物主题'}).waitFor();assert.equal(await b.locator('.market-column').count(),2);
 const hearts=b.locator('.favorite-cover');assert.equal(await hearts.count(),4);
 const heart=b.getByRole('button',{name:'收藏 浅雾气泡',exact:true});await heart.tap();await b.getByRole('button',{name:'取消收藏 浅雾气泡',exact:true}).waitFor();assert.equal(await b.locator('#marketDetail').evaluate(e=>e.open),false);
 await b.getByRole('button',{name:'取消收藏 浅雾气泡',exact:true}).focus();await b.keyboard.press('Enter');await heart.waitFor();await b.evaluate(()=>document.activeElement?.blur());
 assert.equal(await b.locator('.store-bottom a').count(),4);
 for(const width of [360,375,390,412,430,600,768]){await b.setViewportSize({width,height:844});assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);}
 await b.setViewportSize({width:390,height:844});
 if(process.env.MARKET_SCREENSHOT)await b.screenshot({path:process.env.MARKET_SCREENSHOT+'-market.png',fullPage:false});
 await b.locator('.market-card').filter({hasText:'浅雾气泡'}).tap();
 await b.locator('#detailBody .preview-params').waitFor();
 assert.equal(await b.locator('#detailBody .preview-params').evaluate(e=>e.open),false);
 assert.ok(await b.locator('#detailBody .report-fold').evaluateAll(es=>es.every(e=>e.open===false)));
 const actions=await b.locator('#detailBody > .row-actions button').evaluateAll(es=>es.slice(0,2).map(e=>({top:e.getBoundingClientRect().top,left:e.getBoundingClientRect().left})));assert.ok(Math.abs(actions[0].top-actions[1].top)<2&&actions[0].left<actions[1].left);
 const palette=await b.locator('#detailBody > .row-actions button').evaluateAll(es=>es.slice(0,2).map(e=>({ink:getComputedStyle(e).color,fill:getComputedStyle(e).backgroundColor})));
 assert.deepEqual(palette,[{ink:'rgb(96, 99, 105)',fill:'rgb(255, 255, 255)'},{ink:'rgb(255, 255, 255)',fill:'rgb(32, 33, 36)'}],'creator market keeps cold grey secondary action and ink-black primary action');
 if(process.env.MARKET_SCREENSHOT)await b.screenshot({path:process.env.MARKET_SCREENSHOT+'-detail.png',fullPage:false});
 await b.getByText('举报与权益',{exact:true}).tap();await b.locator('select[aria-label="举报原因"]').selectOption('privacy');await b.getByRole('button',{name:'举报该资源',exact:true}).tap();await waitStatus(b,'已提交举报');
 await b.locator('#detailClose').tap();
 await a.locator('.market-card').filter({hasText:'浅雾气泡'}).tap();await a.getByRole('button',{name:'撤回作品',exact:true}).tap();await waitStatus(a,'已撤回');
 await b.locator('#reload').tap();await b.locator('.market-card').filter({hasText:'静物主题'}).waitFor();assert.equal(await b.locator('.market-card').filter({hasText:'浅雾气泡'}).count(),0);
 // Owner's installed package exists, but original visual remains unchanged until explicit works application.
 await b.goto(server.origin+'/theme-studio/works.html');await b.locator('.work-item').filter({hasText:'静物主题'}).waitFor();
 await b.locator('.work-item').filter({hasText:'静物主题'}).getByRole('button',{name:'[ 查看 / 应用 ]',exact:true}).tap();
 await b.locator('#workApply').tap();await b.waitForFunction(()=>MaoBubbleStyle.selected('global','')?.myBubbleBg==='#E7EFE9');
 assert.deepEqual(errors,[]);
 console.log('PASS '+(apple?'WebKit':'Chromium')+': actual resource page, real server SQLite auth, manual cohort, preview consent, founder review, peer favorite and local role/worldbook/theme/bubble import, explicit work apply, report/withdraw, original four tabs, 7 widths');
}finally{for(const ctx of browser.contexts())for(const page of ctx.pages())await page.unrouteAll({behavior:'ignoreErrors'});await browser.close();await server.close();fx.db.close();}
