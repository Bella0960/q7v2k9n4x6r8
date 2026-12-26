import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

for (const [name, engine] of Object.entries({chromium,webkit})) test('offline-to-chat history respects both owners: '+name,{timeout:85000},async()=>{
  const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}), exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  let browser;
  try{
    browser=await engine.launch(exe?{executablePath:exe}:{});
    const context=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
    const page=await context.newPage();page.setDefaultTimeout(12000);
    const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB';let account=A, actual=[];
    await context.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
      if(u.pathname==='/fixture-date/chat/completions'){
        actual.push(r.request().postDataJSON());
        return r.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'记得了。'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n'});
      }
      if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
      if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
      if(!u.pathname.endsWith('.html'))return r.continue();
      const res=await r.fetch(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
      return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});
    });
    async function goto(path){await page.goto(server.origin+path);await page.waitForFunction(a=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===a,account);}
    async function seed(){
      await goto('/chat/date/date.html?id=one');
      await page.evaluate(({account,A,B,origin})=>{
        localStorage.ai_custom_characters=JSON.stringify([{id:'one',name:'甲',persona:'写作家'},{id:'two',name:'乙',persona:'摄影师'}]);
        localStorage.api_settings=JSON.stringify({baseUrl:origin+'/fixture-date',apiKey:'local-synthetic',model:'fixture'});
        for(const id of ['one','two']){
          const row=(text,more={})=>({role:'assistant',type:'text',mode:'date',scene:'旧书铺',text,time:Date.now(),...more});
          localStorage.setItem('chat_history_'+id,JSON.stringify([row(account+'-'+id+'合法旧稿'),row('合法带归属',{accountId:account,ownerAccountId:account,ownerRoleId:id,sourceRoleId:id}),row('异人甲钥匙',{sourceRoleId:id==='one'?'two':'one'}),row('异人乙钥匙',{ownerRoleId:id==='one'?'two':'one'}),row('异账甲钥匙',{accountId:account===A?B:A}),row('异账乙钥匙',{ownerAccountId:account===A?B:A}),row('隐藏钥匙',{hiddenInV21:true})]));
        }
      },{account,A,B,origin:server.origin});
    }
    for(const [acct,id] of [[A,'one'],[A,'two'],[B,'one']]){
      if(acct!==account||!actual.length){account=acct;await seed();}
      await goto('/chat/date/date.html?id='+id);
      await page.waitForFunction(()=>document.querySelector('#story')?.textContent.includes('合法旧稿'));
      assert.doesNotMatch(await page.locator('#story').innerText(),/异人|异账|隐藏钥匙/);
      await goto('/chat/v21/r21.html?chat='+id+'&type=role');
      await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,id);
      assert.doesNotMatch(await page.locator('#chatStream').innerText(),/合法旧稿|钥匙/);
      const prior=actual.length;await page.locator('#messageInput').fill('记得书铺吗？');await page.locator('#messageInput').press('Enter');
      await page.waitForFunction(()=>document.querySelector('#chatStream')?.innerText.includes('记得了。'));
      assert.equal(actual.length,prior+1);const wire=actual.at(-1).messages.map(m=>m.content).join('\n');
      assert.ok(wire.includes(acct+'-'+id+'合法旧稿'));assert.match(wire,/合法带归属/);assert.match(wire,/仅供回忆；当前仍是线上聊天/);
      assert.doesNotMatch(wire,/异人|异账|隐藏钥匙/);
    }
    await context.close();
  }finally{await browser?.close();await server.close();}
});
