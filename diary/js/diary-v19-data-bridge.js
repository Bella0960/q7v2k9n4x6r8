/*
 * Diary V19 第二阶段数据桥。
 *
 * 视觉原稿仍由 diary-v19-hidden-functions-v4.html 自身脚本渲染；本文件只在其启动前
 * 从正式键 maomao_diary_entries_v1 读取记录，并把照片写入既有 IndexedDB。
 * 不创建第二套正式日记存储，不改变原稿 DOM/CSS。
 */
(function (global) {
  'use strict';

  var OFFICIAL_KEY = 'maomao_diary_entries_v1';
  var V19_KEY = 'mao-diary-v19-preview-v1';
  var PHOTO_DB = 'maomao_diary_photo_store_v1';
  var PHOTO_STORE = 'photos';
  var MAX_PHOTOS = 8;

  function isObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function readJSON(storage, key, fallback) {
    try {
      var raw = storage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function dateOnly(value) {
    if (typeof value !== 'string' || !value) return '';
    var m = value.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (!m) return '';
    return m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
  }

  function timeFromValue(value) {
    if (!value) return '';
    if (typeof value === 'string') {
      var hm = value.match(/T(\d{2}):(\d{2})/);
      if (hm) return hm[1] + ':' + hm[2];
      var shortTime = value.match(/^(\d{2}):(\d{2})$/);
      if (shortTime) return value;
    }
    var d = new Date(value);
    if (!Number.isNaN(d.getTime())) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return '';
  }

  function displayDate(isoDate) {
    var d = dateOnly(isoDate);
    if (!d) return '';
    var p = d.split('-');
    return p[2] + '.' + p[1];
  }

  function normalizeTags(value) {
    if (Array.isArray(value)) {
      return value.map(function (tag) { return String(tag || '').trim().replace(/^#+/, ''); })
        .filter(Boolean).slice(0, 12);
    }
    if (typeof value === 'string') {
      return value.split(/[,，、]/).map(function (tag) {
        return tag.trim().replace(/^#+/, '');
      }).filter(Boolean).slice(0, 12);
    }
    return [];
  }

  function tagsToText(value) {
    if (Array.isArray(value)) return value.join(', ');
    if (typeof value === 'string') return value;
    return '';
  }

  function normalizeComments(value) {
    return Array.isArray(value) ? value.filter(isObject) : [];
  }

  function validV19Record(row) {
    return isObject(row) && typeof row.id === 'string' &&
      typeof row.body === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.day);
  }

  /* 正式记录 -> V19 内存模型。photos 由 IndexedDB 异步补齐。 */
  function toV19Entry(entry, photos) {
    if (!isObject(entry)) return null;
    var day = dateOnly(entry.day) || dateOnly(entry.date) || dateOnly(entry.createdAt) ||
      dateOnly(entry.updatedAt) || new Date().toISOString().slice(0, 10);
    var title = typeof entry.title === 'string' ? entry.title : '';
    var content = typeof entry.content === 'string' ? entry.content : '';
    var body = typeof entry.body === 'string' && entry.body.trim()
      ? entry.body
      : [title, content].filter(Boolean).join('\n\n');
    var tags = normalizeTags(entry.tags);
    var noteType = entry.noteType || entry.kind || '日记';
    if (noteType !== '备忘' && noteType !== '日记') noteType = '日记';

    return Object.assign({}, entry, {
      id: String(entry.id),
      day: day,
      date: displayDate(day),
      title: title,
      content: content,
      body: body,
      time: entry.time || timeFromValue(entry.updatedAt || entry.createdAt) || '00:00',
      kind: noteType,
      noteType: noteType,
      author: entry.author === 'me' && !entry.authorName && !entry.charWritten ? '本人' :
        String(entry.author ?? '') || (entry.authorName || entry.authorUnverified || entry.charWritten ? '未知' : '本人'),
      mood: typeof entry.mood === 'string' ? entry.mood : '',
      tags: tagsToText(tags),
      tagList: tags,
      remark: typeof entry.remark === 'string' ? entry.remark :
        (typeof entry.personalNote === 'string' ? entry.personalNote : String(entry.personalRemark?.text || '')),
      favorite: !!entry.favorite,
      pinned: !!entry.pinned,
      charComments: normalizeComments(entry.charComments),
      photos: Array.isArray(photos) ? photos.filter(Boolean).slice(0, MAX_PHOTOS) : [],
      photoCount: Number(entry.photoCount) || (Array.isArray(photos) ? photos.filter(Boolean).length : 0)
    });
  }

  /* V19 保存结果 -> 正式存储。保留旧字段和角色留言，不把照片正文写入 localStorage。 */
  function toOfficialEntry(row, previous) {
    if (!validV19Record(row)) return null;
    var old = isObject(previous) ? previous : {};
    var title = typeof row.title === 'string' ? row.title : '';
    var content = typeof row.content === 'string' ? row.content :
      (row.body || '').replace(/^[\s\S]*?\n\n/, function (firstBlock) {
        // 只有首段被拆成标题时才移除；无法可靠判断时保留完整 body，避免丢正文。
        return title && firstBlock.trim() === title ? '' : firstBlock;
      });
    var tags = normalizeTags(row.tags);
    var noteType = row.kind === '备忘' ? '备忘' : (row.noteType === '备忘' ? '备忘' : '日记');
    var nowIso = new Date().toISOString();
    var createdAt = old.createdAt || row.createdAt || nowIso;
    var photos = Array.isArray(row.photos) ? row.photos.filter(function (p) {
      return typeof p === 'string' && p.length > 0;
    }).slice(0, MAX_PHOTOS) : [];
    var charComments = normalizeComments(row.charComments ?? old.charComments);
    var next = Object.assign({}, old, {
      id: row.id,
      date: row.day,
      title: title,
      content: content,
      mood: row.mood || '',
      noteType: noteType,
      kind: noteType,
      tags: tags,
      remark: typeof row.remark === 'string' ? row.remark : '',
      favorite: !!row.favorite,
      pinned: !!row.pinned,
      charComments: charComments,
      photoCount: photos.length || Number(row.photoCount) || 0,
      createdAt: createdAt,
      updatedAt: nowIso
    });

    // V19 专用展示字段不进入旧正式结构；body 可作为兼容冗余，但旧页面以 title/content 为准。
    next.body = row.body || [title, content].filter(Boolean).join('\n\n');
    next.time = row.time || timeFromValue(nowIso);
    for (const k of ['author','authorName','charWritten','boundRole','autoRole','peekRole','private','isPrivate','visibility','locked']) {
      if (Object.hasOwn(row,k)) next[k]=row[k];
    }
    if (row.author==='本人') next.author='me';
    if (old.personalRemark && typeof old.personalRemark==='object' && row.remark!==old.personalRemark.text)
      next.personalRemark={...old.personalRemark,text:row.remark,updatedAt:nowIso};
    next.photoCount = photos.length;
    delete next.photos;
    delete next.photo;
    return { entry: next, photos: photos };
  }

  function photoKey(entryId, index) {
    return String(entryId) + '::' + index;
  }

  function openPhotoDB() {
    if (!global.indexedDB) return Promise.reject(new Error('IndexedDB unavailable'));
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open(PHOTO_DB, 1);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) {
          db.createObjectStore(PHOTO_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('photo db open failed')); };
      request.onblocked = function () { reject(new Error('photo db blocked')); };
    });
  }

  function photoRequest(mode, work) {
    return openPhotoDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(PHOTO_STORE, mode);
        var store = tx.objectStore(PHOTO_STORE);
        var result;
        try { result = work(store); } catch (error) { reject(error); return; }
        tx.oncomplete = function () {
          db.close();
          resolve(result && result.result !== undefined ? result.result : result);
        };
        tx.onerror = function () { db.close(); reject(tx.error || new Error('photo tx failed')); };
        tx.onabort = function () { db.close(); reject(tx.error || new Error('photo tx aborted')); };
      });
    });
  }

  function getAllPhotoRows() {
    return photoRequest('readonly', function (store) { return store.getAll(); })
      .then(function (rows) { return Array.isArray(rows) ? rows : []; });
  }

  function groupPhotos(rows) {
    var grouped = Object.create(null);
    rows.forEach(function (row) {
      if (!isObject(row) || typeof row.key !== 'string') return;
      var split = row.key.lastIndexOf('::');
      if (split < 0) return;
      var id = row.key.slice(0, split);
      var index = Number(row.key.slice(split + 2));
      if (!Number.isInteger(index) || index < 0 || index >= MAX_PHOTOS || !row.data) return;
      if (!grouped[id]) grouped[id] = [];
      grouped[id][index] = row.data;
    });
    return grouped;
  }

  function embeddedPhotos(entry) {
    if (!isObject(entry)) return [];
    if (Array.isArray(entry.photos)) return entry.photos.filter(function (p) {
      return typeof p === 'string' && p;
    }).slice(0, MAX_PHOTOS);
    if (typeof entry.photo === 'string' && entry.photo) return [entry.photo];
    return [];
  }

  function mergeInitialRecords(official, v19) {
    var officialList = Array.isArray(official) ? official.filter(isObject) : [];
    var v19List = Array.isArray(v19) ? v19.filter(isObject) : [];
    var ids = new Set(officialList.map(function (e) { return String(e.id); }));
    var merged = officialList.slice();

    v19List.forEach(function (row) {
      if (!validV19Record(row) || ids.has(row.id)) return;
      // sample-* 是 V19 原稿内置演示数据；只有用户新建的 local-* 或真实旧 ID 才允许迁移。
      if (String(row.id).indexOf('sample-') === 0) return;
      merged.push(row);
      ids.add(row.id);
    });
    return merged;
  }

  function startOriginalApp() {
    var holder = document.querySelector('script[data-maomao-diary-app]');
    if (!holder || holder.dataset.started === '1') return;
    holder.dataset.started = '1';
    var script = document.createElement('script');
    script.textContent = holder.textContent;
    document.body.appendChild(script);
    global.dispatchEvent(new global.CustomEvent('mao:diary-app-started'));
  }

  let raw, original, visible, busy = false;
  const scope = global.MaoNotebook;
  function checkSnapshot() {
    scope.check();
    if (localStorage.getItem(OFFICIAL_KEY)!==raw) throw Error('日记已更新，请刷新');
  }
  async function boot() {
    document.getElementById('fragments')?.replaceChildren();
    try {
      raw = localStorage.getItem(OFFICIAL_KEY);
      original = JSON.parse(raw ?? '[]');
      if (!Array.isArray(original) || original.some(e => !e || !e.id) ||
          new Set(original.map(e => String(e.id))).size !== original.length) throw Error();
      const legacy = !scope.account && raw == null ? readJSON(localStorage,V19_KEY,[]) : [];
      const entries = mergeInitialRecords(original.filter(scope.owns),legacy);
      const grouped = groupPhotos(await getAllPhotoRows());
      visible = entries.map(e => {
        const photos = grouped[String(e.id)] || embeddedPhotos(e);
        if (photos.length !== photos.filter(Boolean).length) throw Error();
        if (photos.filter(Boolean).length < Number(e.photoCount || 0)) throw Error();
        return toV19Entry(e,photos);
      });
      api.entries = structuredClone(visible);
      startOriginalApp();
    } catch {
      const app=document.getElementById('p-diary');
      if(app) app.inert=true;
      global.toast('日记或照片读取失败，原数据已保留，请检查本机存储后刷新');
    }
  }

  // One IDB transaction for all changed photos. Publish text only after every
  // request succeeded. Abort on stale snapshots, quota errors or account changes.
  async function save(rows) {
    if (busy) throw Error('正在保存');
    busy = true;
    let db;
    try {
      scope.check();
      const snapshot = structuredClone(rows);
      const before = new Map(visible.map(e => [e.id,e]));
      const existing = new Map(original.map(e => [String(e.id),e]));
      const seen = new Set();
      const changes = [];
      const next = original.filter(e => !scope.owns(e));
      for (const row of snapshot) {
        const old = existing.get(row.id);
        if (!validV19Record(row) || seen.has(row.id) || (old && !scope.owns(old))) throw Error();
        seen.add(row.id);
        const previous = before.get(row.id);
        if (old && JSON.stringify(previous) === JSON.stringify(row)) { next.push(old); continue; }
        const mapped = toOfficialEntry(row,old);
        if (scope.account) mapped.entry.accountId = scope.account;
        next.push(mapped.entry);
        if (!old || embeddedPhotos(old).length || JSON.stringify(previous.photos)!==JSON.stringify(row.photos))
          changes.push([row.id,mapped.photos,!old]);
      }
      for (const id of before.keys()) if (!seen.has(id)) changes.push([id,[],false]);
      const payload = JSON.stringify(next);
      db = await openPhotoDB();
      await new Promise((resolve,reject) => {
        const tx = db.transaction(PHOTO_STORE,'readwrite');
        const store = tx.objectStore(PHOTO_STORE);
        let published = false;
        tx.onabort = () => {
          try {
            if (published && localStorage.getItem(OFFICIAL_KEY) === payload) {
              if (raw == null) localStorage.removeItem(OFFICIAL_KEY);
              else localStorage.setItem(OFFICIAL_KEY,raw);
            }
          } finally { reject(Error('日记保存失败')); }
        };
        tx.oncomplete = resolve;
        for (const [id,photos,fresh] of changes) {
          for (let i=0;i<MAX_PHOTOS;i++) {
            const key = photoKey(id,i);
            if (photos[i]) store[fresh?'add':'put']({key,data:photos[i],updatedAt:Date.now()});
            else if (!fresh) store.delete(key);
          }
        }
        store.count().onsuccess = () => {
          try {
            scope.check();
            if (localStorage.getItem(OFFICIAL_KEY) !== raw) throw Error();
            localStorage.setItem(OFFICIAL_KEY,payload);
            published = true;
          } catch { tx.abort(); }
        };
      });
      raw = payload;
      original = next;
      visible = snapshot;
    } finally { db?.close(); busy = false; }
  }

  async function restore(file,rows) {
    const backup = JSON.parse(await file.text());
    if (![1,2,undefined].includes(backup.version) || !Array.isArray(backup.entries) ||
        (backup.app && backup.app !== 'MAOMAO Journal')) throw Error();
    const ids = new Set(rows.map(e => e.id));
    const added = [];
    for (const e of backup.entries) {
      if (!isObject(e) || !['string','number'].includes(typeof e.id) || !String(e.id).trim() ||
          (e.accountId != null && !scope.owns(e)) || Object.hasOwn(e,'__proto__')) throw Error();
      if (['title','body','content','time','remark','mood'].some(k=>e[k]!=null && typeof e[k]!=='string') ||
          (e.photoCount != null && (!Number.isInteger(e.photoCount) || e.photoCount<0)) ||
          (e.tags!=null && typeof e.tags!=='string' && !Array.isArray(e.tags))) throw Error();
      const day = e.day || e.date;
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || new Date(day).toISOString().slice(0,10)!==day ||
          typeof (e.body ?? e.content) !== 'string' || (e.photos != null && !Array.isArray(e.photos)) ||
          (e.charComments != null && (!Array.isArray(e.charComments) ||
            e.charComments.some(c=>!c || typeof c.text!=='string' || (c.accountId!=null && !scope.owns(c)))))) throw Error();
      const photos = e.photos?.length ? e.photos : e.photo ? [e.photo] : [];
      if (photos.length>MAX_PHOTOS || Number(e.photoCount)>photos.length) throw Error();
      for (const src of photos) {
        if (typeof src!=='string' || !/^data:image\/(png|webp|jpeg|gif);base64,[a-z0-9+/]+=*$/i.test(src)) throw Error();
        const image = new Image();
        image.src = src;
        await image.decode();
      }
      if (ids.has(String(e.id))) continue;
      ids.add(String(e.id));
      const entry = toV19Entry({...e,date:day},photos);
      if (!entry.content && !entry.title) entry.content=entry.body;
      delete entry.peekRole;
      delete entry.autoRole;
      added.push(entry);
    }
    return added;
  }

  var api = { save,restore,checkSnapshot,
    OFFICIAL_KEY: OFFICIAL_KEY,
    V19_KEY: V19_KEY,
    dateOnly: dateOnly,
    normalizeTags: normalizeTags,
    toV19Entry: toV19Entry,
    toOfficialEntry: toOfficialEntry,
    groupPhotos: groupPhotos,
    mergeInitialRecords: mergeInitialRecords
  };

  global.MaoDiaryV19Bridge = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
