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

  function readDB(key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var request = tx.objectStore(STORE_NAME).get(key || WALLPAPER_KEY);
        request.onsuccess = function () {
          var value = request.result;
          resolve(typeof value === 'string' ? value : (value && value.dataUrl) || '');
        };
        request.onerror = function () { reject(request.error || new Error('Could not read wallpaper')); };
        tx.onabort = function () { reject(tx.error || new Error('Wallpaper read was aborted')); };
      });
    });
  }

  function writeDB(key, dataUrl) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({
          dataUrl: dataUrl,
          updatedAt: Date.now()
        }, key || WALLPAPER_KEY);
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
      writeDB(key, legacy).then(function () {
        // 迁移写盘期间用户执行了删除：以删除操作为准，清掉刚写入的副本。
        if (isDeleted(key) || generation !== (migrationGen[key] || 0)) {
          return deleteDBQuietly(key);
        }
        return true;
      }).catch(function () {});
      return legacy;
    }).catch(function () {
      if (isDeleted(key)) {
        removeLegacyQuietly(key);
        return '';
      }
      return readLegacy(key);
    });
  }

  /* 图片优先进入 IndexedDB，避免和聊天记录/记忆挤占 localStorage 配额。 */
  function saveByKey(key, dataUrl) {
    key = String(key || WALLPAPER_KEY);
    if (typeof dataUrl !== 'string' || !/^data:image\//i.test(dataUrl)) {
      return Promise.reject(new Error('Invalid wallpaper image'));
    }
    return writeDB(key, dataUrl).then(function (result) {
      clearDeleted(key);
      return result;
    }).catch(function () {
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
              !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(entry.dataUrl) ||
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
            images.put({ dataUrl: entry.dataUrl, updatedAt: Date.now() }, entry.key);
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

  function detectTone(source) {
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
    if (!source) {
      root.removeAttribute('data-wallpaper-tone');
      return Promise.resolve('light');
    }
    return detectTone(source).then(function (tone) {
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
    saveByKey: saveByKey,
    removeByKey: removeByKey
  };
})(window, document);