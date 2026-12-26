import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
test('R21 chat setting has the restored moments view alongside its unchanged automatic-publication gate', {timeout:120000}, async()=>{
 const server=await startPwaBuiltServer({root:'dist'});
 try{for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{headless:true,executablePath:process.env.CHROMIUM_PATH||undefined}:{headless:true});
  try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
   let modelRequests=0;
   await ctx.route('**/*',route=>route.request().url().startsWith(server.origin+'/')?route.continue():(route.request().method()==='POST'&&modelRequests++,route.abort()));
   await ctx.addInitScript(()=>{
    if(localStorage.getItem('__moment_view_seed'))return;
    localStorage.setItem('__moment_view_seed','1');
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role_view',name:'测试角色',persona:'书生',createdAt:1}]));
    localStorage.setItem('v21_chat_settings_role_view',JSON.stringify({moments:'关闭',autoPost:true,other:'保留'}));
    localStorage.setItem('chat_history_role_view','[]');
    localStorage.setItem('moments',JSON.stringify([{id:'test_view_moment',authorId:'role_view',author:'测试角色',content:'测试时刻原文',text:'测试时刻原文',visibility:'public',time:Date.now(),byAI:true,commentList:[],likes:[]}]));
   });
   const page=await ctx.newPage();page.setDefaultTimeout(15000);
   await page.goto(server.origin+'/chat/v21/r21.html?id=role_view&type=role',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.MaoV21Chat&&typeof window.go==='function');
   await page.evaluate(()=>{MaoV21Chat.open({id:'role_view',type:'role',name:'测试角色'});MaoV21Chat.refresh();window.openChat('测试角色','role','role_view');window.go('chatSettings');});
   const row=page.locator('#p-chatSettings button.setting-row').filter({hasText:'查看时刻'});
   const folder=row.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " folder ")][1]');
   if(!(await folder.getAttribute('class')).includes(' open'))await folder.locator('.folder-head .folder-sign').click();
   await row.waitFor();
   const original=await page.evaluate(()=>localStorage.getItem('v21_chat_settings_role_view'));
   const momentRaw=await page.evaluate(()=>localStorage.getItem('moments'));
   assert.match(await row.textContent(),/\[ VIEW \]/);
   assert.match(await folder.locator('button.setting-row').filter({has:page.getByText('时刻',{exact:true})}).textContent(),/关闭/);
   await row.click();
   await page.locator('#p-moments.active').waitFor();
   await page.getByText('测试时刻原文',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>localStorage.getItem('v21_chat_settings_role_view')),original);
   assert.equal(await page.evaluate(()=>localStorage.getItem('moments')),momentRaw);
   assert.equal(modelRequests,0);
   await ctx.close();
  }finally{await browser.close();}
 }}finally{await server.close();}
});
