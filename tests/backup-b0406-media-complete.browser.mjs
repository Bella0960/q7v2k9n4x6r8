/**
 * B04-06 补充：maomao-assets（MediaRepository）assets↔blobs↔refs↔image_records
 * 三方配对真实浏览器往返 + 残缺库整库排除 + 空备份往返。
 *
 * 真实性保证（与 R46 相同口径）：
 *   - 真实 settings/settings.html + settings/js/backup.js，不 mock 被测函数。
 *   - 真实导出（点击 #rowExportData 捕获下载）与真实导入（#importFileInput）。
 *   - 逐 store 读回用原生 indexedDB 事务。
 *
 * 运行（仓库根）：node tests/backup-b0406-media-complete.browser.mjs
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

/* 种子：maomao-assets 四 store 完整配对（asset_1 与 asset_2 独立字节） */
const MEDIA_SEED_IDB = [{
  db: 'maomao-assets', version: 2,
  stores: [
    { name: 'assets', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', kind: 'image', mime: 'image/png', size: 12, createdAt: 1700000000001 },
      { assetId: 'asset_2', kind: 'image', mime: 'image/png', size: 11, createdAt: 1700000000002 }
    ] },
    { name: 'blobs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', __bytes: 'PNG_BYTES_01', __mime: 'image/png' },
      { assetId: 'asset_2', __bytes: 'PNG_BYTES_2', __mime: 'image/png' }
    ] },
    { name: 'refs', keyPath: 'assetId', rows: [
      { assetId: 'asset_1', owner: 'chat_role_a', createdAt: 1700000000011 },
      { assetId: 'asset_2', owner: 'moments_post_1', createdAt: 1700000000012 }
    ] },
    { name: 'image_records', keyPath: 'id', rows: [
      { id: 'img_1', assetId: 'asset_1', prompt: '合成图一' }
    ] }
  ]
}];

const LS_SEED = { settings_statusbar: '1', phone_current_contact: 'role_a', chat_history_role_a: JSON.stringify([{ role: 'user', type: 'text', text: 'b0406 seed message', time: 1700000000000, mid: 'seed_b0406' }]) };

