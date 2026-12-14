/* 贴纸媒体跨应用 + 备份媒体闭环核验 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block', acceptDownloads: true });
await ctx.route('**/*', route => {
  const u = route.request().url();
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  return route.continue();
});
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];

/* ---------- A 贴纸 mediaKey 聊天可用 ---------- */
const p = await ctx.newPage();
p.on('pageerror', e => errs.push('chat:' + e.message.slice(0, 100)));
await p.goto(ORIGIN + '/chat/chat/chat-detail.html?roleId=STICKER_ROLE', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(900);
const media = await p.evaluate(async () => {
  const svg = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#886060"/><text x="8" y="38" font-size="18" fill="#fff">STK</text></svg>');
  localStorage.setItem('sticker_libraries', JSON.stringify([{
    id: 'lib_media', name: '媒体贴纸库',
    stickers: [{ id: 'stk_media_1', desc: '媒体贴纸', img: '', mediaKey: 'sticker_media_stk_media_1' }]
  }]));
  const lib = JSON.parse(localStorage.getItem('sticker_libraries'))[0];
  const key = window.RoleStickerLibrary.stickerKey(lib.id, lib.stickers[0].id);
  // 选择该贴纸（角色收藏）
  const roleId = 'STICKER_ROLE';
  const favKey = 'chat_sticker_favorites_v1_' + encodeURIComponent(roleId);
  const ids = JSON.parse(localStorage.getItem(favKey) || '[]');
  if (ids.indexOf(key) < 0) { ids.push(key); localStorage.setItem(favKey, JSON.stringify(ids)); }
  // 媒体写入 IndexedDB（与设置页同一存储）
  await window.MAOMAOWallpaperStore.saveByKey('sticker_media_stk_media_1', svg);
  const catalog = window.RoleStickerLibrary.resolveSelected(roleId, [lib], 16);
  const hydrated = await window.RoleStickerLibrary.hydrateCatalog(catalog);
  const parsed = window.RoleStickerLibrary.parseReply('好的[[MAOMAO_STICKER:1]]', hydrated, 1);
  return {
    catalogLen: catalog.length,
    hasMediaKey: !!(catalog[0] && catalog[0].mediaKey),
    hydratedLen: hydrated.length,
    imgOk: !!(hydrated[0] && /^data:image\//.test(hydrated[0].img || '')),
    sentStickers: parsed.stickers.length,
    sentImgOk: !!(parsed.stickers[0] && /^data:image\//.test(parsed.stickers[0].img || '')),
    cleanText: parsed.text
  };
});
check('A 贴纸 mediaKey 进入角色表情目录', media.catalogLen === 1 && media.hasMediaKey, JSON.stringify(media));
check('A hydrate 后取回 IndexedDB 图片（聊天可显示）', media.hydratedLen === 1 && media.imgOk, JSON.stringify({ len: media.hydratedLen, imgOk: media.imgOk }));
check('A 解析角色表情标记后可发送真实图片', media.sentStickers === 1 && media.sentImgOk, JSON.stringify({ sentStickers: media.sentStickers, sentImgOk: media.sentImgOk }));
await p.close();

/* ---------- B 备份媒体闭环（导出包含贴纸媒体 → 清空 → 导入恢复） ---------- */
const s = await ctx.newPage();
s.on('pageerror', e => errs.push('settings:' + e.message.slice(0, 100)));
s.on('dialog', d => d.accept());
await s.goto(ORIGIN + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await s.waitForTimeout(1200);
const prep = await s.evaluate(async () => {
  const svg = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#111"/></svg>');
  localStorage.setItem('sticker_libraries', JSON.stringify([{ id: 'lib_backup', name: '备份贴纸库', stickers: [{ id: 'stk_b1', desc: '备份', img: '', mediaKey: 'sticker_media_stk_b1' }] }]));
  await window.MAOMAOWallpaperStore.saveByKey('sticker_media_stk_b1', svg);
  return { engine: typeof window.MAOMAOBackupEngine, store: typeof window.MAOMAOWallpaperStore };
});
check('B 备份引擎与媒体存储就绪', prep.engine === 'object' && prep.store === 'object', JSON.stringify(prep));

const downloadPromise = s.waitForEvent('download', { timeout: 20000 }).catch(() => null);
await s.evaluate(() => { window.__BACKUP_TEST__ = true; window.MAOMAOBackupEngine.exportAll(); });
const download = await downloadPromise;
let snapshot = null, snapPath = '';
if (download) {
  snapPath = await download.path();
  try { snapshot = JSON.parse(readFileSync(snapPath, 'utf8')); } catch (e) { snapshot = null; }
}
const idb = snapshot && snapshot.indexedDB && snapshot.indexedDB['maomao-media-store'];
const wallpapers = idb && idb.wallpapers;
const mediaKeys = Array.isArray(wallpapers) ? wallpapers.map(r => String(r && (r.key || r.id || ''))) : Object.keys(wallpapers || {});
check('B 导出快照包含贴纸媒体（maomao-media-store.wallpapers）',
  !!snapshot && !!wallpapers && JSON.stringify(wallpapers).includes('sticker_media_stk_b1'),
  JSON.stringify({ files: snapshot ? Object.keys(snapshot) : null, keys: mediaKeys.slice(0, 6) }));

if (snapshot) {
  await s.evaluate(async () => {
    await new Promise((resolve) => {
      const req = indexedDB.open('maomao-media-store');
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('wallpapers', 'readwrite');
          tx.objectStore('wallpapers').clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) { resolve(false); }
      };
      req.onerror = () => resolve(false);
    });
  });
  const cleared = await s.evaluate(() => window.MAOMAOWallpaperStore.getByKey('sticker_media_stk_b1').then(v => !v).catch(() => false));
  await s.evaluate((payload) => {
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const file = new File([blob], 'backup.json', { type: 'application/json' });
    try { window.MAOMAOBackupEngine.importFile(file); } catch (e) {}
  }, snapshot).catch(() => {});
  await s.waitForTimeout(2500);
  try { await s.waitForLoadState('domcontentloaded'); } catch (e) {}
  await s.waitForTimeout(1200);
  const restored = await s.evaluate(() => window.MAOMAOWallpaperStore && window.MAOMAOWallpaperStore.getByKey('sticker_media_stk_b1')
    .then(v => /^data:image\//.test(String(v || ''))).catch(() => false)).catch(() => false);
  check('B 清空后导入快照可恢复贴纸媒体', cleared && restored === true, JSON.stringify({ cleared, restored }));
}
await s.close();

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
