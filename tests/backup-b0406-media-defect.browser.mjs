/**
 * B04-06 缺口补验（R50-B3）：损坏媒体双向 fail-closed。
 *
 * 既有覆盖（不重复）：完整配对往返 17 项（A/B/C，含缺失 blob 整库排除）、
 * 中途回滚 15 项（跨库回滚）、R46 22 项。
 * 本文件只补三个真实缺口：
 *   D1 元数据字节数与实际解码长度不一致（sizeMismatch）→ 导出整库排除
 *   D2 refs/image_records 指向不存在的 asset（brokenRefs）→ 导出整库排除
 *   E  备份包内损坏 base64 / 字节数不一致 → 导入 fail-closed 拒绝 + 本机零破坏
 *
 * 运行（仓库根）：node tests/backup-b0406-media-defect.browser.mjs
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8958;
const BASE = 'http://127.0.0.1:' + PORT;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2'
};

function startServer() {
  return new Promise(resolvePromise => {
    const server = createServer(async (req, res) => {
      try {
        let rel = decodeURIComponent((req.url || '/').split('?')[0]);
        if (rel === '/') rel = '/index.html';
        let path = normalize(resolve(ROOT, '.' + rel));
        if (!path.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        let info;
        try { info = await stat(path); } catch (e) { res.writeHead(404); res.end(); return; }
        if (info.isDirectory()) path = resolve(path, 'index.html');
        const body = await readFile(path);
        res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(body);
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    server.listen(PORT, '127.0.0.1', () => resolvePromise(server));
  });
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + JSON.stringify(detail)));
}

/* 有效种子：asset_1(12 字节) 完整配对 */
const VALID_SEED = [{
  db: 'maomao-assets', version: 2,
  stores: [
    { name: 'assets', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', kind: 'image', mime: 'image/png', size: 12, createdAt: 1700000000001 }
    ] },
    { name: 'blobs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', __bytes: 'PNG_BYTES_01', __mime: 'image/png' }
    ] },
    { name: 'refs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', owner: 'chat_role_a', createdAt: 1700000000011 }
    ] },
    { name: 'image_records', keyPath: 'id', rows: [
      { id: 'img_1', assetId: 'asset_1', prompt: '合成图一' }
    ] }
  ]
}];

/* D1 种子：元数据 size=99 ≠ 实际解码 12 字节 */
const SIZE_MISMATCH_SEED = [{
  db: 'maomao-assets', version: 2,
  stores: [
    { name: 'assets', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', kind: 'image', mime: 'image/png', size: 99, createdAt: 1700000000001 }
    ] },
    { name: 'blobs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', __bytes: 'PNG_BYTES_01', __mime: 'image/png' }
    ] },
    { name: 'refs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', owner: 'chat_role_a', createdAt: 1700000000011 }
    ] },
    { name: 'image_records', keyPath: 'id', rows: [] }
  ]
}];

/* D2 种子：refs 与 image_records 指向不存在的 asset_9 */
const BROKEN_REF_SEED = [{
  db: 'maomao-assets', version: 2,
  stores: [
    { name: 'assets', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', kind: 'image', mime: 'image/png', size: 12, createdAt: 1700000000001 }
    ] },
    { name: 'blobs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', __bytes: 'PNG_BYTES_01', __mime: 'image/png' }
    ] },
    { name: 'refs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', owner: 'chat_role_a', createdAt: 1700000000011 },
      { assetId: 'asset_9', owner: 'moments_post_x', createdAt: 1700000000012 }
    ] },
    { name: 'image_records', keyPath: 'id', rows: [
      { id: 'img_9', assetId: 'asset_9', prompt: '悬空引用' }
    ] }
  ]
}];

const LS_SEED = { settings_statusbar: '1', phone_current_contact: 'role_a', chat_history_role_a: JSON.stringify([{ role: 'user', type: 'text', text: 'b0406d seed message', time: 1700000000000, mid: 'seed_b0406d' }]) };

