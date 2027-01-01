/**
 * 一次性诊断探针（diagnose Phase 3/4）：验证"导入中途后续库真实写事务失败时回滚"假设。
 * 用真实 Chromium + 原生 IndexedDB，不 mock 被测函数、不用源码提取、不用假返回值。
 *
 * 故障注入：保持实际导出包与其完整校验和不变。在目标库写入
 * 合法备份行时，对真实 IndexedDB 事务仅 abort 一次，确认真实回滚。
 * 场景 A：第4库(reading-library)的 books 失败 → 验证跨库回滚 + localStorage 回滚 + 恢复点保留。
 * 场景 B：第4库的 comments(第2个 store)失败，books(第1个 store)已提交 → 验证同库前序 store 是否回滚。
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8957;
const BASE = 'http://127.0.0.1:' + PORT;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};

function startServer() {
  return new Promise(res => {
    const server = createServer(async (req, resp) => {
      try {
        let rel = decodeURIComponent((req.url || '/').split('?')[0]);
        if (rel === '/') rel = '/index.html';
        let path = normalize(resolve(ROOT, '.' + rel));
        if (!path.startsWith(ROOT)) { resp.writeHead(403); resp.end(); return; }
        let info;
        try { info = await stat(path); } catch { resp.writeHead(404); resp.end(); return; }
        if (info.isDirectory()) path = resolve(path, 'index.html');
        resp.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
        resp.end(await readFile(path));
      } catch (e) { resp.writeHead(500); resp.end(String(e)); }
    });
    server.listen(PORT, '127.0.0.1', () => res(server));
  });
}

const SEED = {
  localStorage: {
    chat_history_role_a: JSON.stringify([{ role: 'user', type: 'text', text: '合成消息', time: 1700000000000, mid: 'seed_m1' }]),
    phone_current_contact: 'role_a',
    settings_statusbar: '1'
  },
  idb: [
    { db: 'maomao-moments-cover', version: 1, stores: [{ name: 'covers', keyPath: null, rows: [
      { key: 'cover_role_a', value: { roleId: 'role_a', title: '合成封面', bytes: 'cover-bytes' } }
    ] }] },
    { db: 'maomao-media-store', version: 2, stores: [
      { name: 'wallpapers', keyPath: null, rows: [ { key: 'wp_home', value: { name: '合成壁纸', text: 'wallpaper-bytes' } } ] },
      { name: 'audio', keyPath: 'id', rows: [ { id: 'track_1', name: '合成曲目', __blobText: 'AUDIO_BYTES_\u0000\u0001\u00ff_end' } ] }
    ] },
    { db: 'maomao_diary_photo_store_v1', version: 1, stores: [{ name: 'photos', keyPath: 'key', rows: [
      { key: 'photo_1', data: 'photo-bytes-1', note: '合成照片' }
    ] }] },
    { db: 'maomao-reading-library', version: 2, stores: [
      { name: 'books', keyPath: 'id', rows: [ { id: 'book_1', title: '合成书' } ] },
      { name: 'comments', keyPath: 'id', rows: [ { id: 'cmt_1', text: '合成评论' } ] },
      { name: 'reader_fonts', keyPath: 'id', rows: [] }
    ] }
  ]
};

function seedInitScript(seed) {
  return `(function(){try{
    if(window.sessionStorage.getItem('__diag_seeded')==='1')return;
    window.sessionStorage.setItem('__diag_seeded','1');
    var LS=${JSON.stringify(seed.localStorage)};
    for(var k in LS){if(window.localStorage.getItem(k)===null)window.localStorage.setItem(k,LS[k]);}
    var IDB=${JSON.stringify(seed.idb)};
    IDB.forEach(function(spec){
      var req=indexedDB.open(spec.db,spec.version);
      req.onupgradeneeded=function(){var db=req.result;spec.stores.forEach(function(s){
        if(!db.objectStoreNames.contains(s.name))db.createObjectStore(s.name,s.keyPath?{keyPath:s.keyPath}:{});
      });};
      req.onsuccess=function(){
        var db=req.result;
        var tx=db.transaction(spec.stores.map(function(s){return s.name;}),'readwrite');
        spec.stores.forEach(function(s){
          var os=tx.objectStore(s.name);
          s.rows.forEach(function(r){
            var row=Object.assign({},r);
            if(Object.prototype.hasOwnProperty.call(row,'__blobText')){row.blob=new Blob([row.__blobText],{type:'audio/mpeg'});delete row.__blobText;}
            if(s.keyPath)os.put(row);else os.put(row.value,r.key);
          });
        });
        tx.oncomplete=function(){db.close();};
      };
    });
  }catch(e){console.error('seed',e)}})();`;
}

async function newPage(ctx) {
  const page = await ctx.newPage();
  await page.addInitScript(seedInitScript(SEED));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:8957)/, r => r.abort());
  page.on('dialog', async d => { try { await d.accept(); } catch {} });
  page.on('pageerror', e => console.log('    [pageerror]', e.message.slice(0, 200)));
  await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.lp-item[data-idx="11"]').click();
  await page.locator('[data-v9-page="12"] #exportFullBtn').waitFor();
  return page;
}

async function exportBackup(page) {
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await page.locator('[data-v9-page="12"] #exportFullBtn').click();
  const d = await dl;
  return JSON.parse(await readFile(await d.path(), 'utf8'));
}

/** 把本机数据改成与备份不同的 BEFORE 状态（原生写入，不碰被测函数） */
async function setBeforeState(page) {
  await page.evaluate(() => {
    localStorage.setItem('chat_history_role_a', 'LOCAL_BEFORE_IMPORT');
    function put(dbName, version, store, value, key) {
      return new Promise((res, rej) => {
        const r = indexedDB.open(dbName, version);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction(store, 'readwrite');
          const os = tx.objectStore(store);
          if (key !== undefined) os.put(value, key); else os.put(value);
          tx.oncomplete = () => { db.close(); res(); };
          tx.onerror = () => { db.close(); rej(tx.error); };
        };
        r.onerror = () => rej(r.error);
      });
    }
    return Promise.all([
      put('maomao-moments-cover', 1, 'covers', { roleId: 'role_a', title: '本机旧封面', bytes: 'LOCAL' }, 'cover_role_a'),
      put('maomao-media-store', 2, 'wallpapers', { name: '本机旧壁纸', text: 'LOCAL_WP' }, 'wp_home'),
      put('maomao_diary_photo_store_v1', 1, 'photos', { key: 'photo_1', data: 'LOCAL_PHOTO', note: '本机' }),
      put('maomao-reading-library', 2, 'books', { id: 'book_1', title: '本机旧书' }),
      put('maomao-reading-library', 2, 'comments', { id: 'cmt_1', text: '本机旧评论' })
    ]);
  });
}

