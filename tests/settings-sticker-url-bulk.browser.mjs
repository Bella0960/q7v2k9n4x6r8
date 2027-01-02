// Real Settings 11 bulk importer → saved library → R21 role picker.
// Run after npm run build (ENGINE=webkit opts into iPhone WebKit).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const server=await startPwaBuiltServer();
const profileDir=apple ? await mkdtemp(join(tmpdir(),'mao-sticker-webkit-')) : null;
const device={...devices[apple ? 'iPhone 13' : 'Pixel 7'],serviceWorkers:'block'};
const browser=apple ? null : await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const context=apple ? await webkit.launchPersistentContext(profileDir,device) : await browser.newContext(device);
try {
  await context.route('**/*', async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.origin) return route.abort();
    if(url.pathname==='/api/accounts/me') return route.fulfill({json:{ok:true,account:{id:'MAO-STICKERTEST01',role:'user',status:'active'}}});
    if(url.pathname.startsWith('/__sticker-test/')){
      return url.pathname.endsWith('lost.png') ? route.fulfill({status:404}) : route.fulfill({contentType:'image/png',body:png});
    }
    return route.continue();
  });
  await context.addInitScript(()=>{
    if(localStorage.getItem('__bulk_sticker_seed')) return;
    localStorage.setItem('__bulk_sticker_seed','1');
    localStorage.setItem('sticker_libraries',JSON.stringify([
      {id:'pack-other',name:'同名贴纸集',stickers:[]},{id:'pack-target',name:'同名贴纸集',stickers:[]}
    ]));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'bulk-role',name:'表情测试角色',persona:'测试预设'},{id:'other-role',name:'另一角色'}]));
  });
  const page=await context.newPage(); page.setDefaultTimeout(12000);
  const settings=server.origin+'/settings/settings.html?page=11';
  const happy=server.origin+'/__sticker-test/happy.png?name=%E7%8C%AB&size=24&tag=hello%27s&value=https%3A%2F%2Fexample.com';
  const happyDesc='开心，《猫》& 微笑';
  const sleep=server.origin+'/__sticker-test/sleep.png', lost=server.origin+'/__sticker-test/lost.png';
  const upload=async ()=>{
    const host=page.locator('[data-v9-page="11"]');
    await page.waitForFunction(()=>window.__V9_MOUNT__?.mounted.includes('11'));
    await host.locator('.library-row').nth(1).click({position:{x:50,y:15}});
    await host.locator('.upload-cell').click();
    return host;
  };
  await page.goto(settings);
  const host=await upload();
  await host.locator('#chooseUrlBulk').click();
  const text=host.locator('#urlBulkInput');
  await text.fill([happyDesc+'：'+happy,'   ','晚安: '+sleep,'重复：'+sleep,'不安全：javascript:alert(1)','坏图：'+lost,'没有分隔符'].join('\n'));
  await host.locator('#urlBulkImport').click();
  const feedback=host.locator('#urlBulkResult');
  await feedback.getByText('已导入 2 张',{exact:false}).waitFor().catch(async ()=>{
    await page.waitForFunction(()=>document.querySelector('[data-v9-page="11"]').shadowRoot.getElementById('urlBulkResult').textContent.startsWith('已导入 2 张'));
  });
  const report=await feedback.textContent();
  assert.match(report,/第 5 行：格式错误/);assert.match(report,/第 6 行：图片无法加载/);assert.match(report,/第 7 行：格式错误/);
  assert.match(report,/重复行已跳过：4/);
  assert.equal(await text.inputValue(),['不安全：javascript:alert(1)','坏图：'+lost,'没有分隔符'].join('\n'));
  const result=await page.evaluate(()=>JSON.parse(localStorage.getItem('sticker_libraries')));
  assert.equal(result[0].stickers.length,0,'same-name library must remain untouched');
  assert.deepEqual(result[1].stickers.map(i=>[i.img,i.desc]),[[happy,happyDesc],[sleep,'晚安']]);
  assert.notEqual(result[1].stickers[0].id,result[1].stickers[1].id);
  await host.locator('#urlBulkAssign').waitFor({state:'visible'});
  await text.fill('已改正：'+server.origin+'/__sticker-test/retry.png');
  await host.locator('#urlBulkImport').click();
  await page.waitForFunction(()=>document.querySelector('[data-v9-page="11"]').shadowRoot.getElementById('urlBulkResult').textContent.startsWith('已导入 1 张'));
  await page.reload();
  const after=await upload();
  await after.locator('#chooseUrl').click();
  await after.locator('#urlInput').fill(server.origin+'/__sticker-test/single.png');
  await after.locator('#urlDesc').fill('单张还在');
  await after.locator('#urlImport').click();
  await after.getByText('单张还在',{exact:true}).waitFor();
  await after.locator('.upload-cell').click();
  const [files]=await Promise.all([page.waitForEvent('filechooser'),after.locator('#chooseLocal').click()]);
  await files.setFiles({name:'legacy.png',mimeType:'image/png',buffer:png});
  await after.locator('#batchDesc').fill('本地相册图片');
  await after.locator('#batchNext').click();
  await after.getByText('本地相册图片',{exact:true}).waitFor();
  await after.locator('.upload-cell').click();
  await after.locator('#chooseStickerRoles').click();
  await after.locator('#stickerRolesList input[value="bulk-role"]').check();
  await page.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.endsWith('chat_sticker_pack_roles_v1_pack-target')){
        Storage.prototype.setItem=set;
        return;
      }
      return set.call(this,key,value);
    };
  });
  await after.locator('#stickerRolesSave').click();
  assert.match(await after.locator('#stickerRolesStatus').textContent(),/保存未成功/);
  assert.equal(await page.evaluate(()=>RoleStickerLibrary.assignedRoles('pack-target')),null);
  await after.locator('#stickerRolesSave').click();
  assert.equal(await after.locator('#stickerRolesStatus').textContent(),'已保存给 1 位角色。');
  await after.locator('#stickerRolesClose').click();
  await page.reload();
  const assigned=await page.evaluate(()=>{
    const api=window.RoleStickerLibrary, libs=JSON.parse(localStorage.getItem('sticker_libraries'));
    return [api.assignedRoles('pack-target'), api.resolveSelected('bulk-role',libs).length, api.resolveSelected('other-role',libs,16,true).length];
  });
  assert.deepEqual(assigned,[['bulk-role'],5,0]);

  await page.goto(server.origin+'/chat/v21/r21.html?id=bulk-role');
  await page.waitForFunction(()=>typeof window.MaoV21Chat?.open==='function');
  await page.evaluate(()=>{window.MaoV21Chat.open({id:'bulk-role',name:'表情测试角色',type:'role'});window.MaoV21Chat.refresh(); window.openChat?.('表情测试角色','role','bulk-role');});
  await page.locator('#p-chat.active').waitFor();
  await page.evaluate(()=>window.extraMatrixAction(2));
  const tile=page.locator('#overlay .chat-sticker-grid img[src*="happy.png"]');
  await tile.waitFor();
  await page.waitForFunction(()=>document.querySelector('#overlay .chat-sticker-grid img[src*="happy.png"]')?.naturalWidth>0);
  await page.locator('#overlay button',{hasText:'[ EDIT ]'}).click();
  await page.locator('#overlay .b1-sticker img[src*="happy.png"]').locator('..').click();
  await page.locator('#v21FormalFavRow').click();
  const isolated=await page.evaluate(({sticker,library})=>{
    const api=window.RoleStickerLibrary, key=api.stickerKey(library.id,sticker.id);
    return [api.has('bulk-role',key),api.has('other-role',key)];
  },{sticker:result[1].stickers[0],library:result[1]});
  assert.deepEqual(isolated,[true,false]);
  await page.locator('#v21FormalStickerBack').click();
  await page.locator('#overlay button',{hasText:'[ 表情测试角色 ]'}).click();
  await page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').first().click();
  await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_bulk-role')||'[]').some(m=>m.type==='sticker' && m.stickerId===id),result[1].stickers[0].id);

  async function verifyStickerPreview(src=happy,caption='[表情]') {
    const selector=src instanceof RegExp?'img[src^="data:image/"]':'img[src*="happy.png"]';
    const button=page.locator('#chatStream button[data-r21-sticker-preview]').filter({has:page.locator(selector)}).first();
    await button.waitFor();
    assert.equal(await button.getAttribute('onclick'),null);
    const inline=button.locator('img');
    const inlineSrc=await inline.getAttribute('src');
    if(src instanceof RegExp)assert.match(inlineSrc,src);else assert.equal(inlineSrc,src);
    assert.equal(await inline.getAttribute('alt'),caption);
    assert.equal(await inline.getAttribute('referrerpolicy'),'no-referrer');
    await button.click();
    const large=page.locator('#overlayContent img.fullphoto');
    await large.waitFor();
    assert.equal(await large.getAttribute('src'),inlineSrc);
    assert.equal(await large.getAttribute('alt'),caption);
    assert.equal(await large.getAttribute('referrerpolicy'),'no-referrer');
    await page.waitForFunction(()=>document.querySelector('#overlayContent img.fullphoto')?.naturalWidth>0);
    await page.locator('#overlayContent button.close').click();
  }
  await verifyStickerPreview();
  await page.evaluate(()=>localStorage.setItem('phone_groups',JSON.stringify([{id:'bulk-group',name:'贴纸群聊',members:[{id:'bulk-role',name:'表情测试角色'}]}])));
  await page.goto(server.origin+'/chat/v21/r21.html?chat=bulk-group&type=group');
  await page.locator('#p-chat.active').waitFor();
  await page.evaluate(()=>window.extraMatrixAction(2));
  await page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').filter({has:page.locator('img[src*="happy.png"]')}).click();
  await page.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_bulk-group')||'[]').some(m=>m.type==='sticker' && m.stickerId===id),result[1].stickers[0].id);
  await verifyStickerPreview();
  await page.evaluate(()=>window.extraMatrixAction(2));
  await page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').filter({has:page.locator('img[src^="data:image/"]')}).click();
  await verifyStickerPreview(/^data:image\/(?:webp|png);base64,/);
  await page.evaluate(caption=>{
    const key='chat_history_bulk-group', messages=JSON.parse(localStorage.getItem(key)||'[]');
    messages.find(i=>i.type==='sticker').text=caption;
    localStorage.setItem(key,JSON.stringify(messages));
  },happyDesc);
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await verifyStickerPreview(happy,happyDesc);


  console.log('PASS',apple?'iPhone WebKit':'Android Chromium','Settings bulk URL, line-level rejection and retry, duplicate/same-name safety, reload, original single import, R21 single/group sticker preview and role-isolated favorite');
} finally {
  await (apple ? context.close() : browser.close());
  if(profileDir)await rm(profileDir,{recursive:true,force:true});
  await server.close();
}