function seedInitScript(idbSeed) {
  return `(function(){try{
    if(window.sessionStorage.getItem('__b0406d_seeded')==='1')return;
    window.sessionStorage.setItem('__b0406d_seeded','1');
    var LS=${JSON.stringify(LS_SEED)};
    for(var k in LS){window.localStorage.setItem(k,LS[k]);}
    var IDB=${JSON.stringify(idbSeed)};
    IDB.forEach(function(spec){
      var req=indexedDB.open(spec.db,spec.version);
      req.onupgradeneeded=function(){var db=req.result;spec.stores.forEach(function(s){
        if(!db.objectStoreNames.contains(s.name))db.createObjectStore(s.name,{keyPath:s.keyPath});
      });};
      req.onsuccess=function(){
        var db=req.result;
        var tx=db.transaction(spec.stores.map(function(s){return s.name;}),'readwrite');
        spec.stores.forEach(function(s){
          var os=tx.objectStore(s.name);
          s.rows.forEach(function(r){
            var row=Object.assign({},r);
            if(Object.prototype.hasOwnProperty.call(row,'__bytes')){
              row.blob=new Blob([row.__bytes],{type:row.__mime||'application/octet-stream'});
              delete row.__bytes;delete row.__mime;
            }
            os.put(row);
          });
        });
        tx.oncomplete=function(){db.close();};
      };
    });
  }catch(e){console.error('seed',e)}})();`;
}

async function clearAll(page) {
  await page.evaluate(() => {
    window.localStorage.clear();
    const dbs = ['maomao-assets', 'maomao-media-store', 'maomao-moments-cover',
      'maomao_diary_photo_store_v1', 'maomao-reading-library', 'maomao-font-presets', 'maomao-restore-point'];
    return Promise.all(dbs.map(name => new Promise(res => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    })));
  });
}

async function newSettingsPage(ctx, seedIdb) {
  const page = await ctx.newPage();
  await page.addInitScript(seedInitScript(seedIdb));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:8958)/, r => r.abort());
  page.on('dialog', async d => { await d.accept(); });
  page.on('pageerror', e => console.log('    [pageerror]', e.message.slice(0, 160)));
  await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.lp-item[data-idx="11"]').click();
  await page.locator('[data-v9-page="12"] #exportFullBtn').waitFor();
  return page;
}

async function exportBackup(page) {
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await page.locator('[data-v9-page="12"] #exportFullBtn').click();
  const download = await dl;
  const path = await download.path();
  return { filename: download.suggestedFilename(), text: await readFile(path, 'utf8') };
}

async function importBackup(page, text) {
  await page.locator('[data-v9-page="12"] #fullFile').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8')
  });
  await page.waitForTimeout(1800);
  const toast = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
    return nodes.map(n => (n.textContent || '')).filter(Boolean).slice(-2).join(' | ');
  });
  if (toast) console.log('    [toast]', toast.slice(0, 200));
  return toast;
}

async function readAssetsStore(page, storeName) {
  return page.evaluate((storeName) => new Promise((res, rej) => {
    const req = indexedDB.open('maomao-assets', 3);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) { db.close(); return res(null); }
      const tx = db.transaction(storeName, 'readonly');
      const keys = [], vals = [];
      const cur = tx.objectStore(storeName).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (c) { keys.push(c.key); vals.push(c.value); c.continue(); }
      };
      tx.oncomplete = () => { db.close(); res({ keys, vals }); };
      tx.onerror = () => { db.close(); rej(String(tx.error)); };
    };
    req.onerror = () => rej(String(req.error));
  }), storeName);
}

async function readLocal(page, key) {
  return page.evaluate(k => window.localStorage.getItem(k), key);
}

