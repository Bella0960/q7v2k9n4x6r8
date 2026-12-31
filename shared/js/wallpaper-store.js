/* MAOMAO · shared wallpaper persistence
   IndexedDB avoids localStorage quota failures for large wallpaper data URLs.
   Falls back to the legacy localStorage key for older browsers and existing saved wallpapers. */
(function (window, document) {
  'use strict';

  var DB_NAME = 'maomao-media-store';
  var DB_VERSION = 2;  // schema 2：新增 audio store 用于本地音乐持久化；wallpapers store 在 version 1 已创建，幂等检查即可
  var STORE_NAME = 'wallpapers';
  var WALLPAPER_KEY = 'home_custom_wallpaper';
  var TOMBSTONE_KEY = 'maomao_wallpaper_deleted_v1';
  var dbPromise = null;
  // 删除代次只在当前页面生命周期内阻止“旧 localStorage 读取 → 异步迁移写回”竞态；
  // 持久墓碑用于删除成功后阻止旧副本/异常恢复数据再次迁移。
  var migrationGen = Object.create(null);
  var deletedInMemory = Object.create(null);

  function openDB() {
    if (dbPromise) return dbPromise;
    try {
      if (!('indexedDB' in window)) {
        dbPromise = null;
        var unavailable = new Error('IndexedDB is unavailable');
        unavailable.code = 'WALLPAPER_DB_UNAVAILABLE';
        return Promise.reject(unavailable);
      }
      dbPromise = new Promise(function (resolve, reject) {
        var request;
        try {
          request = window.indexedDB.open(DB_NAME, DB_VERSION);
        } catch (error) {
          reject(error);
          return;
        }
        request.onupgradeneeded = function () {
          var db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
          // 音乐模块的 audio store（幂等保障——不管哪个模块先升 v2，所有 store 都要存在）
          if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', { keyPath: 'id' });
        };
        request.onsuccess = function () {
          var db = request.result;
          // 其他标签页需要升级时主动释放连接，避免本页长期阻塞 versionchange。
          db.onversionchange = function () {
            try { db.close(); } catch (error) {}
            dbPromise = null;
          };
          resolve(db);
        };
        request.onerror = function () { reject(request.error || new Error('Could not open wallpaper storage')); };
        request.onblocked = function () {
          var error = new Error('Wallpaper storage upgrade is blocked by another tab');
          error.code = 'WALLPAPER_DB_BLOCKED';
          reject(error);
        };
      }).catch(function (error) {
        dbPromise = null;
        throw error;
      });
      return dbPromise;
    } catch (e) {
      dbPromise = null;
      return Promise.reject(e);
    }
  }

  function readDB(key, original) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var request = tx.objectStore(STORE_NAME).get(key || WALLPAPER_KEY);
        request.onsuccess = function () {
          var value = request.result;
          resolve(original ? value : typeof value === 'string' ? value : (value && value.dataUrl) || '');
        };
        request.onerror = function () { reject(request.error || new Error('Could not read wallpaper')); };
        tx.onabort = function () { reject(tx.error || new Error('Wallpaper read was aborted')); };
      });
    });
  }

  function writeDB(key, dataUrl, shape) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var record={dataUrl:dataUrl,updatedAt:Date.now()};if(shape)record.iconShape=shape;
        tx.objectStore(STORE_NAME).put(record,key||WALLPAPER_KEY);
        tx.oncomplete = function () {
          try { window.localStorage.removeItem(key || WALLPAPER_KEY); } catch (error) {}
          resolve(true);
        };
        tx.onerror = function () { reject(tx.error || new Error('Could not save wallpaper')); };
        tx.onabort = function () { reject(tx.error || new Error('Wallpaper save was aborted')); };
      });
    });
  }

  function readLegacy(key) {
    try { return window.localStorage.getItem(key || WALLPAPER_KEY) || ''; }
    catch (error) { return ''; }
  }

  function nextMigrationGen(key) {
    key = String(key || WALLPAPER_KEY);
    migrationGen[key] = (migrationGen[key] || 0) + 1;
    return migrationGen[key];
  }

  function readTombstones() {
    try {
      var raw = window.localStorage.getItem(TOMBSTONE_KEY);
      var map = raw ? JSON.parse(raw) : {};
      return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
    } catch (error) { return {}; }
  }

  function isDeleted(key) {
    key = String(key || WALLPAPER_KEY);
    if (deletedInMemory[key]) return true;
    return Object.prototype.hasOwnProperty.call(readTombstones(), key);
  }

  function markDeleted(key) {
    key = String(key || WALLPAPER_KEY);
    deletedInMemory[key] = Date.now();
    try {
      var map = readTombstones();
      map[key] = Date.now();
      window.localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(map));
    } catch (error) { /* 当前会话仍有内存墓碑；存储不可用时不能阻断用户删除。 */ }
  }

  function clearDeleted(key) {
    key = String(key || WALLPAPER_KEY);
    delete deletedInMemory[key];
    try {
      var map = readTombstones();
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        delete map[key];
        window.localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(map));
      }
    } catch (error) { /* 新图已写入主存储；墓碑清理失败不应回滚保存。 */ }
  }

  function removeLegacyQuietly(key) {
    try { window.localStorage.removeItem(key || WALLPAPER_KEY); } catch (error) {}
  }

  function deleteDBQuietly(key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = tx.onabort = function () { resolve(false); };
        } catch (error) { resolve(false); }
      });
    }).catch(function () { return false; });
  }

  // A legacy migration must never overwrite a newer real IDB image. The compare,
  // write and read of the current record are performed in one readwrite transaction;
  // no fire-and-forget overwrite, and no unconditional deletion after a late result.
  function migrateLegacyIfCurrent(key, legacy, generation) {
    var stamp = 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
    function stillCurrent() {
      return !isDeleted(key) && generation === (migrationGen[key] || 0) && readLegacy(key) === legacy;
    }
    function actualValue(record) { return typeof record === 'string' ? record : (record && record.dataUrl) || ''; }
    // If a deletion/local change wins in another document immediately after the
    // migration commits, undo only this exact migrated record, never a newer image.
    function finishLate() {
      return openDB().then(function(db){return new Promise(function(resolve,reject){
        var tx=db.transaction(STORE_NAME,'readwrite'),store=tx.objectStore(STORE_NAME),req=store.get(key),actual='',shape='';
        req.onsuccess=function(){var row=req.result;actual=actualValue(row);shape=row&&row.iconShape||'';if(row&&row.migrationToken===stamp&&!stillCurrent()){
          store.delete(key);actual=isDeleted(key)?'':readLegacy(key);shape='';
        }};
        req.onerror=function(){reject(req.error||new Error('Wallpaper migration cleanup read failed'));};
        tx.oncomplete=function(){resolve({dataUrl:actual,shape:shape});};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Wallpaper migration cleanup failed'));};
      });});
    }
    return openDB().then(function (db) {return new Promise(function(resolve,reject){
      var tx=db.transaction(STORE_NAME,'readwrite'),store=tx.objectStore(STORE_NAME),req=store.get(key),migrated=false,actual='',shape='';
      req.onsuccess=function(){
        actual=actualValue(req.result);shape=req.result&&req.result.iconShape||'';
        if(actual)return; // A real write from another tab/package already won.
        if(!stillCurrent()){actual=isDeleted(key)?'':readLegacy(key);shape='';return;}
        var put=store.put({dataUrl:legacy,updatedAt:Date.now(),migrationToken:stamp},key);migrated=true;actual=legacy;shape='';
        put.onerror=function(){reject(put.error||new Error('Wallpaper migration write failed'));};
      };
      req.onerror=function(){reject(req.error||new Error('Wallpaper migration read failed'));};
      tx.oncomplete=function(){
        if(migrated&&!stillCurrent()){finishLate().then(resolve,reject);return;}
        // Only remove the legacy bytes when they are still the same bytes we copied.
        if(migrated&&stillCurrent())removeLegacyQuietly(key);
        // Carry the winning row's shape so desktop-icon callers need no
        // extra read just to recover it after a concurrent write.
        resolve({dataUrl:actual,shape:shape});
      };
      tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Wallpaper migration aborted'));};
    });});
  }

  /* 按独立 key 读取图片。旧的 localStorage 图片会在成功后迁移到 IndexedDB。
     已明确删除的 key 不得被迟到的旧副本迁移“复活”。 */
  function getByKey(key) {
    key = String(key || WALLPAPER_KEY);
    var generation = migrationGen[key] || 0;
    return readDB(key).then(function (value) {
      if (value) return value;
      if (isDeleted(key)) {
        removeLegacyQuietly(key);
        return '';
      }
      var legacy = readLegacy(key);
      if (!legacy || isDeleted(key)) return '';
      return migrateLegacyIfCurrent(key,legacy,generation).then(function(result){return result.dataUrl;}).catch(function(){
        // A failed migration must preserve its legacy value, and must not hide a
        // successfully committed IDB image if a concurrent writer actually won.
        return readDB(key).catch(function(){return '';}).then(function(saved){return saved||(isDeleted(key)?'':readLegacy(key));});
      });
    }).catch(function () {
      if (isDeleted(key)) {
        removeLegacyQuietly(key);
        return '';
      }
      return readLegacy(key);
    });
  }

  function iconShape(value) { return ['original','square','circle','heart'].indexOf(value)>=0 ? value : ''; }
  function isDesktopIconKey(key){return /^home_icon_(?:img_|preset_img_v1_icons_[a-z0-9_]+_)app_[a-z0-9_-]+$/.test(key);}
  function desktopIconRecord(value){return value&&typeof value==='object'?{dataUrl:value.dataUrl||'',shape:iconShape(value.iconShape)}:{dataUrl:value||'',shape:''};}
  // The caller has already read this key and found no IDB row, and captured
  // the still-current legacy value. Go straight to the CAS migration: its
  // readwrite get is the guard against a concurrent writer (and returns that
  // writer's shape), so re-reading the known-missing key first — as a fresh
  // getDesktopIcon/getByKey round trip would — is pure duplicate work. Only
  // a failed migration re-reads once, preferring a row that landed meanwhile
  // and otherwise falling back to the preserved legacy bytes.
  function migrateDesktopIconLegacy(key,legacy) {
    return migrateLegacyIfCurrent(key,legacy,migrationGen[key]||0).then(function(result){
      return {dataUrl:result.dataUrl,shape:iconShape(result.shape)};
    }).catch(function(){
      return readDB(key,true).then(function(row){
        return row?desktopIconRecord(row):desktopIconRecord(isDeleted(key)?'':readLegacy(key));
      },function(){return desktopIconRecord(isDeleted(key)?'':readLegacy(key));});
    });
  }
  function getDesktopIcon(key) {
    if(!isDesktopIconKey(key))return Promise.reject(Error('Invalid desktop icon key'));
    return readDB(key,true).catch(function(){return null;}).then(function(row){
      if(row)return desktopIconRecord(row);
      var legacy=isDeleted(key)?'':readLegacy(key);
      if(!legacy)return desktopIconRecord('');
      return migrateDesktopIconLegacy(key,legacy);
    });
  }

  // Batch variant for the desktop first paint: one readonly transaction for
  // every visible icon instead of one transaction per tile competing with
  // the first frames after a cold return. Keys the batch found missing but
  // with a legacy value migrate directly from that known-missing state;
  // delegating to getDesktopIcon would re-read each such key individually.
  function getDesktopIcons(keys) {
    if(!Array.isArray(keys)||keys.length>160||keys.some(function(k){return !isDesktopIconKey(k);})||new Set(keys).size!==keys.length)
      return Promise.reject(new Error('Invalid desktop icon selection'));
    if(!keys.length)return Promise.resolve({});
    return openDB().then(function(db){return new Promise(function(resolve,reject){
      var tx=db.transaction(STORE_NAME,'readonly'),store=tx.objectStore(STORE_NAME),rows={};
      keys.forEach(function(k){var req=store.get(k);req.onsuccess=function(){rows[k]=req.result;};req.onerror=function(){reject(req.error||new Error('Desktop icon read failed'));};});
      tx.oncomplete=function(){resolve(rows);};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Desktop icon read aborted'));};
    });}).catch(function(){return {};}).then(function(rows){
      var out={},pending=[];
      keys.forEach(function(k){
        if(rows[k]){out[k]=desktopIconRecord(rows[k]);return;}
        var legacy=isDeleted(k)?'':readLegacy(k);
        if(!legacy)out[k]=desktopIconRecord('');
        else pending.push(migrateDesktopIconLegacy(k,legacy).then(function(r){out[k]=r;}));
      });
      return Promise.all(pending).then(function(){return out;});
    });
  }

  // Read-only exact-key existence list for large icon galleries. IDB getKey/count
  // does not clone image payloads, and legacy existence never triggers migration.
  function getExistingKeys(keys) {
    if(!Array.isArray(keys)||keys.length>160||keys.some(function(k){return typeof k!=='string'||!k||k.length>256;})||new Set(keys).size!==keys.length)
      return Promise.reject(new Error('Invalid wallpaper key selection'));
    if(!keys.length)return Promise.resolve([]);
    return openDB().then(function(db){return new Promise(function(resolve,reject){
      var tx=db.transaction(STORE_NAME,'readonly'),store=tx.objectStore(STORE_NAME),found=new Set();
      keys.forEach(function(k){var byKey=typeof store.getKey==='function',req=byKey?store.getKey(k):store.count(k);req.onsuccess=function(){if(byKey?req.result!==undefined:req.result>0)found.add(k);};req.onerror=function(){reject(req.error||new Error('Wallpaper key check failed'));};});
      tx.oncomplete=function(){resolve(keys.filter(function(k){return found.has(k)||!isDeleted(k)&&!!readLegacy(k);}));};tx.onerror=tx.onabort=function(){reject(tx.error||new Error('Wallpaper key check aborted'));};
    });}).catch(function(error){
      if(error&&error.code==='WALLPAPER_DB_UNAVAILABLE'||!('indexedDB' in window))return keys.filter(function(k){return !isDeleted(k)&&!!readLegacy(k);});
      throw error;
    });
  }

  /* 图片优先进入 IndexedDB，避免和聊天记录/记忆挤占 localStorage 配额。 */
  function saveByKey(key, dataUrl, shape) {
    key = String(key || WALLPAPER_KEY);
    if (typeof dataUrl !== 'string' || !/^data:image\//i.test(dataUrl)||shape&&(!isDesktopIconKey(key)||!iconShape(shape))) {
      return Promise.reject(new Error('Invalid wallpaper image'));
    }
    return writeDB(key, dataUrl, shape).then(function (result) {
      clearDeleted(key);
      return result;
    }).catch(function (error) {
      if(shape)throw error; // LocalStorage's old string format cannot preserve a shape.
      try {
        window.localStorage.setItem(key, dataUrl);
        clearDeleted(key);
        return true;
      } catch (error) {
        throw new Error('本机存储空间不足，壁纸无法保存；请尝试较小的图片或检查浏览器存储权限');
      }
    });
  }

  function removeByKey(key) {
    key = String(key || WALLPAPER_KEY);
    var generation = nextMigrationGen(key);
    deletedInMemory[key] = Date.now();

    function clearLegacyAndTombstone() {
      removeLegacyQuietly(key);
      markDeleted(key);
    }

    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var request = tx.objectStore(STORE_NAME).delete(key);
        var settled = false;
        function doResolve() {
          if (settled) return; settled = true;
          // IDB 确认删除成功后，再清 legacy localStorage 键并记录持久墓碑。
          clearLegacyAndTombstone();
          resolve(true);
        }
        function doReject(err) {
          if (settled) return; settled = true;
          // 删除未确认时不能留下“已删除”墓碑，否则会遮蔽仍存在的 IDB 主数据。
          if (generation === migrationGen[key]) delete deletedInMemory[key];
          reject(err || new Error('Could not clear wallpaper'));
        }
        request.onerror = function () { doReject(request.error); };
        tx.oncomplete   = function () { doResolve(); };
        tx.onerror      = function () { doReject(tx.error); };
        tx.onabort      = function () { doReject(tx.error); };
      });
    }).catch(function (error) {
      // 浏览器完全没有 IndexedDB 时，localStorage 就是唯一主存储；删除必须生效。
      if (error && (error.code === 'WALLPAPER_DB_UNAVAILABLE' || !('indexedDB' in window))) {
        clearLegacyAndTombstone();
        return true;
      }
      if (generation === migrationGen[key]) delete deletedInMemory[key];
      throw error || new Error('无法清除已保存的壁纸');
    });
  }

  // An explicitly confirmed desktop-icon batch is one account-local transaction.
  // Reuse the established icon keys and record format; never fall back to base64
  // images in localStorage when IndexedDB rejects a batch.
  function saveDesktopIconBatch(entries) {
    var seen = Object.create(null);
    if (!Array.isArray(entries) || !entries.length || entries.length > 80 ||
        entries.some(function (entry) {
          if (!entry || typeof entry.key !== 'string' || !/^home_icon_img_app_[a-z0-9_-]+$/.test(entry.key) ||
              typeof entry.dataUrl !== 'string' ||
              !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(entry.dataUrl) ||
              entry.dataUrl.length>500000 || entry.shape&&!iconShape(entry.shape) ||
              seen[entry.key]) return true;
          seen[entry.key] = true;
          return false;
        })) return Promise.reject(new Error('Invalid desktop icon set'));
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        try {
          var images = tx.objectStore(STORE_NAME);
          entries.forEach(function (entry) {
            function write(){var value={dataUrl:entry.dataUrl,updatedAt:Date.now()};if(entry.shape)value.iconShape=entry.shape;images.put(value,entry.key);}
            if(entry.expected){
              var req=images.get(entry.key);
              req.onsuccess=function(){var cur=req.result,url=typeof cur==='string'?cur:cur&&cur.dataUrl;
                if(url!==entry.expected.dataUrl||iconShape(cur&&cur.iconShape)!==entry.expected.shape){tx.abort();return;}write();
              };
            }else write();
          });
        } catch (error) {
          try { tx.abort(); } catch (ignored) {}
          reject(error);
          return;
        }
        tx.oncomplete = function () {
          entries.forEach(function (entry) {
            removeLegacyQuietly(entry.key);
            clearDeleted(entry.key);
          });
          resolve(true);
        };
        tx.onabort = tx.onerror = function () {
          reject(tx.error || new Error('Could not save the desktop icon set'));
        };
      });
    });
  }

  function getWallpaper() { return getByKey(WALLPAPER_KEY); }
  function saveWallpaper(dataUrl) { return saveByKey(WALLPAPER_KEY, dataUrl); }
  function clearWallpaper() { return removeByKey(WALLPAPER_KEY); }

  /* 壁纸明暗判定：任何上传的背景图都走同一套规则，深色壁纸自动切白字，浅色壁纸保持黑字。
     取小尺寸缩略图的 relative luminance 平均值；0.179 是黑白字体对比度相等的临界点。 */
  function srgbToLinear(channel) {
    var c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function detectTone(source, onEdge) {
    if (typeof source !== 'string' || !source) return Promise.resolve('light');
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var size = 32;
          var canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) throw new Error('Canvas is unavailable');
          ctx.drawImage(img, 0, 0, size, size);
          var pixels = ctx.getImageData(0, 0, size, size).data;
          if (typeof onEdge === 'function') {
            var rgb = [0,0,0], samples = 0;
            for (var x = 0; x < size * 4; x += 4) {
              if (pixels[x+3] < 128) continue;
              for (var c = 0; c < 3; c++) rgb[c] += pixels[x+c];
              samples++;
            }
            if (samples) onEdge('#' + rgb.map(function (n) {
              return ('0' + Math.round(n / samples).toString(16)).slice(-2);
            }).join(''));
          }
          var total = 0;
          var count = 0;
          for (var i = 0; i < pixels.length; i += 4) {
            if (pixels[i + 3] < 24) continue;
            total += 0.2126 * srgbToLinear(pixels[i]) +
                     0.7152 * srgbToLinear(pixels[i + 1]) +
                     0.0722 * srgbToLinear(pixels[i + 2]);
            count++;
          }
          resolve(count && total / count > 0.179 ? 'light' : 'dark');
        } catch (error) {
          resolve('light');
        }
      };
      img.onerror = function () { resolve('light'); };
      img.src = source;
    });
  }

  /* 把判定结果写到 <html data-wallpaper-tone="light|dark">，样式表据此切换文字颜色。 */
  var toneRevision = 0;
  function applyTone(source) {
    var root = document.documentElement;
    var revision = ++toneRevision;
    var meta = root.hasAttribute && root.hasAttribute('data-mao-apple-home') &&
      document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = '#F7F7F9';
    if (!source) {
      root.removeAttribute('data-wallpaper-tone');
      return Promise.resolve('light');
    }
    return detectTone(source, meta ? function (color) {
      if (revision === toneRevision) meta.content = color;
    } : null).then(function (tone) {
      if (revision === toneRevision) root.setAttribute('data-wallpaper-tone', tone);
      return tone;
    });
  }

  window.MAOMAOContrast = {
    detect: detectTone,
    apply: applyTone
  };

  window.MAOMAOWallpaperStore = {
    get: getWallpaper,
    save: saveWallpaper,
    clear: clearWallpaper,
    detectTone: detectTone,
    applyTone: applyTone,
    key: WALLPAPER_KEY,
    getByKey: getByKey,
    getExistingKeys: getExistingKeys,
    // New sticker imports must never fall back to a localStorage image.
    saveStickerImage: function (key, dataUrl) {
      if (!/^sticker_media_sticker_[a-z0-9_]+$/i.test(key) || !/^data:image\//i.test(dataUrl)) {
        return Promise.reject(new Error('Invalid sticker image'));
      }
      return writeDB(key,dataUrl).then(function () {
        return readDB(key);
      }).then(function (value) {
        if (value !== dataUrl) throw new Error('Sticker verification failed');
        clearDeleted(key);
        return true;
      });
    },
    saveDesktopIconBatch: saveDesktopIconBatch,
    getDesktopIcon: getDesktopIcon,
    getDesktopIcons: getDesktopIcons,
    saveByKey: saveByKey,
    removeByKey: removeByKey
  };
})(window, document);