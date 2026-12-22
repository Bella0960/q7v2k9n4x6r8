import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import fs from 'node:fs/promises';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const { chromium, webkit, devices } = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const apple = process.env.ENGINE === 'webkit';
const server=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wrap=body=>`<?xml version="1.0"?><w:document xmlns:w="${ns}"><w:body>${body}</w:body></w:document>`;
const valid=wrap('<w:p><w:r><w:t>第一行🙂</w:t></w:r></w:p><w:p/><w:p><w:r><w:t>Second</w:t><w:tab/><w:t>段</w:t><w:br/><w:t>尾</w:t></w:r></w:p><w:del><w:p><w:r><w:t>删除内容</w:t></w:r></w:p></w:del>');
const expected='第一行🙂\n\nSecond\t段\n尾';
function crc32(bytes){let n=0xffffffff;for(const b of bytes){n^=b;for(let k=0;k<8;k++)n=(n>>>1)^((n&1)?0xedb88320:0);}return(n^0xffffffff)>>>0;}
function zip(xml, compression=8) {
  const data=[], directory=[];let offset=0, directorySize=0;
  for(const [filename,text] of [['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],['word/document.xml',xml]]){
    const name=Buffer.from(filename), raw=Buffer.from(text), packed=compression?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(compression,8);local.writeUInt32LE(crc32(raw),14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
    const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(compression,10);c.writeUInt32LE(crc32(raw),16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
    data.push(local,name,packed);directory.push(c,name);offset+=local.length+name.length+packed.length;directorySize+=c.length+name.length;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(2,8);end.writeUInt16LE(2,10);end.writeUInt32LE(directorySize,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...data,...directory,end]);
}
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',acceptDownloads:true});
  const blocked=[];
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():(blocked.push(new URL(r.request().url()).hostname),r.abort()));
  const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  async function tap(locator) {
    if (!apple) return locator.tap();
    await locator.waitFor({state:'attached'});
    await locator.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
    for(let n=0;n<60;n++){
      const pos=await locator.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&(hit===el||el.contains(hit))?{x,y}:null});
      if(pos){await page.touchscreen.tap(pos.x,pos.y);return;}
      await page.waitForTimeout(100);
    }
    throw Error('Expected actual visible touch target');
  }
  await page.addInitScript(()=>{if(!localStorage.getItem('ai_custom_characters'))localStorage.setItem('ai_custom_characters',JSON.stringify([
    {id:'word-1',name:'测试角色甲',persona:'甲的原设定',tone:'甲的原语气',appearanceDescription:'固定外观 & <中文>',styleKeywords:['宋体','冷雾白'],apiKey:'PRIVATE_FAKE_KEY',memory:'PRIVATE_FAKE_MEM',createdAt:1},
    {id:'word-2',name:'测试角色乙',persona:'乙的原设定',createdAt:2}
  ]));});
  await page.goto(server.origin+'/index.html');
  const tile=page.locator('[data-drag="app_characters"]');
  if(!await tile.evaluate(el=>el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth)){
    const i=await tile.evaluate(el=>Number(el.closest('.home-page')?.dataset.page||el.closest('.home-page')?.id.match(/\d+/)?.[0]||0));
    const dot=page.locator('#dots .dot, .page-dots .dot, .page-dot').nth(i);if(await dot.count())await tap(dot);
  }
  await tap(tile);await page.waitForURL('**/worldbook/characters/characters.html*');
  const field=page.locator('#editRolePersona'), input=page.locator('#roleImportFile');
  const editor=async()=>{await tap(page.locator('[data-profile-action="basic"]'));await field.waitFor();};
  await tap(page.locator('.role-slim-bar[data-id="word-1"]'));await editor();
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters')).map(x=>[x.id,x.persona,x.tone]));
  const initial=await stored();
  const upload=async(bytes,name='example.docx')=>input.setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:bytes});
  const value=async(text)=>page.waitForFunction(text=>document.getElementById('editRolePersona').value===text,text);
  const expectedDossier='角色名：\n测试角色甲\n\n人设：\n甲的原设定\n\n语言习惯 / 语气：\n甲的原语气\n\n固定外观：\n固定外观 & <中文>\n\n画风关键词：\n宋体、冷雾白';
  async function downloadFormat(format) {
    const pending=page.waitForEvent('download');
    await tap(page.locator('#btnExportRole'));
    await tap(page.locator('[data-role-export="'+format+'"]'));
    const file=await pending;assert.ok(file.suggestedFilename().endsWith('.'+format));return fs.readFile(await file.path());
  }
  const txt=await downloadFormat('txt');assert.equal(txt.toString('utf8'),expectedDossier);
  assert.ok(!txt.toString('utf8').includes('PRIVATE_FAKE'));
  const docx=await downloadFormat('docx');assert.equal(docx.readUint32LE(0),0x04034b50);
  await upload(docx,'archive.docx');await value(expectedDossier);assert.deepEqual(await stored(),initial);
  await tap(page.locator('#btnExportRole'));await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('尚未保存'));assert.equal(await page.locator('#roleExportDialog').isVisible(),false);
  await upload(zip(valid)); await value(expected); assert.deepEqual(await stored(),initial);
  await upload(Buffer.from('not a Word file'));await page.waitForFunction(()=>document.querySelector('#saveStatus').dataset.state==='error');assert.equal(await field.inputValue(),expected);
  await upload(zip(wrap('<w:p/>')));await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('没有可导入'));assert.equal(await field.inputValue(),expected);
  await upload(zip(wrap('<w:p><w:r><w:t>'+'A'.repeat(30010)+'</w:t></w:r></w:p>')));
  await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('30,000'));assert.equal(await field.inputValue(),expected);
  await upload(Buffer.alloc(8*1024*1024+1));await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('8 MB'));assert.equal(await field.inputValue(),expected);
  const plain='[角色设定]\n中文 & English 🙂\n第二段，烫茶';
  await upload(Buffer.from(plain),'plain.txt');await value(plain);assert.deepEqual(await stored(),initial);
  assert.equal(await page.locator('#editRoleName').inputValue(),'测试角色甲');assert.equal(await page.locator('#editRoleTone').inputValue(),'甲的原语气');
  await upload(Buffer.from(JSON.stringify({name:'未授权',persona:'其他角色'})),'renamed.txt');
  await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('仅支持导入已验证签名'));
  assert.equal(await field.inputValue(),plain);
  const unicode='人设🙂\n第二行';await upload(Buffer.concat([Buffer.from([255,254]),Buffer.from(unicode,'utf16le')]),'utf16.txt');await value(unicode);
  await upload(Buffer.from('\n  '),'empty.txt');await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('没有可导入'));assert.equal(await field.inputValue(),unicode);
  await upload(Buffer.from('A'.repeat(30001)),'long.txt');await page.waitForFunction(()=>document.querySelector('#saveStatus').textContent.includes('30,000'));assert.equal(await field.inputValue(),unicode);
  assert.deepEqual(await stored(),initial);
  page.once('dialog',d=>d.accept());
  await tap(page.locator('#btnCancelEdit'));await editor();await value('甲的原设定');assert.deepEqual(await stored(),initial);
  await upload(zip(valid,0));await value(expected);assert.deepEqual(await stored(),initial);
  await tap(page.locator('#btnSaveRole'));
  await page.waitForFunction(text=>JSON.parse(localStorage.getItem('ai_custom_characters')).find(x=>x.id==='word-1')?.persona===text,expected);
  const result=await stored();assert.ok(result.some(x=>x[0]==='word-2'&&x[1]==='乙的原设定'));assert.ok(result.some(x=>x[0]==='word-1'&&x[2]==='甲的原语气'));
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  console.log('PASS original role editor DOCX, real browser local ZIP/document handling, save/cancel, bad and oversized input, preserving signing,', apple?'WebKit':'Chromium');
} finally { await browser.close();await server.close(); }
