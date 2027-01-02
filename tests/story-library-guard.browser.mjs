import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try {
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await ctx.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const page=await ctx.newPage(),messages=[];
 page.setDefaultTimeout(8000);
 page.on('dialog',async d=>{messages.push(d.message());await d.accept()});
 await page.goto(server.origin+'/games/story-create.html');
 const key='maomao_story_custom';
 await page.evaluate(k=>localStorage.setItem(k,'{bad'),key);
 await page.locator('#f_title').fill('夜航');
 await page.locator('#npcName2').fill('小星');
 await page.locator('#scSpeaker1').selectOption('npc2');
 await page.locator('#scText1').fill('测试台词');
 await page.locator('#choices1 .chText').fill('继续');
 await page.locator('#choices1 .chNext').selectOption('2');
 const save=page.getByRole('button',{name:'保存剧本'});
 await save.tap();
 assert.match(messages.at(-1),/未覆盖/);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'{bad');
 await page.evaluate(k=>localStorage.setItem(k,'{}'),key);
 const png=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=1500;c.height=750;
   const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,750,750);
   return c.toDataURL().split(',')[1];
 });
 await page.locator('#npc2 input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.locator('#av2 img').waitFor();
 await page.evaluate(k=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(name,value){
     if(name.endsWith(k)){Storage.prototype.setItem=set;throw new DOMException('full','QuotaExceededError');}
     return set.call(this,name,value);
   };
 },key);
 await save.tap();
 assert.match(messages.at(-1),/未保存/);
 assert.equal(await page.locator('#scText1').inputValue(),'测试台词');
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'{}');
 await save.tap();
 await page.waitForURL('**/games/story.html');
 const meta=await page.evaluate(k=>Object.values(JSON.parse(localStorage.getItem(k)))[0].meta,key);
 assert.equal(meta.charsName.npc2,'小星');
 assert.equal(meta.charsName.npc1,undefined);
 assert.deepEqual(await page.evaluate(async src=>{
   const img=new Image();img.src=src;await img.decode();return [img.width,img.height];
 },meta.charsImg.npc2),[640,320]);
 await page.locator('.book-card').filter({hasText:'夜航'}).tap();
 if(await page.locator('#nameModal').isVisible()){
   await page.locator('#nameInput').fill('玩家');
   await page.locator('#nameModal button').filter({hasText:/确认|开始|确定/}).first().tap();
 }
 await page.locator('#speaker').getByText('小星').or(page.locator('#speaker').filter({hasText:'小星'})).first().waitFor();
 assert.equal(await page.locator('.sprite-name').innerText(),'小星');
 console.log('PASS story guard, retry, portrait and speaker',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
