import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { chromium, webkit } from 'playwright';

const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const port = Number(process.env.WORLDBOOK_IMPORT_PORT || 35423);
const base = 'http://127.0.0.1:' + port;
const chinese = '中文 & English 😊\n第二段，烫茶 / 锟斤拷';

function crc32(bytes){
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i=0; i<8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipDocument(xml, method) {
  const filename=Buffer.from('word/document.xml'), raw=Buffer.from(xml);
  const data=method===8 ? deflateRawSync(raw) : raw;
  const crc=crc32(raw);
  const local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4); local.writeUInt16LE(method,8);
  local.writeUInt32LE(crc,14); local.writeUInt32LE(data.length,18); local.writeUInt32LE(raw.length,22); local.writeUInt16LE(filename.length,26);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6); central.writeUInt16LE(method,10);
  central.writeUInt32LE(crc,16); central.writeUInt32LE(data.length,20); central.writeUInt32LE(raw.length,24); central.writeUInt16LE(filename.length,28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1,8); end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+filename.length,12); end.writeUInt32LE(local.length+filename.length+data.length,16);
  return Buffer.concat([local,filename,data,central,filename,end]);
}
const wordXML = (prefix='w') => `<?xml version="1.0" encoding="UTF-8"?><${prefix}:document xmlns:${prefix}="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><${prefix}:body><${prefix}:p><${prefix}:r><${prefix}:t>中文 &amp; English 😊</${prefix}:t></${prefix}:r></${prefix}:p><${prefix}:p><${prefix}:r><${prefix}:t>第二段，烫茶 / 锟斤拷</${prefix}:t></${prefix}:r></${prefix}:p></${prefix}:body></${prefix}:document>`;
test('worldbook imports DOCX and Chinese text correctly through real picker', async t => {
  const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore'});
  t.after(()=>server.kill());
  for (let i=0;i<100;i++){try{if((await fetch(base+'/worldbook/worldbook/worldbook.html')).ok)break}catch{} await new Promise(r=>setTimeout(r,100))}
  const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']}:{headless:true});
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  await page.route(/\/api\/|openai|deepseek|minimax|anthropic|chat\/completions/i,r=>r.abort());
  await page.goto(base+'/worldbook/worldbook/worldbook.html');
  // Seed a pre-existing book without importing external data.
  await page.evaluate(()=>localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'original',title:'原有书',content:'不要改变',scope:'global'}])));
  await page.reload();
  const fixed = '中文，烫茶 / 锟斤拷';
  const utf16=Buffer.from(chinese,'utf16le');
  const cases=[
    ['stored.docx',zipDocument(wordXML(),0),chinese],
    ['deflated.docx',zipDocument(wordXML('v'),8),chinese],
    ['utf8.txt',Buffer.from(chinese),chinese],
    ['utf8bom.txt',Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(chinese)]),chinese],
    ['utf16le.txt',Buffer.concat([Buffer.from([0xff,0xfe]),utf16]),chinese],
    ['utf16be.txt',Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from(utf16).swap16()]),chinese],
    // GB18030 fixture: explicit GBK-compatible byte pairs, independent of browser decoder.
    ['gb18030.txt',Buffer.from('d6d0cec4a3acccccb2e8202f20efbfbdefbfbd','hex'),fixed],
  ];
  async function books(){return page.evaluate(()=>JSON.parse(localStorage.getItem('phone_worldbooks')))}
  for (let i=0;i<cases.length;i++){
    const [name,buffer,expected]=cases[i];
    const title=name.replace(/\.[^.]+$/,'');
    await page.locator('#importInput').setInputFiles({name,mimeType:name.endsWith('.docx')?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'text/plain',buffer});
    await page.waitForFunction(title=>JSON.parse(localStorage.getItem('phone_worldbooks')).some(b=>b.title===title),title);
    const list=await books(), row=list.find(b=>b.title===title);
    assert.equal(list.length,i+2);
    assert.equal(row.content,expected);
    assert.equal(row.entries[0].content,expected);
  }
  const before=await books();
  for (const [name,buffer] of [['broken.docx',Buffer.from('bad ZIP')],['brokenxml.docx',zipDocument('<fake>oops</fake>',0)],['invalidutf8.docx',zipDocument(Buffer.from([0xef,0xbb,0xbf,0xff]),8)],['invalid.txt',Buffer.from([0xef,0xbb,0xbf,0xff])]]) {
    await page.locator('#importInput').setInputFiles({name,mimeType:'application/octet-stream',buffer});
    await page.waitForFunction(()=>/解析失败|导入失败/.test(document.getElementById('wbToast').textContent));
    assert.deepEqual(await books(),before);
  }
  await page.reload();
  assert.deepEqual(await books(),before);
  // Actual editor shows the same characters after refresh.
  const stored=before.find(b=>b.title==='stored');
  await page.locator('.book-card[data-id="'+stored.id+'"]').click();
  await page.locator('.entry-edit-btn[data-book="'+stored.id+'"]').click();
  assert.equal(await page.locator('#edContent').inputValue(),chinese);
});
