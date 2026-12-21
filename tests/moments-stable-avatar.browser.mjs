// Formal R21 Moments from both live links; no model or external image requests.
import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=apple ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
 for(const route of ['/chat/v21/r21.html?page=moments','/chat/moments/moments.html']){
  const requests=[];
  const page=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  await page.route('**/*', async interceptor=>{
    const url=new URL(interceptor.request().url());
    if(url.origin!==server.origin)return interceptor.abort();
    if(url.pathname==='/api/accounts/me')return interceptor.fulfill({json:{ok:true,account:{id:'MAO-MOMENTQA001',role:'user',status:'active'}}});
    if(url.pathname.startsWith('/__moment-test/')){
      requests.push(url.pathname);
      const color=url.pathname.endsWith('me.svg')?'#555':'#999';
      return interceptor.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="'+color+'"/></svg>'});
    }
    return interceptor.continue();
  });
  await page.addInitScript(origin=>{
    if(localStorage.getItem('__stable_moment_fixture'))return;
    localStorage.setItem('__stable_moment_fixture','1');
    const me=origin+'/__moment-test/me.svg', role=origin+'/__moment-test/role.svg';
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本机作者',avatar:me}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-stable',name:'另一位作者',avatar:role}]));
    localStorage.setItem('moments',JSON.stringify([
      {id:'post-me',authorId:'me',author:'本机作者',avatar:me,content:'第一条合成动态',time:2,liked:false,likes:0,commentList:[{id:'original-comment',authorId:'role-stable',authorName:'另一位作者',content:'已有评论'}]},
      {id:'post-other',authorId:'role-stable',author:'另一位作者',avatar:role,content:'第二条合成动态',time:1,liked:false,likes:0,commentList:[]}
    ]));
  },server.origin);
  await page.goto(server.origin+route);
  await page.waitForURL(url=>url.pathname==='/chat/v21/r21.html'&&url.searchParams.get('page')==='moments');
  const first=page.locator('#postList .timeline-item').filter({hasText:'第一条合成动态'});
  const second=page.locator('#postList .timeline-item').filter({hasText:'第二条合成动态'});
  const author=first.locator('.author .photo');
  const other=second.locator('.author .photo');
  await page.waitForFunction(()=>[...document.querySelectorAll('#postList .author .photo')].filter(el=>getComputedStyle(el).backgroundImage.includes('/__moment-test/')).length===2);
  async function avatarPixels(locator){
    const png=await locator.screenshot({animations:'disabled'});
    return page.evaluate(async base64=>{
      const image=new Image();image.src='data:image/png;base64,'+base64;
      await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      return [0.35,0.5,0.65].flatMap(n=>Array.from(ctx.getImageData(Math.floor(image.width*n),Math.floor(image.height*0.5),1,1).data));
    },png.toString('base64'));
  }
  const pixel=await avatarPixels(author);
  const otherPixel=await avatarPixels(other);
  assert.notDeepEqual(pixel,otherPixel,'fixture avatars must actually paint as distinct colors');
  const initialRequests=requests.length;
  const original=await page.evaluateHandle(()=>Array.from(document.querySelectorAll('#postList .author .photo')));
  const originalCss=await original.evaluate(nodes=>nodes.map(el=>getComputedStyle(el).backgroundImage));
  async function unchanged(reason){
    const reachable=await original.evaluate(nodes=>{
      const current=Array.from(document.querySelectorAll('#postList .author .photo'));
      return nodes.map((el,i)=>({connected:el.isConnected,same:el===current[i],css:getComputedStyle(current[i]).backgroundImage}));
    });
    assert.deepEqual(reachable,originalCss.map(css=>({connected:true,same:true,css})),reason);
    assert.equal(requests.length,initialRequests,'unchanged avatar URLs are not re-requested');
  }
  for(const label of ['已赞','赞','已赞']){
    const button=first.locator('.momentbar button').first();
    await button.click();
    assert.equal(await button.textContent(),'[ '+label+' ]');
    await unchanged('repeated toggle never replaces an author/avatar');
  }
  await first.locator('.momentbar [data-fold]').click();
  const editor=first.getByRole('textbox',{name:'评论'}),editorNode=await editor.elementHandle();
  await first.locator('[data-comment-index="0"]').click();
  assert.match(await first.locator('.b3-reply-draft').innerText(),/另一位作者/);
  assert.ok(await editorNode.evaluate(el=>el.isConnected&&document.activeElement===el));
  await unchanged('starting reply retains author and its editor');
  await first.locator('.b3-reply-draft button').click();
  await unchanged('canceling reply keeps the same author');
  await first.locator('[data-comment-index="0"]').click();
  await editor.fill('带回复的新评论');
  await editor.press('Enter');
  await first.locator('[data-comment-index="1"]').filter({hasText:'带回复的新评论'}).waitFor();
  assert.ok(await editorNode.evaluate(el=>el.isConnected&&document.activeElement===el&&el.value===''));
  await unchanged('saving reply reuses focus, author and adjacent author');
  await editor.fill('第二条本机评论');
  await editor.press('Enter');
  await first.locator('[data-comment-index="2"]').filter({hasText:'第二条本机评论'}).waitFor();
  await unchanged('saving consecutive comments keeps avatars painted');
  assert.deepEqual(await avatarPixels(author),pixel);
  assert.deepEqual(await avatarPixels(other),otherPixel);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(m=>m.id==='post-me'));
  assert.equal(saved.likes,1);
  assert.equal(saved.commentList[1].replyToId,'original-comment');
  assert.equal(saved.commentList[2].replyToId,undefined);
  await page.close();
 }
 console.log('PASS',apple?'iPhone WebKit':'Android Chromium','both Moments links, repeated likes and replies, exact avatar DOM/pixels/requests and input focus');
} finally { await browser.close(); await server.close(); }
