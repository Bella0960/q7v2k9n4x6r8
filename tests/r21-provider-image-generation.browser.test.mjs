import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

test('Settings and R21 accept decoded provider images, preserve text and never save corrupt or failed results', {timeout:85000}, async () => {
  const server=await startPwaBuiltServer({root:process.env.IMAGE_TEST_DIST || 'dist'});
  const origin=server.origin, apiBase=origin+'/__image-fixture/v1',imageEndpoint=origin+'/__image-fixture/render';
  const chatModel='fixture-chat-model',imageModel='fixture-image-model',roleId='fixture-image-role';
  const appearance='墨蓝短发、翠绿色眼睛、米白风衣',style='彩纸, 自然光';
  const scene='A red paper umbrella rests on a cobalt windowsill under soft light.';
  const failureClaim='照片已经发送。', neutral='窗边起风了。';
  const syntheticKey='local-synthetic-image-key';
  const counts={images:0,chat:0,downloads:0};
  const imageRequests=[],textRequests=[],errors=[];
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
    const context=await browser.newContext({viewport:{width:411,height:818},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    let png,jpeg,scenario='png';
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url()),req=route.request();
      if(u.origin!==origin)return route.abort();
      if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'MAO-IMAGEAUDIT001',role:'user',status:'active'}}});
      if(!u.pathname.startsWith('/__image-fixture/'))return route.continue();
      if(u.pathname.endsWith('/picture.jpg')){
        counts.downloads++;
        assert.equal(req.headers()['authorization'],undefined,'provider auth must not be sent to a returned image URL');
        return route.fulfill({contentType:'image/jpeg',body:scenario==='bad-url'?Buffer.from('not an image'):jpeg});
      }
      const body=req.postDataJSON(), auth=req.headers()['authorization']==='Bearer '+syntheticKey;
      if(u.pathname==='/__image-fixture/render'){
        counts.images++;
        imageRequests.push({body,auth,path:u.pathname});
        if(['quota','rate','unclassified'].includes(scenario)){
          const code={quota:'insufficient_quota',rate:'rate_limit_exceeded',unclassified:'unknown_limit'}[scenario];
          return route.fulfill({status:429,json:{error:{code,message:'private provider body must not render'}}});
        }
        if(scenario==='jpeg'||scenario==='bad-url'){
          return route.fulfill({json:{data:[{url:origin+'/__image-fixture/picture.jpg'}]}});
        }
        const bytes=scenario==='bad-base64'?Buffer.from('not an image'):png;
        return route.fulfill({json:{data:[{b64_json:bytes.toString('base64'),mime_type:'image/png'}]}});
      }
      if(u.pathname==='/__image-fixture/v1/chat/completions'){
        counts.chat++;
        textRequests.push({body,auth});
        if(body.stream===false)return route.fulfill({json:{choices:[{message:{content:scene}}]}});
        const result=neutral+failureClaim+'\n'+JSON.stringify({type:'photo',text:'窗边的纸伞'});
        return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:result}}]})+'\n\ndata: [DONE]\n\n'});
      }
      return route.fulfill({status:404});
    });
    await context.addInitScript(({origin,apiBase,chatModel,roleId,syntheticKey})=>{
      if(location.origin!==origin||localStorage.getItem('__local_image_seed'))return;
      localStorage.setItem('__local_image_seed','1');
      const profile={id:'fixture-active',name:'合成预设',provider:'custom',baseUrl:apiBase,apiKey:syntheticKey,model:chatModel};
      localStorage.setItem('api_profiles_v1',JSON.stringify([profile]));
      localStorage.setItem('api_active_profile',profile.id);
      localStorage.setItem('api_settings',JSON.stringify(profile));
      localStorage.setItem('ai_custom_characters',JSON.stringify([{id:roleId,name:'合成测试角色',persona:'本机图片流程夹具'}]));
      localStorage.setItem('chat_history_'+roleId,JSON.stringify([{mid:'fixture-start',role:'assistant',type:'text',text:'合成对话前情。',time:Date.now()-500}]));
    },{origin,apiBase,chatModel,roleId,syntheticKey});
    const page=await context.newPage();
    page.setDefaultTimeout(9500);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/index.html');
    const pictures=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=16;canvas.height=12;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#e27a16';ctx.fillRect(0,0,8,12);
      ctx.fillStyle='#2859bd';ctx.fillRect(8,0,8,12);
      return ['image/png','image/jpeg'].map(format=>canvas.toDataURL(format,1).split(',')[1]);
    });
    [png,jpeg]=pictures.map(x=>Buffer.from(x,'base64'));
    // Settings lives on a different horizontal desktop page. Let the
    // real page selector settle, then tap the visible app rather than rely
    // on the browser's automatic scroll-into-view during scroll snap.
    const settingsTile=page.locator('.app-tile[data-name="设置"]').first();
    const settingsPage=await settingsTile.evaluate(el=>el.closest('.home-page')?.dataset.page);
    assert.ok(settingsPage!=null,'settings belongs to a desktop page');
    const settingsDot=page.locator('.page-dots .dot[data-page="'+settingsPage+'"]');
    if(!(await settingsDot.getAttribute('class')).split(/\s+/).includes('active'))await settingsDot.tap();
    await page.waitForFunction(()=>{
      const el=document.querySelector('.app-tile[data-name="设置"]');
      if(!el)return false;
      const r=el.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
        el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    });
    await settingsTile.tap();
    await page.waitForURL(/settings\/settings\.html$/);
    await page.locator('.lp-item[data-idx="1"]').press('Shift+Enter');
    await page.getByRole('button',{name:/角色生图与图库/}).click();
    const settings=page.locator('#sub-role-images.active');
    await settings.locator('#imageRoleSelect option[value="'+roleId+'"]').waitFor({state:'attached'});
    await settings.locator('#imageAppearance').fill(appearance);
    await settings.locator('#imageStyle').fill(style);
    await settings.locator('#imageModel').fill(imageModel);
    await settings.locator('#imageEndpoint').fill(imageEndpoint);
    await settings.locator('#roleImageSave').click();
    await page.waitForFunction(({imageModel,imageEndpoint})=>JSON.parse(localStorage.api_profiles_v1||'[]').some(p=>
      p.id==='fixture-active'&&p.imageModel===imageModel&&p.imageEndpoint===imageEndpoint),{imageModel,imageEndpoint});
    assert.deepEqual(counts,{images:0,chat:0,downloads:0});

    await page.goto(origin+'/index.html');
    await page.locator('[data-drag="app_chat"]').click();
    await page.waitForURL(/chat\/v21\/home\.html$/);
    await page.locator('#conversationList .conversation').filter({hasText:'合成测试角色'}).click();
    await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id,roleId);
    const rows=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),roleId);
    const cards=page.locator('#chatStream .msg .paperpic .photo');
    async function send(text) {
      await page.waitForFunction(id=>!window.MaoV21Chat.isBusy(id),roleId);
      const before=(await rows()).length;
      await page.locator('#messageInput').fill(text);
      await page.locator('#p-chat .composer button.send').click();
      await page.waitForFunction(({id,before,text})=>{
        const rows=JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').slice(before);
        const terminal=rows.some(m=>m.type==='image'&&m.photoAssetId)||rows.some(m=>m.type==='sys'&&/图片未执行/.test(m.text||''));
        return rows.some(m=>m.role==='user'&&m.text===text)&&terminal&&!window.MaoV21Chat.isBusy(id);
      },{id:roleId,before,text});
      const turn=(await rows()).slice(before);
      assert.equal(turn.filter(m=>m.role==='user'&&m.text===text).length,1,'one user message per send');
      return turn;
    }
    async function pixels(index,phase) {
      // A media repaint replaces the entire row. Snapshot the painted URL
      // in the same DOM read that satisfies the wait, even with rAF paused.
      const painted=await page.waitForFunction(i=>{
        const el=document.querySelectorAll('#chatStream .msg .paperpic .photo')[i];
        const bg=el?.style.backgroundImage;
        return bg?.includes('data:image/') && bg;
      },index,{timeout:30000,polling:100}).catch(error=>{
        throw new Error('Image paint failed: '+phase,{cause:error});
      });
      try {
        return await painted.evaluate(async bg=>{
          const url=/url\(["']?([^"')]+)["']?\)/.exec(bg)?.[1];
          const img=new Image();img.src=url;await img.decode();
          const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
          const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
          return {format:url.split(';')[0],width:canvas.width,height:canvas.height,
            left:[...ctx.getImageData(1,1,1,1).data],right:[...ctx.getImageData(14,1,1,1).data]};
        });
      } finally {
        await painted.dispose();
      }
    }
    const footprint=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('maomao-assets',3);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,names=['assets','blobs','refs','image_records'];
        const tx=db.transaction(names,'readonly'),out={};
        for(const name of names){
          const count=tx.objectStore(name).count();
          count.onsuccess=()=>{out[name]=count.result;};
        }
        tx.oncomplete=()=>{db.close();resolve(out);};
        tx.onerror=()=>{db.close();reject(tx.error);};
      };
    }));

    const successPng=await send('发张照片给我');
    assert.equal(successPng.filter(m=>m.role==='assistant'&&m.type==='image'&&m.photoAssetId).length,1);
    const pngLook=await pixels(0,'png-send');
    assert.deepEqual(pngLook,{format:'data:image/png',width:16,height:12,left:[226,122,22,255],right:[40,89,189,255]});
    assert.deepEqual(counts,{images:1,chat:2,downloads:0});
    assert.equal(imageRequests[0].path,'/__image-fixture/render');
    assert.equal(imageRequests[0].body.model,imageModel);
    assert.match(imageRequests[0].body.prompt,new RegExp(appearance+'[\\s\\S]*'+scene));
    assert.ok(imageRequests[0].auth && textRequests.every(r=>r.auth&&r.body.model===chatModel));
    const pngAssets=await footprint();
    assert.equal(pngAssets.image_records,1);
    assert.equal(pngAssets.blobs,1);
    await page.reload();
    assert.deepEqual(await pixels(0,'png-reload'),pngLook);
    assert.deepEqual(counts,{images:1,chat:2,downloads:0},'reload must read saved bytes, not generate again');
    assert.deepEqual(await footprint(),pngAssets);

    scenario='jpeg';
    const successJpeg=await send('给我拍张自拍');
    assert.equal(successJpeg.filter(m=>m.type==='image').length,1);
    const jpegLook=await pixels(1,'jpeg-send');
    assert.equal(jpegLook.format,'data:image/jpeg');
    assert.deepEqual([jpegLook.width,jpegLook.height],[16,12]);
    assert.ok(jpegLook.left[0]>200&&jpegLook.right[2]>160,'both native decoder pixel regions are visible');
    assert.equal(counts.downloads,1);
    const full=await footprint();
    assert.equal(full.image_records,2);
    assert.equal(full.blobs,2);
    for (const [kind,command,reason] of [
      ['bad-base64','给我发一张图片',/图片损坏或无法打开/],
      ['bad-url','请发一张照片给我',/图片损坏或无法打开/],
      ['quota','发张自拍给我',/额度不足/],
      ['rate','帮我拍一张照片',/请求太频繁/],
      ['unclassified','现在给我发张图片',/未说明是限流还是额度不足/]
    ]) {
      scenario=kind;
      const before={...counts};
      const failed=await send(command);
      assert.equal(counts.images,before.images+1,'no hidden provider retry: '+kind);
      assert.equal(counts.chat,before.chat+2,'one action and its scene request: '+kind);
      assert.equal(failed.filter(m=>m.type==='image').length,0,kind);
      assert.equal(failed.filter(m=>m.type==='sys'&&/图片未执行/.test(m.text)).length,1,kind);
      assert.match(failed.find(m=>m.type==='sys').text,reason,kind);
      assert.ok(failed.some(m=>m.role==='assistant'&&m.text?.includes(neutral)),kind+' preserves unrelated text');
      assert.ok(failed.every(m=>!m.text?.includes(failureClaim)&&!m.text?.includes('private provider body')),kind);
      assert.deepEqual(await footprint(),full,kind+' writes no media records or references');
    }
    async function restoreHistory() {
      await page.reload();
      await page.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id &&
        document.querySelectorAll('#p-chat.active #chatStream .msg .paperpic .photo').length===2,roleId);
      await cards.nth(0).waitFor({state:'attached'});
    }
    const requestsBeforeReload={...counts}, historyBeforeReload=await rows();
    const firstStoredId=successPng.find(m=>m.type==='image'&&m.photoAssetId).photoAssetId;
    await page.addInitScript(firstId=>{
      window.__firstStoredImageBlobReads=0;
      const actual=IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get=function(key){
        if(this.name==='blobs'&&this.transaction.db.name==='maomao-assets'&&key===firstId)window.__firstStoredImageBlobReads++;
        return actual.apply(this,arguments);
      };
    },firstStoredId);
    await restoreHistory();
    // History is restored at the latest message. Offscreen assets are deliberately
    // not decoded until the reader scrolls back; never eagerly load all history.
    const firstPosition=await cards.nth(0).evaluate(el=>{
      const row=el.getBoundingClientRect(),stream=el.closest('#chatStream'),box=stream.getBoundingClientRect();
      const overscan=Math.min(300,stream.clientHeight*.4);
      return {outside:row.bottom<box.top-overscan||row.top>box.bottom+overscan,painted:el.style.backgroundImage.includes('data:image/')};
    });
    assert.equal(firstPosition.outside,true,'the long fixture must place its first stored image outside the preload window');
    assert.equal(firstPosition.painted,false,'offscreen image stays deferred until a real scroll');
    assert.equal(await page.evaluate(()=>window.__firstStoredImageBlobReads),0,'no offscreen read of the first stored blob');
    await cards.nth(0).scrollIntoViewIfNeeded();
    assert.deepEqual(await pixels(0,'png-scroll'),pngLook);
    await cards.nth(1).scrollIntoViewIfNeeded();
    assert.deepEqual(await pixels(1,'jpeg-scroll'),jpegLook);
    assert.ok(await page.evaluate(()=>window.__firstStoredImageBlobReads>0),'revealing the image reads its original blob from storage');
    assert.deepEqual(await rows(),historyBeforeReload,'revealing stored pixels must not alter the persisted history');
    assert.deepEqual(counts,requestsBeforeReload,'scrolling stored images must not contact either provider or re-download the JPEG');
    assert.equal(await cards.count(),2);
    assert.deepEqual(await footprint(),full);

    // A visible card must load even when the page delivers no animation
    // frame (starved or occluded rendering): scroll hydration may not
    // depend on requestAnimationFrame alone.
    await restoreHistory();
    await page.evaluate(()=>{window.__rafOrig=window.requestAnimationFrame;window.requestAnimationFrame=()=>999999;});
    try {
      await cards.nth(0).scrollIntoViewIfNeeded();
      assert.deepEqual(await pixels(0,'png-no-frame'),pngLook,'visible stored image loads without an animation frame');
    } finally {
      await page.evaluate(()=>{window.requestAnimationFrame=window.__rafOrig;delete window.__rafOrig;});
    }
    assert.deepEqual(counts,requestsBeforeReload,'frame-starved reveal must not contact either provider');

    // The manual Settings generator shares the same image API and persistence gate.
    await page.goto(origin+'/settings/settings.html?page=02&sub=role-images');
    await settings.locator('#imageRoleSelect option[value="'+roleId+'"]').waitFor({state:'attached'});
    scenario='bad-base64';
    await settings.locator('#roleImageGenerate').click();
    await settings.locator('#roleImageStatus').filter({hasText:'图片损坏或无法打开'}).waitFor();
    assert.deepEqual(await footprint(),full);
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await server.close();
  }
});
