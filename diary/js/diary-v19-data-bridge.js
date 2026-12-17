/*
 * Diary V19 第二阶段数据桥。
 *
 * 视觉原稿仍由 diary-v19-hidden-functions-v4.html 自身脚本渲染；本文件只在其启动前
 * 把 V19 样机存储映射回正式键 maomao_diary_entries_v1，并把照片写入既有 IndexedDB。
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

  function writeJSON(storage, key, value) {
    storage.setItem(key, JSON.stringify(value));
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
    var day = dateOnly(entry.date) || dateOnly(entry.createdAt) ||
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
      author: typeof entry.author === 'string' && entry.author ? entry.author : '本人',
      mood: typeof entry.mood === 'string' ? entry.mood : '',
      tags: tagsToText(tags),
      tagList: tags,
      remark: typeof entry.remark === 'string' ? entry.remark :
        (typeof entry.personalNote === 'string' ? entry.personalNote : ''),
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
    var commentIds = new Set();
    var charComments = normalizeComments(row.charComments)
      .concat(normalizeComments(old.charComments))
      .filter(function (comment) {
        var id = String(comment.id || comment.createdAt || '');
        if (!id || commentIds.has(id)) return false;
        commentIds.add(id);
        return true;
      });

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
      .then(function (rows) { return Array.isArray(rows) ? rows : []; })
      .catch(function () { return []; });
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

  function saveEntryPhotos(entryId, photos) {
    return photoRequest('readwrite', function (store) {
      for (var i = 0; i < MAX_PHOTOS; i += 1) {
        if (photos[i] != null) {
          store.put({ key: photoKey(entryId, i), data: photos[i], updatedAt: Date.now() });
        } else {
          store.delete(photoKey(entryId, i));
        }
      }
    });
  }

  function deleteEntryPhotos(entryId) {
    return photoRequest('readwrite', function (store) {
      for (var i = 0; i < MAX_PHOTOS; i += 1) {
        store.delete(photoKey(entryId, i));
      }
    });
  }

  function embeddedPhotos(entry) {
    if (!isObject(entry)) return [];
    if (Array.isArray(entry.photos)) return entry.photos.filter(function (p) {
      return typeof p === 'string' && p;
    }).slice(0, MAX_PHOTOS);
    if (typeof entry.photo === 'string' && entry.photo) return [entry.photo];
    return [];
  }

  function migrateEmbeddedPhotos(entries) {
    var chain = Promise.resolve();
    entries.forEach(function (entry) {
      var photos = embeddedPhotos(entry);
      if (!photos.length || !entry.id) return;
      chain = chain.then(function () { return saveEntryPhotos(entry.id, photos); })
        .catch(function () { /* 保留原字段，等待下次迁移；不阻断文字读取。 */ });
    });
    return chain;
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

  function installWriteBridge() {
    var originalSetItem = Storage.prototype.setItem;
    var syncChain = Promise.resolve();

    Storage.prototype.setItem = function (key, value) {
      if (this === window.localStorage && key === V19_KEY) {
        var parsed;
        try {
          parsed = JSON.parse(String(value));
        } catch (_) {
          return originalSetItem.call(this, key, value);
        }

        if (Array.isArray(parsed)) {
          var previousOfficial = readJSON(window.localStorage, OFFICIAL_KEY, []);
          var oldById = new Map((Array.isArray(previousOfficial) ? previousOfficial : [])
            .filter(isObject).map(function (e) { return [String(e.id), e]; }));
          var officialRows = [];
          var photoJobs = [];

          parsed.forEach(function (row) {
            var mapped = toOfficialEntry(row, oldById.get(row.id));
            if (!mapped) return;
            officialRows.push(mapped.entry);
            if (mapped.photos.length) {
              photoJobs.push({ id: mapped.entry.id, photos: mapped.photos });
            }
          });

          var officialPayload = JSON.stringify(officialRows);
          originalSetItem.call(window.localStorage, OFFICIAL_KEY, officialPayload);

          photoJobs.forEach(function (job) {
            syncChain = syncChain.then(function () {
              return saveEntryPhotos(job.id, job.photos);
            }).catch(function (error) {
              global.dispatchEvent(new global.CustomEvent('mao:diary-photo-save-failed', {
                detail: { id: job.id, message: String(error && error.message || error) }
              }));
            });
          });

          var nextIds = new Set(officialRows.map(function (entry) { return entry.id; }));
          oldById.forEach(function (_entry, deletedId) {
            if (nextIds.has(deletedId)) return;
            syncChain = syncChain.then(function () {
              return deleteEntryPhotos(deletedId);
            }).catch(function () { /* 文字已删除；残留照片不阻断主流程。 */ });
          });

          // V19 展示键只保留文字和 photoCount，避免照片 dataURL 同时撑大两套 localStorage。
          var diskV19 = parsed.map(function (row) {
            if (!validV19Record(row)) return row;
            var copy = Object.assign({}, row);
            copy.photoCount = Array.isArray(copy.photos) ? copy.photos.length : copy.photoCount;
            delete copy.photos;
            return copy;
          });
          return originalSetItem.call(this, key, JSON.stringify(diskV19));
        }
      }
      return originalSetItem.call(this, key, value);
    };

    return function flush() { return syncChain; };
  }

  function boot() {
    var storage = window.localStorage;
    var officialRaw = readJSON(storage, OFFICIAL_KEY, null);
    var v19Raw = readJSON(storage, V19_KEY, null);
    var sourceEntries;

    if (officialRaw == null) {
      sourceEntries = Array.isArray(v19Raw) ? v19Raw : [];
    } else {
      sourceEntries = mergeInitialRecords(officialRaw, v19Raw);
    }

    installWriteBridge();

    migrateEmbeddedPhotos(sourceEntries).then(function () {
      return getAllPhotoRows();
    }).then(function (photoRows) {
      var photosById = groupPhotos(photoRows);
      var hydrated = sourceEntries.map(function (entry) {
        var embedded = embeddedPhotos(entry);
        var idPhotos = photosById[String(entry.id)] || [];
        var photos = [];
        for (var i = 0; i < MAX_PHOTOS; i += 1) {
          photos.push(idPhotos[i] || embedded[i] || '');
        }
        return toV19Entry(entry, photos.filter(Boolean));
      }).filter(Boolean);

      writeJSON(storage, V19_KEY, hydrated);
      if (officialRaw == null || !Array.isArray(officialRaw)) {
        var official = hydrated.map(function (entry) {
          return toOfficialEntry(entry, entry);
        }).filter(Boolean).map(function (x) { return x.entry; });
        writeJSON(storage, OFFICIAL_KEY, official);
      }
      startOriginalApp();
    }).catch(function () {
      // IDB 不可用时仍允许文字日记启动；照片错误不能让整个日记白屏。
      var fallback = sourceEntries.map(function (entry) {
        return toV19Entry(entry, embeddedPhotos(entry));
      }).filter(Boolean);
      writeJSON(storage, V19_KEY, fallback);
      startOriginalApp();
    });
  }

  var api = {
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
