// Built app desktop -> forum nested screens -> app return; never reads real account data.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.FORUM_ENGINE==='webkit';
const baseline=process.env.FORUM_RETURN_BASELINE==='1';
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const server=await startPwaBuiltServer({root:process.env.FORUM_DIST||'dist'});
const errors=[];
const paths={forum:'/forum/forum.html',desktop:'/index.html',notice:'/forum/forum-notifications.html',profile:'/forum/forum-profile.html',settings:'/forum/forum-settings.html'};
const account={id:'MAO-FORUMEXIT0001',role:'user',status:'active'};
async function scenario(name, run) {
  const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route(/^https?:\/\//,route=>{
    const u=new URL(route.request().url());
    if(u.origin!==server.origin)return route.abort();
    if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account}});
    return route.continue();
  });
  await context.addInitScript(()=>{
    if(location.pathname!=='/index.html'||sessionStorage.getItem('qa-forum-exit-post'))return;
    sessionStorage.setItem('qa-forum-exit-post','1');
    localStorage.setItem('forum_posts',JSON.stringify([{id:'qa-exit-post',title:'合成热门帖子',body:'合成论坛返回数据',name:'测试',owner:'me',tag:'me',topic:'碎碎念',time:Date.now(),likes:1,comments:0}]));
  });
  try {
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(24000);
    const expectPath=(path)=>page.waitForURL(u=>u.pathname===path,{waitUntil:'domcontentloaded'});
    const press=async (selector)=>page.locator(selector).tap();
    const gotoDesktop=()=>page.goto(server.origin+paths.desktop,{waitUntil:'domcontentloaded'});
    const openForum=async()=>{await press('[data-drag="app_forum"]');await expectPath(paths.forum);await page.locator('#viewRoot .masthead').waitFor();};
    const openSub=async(tab,path)=>{await press('.bottom-nav [data-page="'+tab+'"]');await expectPath(path);};
    const exit=async (baselinePath=paths.desktop)=>{
      const expected=baseline?baselinePath:paths.desktop;
      const nav=expectPath(expected);
      await press('#backButton');
      await nav;
      if(expected===paths.desktop) await page.locator('[data-drag="app_forum"]').waitFor();
      console.log(name,'returned to',new URL(page.url()).pathname,apple?'WebKit':'Chromium',baseline?'baseline':'candidate');
    };
    await run({page,expectPath,press,gotoDesktop,openForum,openSub,exit});
  } finally { await context.close(); }
}
try {
  await scenario('after messages',async({gotoDesktop,openForum,openSub,expectPath,press,exit})=>{
    await gotoDesktop();await openForum();await openSub('notice',paths.notice);
    await press('.topbar .back-btn');await expectPath(paths.forum);await exit(paths.notice);
  });
  await scenario('after settings save',async({page,gotoDesktop,openForum,openSub,expectPath,press,exit})=>{
    await gotoDesktop();await openForum();await openSub('me',paths.profile);
    await press('[aria-label="编辑档案"]');await expectPath(paths.settings);
    await page.locator('#forumName').fill('合成 QA 返回测试');
    await press('.save-btn');await expectPath(paths.forum);
    await page.locator('#viewRoot .masthead').waitFor();
    await exit(paths.settings);
    if(!baseline){
      await openForum();await openSub('me',paths.profile);
      await press('[aria-label="编辑档案"]');await expectPath(paths.settings);
      await page.locator('#forumName').waitFor();
      assert.equal(await page.locator('#forumName').inputValue(),'合成 QA 返回测试');
    }
  });
  await scenario('after profile',async({gotoDesktop,openForum,openSub,expectPath,press,exit})=>{
    await gotoDesktop();await openForum();await openSub('me',paths.profile);
    await press('.topbar .back-btn');await expectPath(paths.forum);await exit(paths.profile);
  });
  await scenario('after settings back',async({gotoDesktop,openForum,openSub,expectPath,press,exit})=>{
    await gotoDesktop();await openForum();await openSub('me',paths.profile);
    await press('[aria-label="编辑档案"]');await expectPath(paths.settings);
    await press('.topbar .back-btn');await expectPath(paths.forum);await exit(paths.settings);
  });
  await scenario('after popular tab',async({page,gotoDesktop,openForum,press,exit})=>{
    await gotoDesktop();await openForum();await press('.bottom-nav [data-page="discover"]');
    await page.getByText('热门话题',{exact:true}).waitFor();
    await page.locator('.rank-row[data-topic]').first().tap();
    assert.equal(await page.locator('.bottom-nav [data-page="home"]').evaluate(e=>e.classList.contains('active')),true);
    await exit();
  });
  await scenario('after messages then popular',async({page,gotoDesktop,openForum,openSub,press,expectPath,exit})=>{
    await gotoDesktop();await openForum();await openSub('notice',paths.notice);
    await press('.topbar .back-btn');await expectPath(paths.forum);
    await press('.bottom-nav [data-page="discover"]');
    await page.locator('.rank-row[data-topic]').first().tap();
    await exit(paths.notice);
  });
  if(!baseline){
    await scenario('direct forum link',async({page,exit})=>{
      await page.goto(server.origin+paths.forum,{waitUntil:'domcontentloaded'});await exit();
    });
    await scenario('system Back after message return',async({page,gotoDesktop,openForum,openSub,expectPath,press})=>{
      await gotoDesktop();await openForum();await openSub('notice',paths.notice);
      await press('.topbar .back-btn');await expectPath(paths.forum);
      await page.goBack({waitUntil:'domcontentloaded'});await expectPath(paths.desktop);
    });
  }
  assert.deepEqual(errors,[]);
  console.log('PASS forum return regression');
}finally{await browser.close();await server.close();}
