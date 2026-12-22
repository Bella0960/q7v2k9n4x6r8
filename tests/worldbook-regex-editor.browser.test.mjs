import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {chromium,webkit} from 'playwright';
test('worldbook editor stores regex intact, rejects unsafe pattern and restores old multiple expressions',async t=>{
 const port=Number(process.env.REGEX_EDITOR_PORT||35671),base='http://127.0.0.1:'+port;
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore'});
 t.after(()=>server.kill());
 for(let i=0;i<100;i++){try{if((await fetch(base+'/worldbook/worldbook/worldbook.html')).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await (process.env.ENGINE==='webkit'?webkit.launch({headless:true}):chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
 t.after(()=>browser.close()); const c=await browser.newContext({viewport:{width:390,height:844}}),p=await c.newPage();
 await p.route(/\/api\/|chat\/completions/i,r=>r.abort());
 await p.goto(base+'/worldbook/worldbook/worldbook.html');
 await p.evaluate(()=>localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'test',title:'Synthetic',scope:'global',entries:[{name:'Old regex',type:'regex',keywords:['[甲乙]','魔法.{1,3}学院'],content:'正文',position:'front',enabled:true,injectMode:'keyword'}]}])));
 await p.reload();
 async function open(){await p.locator('.book-card[data-id=test]').click();await p.locator('.entry-edit-btn[data-book=test]').click();}
 async function keywords(){return p.evaluate(()=>JSON.parse(localStorage.getItem('phone_worldbooks'))[0].entries[0].keywords)}
 await open(); await p.locator('#edContent').fill('正文更新');await p.locator('#btnEditSave').click();await p.waitForFunction(()=>document.querySelector('#wbToast').textContent.includes('已保存修改'));assert.deepEqual(await keywords(),['[甲乙]','魔法.{1,3}学院']);
 await p.reload();await open();await p.locator('#edKeywords').fill('魔法.{1,3}学院');await p.locator('#btnEditSave').click();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('phone_worldbooks'))[0].entries[0].keywords.length===1);assert.deepEqual(await keywords(),['魔法.{1,3}学院']);
 await p.reload();await open();assert.equal(await p.locator('#edKeywords').inputValue(),'魔法.{1,3}学院');await p.locator('#edKeywords').fill('(a+)+');await p.locator('#btnEditSave').click();await p.waitForFunction(()=>document.querySelector('#wbToast').textContent.includes('正则无效'));assert.deepEqual(await keywords(),['魔法.{1,3}学院']);
});