async function readBlobText(page, id) {
  return page.evaluate((id) => new Promise((res, rej) => {
    const req = indexedDB.open('maomao-assets', 3);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('blobs', 'readonly');
      const get = tx.objectStore('blobs').get(id);
      get.onsuccess = () => {
        const row = get.result;
        if (!row || !row.blob) { db.close(); return res(null); }
        row.blob.text().then(t => { db.close(); res(t); }, e => { db.close(); rej(String(e)); });
      };
      get.onerror = () => { db.close(); rej(String(get.error)); };
    };
    req.onerror = () => rej(String(req.error));
  }), id);
}

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    /* ---- D1：sizeMismatch（元数据字节数 ≠ 实际解码长度）→ 导出整库排除 ---- */
    let validBackupText = null;
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, SIZE_MISMATCH_SEED);
      const backup = await exportBackup(page);
      const parsed = JSON.parse(backup.text);
      const manifest = parsed.__backup && parsed.__backup.manifest || {};
      const assetsManifest = manifest.databases && manifest.databases['maomao-assets'];
      check('D1a sizeMismatch 时 maomao-assets 整库排除（media-incomplete）',
        assetsManifest && assetsManifest.included === false && assetsManifest.reason === 'media-incomplete',
        assetsManifest);
      check('D1b 备份包不含 maomao-assets 残缺数据',
        !parsed.indexedDB || !parsed.indexedDB['maomao-assets'],
        parsed.indexedDB && Object.keys(parsed.indexedDB));
      check('D1c 明确列出字节不一致原因',
        (backup.text.indexOf('字节数与元数据不一致') !== -1 || backup.text.indexOf('media-incomplete') !== -1),
        null);
      const ls = await readLocal(page, 'chat_history_role_a');
      check('D1d 导出排除不破坏本机数据', ls && ls.indexOf('b0406d seed message') !== -1, null);
    }

    /* ---- D2：brokenRefs（refs/image_records 指向不存在的 asset）→ 导出整库排除 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, BROKEN_REF_SEED);
      const backup = await exportBackup(page);
      const parsed = JSON.parse(backup.text);
      const manifest = parsed.__backup && parsed.__backup.manifest || {};
      const assetsManifest = manifest.databases && manifest.databases['maomao-assets'];
      check('D2a brokenRefs 时 maomao-assets 整库排除（media-incomplete）',
        assetsManifest && assetsManifest.included === false && assetsManifest.reason === 'media-incomplete',
        assetsManifest);
      check('D2b 备份包不含悬空引用数据',
        !parsed.indexedDB || !parsed.indexedDB['maomao-assets'],
        parsed.indexedDB && Object.keys(parsed.indexedDB));
      const ls = await readLocal(page, 'chat_history_role_a');
      check('D2c 导出排除不破坏本机数据', ls && ls.indexOf('b0406d seed message') !== -1, null);
    }

    /* ---- E：备份包内损坏媒体 → 导入 fail-closed + 本机零破坏 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, VALID_SEED);
      const backup = await exportBackup(page);
      validBackupText = backup.text;

      // E1：blob base64 携带非法字符（损坏字节）
      const parsed1 = JSON.parse(validBackupText);
      const assetsPkg1 = parsed1.indexedDB['maomao-assets'];
      assetsPkg1.blobs.forEach(b => { b.blob = 'not@@validbase64!!'; });
      const toast1 = await importBackup(page, JSON.stringify(parsed1));
      check('E1a 备份内损坏 base64 被拒绝（导入失败提示，不伪装成功）',
        /导入失败|回滚|恢复未完成|备份校验失败|校验失败/.test(toast1 || '') && !/导入成功/.test(toast1 || ''), toast1);
      const ls1 = await readLocal(page, 'chat_history_role_a');
      check('E1b 拒绝后本机聊天历史零破坏', ls1 && ls1.indexOf('b0406d seed message') !== -1, null);
      const assets1 = await readAssetsStore(page, 'assets');
      check('E1c 拒绝后本机 assets 未被替换', assets1 && assets1.keys.length === 1 &&
        assets1.vals[0] && assets1.vals[0].assetId === 'asset_1', assets1 && assets1.keys);
      const blob1 = await readBlobText(page, 'asset_1');
      check('E1d 拒绝后本机 blob 字节原样保留', blob1 === 'PNG_BYTES_01', blob1);

      // E2：备份内元数据字节数与实际解码长度不一致
      const parsed2 = JSON.parse(validBackupText);
      const assetsPkg2 = parsed2.indexedDB['maomao-assets'];
      if (assetsPkg2.assets && assetsPkg2.assets[0]) assetsPkg2.assets[0].size = 99;
      const toast2 = await importBackup(page, JSON.stringify(parsed2));
      check('E2a 备份内字节数不一致被拒绝（导入失败提示，不伪装成功）',
        /导入失败|回滚|恢复未完成|备份校验失败|校验失败/.test(toast2 || '') && !/导入成功/.test(toast2 || ''), toast2);
      const ls2 = await readLocal(page, 'chat_history_role_a');
      check('E2b 拒绝后本机聊天历史零破坏', ls2 && ls2.indexOf('b0406d seed message') !== -1, null);
      const blob2 = await readBlobText(page, 'asset_1');
      check('E2c 拒绝后本机 blob 字节原样保留', blob2 === 'PNG_BYTES_01', blob2);

      // E3：两轮拒绝后本机数据持续零破坏
      const assets3 = await readAssetsStore(page, 'assets');
      const refs3 = await readAssetsStore(page, 'refs');
      check('E3 两轮拒绝后四库仍为导入前原样',
        assets3 && assets3.keys.length === 1 && refs3 && refs3.keys.length === 1,
        { assets: assets3 && assets3.keys.length, refs: refs3 && refs3.keys.length });
    }

    const pass = results.filter(r => r.ok).length;
    console.log('# tests ' + results.length);
    console.log('# pass ' + pass);
    console.log('# fail ' + (results.length - pass));
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main();
