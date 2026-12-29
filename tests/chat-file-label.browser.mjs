import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium, webkit, devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer();
const browser = await (apple ? webkit : chromium).launch({
  executablePath: apple ? process.env.WEBKIT_PATH : process.env.CHROMIUM_PATH
});
try {
  const ctx = await browser.newContext({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'], viewport:{width:390,height:844},
    acceptDownloads:true, reducedMotion:'reduce', serviceWorkers:'block'
  });
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin !== server.origin || u.pathname.startsWith('/api/')) return r.abort();
    return r.continue();
  });
  await ctx.addInitScript(() => {
    if (localStorage.getItem('ai_custom_characters')) return;
    const role = {id:'file-role',name:'文件角色'};
    localStorage.setItem('ai_custom_characters', JSON.stringify([role]));
    localStorage.setItem('phone_groups', JSON.stringify([
      {id:'file-group',name:'文件群',members:[role],userMembership:'joined',settings:{}}
    ]));
  });
  const p = await ctx.newPage();
  const errors = [], actual = [], wanted = [];
  p.on('pageerror', e => errors.push(e.message));
  p.setDefaultTimeout(12000);
  const tickets = p.locator('#chatStream .ticket.file-ticket');
  const overlay = p.locator('#overlay.active');
  async function open(id,type) {
    await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type='+type);
    await p.waitForFunction(id => window.MaoV21Chat?.current()?.id === id, id);
    await p.locator('#p-chat.active').waitFor();
  }
  async function create(name, text) {
    await p.locator('#plusBtn').tap();
    await p.locator('#matrix.active').waitFor();
    await p.locator('#matrixExtra .folder-head').first().tap();
    await p.locator('#matrixExtra button[onclick="matrixAction(2)"]').tap();
    await overlay.getByText('新建文本文件',{exact:false}).tap();
    await p.locator('#v21FileName').fill(name);
    await p.locator('#v21FileText').fill(text);
    await overlay.locator('button.primary').tap();
    await overlay.waitFor({state:'hidden'});
    await tickets.filter({hasText:name}).waitFor();
  }
  async function verify(name, text, expected) {
    const ticket = tickets.filter({hasText:name});
    const label = await ticket.locator('.ticket-foot span').first().innerText();
    await ticket.tap();
    const detail = await overlay.locator('p.sub').innerText();
    assert.equal(await overlay.locator('.chat-file-content').textContent(), text);
    const [download] = await Promise.all([p.waitForEvent('download'), overlay.locator('.chat-file-download').tap()]);
    assert.equal(download.suggestedFilename(), name+'.txt');
    const bytes = await readFile(await download.path());
    assert.deepEqual(bytes, Buffer.from(text));
    console.log(apple?'webkit':'chromium', name, {label,detail,bytes:bytes.length});
    actual.push([name,label,detail]);
    wanted.push([name,expected,expected]);
    await p.keyboard.press('Escape');
    await overlay.waitFor({state:'hidden'});
  }
  for (const [type,name,text,expected] of [
    ['role','单聊文档','中文🙂A','11 B'],
    ['group','群聊文档','界'.repeat(341)+'A','1.0 KB']
  ]) {
    const id = 'file-'+type;
    await open(id,type);
    assert.equal(await tickets.count(), 0);
    await create(name,text);
    await verify(name,text,expected);
    await p.reload();
    await tickets.waitFor();
    await verify(name,text,expected);
    assert.equal(await tickets.count(), 1);
  }
  // Exercise the existing renderer with old attachment metadata. Imported
  // files are never re-encoded, even if a preview has been supplied.
  const legacy = await p.evaluate(() => [0, '12', 1024, 1048576, -1, null, undefined, 'bad', 1.2].map(size => {
    const root = document.createElement('div');
    root.innerHTML = window.chatFileHTML({file:{name:'旧附件',size,kind:'TXT',created:false,text:'内容'}},0);
    return root.querySelector('.ticket-foot span').textContent;
  }));
  assert.deepEqual(legacy,['0 B','12 B','1.0 KB','1.0 MB','--','--','--','--','--']);
  assert.deepEqual(errors, []);
  assert.deepEqual(actual, wanted);
} finally {
  await browser.close();
  await server.close();
}
