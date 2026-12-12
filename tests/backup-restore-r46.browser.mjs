/**
 * B04-05/B04-06 R46：备份恢复 · 真实浏览器端到端验收
 *
 * 真实性保证：
 *   1. 从当前 Git checkout 根目录启动静态服务，加载真实 settings/settings.html
 *      与真实 settings/js/backup.js、backup-modules.js；不 mock 被测业务函数，
 *      不用源码提取，不依赖任何仓库外临时镜像。
 *   2. 使用浏览器原生 indexedDB / localStorage / Blob / FileReader / <a download> /
 *      <input type=file>；只用 addInitScript 种入合成数据（环境种子）。
 *   3. 导出通过真实点击 #rowExportData 捕获浏览器下载；导入通过真实
 *      #importFileInput.setInputFiles() 触发 change + FileReader 链路。
 *   4. 逐库读回直接用原生 indexedDB 事务，不使用任何 IndexedDB mock。
 *
 * 运行（仓库根）：node tests/backup-restore-r46.browser.mjs
 *
 * R46 未验范围（诚实记录，不用 mock 冒充通过）：
 *   「导入中后续数据库失败时回滚」无法在真实浏览器安全、稳定注入——
 *   1) 非法主键/坏记录在导入前的 validateBackupPayload 就被 fail-closed 拒绝
 *      （实测 toast「备份校验失败…缺少有效主键」），走不到恢复中途；
 *   2) 用真实 IndexedDB versionchange 连接阻塞时，backup.js 导入成功后会
 *      location.reload()，页面内持有的阻塞连接随之销毁，无法覆盖整个恢复过程
 *      （实测阻塞连接导入后已不存在，导入正常完成）。
 *   因此该回滚场景不在本文件断言范围内，需在受控故障注入环境另验。
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8951;
const BASE = 'http://127.0.0.1:' + PORT;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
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
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + JSON.stringify(detail)));
}

/* ---------------- 合成数据种子（只写原生存储，不触碰被测函数） ---------------- */

const SEED = {
  localStorage: {
    chat_history_role_a: JSON.stringify([{ role: 'user', type: 'text', text: '合成消息', time: 1700000000000, mid: 'seed_m1' }]),
    phone_current_contact: 'role_a',
    settings_statusbar: '1'
  },
  // 覆盖 out-of-line key（covers/wallpapers）、inline keyPath（audio/photos/books）
  idb: [
    {
      db: 'maomao-moments-cover', version: 1,
      stores: [{ name: 'covers', keyPath: null, rows: [
        { key: 'cover_role_a', value: { roleId: 'role_a', title: '合成封面', bytes: 'cover-bytes' } }
      ] }]
    },
    {
      db: 'maomao-media-store', version: 2,
      stores: [
        { name: 'wallpapers', keyPath: null, rows: [
          { key: 'wp_home', value: { name: '合成壁纸', text: 'wallpaper-bytes' } }
        ] },
        { name: 'audio', keyPath: 'id', rows: [
          { id: 'track_1', name: '合成曲目', __blobText: 'AUDIO_BYTES_\u0000\u0001\u00ff_end' }
        ] }
      ]
    },
    {
      db: 'maomao_diary_photo_store_v1', version: 1,
      stores: [{ name: 'photos', keyPath: 'key', rows: [
        { key: 'photo_1', data: 'photo-bytes-1', note: '合成照片' }
      ] }]
    },
    {
      db: 'maomao-reading-library', version: 1,
      stores: [
        { name: 'books', keyPath: 'id', rows: [{ id: 'book_1', title: '合成书' }] },
        { name: 'comments', keyPath: 'id', rows: [{ id: 'cmt_1', text: '合成评论' }] }
      ]
    }
  ]
};

