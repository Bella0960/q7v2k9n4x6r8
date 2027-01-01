import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium, webkit, devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const server = await startPwaBuiltServer();
const browser = await (apple ? webkit : chromium).launch({
  executablePath: apple ? process.env.WEBKIT_PATH : process.env.CHROMIUM_PATH,
  // Chromium sanitizes non-ASCII download filenames to "download" under a
  // POSIX/C locale; pin a UTF-8 locale so the real filename is observable.
  env: {...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8'}
});
let stage='context';
// Bounded, source-only failure evidence. Do not copy exception messages,
// query strings, document text, filenames or account values into CI logs.
function safeWriterPageError(error,phase,origin){
  const types=new Set(['Error','TypeError','ReferenceError','SyntaxError','RangeError','SecurityError','AbortError','NetworkError','QuotaExceededError','InvalidStateError','NotAllowedError','DOMException']);
  const name=types.has(error?.name)?error.name:'OtherError';
  const message=typeof error?.message==='string'?error.message:'';
  const classification=[
    ['missing-reference',/Can't find variable:|is not defined/],
    ['undefined-object',/undefined is not an object|Cannot read properties of undefined/],
    ['null-object',/null is not an object|Cannot read properties of null/],
    ['not-callable',/is not a function|is not a constructor/],
    ['network-failure',/Load failed|Failed to fetch|NetworkError/],
    ['operation-aborted',/aborted|AbortError/i],
    ['storage-denied',/SecurityError|QuotaExceededError|storage is disabled/i]
  ].find(([,pattern])=>pattern.test(message))?.[0]||'other';
  const frames=[];
  const stack=typeof error?.stack==='string'?error.stack:'';
  for(const line of stack.split('\n').slice(0,20)){
    const match=/(https?:\/\/[^\s)]+):(\d{1,7}):(\d{1,7})/.exec(line);
    if(!match)continue;
    try{
      const url=new URL(match[1]);
      if(url.origin!==origin||!/^\/(?:shared\/js|chat\/v21|assets)\/[A-Za-z0-9_.\/-]{1,150}\.(?:js|mjs|html)$/.test(url.pathname))continue;
      const frame=url.pathname+':'+match[2]+':'+match[3];
      if(!frames.includes(frame))frames.push(frame);
    }catch{}
    if(frames.length>=6)break;
  }
  return {stage:/^[a-z-]{1,36}$/.test(phase)?phase:'unknown',name,classification,frames};
}

try {
  const ctx = await browser.newContext({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'], viewport:{width:390,height:844},
    acceptDownloads:true, reducedMotion:'reduce', serviceWorkers:'block'
  });
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),html=await res.text();return r.fulfill({response:res,body:html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"></script>')});});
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
  p.on('pageerror', e => {
    errors.push(e.message); // Preserve the original hard no-pageerror assertion.
    if(errors.length<=8)console.error('FILE_WRITER_PAGEERROR='+JSON.stringify(safeWriterPageError(e,stage,server.origin)));
  });
  p.setDefaultTimeout(12000);
  const tickets = p.locator('#chatStream .ticket.file-ticket');
  const overlay = p.locator('#overlay.active');
  async function open(id,type) {
    await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type='+type);
    await ready(id);
  }
  async function ready(id) {
    // A restored ticket can appear before the active conversation is ready.
    await p.waitForFunction(id => window.MaoV21Chat?.current()?.id === id &&
      window.__MAO_ACCOUNT_SCOPE__?.ready, id);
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
  async function verify(name, text, expected, id) {
    const stored = await p.evaluate(({name,id})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').find(m=>m.file?.name===name+'.txt')?.file,{name,id});
    assert.equal(stored?.size, Buffer.byteLength(text,'utf8'), 'authoritative stored size must match actual downloaded UTF-8 bytes');
    if(stored.assetId){
      const asset = await p.evaluate(async id=>{
        const url=await window.MaoV21Chat.mediaDataUrl(id);
        return Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer()));
      },stored.assetId);
      assert.deepEqual(Buffer.from(asset),Buffer.from(text),'actual persisted media asset must preserve UTF-8 file bytes');
    }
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
    stage=type+'-open';
    await open(id,type);
    assert.equal(await tickets.count(), 0);
    stage=type+'-create';
    await create(name,text);
    stage=type+'-first-download';
    await verify(name,text,expected,id);
    stage=type+'-reload';
    await p.reload();
    await ready(id);
    await tickets.filter({hasText:name}).waitFor();
    stage=type+'-restored-download';
    await verify(name,text,expected,id);
    assert.equal(await tickets.count(), 1);
    if(type==='group') {
      stage='group-archive';
      // Seed the real old writer path in the already-open conversation:
      // percent data URL passed to repository, UTF-16 size, original text preserved.
      const oldText='旧文档🙂', oldName='已有旧文件';
      const old = await p.evaluate(async ({oldText,oldName})=>{
        const url='data:text/plain;charset=utf-8,'+encodeURIComponent(oldText);
        const rt=window.MaoV21Chat;
        const prepared=await rt.prepareOutgoingMedia(url,'text/plain');
        const file={name:oldName+'.txt',size:oldText.length,kind:'TXT',url,created:true,text:oldText};
        if(prepared?.ok)file.assetId=prepared.assetId;
        const saved=await rt.appendOutgoing({type:'file',...(prepared?.ok?{mid:prepared.mid}:{}),file});
        return {ok:saved?.ok!==false,assetId:file.assetId||''};
      },{oldText,oldName});
      assert.equal(old.ok,true);
      if(old.assetId){
        const raw=await p.evaluate(async id=>Array.from(new Uint8Array(await (await fetch(await window.MaoV21Chat.mediaDataUrl(id))).arrayBuffer())),old.assetId);
        const truncated=Buffer.from(Array.from({length:oldText.length},(_,i)=>oldText.charCodeAt(i)&255));
        assert.ok(Buffer.from(raw).equals(truncated)||Buffer.from(raw).equals(Buffer.from(oldText)));
        console.log('OLD_ASSET_PROOF '+(Buffer.from(raw).equals(truncated)?'truncated':'preserved'));
      }
      await p.evaluate(()=>go('groupSettings'));
      await p.locator('#p-groupSettings.active').waitFor();
      await p.evaluate(()=>go('files'));
      await p.locator('#p-files.active').waitFor();
      const row=p.locator('#p-files .file-row').filter({hasText:name+'.txt'});
      await row.waitFor();
      assert.equal(await row.count(),1);
      assert.equal(await row.locator('.file-meta span').last().innerText(),expected);
      await row.tap();
      await overlay.waitFor();
      assert.equal(await overlay.locator('p.sub').innerText(),expected);
      const [download]=await Promise.all([p.waitForEvent('download'),overlay.locator('.chat-file-download').tap()]);
      assert.equal(download.suggestedFilename(),name+'.txt');
      assert.deepEqual(await readFile(await download.path()),Buffer.from(text));
      await p.keyboard.press('Escape');
      await overlay.waitFor({state:'hidden'});
      stage='group-legacy-download';
      const oldRow=p.locator('#p-files .file-row').filter({hasText:oldName+'.txt'});
      await oldRow.waitFor();
      assert.equal(await oldRow.locator('.file-meta span').last().innerText(),Buffer.byteLength(oldText)+' B');
      await oldRow.tap();
      await overlay.waitFor();
      assert.equal(await overlay.locator('p.sub').innerText(),Buffer.byteLength(oldText)+' B');
      const [oldDownload]=await Promise.all([p.waitForEvent('download'),overlay.locator('.chat-file-download').tap()]);
      assert.equal(oldDownload.suggestedFilename(),oldName+'.txt');
      assert.deepEqual(await readFile(await oldDownload.path()),Buffer.from(oldText));
      const oldRecord=await p.evaluate(({oldName,id})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').find(m=>m.file?.name===oldName+'.txt')?.file,{oldName,id});
      assert.equal(oldRecord.text,oldText);assert.equal(oldRecord.size,oldText.length);assert.equal(oldRecord.assetId||'',old.assetId);
      await p.keyboard.press('Escape');
      await overlay.waitFor({state:'hidden'});
    }
  }
  stage='final-assertions';
  assert.deepEqual(errors, []);
  assert.deepEqual(actual,wanted);
} catch (error) {
  console.error('FILE_WRITER_STAGE='+stage);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
