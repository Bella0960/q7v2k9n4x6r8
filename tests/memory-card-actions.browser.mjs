import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium, webkit} from 'playwright';

const server = await createServer({server:{host:'127.0.0.1',port:4658},logLevel:'silent'});
await server.listen();
let browser;
try {
  browser = await (process.env.ENGINE === 'webkit' ? webkit.launch() :
    chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined}));
  for (const route of ["worldbook/memory/memory.html","memory-space/memory-original-plus-v5.html"]) {
  const page = await browser.newPage({viewport:{width:411,height:818}});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  const home = server.resolvedUrls.local[0];
  await page.route('**/*', r => r.request().url().startsWith(home) ? r.continue() : r.abort());
  await page.goto(home+'diary/diary-v19-hidden-functions-v4.html');
  await page.evaluate(()=>{
    localStorage.ai_custom_characters = JSON.stringify([{id:'a',name:'甲'}]);
    localStorage.phone_current_contact = 'a';
    localStorage.chat_memories_a = JSON.stringify(['旧约定','原计划','其他角色','另一天'].map((content,i)=>({
      id:String(i+1),content,status:i===1?'fixed':'confirmed',source:'daily-summary',
      episodeDay:i===3?'2026-12-21':'2026-12-22',roleId:i===2?'b':'a'
    })));
  });
  await page.goto(home+route+'?id=a');
  async function action(label) {
    await page.locator('.mem-block.active .mao-record-trigger').click();
    await page.locator('#maoRecordOps button').filter({hasText:label}).click();
  }
  const read = () => page.evaluate(()=>PhoneStorage.getMemories('a').map(m=>[m.content,m.status]));
  await action('EDIT');
  const inputs = page.locator('#modal textarea');
  assert.equal(await inputs.count(),2);
  await inputs.first().fill('新约定');
  await inputs.last().fill('新计划');
  await page.click('#confirm');
  await page.reload();
  assert.deepEqual((await read()).slice(0,2),[['新约定','confirmed'],['新计划','fixed']]);
  await action('DELETE');
  await page.evaluate(()=>{
    const rows = PhoneStorage.getMemories('a');
    rows[0].content='其他页面更新';
    PhoneStorage.saveMemories('a',rows);
  });
  await page.click('#confirm');
  assert.equal((await read()).length,4);
  await page.reload();
  await action('DELETE');
  await page.click('#confirm');
  await page.reload();
  assert.deepEqual(await read(),[['其他角色','confirmed'],['另一天','confirmed']]);
  assert.deepEqual(await page.evaluate(()=>MemoryRecall.getMemories('a')
    .filter(m=>MemoryRecall.dailyScoped(m,'a')).map(m=>MemoryRecall.dailyRecallText(m,'新计划'))),['另一天']);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(route,'memory card edit, stale delete, reload, scoped recall passed');
  }
} finally {
  await browser?.close();
  await server.close();
}