async function readStore(page, db, version, store) {
  return page.evaluate(({ db, version, store }) => new Promise((res, rej) => {
    const r = indexedDB.open(db, version);
    r.onsuccess = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(store)) { d.close(); return res(null); }
      const tx = d.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => { res(req.result); };
      req.onerror = () => { d.close(); rej(req.error); };
      tx.oncomplete = () => { d.close(); };
    };
    r.onerror = () => rej(r.error);
  }), { db, version, store });
}

async function readRestoreRoles(page) {
  return page.evaluate(() => new Promise(res => {
    const r = indexedDB.open('maomao-restore-point', 1);
    r.onsuccess = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('restores')) { d.close(); return res(null); }
      const tx = d.transaction('restores', 'readonly');
      const req = tx.objectStore('restores').getAllKeys();
      req.onsuccess = () => res(req.result);
      req.onerror = () => { d.close(); res(null); };
      tx.oncomplete = () => d.close();
    };
    r.onerror = () => res(null);
  }));
}

async function importAndWait(page, obj) {
  let toastText = '';
  page.on('console', () => {});
  await page.locator('[data-v9-page="12"] #fullFile').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(obj), 'utf8')
  });
  try {
    await page.waitForFunction(() => {
      const t = document.getElementById('toastBox');
      return t && /导入失败|回滚|恢复未完成/.test(t.textContent || '');
    }, null, { timeout: 12000, polling: 150 });
  } catch {}
  toastText = await page.evaluate(() => {
    const t = document.getElementById('toastBox');
    return t ? (t.textContent || '') : '';
  });
  return toastText;
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + JSON.stringify(detail)));
}