/** 在文档开始时把种子写进真实原生存储（幂等：只在键/记录不存在时写） */
function seedInitScript(seed) {
  return `(function(){try{
    // 只在首次导航种入；backup.js 导入成功后会 reload，不能重新污染已恢复的数据
    if(window.sessionStorage.getItem('__r46_seeded')==='1')return;
    window.sessionStorage.setItem('__r46_seeded','1');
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
            if(Object.prototype.hasOwnProperty.call(row,'__blobText')){
              row.blob=new Blob([row.__blobText],{type:'audio/mpeg'});
              delete row.__blobText;
            }
            if(s.keyPath)os.put(row);else os.put(row.value,r.key);
          });
        });
        tx.oncomplete=function(){db.close();};
      };
    });
  }catch(e){console.error('seed',e)}})();`;
}

/* ---------------- 原生 IndexedDB 只读辅助（在浏览器里跑） ---------------- */

async function openIdb(page, dbName, version) {
  return page.evaluate(({ dbName, version }) => new Promise((res, rej) => {
    const req = indexedDB.open(dbName, version);
    req.onsuccess = () => res(true);
    req.onerror = () => rej(String(req.error));
  }), { dbName, version });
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

async function clearAll(page) {
  await page.evaluate(() => {
    window.localStorage.clear();
    const dbs = ['maomao-moments-cover', 'maomao-media-store', 'maomao_diary_photo_store_v1',
      'maomao-reading-library', 'maomao-font-presets', 'maomao-assets', 'maomao-restore-point'];
    return Promise.all(dbs.map(name => new Promise(res => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    })));
  });
}

/** 新建页面（真实设置页）+ 合成种子 + 自动接受 confirm */
async function newSettingsPage(ctx, { acceptDialog = true, accountId = '' } = {}) {
  const page = await ctx.newPage();
  await page.addInitScript(seedInitScript(SEED));
  if (accountId) {
    // 合成账号身份（环境种子）：仅提供 scope 元信息，不替换被测业务逻辑
    await page.addInitScript(id => {
      window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: id, role: 'user' };
    }, accountId);
  }
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:8951)/, r => r.abort());
  page.on('dialog', async d => {
    console.log('    [dialog]', d.type(), d.message().slice(0, 60).replace(/\n/g, ' '));
    const accepted = typeof acceptDialog === 'function' ? acceptDialog(d.message()) : acceptDialog;
    if (accepted) await d.accept();
    else await d.dismiss();
  });
  page.on('pageerror', e => console.log('    [pageerror]', e.message.slice(0, 160)));
  await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.getElementById('rowExportData'), null, { timeout: 15000, polling: 100 });
  return page;
}

/** 真实点击导出并捕获下载文件文本 */
async function exportBackup(page) {
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#rowExportData', { force: true });
  const download = await dl;
  const path = await download.path();
  return { filename: download.suggestedFilename(), text: await readFile(path, 'utf8') };
}

/** 真实通过文件选择器导入 */
async function importBackup(page, text) {
  await page.locator('#importFileInput').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8')
  });
  // 导入是异步 FileReader + confirm + IndexedDB，等待 toast 或刷新
  await page.waitForTimeout(1500);
  const toast = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('[class*=toast], #toast')];
    return nodes.map(n => (n.textContent || '').trim()).filter(Boolean).slice(-2).join(' | ');
  });
  if (toast) console.log('    [toast]', toast.slice(0, 200));
}

