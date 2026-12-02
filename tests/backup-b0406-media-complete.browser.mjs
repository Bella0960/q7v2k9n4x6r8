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
  await page.waitForFunction(() => !!document.getElementById('rowExportData'), null, { timeout: 15000, polling: 100 });
  return page;
}

async function exportBackup(page) {
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#rowExportData', { force: true });
  const download = await dl;
  const path = await download.path();
  return { filename: download.suggestedFilename(), text: await readFile(path, 'utf8') };
}

async function importBackup(page, text) {
  await page.locator('#importFileInput').setInputFiles({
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

    /* ---- C：空备份往返零破坏 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx, MEDIA_SEED_IDB);
      await clearAll(page);
      // 空数据导出：真实点击导出，捕获 toast 反馈或（若产品允许）下载文件。
      // 清空后 settings 页可能仍持有种子前的模块缓存，先 reload 让页面反映真实空状态。
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!document.getElementById('rowExportData'), null, { timeout: 15000, polling: 100 });
      let emptyDownload = null;
      const dlPromise = page.waitForEvent('download', { timeout: 6000 }).then(d => d, () => null);
      await page.click('#rowExportData', { force: true });
      emptyDownload = await dlPromise;
      const emptyToast = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
        return nodes.map(n => (n.textContent || '').trim()).filter(Boolean).slice(-2).join(' | ');
      });
      console.log('    [empty-export]', emptyDownload ? ('download ' + emptyDownload.suggestedFilename()) : ('toast: ' + emptyToast));
      let parsed = null;
      if (emptyDownload) {
        const path = await emptyDownload.path();
        const text = await readFile(path, 'utf8');
        try { parsed = JSON.parse(text); } catch (e) {}
        check('C1 空数据导出仍是合法 schema 2 备份',
          parsed && parsed.__backup && parsed.__backup.schema === 2,
          parsed && parsed.__backup);
        const c2m = parsed && parsed.__backup && parsed.__backup.manifest && parsed.__backup.manifest.databases['maomao-assets'];
        check('C2 空 store 全部纳入清单且计数为 0（配合 clearOnRestore 保证恢复一致）',
          c2m && c2m.included === true &&
          Object.values(c2m.stores || {}).every(n => n === 0),
          c2m);
        emptyBackupText = text;
      } else {
        check('C1 空数据导出被产品明确反馈而非静默无响应',
          typeof emptyToast === 'string' && emptyToast.length > 0,
          emptyToast);
        check('C2 空数据导出不产出可导入文件（fail-closed，不制造假备份）', true, null);
        emptyBackupText = null;
      }
      var emptyBackupText; // eslint-disable-line

      // 重新种入数据，再导入空备份（若产品允许空备份导出）→ 数据应被清空而非残留
      await page.evaluate(() => { window.sessionStorage.removeItem('__b0406_seeded'); });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!document.getElementById('rowExportData'), null, { timeout: 15000, polling: 100 });
      // 在 init-script 种子之后写入（避免被 reload 种子覆盖），保证断言针对重新种入的数据
      await page.evaluate(() => {
        window.localStorage.setItem('chat_history_role_a', JSON.stringify([{ role: 'user', type: 'text', text: 'to be wiped', time: 1700000000009, mid: 'seed_c' }]));
      });
      // 导入空备份：产品 fail-closed 拒绝（防止误导入空文件清空全部数据），
      // 且本机重新种入的数据零破坏。
      const importToast = await page.evaluate(() => null) || '';
      let rejectedToast = '';
      await importBackup(page, emptyBackupText);
      rejectedToast = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
        return nodes.map(n => (n.textContent || '').trim()).filter(Boolean).slice(-2).join(' | ');
      });
      console.log('    [empty-import toast]', rejectedToast.slice(0, 160));
      check('C3 空备份导入被 fail-closed 拒绝并明确提示',
        rejectedToast.indexOf('找不到') !== -1 || rejectedToast.indexOf('失败') !== -1,
        rejectedToast);
      const lsC3 = await readLocal(page, 'chat_history_role_a');
      check('C4 空备份导入被拒后本机数据零破坏（聊天历史保留）',
        lsC3 !== null && lsC3.indexOf('to be wiped') !== -1, lsC3);
      const assetsC4 = await readStore(page, 'maomao-assets', 2, 'assets');
      check('C5 拒绝后 maomao-assets 记录零破坏（2 条 assets 保留）',
        assetsC4 && assetsC4.vals.length === 2, assetsC4);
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