async function runScenario(browser, label, whichStore) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await newPage(ctx);
  const good = await exportBackup(page);
  await setBeforeState(page);

  // Inject a one-time failure at the real IDB write, not in the package.
  // Rollback writes the LOCAL values and must remain untouched.
  await page.evaluate(target => {
    const put = IDBObjectStore.prototype.put;
    window.__midimportFaults = 0;
    IDBObjectStore.prototype.put = function(value, ...keys) {
      if (!window.__midimportFaults && this.transaction.db.name === 'maomao-reading-library' && this.name === target &&
          (target === 'books' ? value?.title === '合成书' : value?.text === '合成评论')) {
        window.__midimportFaults++;
        this.transaction.abort();
        throw new DOMException('Synthetic real transaction abort', 'AbortError');
      }
      return put.call(this, value, ...keys);
    };
  }, whichStore);
  console.log('\n=== 场景 ' + label + '：reading-library.' + whichStore + ' 真实写入期 abort ===');
  const toast = await importAndWait(page, good);
  console.log('    [toast]', toast.slice(0, 240));
  check(label + ' 实际触发一次事务失败', await page.evaluate(()=>window.__midimportFaults)===1);

  const ls = await page.evaluate(() => localStorage.getItem('chat_history_role_a'));
  const covers = await readStore(page, 'maomao-moments-cover', 1, 'covers');
  const wallpapers = await readStore(page, 'maomao-media-store', 2, 'wallpapers');
  const photos = await readStore(page, 'maomao_diary_photo_store_v1', 1, 'photos');
  const books = await readStore(page, 'maomao-reading-library', 2, 'books');
  const comments = await readStore(page, 'maomao-reading-library', 2, 'comments');
  const roles = await readRestoreRoles(page);

  check(label + ' H1 用户看到失败而非成功', /导入失败|回滚|恢复未完成/.test(toast) && !/导入成功/.test(toast), toast);
  check(label + ' H3 localStorage 回到导入前', ls === 'LOCAL_BEFORE_IMPORT', ls);
  check(label + ' 跨库回滚 covers 回到导入前',
    Array.isArray(covers) && covers.some(v => v && v.title === '本机旧封面'), covers);
  check(label + ' 跨库回滚 wallpapers 回到导入前',
    Array.isArray(wallpapers) && wallpapers.some(v => v && v.text === 'LOCAL_WP'), wallpapers);
  check(label + ' 跨库回滚 photos 回到导入前',
    Array.isArray(photos) && photos.some(v => v && v.data === 'LOCAL_PHOTO'), photos);
  check(label + ' H4 恢复点保留',
    Array.isArray(roles) && roles.some(r => String(r).indexOf('pre-import') === 0), roles);

  const bookLocal = Array.isArray(books) && books.some(v => v && v.title === '本机旧书');
  const bookBackup = Array.isArray(books) && books.some(v => v && v.title === '合成书');
  const cmtLocal = Array.isArray(comments) && comments.some(v => v && v.text === '本机旧评论');
  const cmtBackup = Array.isArray(comments) && comments.some(v => v && v.text === '合成评论');

  if (whichStore === 'books') {
    // books 是失败库本身：其事务 abort，应保留本机旧书
    check(label + ' 失败库自身 books 保留导入前(BEFORE)', bookLocal && !bookBackup, { bookLocal, bookBackup, books });
  } else {
    // comments 失败，books 是同库已提交的前序 store → H2：是否残留备份新数据？
    console.log('    [H2 probe] books 本机旧书=' + bookLocal + ' 备份新书=' + bookBackup
      + ' | comments 本机旧评论=' + cmtLocal + ' 备份新评论=' + cmtBackup);
    check(label + ' H2 同库前序 store(books) 也回滚到导入前', bookLocal && !bookBackup,
      { bookLocal, bookBackup, books });
    check(label + ' 失败 store(comments) 保留导入前', cmtLocal && !cmtBackup, { cmtLocal, cmtBackup, comments });
  }
  await ctx.close();
}

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runScenario(browser, 'A', 'books');
    await runScenario(browser, 'B', 'comments');
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}
main().catch(e => { console.error('FATAL', e); process.exit(2); });