/* ================= 主流程 ================= */

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    /* ---- 场景 1：真实导出 → 下载文件 → 清空 → 文件选择器导入 → 逐库读回 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx);

      // 1a 种子确实落在原生存储
      const seeded = await page.evaluate(() => ({
        ls: window.localStorage.getItem('chat_history_role_a'),
        idb: typeof indexedDB
      }));
      check('1a 合成数据已进入真实 localStorage', !!seeded.ls && seeded.ls.includes('合成消息'), seeded.ls);

      // 1b 真实导出下载
      const backup = await exportBackup(page);
      let parsed = null;
      try { parsed = JSON.parse(backup.text); } catch (e) { /* 交给断言 */ }
      check('1b 真实点击导出产生下载文件', /\.json$/.test(backup.filename) && !!parsed, backup.filename);
      check('1c 备份 schema 2 且含完整性清单',
        parsed && parsed.__backup && parsed.__backup.schema === 2 && !!parsed.__backup.manifest,
        parsed && parsed.__backup && { schema: parsed.__backup.schema, complete: parsed.__backup.complete });
      check('1d out-of-line key 库被纳入（covers）',
        parsed && parsed.indexedDB && Array.isArray(parsed.indexedDB['maomao-moments-cover'] && parsed.indexedDB['maomao-moments-cover'].covers),
        parsed && parsed.indexedDB && Object.keys(parsed.indexedDB));
      check('1e inline keyPath 库被纳入（books）',
        parsed && parsed.indexedDB && parsed.indexedDB['maomao-reading-library'] &&
        parsed.indexedDB['maomao-reading-library'].books &&
        parsed.indexedDB['maomao-reading-library'].books.length === 1,
        parsed && parsed.indexedDB && parsed.indexedDB['maomao-reading-library']);

      // 1f 清空全部当前数据
      await clearAll(page);
      const afterClear = await readLocal(page, 'chat_history_role_a');
      check('1f 导入前当前数据确已清空', afterClear === null, afterClear);

      // 1g 通过真实文件选择器导入
      await importBackup(page, backup.text);

      // 1h 逐库读回
      const lsAfter = await readLocal(page, 'chat_history_role_a');
      check('1h localStorage 键值原样恢复', lsAfter === SEED.localStorage.chat_history_role_a, lsAfter);

      const covers = await readStore(page, 'maomao-moments-cover', 1, 'covers');
      check('1i out-of-line key 恢复（键与值都在）',
        covers && covers.keys.includes('cover_role_a') &&
        covers.vals.some(v => v && v.title === '合成封面'),
        covers);

      const wallpapers = await readStore(page, 'maomao-media-store', 2, 'wallpapers');
      check('1j out-of-line key 恢复（wallpapers）',
        wallpapers && wallpapers.keys.includes('wp_home') &&
        wallpapers.vals.some(v => v && v.text === 'wallpaper-bytes'),
        wallpapers);

      const books = await readStore(page, 'maomao-reading-library', 1, 'books');
      check('1k inline keyPath 恢复（books）',
        books && books.vals.some(v => v && v.id === 'book_1' && v.title === '合成书'),
        books);

      const photos = await readStore(page, 'maomao_diary_photo_store_v1', 1, 'photos');
      check('1l inline keyPath 恢复（photos）',
        photos && photos.vals.some(v => v && v.key === 'photo_1' && v.data === 'photo-bytes-1'),
        photos);
      await ctx.close();
    }

    /* ---- 场景 1B：媒体 Blob 字节逐字节一致（base64 导出 → 导入还原为 Blob） ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx);
      const backup = await exportBackup(page);
      const obj = JSON.parse(backup.text);
      const audio = obj.indexedDB && obj.indexedDB['maomao-media-store'] && obj.indexedDB['maomao-media-store'].audio;
      const encoded = audio && audio[0] && audio[0].blob;
      check('1B-a Blob 以 base64 进入备份', typeof encoded === 'string' && encoded.length >= 4, typeof encoded);

      // 导出文件里的 base64 解码后与种子原始字节一致
      const decoded = await page.evaluate(b64 => {
        const bin = atob(b64); const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return Array.from(out);
      }, encoded || '');
      const expected = Array.from(Buffer.from('AUDIO_BYTES_\u0000\u0001\u00ff_end', 'utf8'));
      check('1B-b 导出 base64 解码字节与种子逐字节一致',
        decoded.length === expected.length && decoded.every((b, i) => b === expected[i]),
        { decodedLen: decoded.length, expectedLen: expected.length });

      // 清空后真实导入，读回 IndexedDB 里的 Blob 并逐字节比对
      await clearAll(page);
      await importBackup(page, backup.text);
      const restored = await page.evaluate(() => new Promise((res, rej) => {
        const r = indexedDB.open('maomao-media-store', 2);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('audio', 'readonly');
          const one = tx.objectStore('audio').get('track_1');
          one.onsuccess = async () => {
            const rec = one.result;
            if (!rec || !(rec.blob instanceof Blob)) { db.close(); return res(null); }
            const bytes = Array.from(new Uint8Array(await rec.blob.arrayBuffer()));
            db.close(); res(bytes);
          };
          one.onerror = () => { db.close(); rej(String(one.error)); };
        };
        r.onerror = () => rej(String(r.error));
      }));
      check('1B-c 导入后 IndexedDB 内是真实 Blob 且字节逐字节一致',
        restored && restored.length === expected.length && restored.every((b, i) => b === expected[i]),
        { restoredLen: restored && restored.length, expectedLen: expected.length });
      await ctx.close();
    }

    /* ---- 场景 1C：空 store 按 clearOnRestore 清空（备份里为空，本机有旧数据） ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx);
      const backup = await exportBackup(page);
      const obj = JSON.parse(backup.text);
      // 把 books 造空：清单/概览同步为 0，模拟"备份时该 store 为空"
      const lib = obj.indexedDB['maomao-reading-library'];
      lib.books = [];
      if (obj.__backup.manifest && obj.__backup.manifest.databases && obj.__backup.manifest.databases['maomao-reading-library'])
        obj.__backup.manifest.databases['maomao-reading-library'].stores.books = 0;
      if (obj.__backup.indexedDB) obj.__backup.indexedDB['maomao-reading-library'] = 1; // comments 1 条

      // 本机先放一条旧 books 记录
      await page.evaluate(() => new Promise((res, rej) => {
        const r = indexedDB.open('maomao-reading-library', 1);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('books', 'readwrite');
          tx.objectStore('books').put({ id: 'STALE_BOOK', title: '旧数据应被清空' });
          tx.oncomplete = () => { db.close(); res(); };
          tx.onerror = () => { db.close(); rej(String(tx.error)); };
        };
        r.onerror = () => rej(String(r.error));
      }));
      const beforeImport = await readStore(page, 'maomao-reading-library', 1, 'books');
      check('1C-a 导入前本机存在旧 books 记录',
        beforeImport && beforeImport.vals.some(v => v && v.id === 'STALE_BOOK'), beforeImport);

      await importBackup(page, JSON.stringify(obj));
      const afterImport = await readStore(page, 'maomao-reading-library', 1, 'books');
      check('1C-b 空 store 按 clearOnRestore 清空旧数据',
        afterImport && afterImport.vals.length === 0, afterImport);
      await ctx.close();
    }

    /* ---- 场景 2：损坏 manifest / base64 / 重复主键在任何写入前拒绝 ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx);
      const good = await exportBackup(page);
      const goodObj = JSON.parse(good.text);

      const badCases = [
        ['manifest 记录数不符', obj => { obj.__backup.manifest.localStorage.count = 999; }],
        ['base64 损坏', obj => {
          const audio = obj.indexedDB && obj.indexedDB['maomao-media-store'] &&
            obj.indexedDB['maomao-media-store'].audio;
          if (Array.isArray(audio) && audio.length && audio[0].blob !== undefined)
            audio[0].blob = '!!!not-base64!!!';
          else obj.__backup.manifest.localStorage.count = 999;
        }],
        ['重复主键', obj => {
          const lib = obj.indexedDB && obj.indexedDB['maomao-reading-library'];
          if (lib && Array.isArray(lib.books) && lib.books.length)
            lib.books.push(JSON.parse(JSON.stringify(lib.books[0])));
          else obj.__backup.manifest.localStorage.count = 999;
        }]
      ];

      for (const [label, mutate] of badCases) {
        const obj = JSON.parse(good.text);
        mutate(obj);
        const before = await readLocal(page, 'chat_history_role_a');
        await importBackup(page, JSON.stringify(obj));
        const after = await readLocal(page, 'chat_history_role_a');
        check('2 损坏数据拒绝且零改动：' + label, after === before, { before: !!before, after: !!after });
      }
      await ctx.close();
    }

    /* ---- 场景 3：账号不一致取消时零改动 ---- */
    {
      const ACC_A = 'MAO-AAAAAAAAAAAA';
      const ACC_B = 'MAO-BBBBBBBBBBBB';
      // 用账号 A 导出（manifest.account 记录 A）
      const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const pageA = await newSettingsPage(ctxA, { accountId: ACC_A });
      const good = await exportBackup(pageA);
      const obj = JSON.parse(good.text);
      const backupAccount = obj.__backup.manifest && obj.__backup.manifest.account;
      check('3a 备份清单记录了合成账号归属',
        !!backupAccount && JSON.stringify(backupAccount).includes(ACC_A), backupAccount);
      await ctxA.close();
      // 换账号 B 的干净页面导入，拒绝账号不一致 confirm
      const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const pageB = await newSettingsPage(ctxB, { accountId: ACC_B, acceptDialog: false });
      const before = await readLocal(pageB, 'chat_history_role_a');
      await importBackup(pageB, JSON.stringify(obj));
      const after = await readLocal(pageB, 'chat_history_role_a');
      check('3b 账号不一致取消后本机数据零改动', after === before, { before: !!before, after: !!after });
      await ctxB.close();

      const ctxSecond = await browser.newContext({ acceptDownloads: true });
      const prompts = [];
      const pageSecond = await newSettingsPage(ctxSecond, {
        accountId: ACC_B,
        acceptDialog(message) {
          prompts.push(message);
          return prompts.length === 1;
        }
      });
      const untouched = 'destination value';
      await pageSecond.evaluate(value => localStorage.setItem('chat_history_role_a', value), untouched);
      await importBackup(pageSecond, JSON.stringify(obj));
      const createdRestorePoint = await pageSecond.evaluate(async () =>
        (await indexedDB.databases()).some(db => db.name === 'maomao-restore-point'));
      check('3c 接受跨账号提示后仍可在覆盖确认取消，且未创建恢复点',
        prompts.length === 2 && prompts[0].includes(ACC_A) && prompts[1].includes('覆盖') &&
        !createdRestorePoint && await readLocal(pageSecond, 'chat_history_role_a') === untouched,
        { prompts, createdRestorePoint });
      await ctxSecond.close();
    }

    /* ---- 场景 4：旧 schema 1 备份兼容（跳过 IndexedDB，localStorage 仍可读） ---- */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const page = await newSettingsPage(ctx);
      const good = await exportBackup(page);
      const obj = JSON.parse(good.text);
      obj.__backup.schema = 1;
      delete obj.indexedDB;
      // 旧 schema 1 没有 IndexedDB 概念：清单与概览都不能声明任何库
      if (obj.__backup.manifest) delete obj.__backup.manifest.databases;
      if (obj.__backup.manifest && obj.__backup.manifest.media) delete obj.__backup.manifest.media;
      obj.__backup.indexedDB = {};
      obj.__backup.complete = true;
      await clearAll(page); // 清空后再导入，确保 localStorage 恢复来自备份而非残留种子
      await importBackup(page, JSON.stringify(obj));
      const lsAfter = await readLocal(page, 'chat_history_role_a');
      check('4 旧 schema 1 备份仍恢复 localStorage',
        lsAfter === SEED.localStorage.chat_history_role_a, lsAfter);
      await ctx.close();
    }
    {
      const ctx = await browser.newContext({ acceptDownloads: true });
      const page = await newSettingsPage(ctx);
      const archive = JSON.parse((await exportBackup(page)).text);
      delete archive.__backup.manifest;
      delete archive.__backup.complete;
      await clearAll(page);
      await importBackup(page, JSON.stringify(archive));
      const history = await readLocal(page, 'chat_history_role_a');
      const photos = await page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('maomao_diary_photo_store_v1', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const count = db.transaction('photos').objectStore('photos').count();
          count.onsuccess = () => { db.close(); resolve(count.result); };
          count.onerror = () => { db.close(); reject(count.error); };
        };
      }));
      check('5 旧 schema 2 无 manifest 时仍恢复本地数据和 IndexedDB',
        history === SEED.localStorage.chat_history_role_a && photos > 0, { history, photos });
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }

  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