function seedInitScript(idbSeed) {
  return `(function(){try{
    if(window.sessionStorage.getItem('__b0406_seeded')==='1')return;
    window.sessionStorage.setItem('__b0406_seeded','1');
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
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:8957)/, r => r.abort());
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
  if (toast) console.log('    [toast]', toast.slice(0, 160));
}

async function readStore(page, dbName, version, storeName) {
  return page.evaluate(({ dbName, version, storeName }) => new Promise((res, rej) => {
    const req = indexedDB.open(dbName, version);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) { db.close(); return res(null); }
      const tx = db.transaction(storeName, 'readonly');
      const os = tx.objectStore(storeName);
      const keys = [], vals = [];
      const cur = os.openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (c) { keys.push(c.key); vals.push(c.value); c.continue(); }
      };
      tx.oncomplete = () => { db.close(); res({ keys, vals }); };
      tx.onerror = () => { db.close(); rej(String(tx.error)); };
    };
    req.onerror = () => rej(String(req.error));
  }), { dbName, version, storeName });
}

async function readLocal(page, key) {
  return page.evaluate(k => window.localStorage.getItem(k), key);
}

async function blobToText(page, dbName, storeName, id) {
  return page.evaluate(({ dbName, storeName, id }) => new Promise((res, rej) => {
    const req = indexedDB.open(dbName, 2);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) { db.close(); return res(null); }
      const tx = db.transaction(storeName, 'readonly');
      const get = tx.objectStore(storeName).get(id);
      get.onsuccess = () => {
        const row = get.result;
        if (!row || !row.blob) { db.close(); return res(null); }
        row.blob.text().then(t => { db.close(); res(t); }, e => { db.close(); rej(String(e)); });
      };
      get.onerror = () => { db.close(); rej(String(get.error)); };
    };
    req.onerror = () => rej(String(req.error));
  }), { dbName, storeName, id });
}

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    /* ---- A：完整三方配对导出 → 导入 → 逐 store 读回 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, MEDIA_SEED_IDB);
      const backup = await exportBackup(page);
      const parsed = JSON.parse(backup.text);
      const manifest = parsed.__backup && parsed.__backup.manifest || {};
      const assetsManifest = manifest.databases && manifest.databases['maomao-assets'];
      check('A1 maomao-assets 完整配对时整库纳入备份',
        parsed.indexedDB && parsed.indexedDB['maomao-assets'] &&
        (!assetsManifest || assetsManifest.included === true),
        { manifest: assetsManifest, keys: parsed.indexedDB && Object.keys(parsed.indexedDB) });
      const pkg = parsed.indexedDB && parsed.indexedDB['maomao-assets'] || {};
      check('A2 备份包四 store 记录数与种子一致',
        (pkg.assets || []).length === 2 && (pkg.blobs || []).length === 2 &&
        (pkg.refs || []).length === 2 && (pkg.image_records || []).length === 1,
        { a: (pkg.assets || []).length, b: (pkg.blobs || []).length, r: (pkg.refs || []).length, i: (pkg.image_records || []).length });

      await clearAll(page);
      // 注意：不能用 indexedDB.open 探测（会重建无 store 的空库并破坏导入时
      // 的 versionchange 升级时机——真实用户流程不会出现这种状态）。
      // 用 databases() 只读枚举，不触发 open。
      const preImportDbs = await page.evaluate(async () => {
        const dbs = await indexedDB.databases();
        return dbs.filter(d => d.name === 'maomao-assets').map(d => d.name + ':' + d.version);
      });
      check('A3 导入前 maomao-assets 确已清空', preImportDbs.length === 0, preImportDbs);

      await importBackup(page, backup.text);
      console.log('    [post-fail db state]', JSON.stringify(await page.evaluate(async () => {
        const out = {};
        for (const name of ['maomao-assets']) {
          out[name] = await new Promise((res) => {
            const req = indexedDB.open(name, 2);
            req.onsuccess = () => { const db = req.result; res(Array.from(db.objectStoreNames)); db.close(); };
            req.onerror = () => res('open-error');
            req.onblocked = () => res('blocked');
          });
        }
        return out;
      })));

      const assets = await readStore(page, 'maomao-assets', 2, 'assets');
      check('A4 assets 恢复（2 条，字段原样）',
        assets && assets.vals.length === 2 &&
        assets.vals.some(v => v && v.assetId === 'asset_1' && v.size === 12),
        assets && assets.vals);
      const refs = await readStore(page, 'maomao-assets', 2, 'refs');
      check('A5 refs 恢复（2 条，引用关系原样）',
        refs && refs.keys.includes('asset_1') && refs.keys.includes('asset_2') &&
        refs.vals.some(v => v && v.owner === 'moments_post_1'),
        refs);
      const images = await readStore(page, 'maomao-assets', 2, 'image_records');
      check('A6 image_records 恢复（引用指向 asset_1）',
        images && images.vals.some(v => v && v.id === 'img_1' && v.assetId === 'asset_1'),
        images);
      const blob1 = await blobToText(page, 'maomao-assets', 'blobs', 'asset_1');
      const blob2 = await blobToText(page, 'maomao-assets', 'blobs', 'asset_2');
      check('A7 blobs 恢复为真实 Blob 且字节逐字节一致',
        blob1 === 'PNG_BYTES_01' && blob2 === 'PNG_BYTES_2',
        { blob1, blob2 });
      const lsAfter = await readLocal(page, 'settings_statusbar');
      check('A8 localStorage 一并原样恢复', lsAfter === LS_SEED.settings_statusbar, lsAfter);
      await ctx.close();
    }

    /* ---- B：blobs 缺失 → 整库排除（不产生残缺备份） ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const broken = JSON.parse(JSON.stringify(MEDIA_SEED_IDB));
      broken[0].stores[1].rows = broken[0].stores[1].rows.filter(r => r.assetId !== 'asset_2');
      const page = await newSettingsPage(ctx, broken);
      const backup = await exportBackup(page);
      const parsed = JSON.parse(backup.text);
      const manifest = parsed.__backup && parsed.__backup.manifest || {};
      const assetsManifest = manifest.databases && manifest.databases['maomao-assets'];
      check('B1 blobs 缺失时 maomao-assets 整库未纳入（manifest excluded）',
        assetsManifest && assetsManifest.included === false,
        { manifest: assetsManifest });
      check('B2 备份包内无 maomao-assets 残缺数据',
        !parsed.indexedDB || !parsed.indexedDB['maomao-assets'],
        parsed.indexedDB && Object.keys(parsed.indexedDB));
      check('B3 清单列出媒体不完整原因',
        assetsManifest && typeof assetsManifest.reason === 'string' && assetsManifest.reason.length > 0,
        assetsManifest);
      await ctx.close();
    }

    /* ---- C：空备份与无核心数据备份的 fail-closed 契约 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, MEDIA_SEED_IDB);
      // 本机先有确定数据（直接写原生存储，不依赖页面种入时序）
      await page.evaluate(() => {
        window.localStorage.setItem('chat_history_role_a', JSON.stringify([
          { role: 'user', type: 'text', text: 'must survive', time: 1700000000100, mid: 'seed_c1' }
        ]));
      });
      await clearAll(page);
      await page.evaluate(() => {
        window.localStorage.setItem('chat_history_role_a', JSON.stringify([
          { role: 'user', type: 'text', text: 'must survive', time: 1700000000100, mid: 'seed_c1' }
        ]));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.lp-item[data-idx="11"]').click();
  await page.locator('[data-v9-page="12"] #exportFullBtn').waitFor();

      // C1/C2：空数据导出仍是合法 schema 2，空 store 计数 0 全部纳入清单
      const emptyDownload = await (async () => {
        const dl = page.waitForEvent('download', { timeout: 20000 });
        await page.locator('[data-v9-page="12"] #exportFullBtn').click();
        return await dl;
      })();
      const emptyText = await readFile(await emptyDownload.path(), 'utf8');
      const parsed = JSON.parse(emptyText);
      check('C1 空数据导出仍是合法 schema 2 备份',
        parsed && parsed.__backup && parsed.__backup.schema === 2,
        parsed && parsed.__backup);
      const c2m = parsed && parsed.__backup && parsed.__backup.manifest && parsed.__backup.manifest.databases['maomao-assets'];
      check('C2 空 store 全部纳入清单且计数为 0（配合 clearOnRestore 保证恢复一致）',
        c2m && c2m.included === true && Object.values(c2m.stores || {}).every(n => n === 0),
        c2m);

      // C3：备份内容为空（data:{}）→ fail-closed 拒绝，本机数据零破坏
      await page.locator('[data-v9-page="12"] #fullFile').setInputFiles({
        name: 'empty.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ __backup: { app: parsed.__backup.app, schema: 2 }, data: {} }), 'utf8')
      });
      await page.waitForTimeout(1500);
      const toastEmpty = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
        return nodes.map(n => (n.textContent || '').trim()).filter(Boolean).slice(-2).join(' | ');
      });
      console.log('    [empty-import toast]', toastEmpty.slice(0, 160));
      check('C3 备份内容为空被 fail-closed 拒绝并明确提示',
        toastEmpty.indexOf('为空') !== -1 || toastEmpty.indexOf('失败') !== -1,
        toastEmpty);
      const lsC3 = await page.evaluate(() => window.localStorage.getItem('chat_history_role_a'));
      check('C4 空内容备份拒绝后本机数据零破坏（聊天历史保留）',
        lsC3 !== null && lsC3.indexOf('must survive') !== -1, lsC3);

      // C5：无核心数据键的备份 → 「找不到任何本应用核心数据」，零破坏
      await page.locator('[data-v9-page="12"] #fullFile').setInputFiles({
        name: 'foreign.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ __backup: { app: parsed.__backup.app, schema: 2, count: 1 }, data: { unknown_setting: 'x' } }), 'utf8')
      });
      await page.waitForTimeout(1500);
      const toastForeign = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
        return nodes.map(n => (n.textContent || '').trim()).filter(Boolean).slice(-2).join(' | ');
      });
      console.log('    [foreign-import toast]', toastForeign.slice(0, 160));
      check('C5 无核心数据键的备份被拒绝并明确提示',
        toastForeign.indexOf('找不到') !== -1 || toastForeign.indexOf('失败') !== -1,
        toastForeign);
      const assetsC5 = await readStore(page, 'maomao-assets', 2, 'assets');
      const lsC5 = await page.evaluate(() => window.localStorage.getItem('chat_history_role_a'));
      check('C6 两次拒绝后本机数据持续零破坏',
        lsC5 !== null && lsC5.indexOf('must survive') !== -1 &&
        (assetsC5 === null || assetsC5.vals.length === 0),
        { ls: lsC5, assets: assetsC5 === null ? null : assetsC5.vals.length });
      await ctx.close();
    }

    for (const change of ['account', 'localStorage']) {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await newSettingsPage(ctx, MEDIA_SEED_IDB);
      await page.evaluate(change => {
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-AAAAAAAAAAAA', ready: true };
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (name, ...args) {
          const request = open.call(this, name, ...args);
          if (name === 'maomao-moments-cover') {
            IDBFactory.prototype.open = open;
            request.addEventListener('success', () => {
              if (change === 'account') {
                window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-BBBBBBBBBBBB', ready: true };
              } else {
                localStorage.setItem('chat_history_role_a', '[]');
              }
            }, { once: true });
          }
          return request;
        };
      }, change);
      const outcome = Promise.race([
        page.waitForEvent('download').then(async download => ({
          downloaded: JSON.parse(await readFile(await download.path(), 'utf8')).__backup
        })),
        page.locator('#toastBox').filter({ hasText: '请重新导出' }).waitFor({ timeout: 10000 })
          .then(() => ({ stopped: true }))
      ]);
      await page.locator('[data-v9-page="12"] #exportFullBtn').click();
      const result = await outcome;
      check('D 导出期间 ' + change + ' 变化时中止下载', result.stopped === true, result.downloaded && {
        complete: result.downloaded.complete,
        account: result.downloaded.manifest.account.id
      });
      await ctx.close();
    }

    {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await newSettingsPage(ctx, []);
      await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('maomao-moments-cover', 1);
          request.onupgradeneeded = () => request.result.createObjectStore('covers');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await new Promise((resolve, reject) => {
          const tx = db.transaction('covers', 'readwrite');
          tx.objectStore('covers').put('cover bytes', 'changing-cover');
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        db.close();

        const getAllKeys = IDBObjectStore.prototype.getAllKeys;
        IDBObjectStore.prototype.getAllKeys = function (...args) {
          const request = getAllKeys.apply(this, args);
          if (this.transaction.db.name === 'maomao-moments-cover') {
            IDBObjectStore.prototype.getAllKeys = getAllKeys;
            request.addEventListener('success', () => {
              const tx = this.transaction.db.transaction('covers', 'readwrite');
              tx.objectStore('covers').delete('changing-cover');
            }, { once: true });
          }
          return request;
        };
      });
      const archive = JSON.parse((await exportBackup(page)).text);
      check('E 导出中途删除 IndexedDB 记录时标记不完整',
        archive.__backup.complete === false && archive.__backup.manifest.complete === false,
        { complete: archive.__backup.complete, covers: archive.indexedDB['maomao-moments-cover'] });
      await ctx.close();
    }

    {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await newSettingsPage(ctx, MEDIA_SEED_IDB);
      const backup = await exportBackup(page);
      const oversized = 30 * 1024 * 1024 + 1;
      await page.evaluate(async size => {
        localStorage.setItem('chat_history_role_a', '[]');
        await new Promise((resolve, reject) => {
          const request = indexedDB.open('maomao-assets', 2);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('blobs', 'readwrite');
            tx.objectStore('blobs').put({
              assetId: 'asset_1', blob: new Blob([new Uint8Array(size)], { type: 'image/png' })
            });
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onabort = () => { db.close(); reject(tx.error); };
          };
        });
      }, oversized);
      await page.locator('[data-v9-page="12"] #fullFile').setInputFiles({
        name: 'oversize-restore-point.json', mimeType: 'application/json', buffer: Buffer.from(backup.text)
      });
      const toast = page.locator('#toastBox').filter({ hasText: '已中止导入' });
      await toast.waitFor();
      const message = await toast.textContent();
      const unchanged = await page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('maomao-assets', 2);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction('blobs').objectStore('blobs').get('asset_1');
          read.onsuccess = () => {
            db.close();
            resolve({ bytes: read.result.blob.size, history: localStorage.getItem('chat_history_role_a') });
          };
          read.onerror = () => { db.close(); reject(read.error); };
        };
      }));
      check('F 恢复点有超过 30 MiB 的现有媒体时中止且业务数据零写入',
        message.includes('maomao-assets') && message.includes('上限') &&
        unchanged.bytes === oversized && unchanged.history === '[]', { message, unchanged });
      await ctx.close();
    }

    const failed = results.filter(r => !r.ok);
    console.log('# tests ' + results.length);
    console.log('# pass ' + (results.length - failed.length));
    console.log('# fail ' + failed.length);
    process.exitCode = failed.length ? 1 : 0;
  } catch (err) {
    console.log('FATAL: ' + (err && err.message));
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}
main();
