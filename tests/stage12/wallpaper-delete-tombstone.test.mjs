import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(here, '../../shared/js/wallpaper-store.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const KEY = 'unit-test-wallpaper';
const TOMBSTONE_KEY = 'maomao_wallpaper_deleted_v1';
const IMAGE_A = 'data:image/png;base64,AAAA';
const IMAGE_B = 'data:image/png;base64,BBBB';

function createStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    _map: map
  };
}

function createIndexedDB({ failDelete = false } = {}) {
  const rows = new Map();

  function makeRequest(result) {
    const request = {};
    queueMicrotask(() => {
      request.result = result;
      if (request.onsuccess) request.onsuccess({ target: request, result });
    });
    return request;
  }

  const db = {
    onversionchange: null,
    close() {},
    objectStoreNames: {
      contains(name) {
        return name === 'wallpapers' || name === 'audio';
      }
    },
    createObjectStore() {},
    transaction() {
      const tx = {};
      tx.objectStore = function () {
        return {
          get(key) {
            return makeRequest(rows.has(key) ? rows.get(key) : undefined);
          },
          put(value, key) {
            const request = {};
            queueMicrotask(() => {
              rows.set(key, value);
              if (request.onsuccess) request.onsuccess({ target: request });
              if (tx.oncomplete) tx.oncomplete();
            });
            return request;
          },
          delete(key) {
            const request = {};
            queueMicrotask(() => {
              if (failDelete) {
                const error = new Error('delete failed');
                request.error = error;
                if (request.onerror) request.onerror({ target: request, error });
                if (tx.onerror) tx.onerror({ target: tx, error });
                return;
              }
              rows.delete(key);
              if (request.onsuccess) request.onsuccess({ target: request });
              if (tx.oncomplete) tx.oncomplete();
            });
            return request;
          }
        };
      };
      return tx;
    }
  };

  return {
    rows,
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = db;
        if (request.onsuccess) request.onsuccess({ target: request, result: db });
      });
      return request;
    }
  };
}

function loadStore({ indexedDB } = {}) {
  const localStorage = createStorage();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Image: function Image() {}
  };
  sandbox.window = sandbox;
  sandbox.document = {};
  sandbox.localStorage = localStorage;
  if (indexedDB) sandbox.indexedDB = indexedDB;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'wallpaper-store.js' });
  return { store: sandbox.MAOMAOWallpaperStore, localStorage };
}

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

test('删除成功后，迟到或恢复的旧 localStorage 壁纸不会重新迁移', async () => {
  const idb = createIndexedDB();
  const { store, localStorage } = loadStore({ indexedDB: idb });

  localStorage.setItem(KEY, IMAGE_A);
  assert.equal(await store.getByKey(KEY), IMAGE_A);
  await flushMicrotasks();
  assert.equal(idb.rows.size, 1);
  assert.equal(localStorage.getItem(KEY), null);

  assert.equal(await store.removeByKey(KEY), true);
  assert.equal(idb.rows.size, 0);
  assert.match(localStorage.getItem(TOMBSTONE_KEY), new RegExp(KEY));

  // 模拟旧标签页持有副本、备份恢复或 localStorage 清理失败后旧值重新出现。
  localStorage.setItem(KEY, IMAGE_A);
  assert.equal(await store.getByKey(KEY), '');
  assert.equal(localStorage.getItem(KEY), null);
});

test('删除后用户保存新壁纸会清除墓碑并恢复正常读取', async () => {
  const idb = createIndexedDB();
  const { store, localStorage } = loadStore({ indexedDB: idb });

  await store.saveByKey(KEY, IMAGE_A);
  await store.removeByKey(KEY);
  assert.match(localStorage.getItem(TOMBSTONE_KEY), new RegExp(KEY));

  await store.saveByKey(KEY, IMAGE_B);
  const tombstones = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) || '{}');
  assert.equal(Object.prototype.hasOwnProperty.call(tombstones, KEY), false);
  assert.equal(await store.getByKey(KEY), IMAGE_B);
});

test('浏览器没有 IndexedDB 时，删除仍会清除 localStorage 主数据', async () => {
  const { store, localStorage } = loadStore();

  await store.saveByKey(KEY, IMAGE_A);
  assert.equal(localStorage.getItem(KEY), IMAGE_A);

  await store.removeByKey(KEY);
  assert.equal(localStorage.getItem(KEY), null);
  assert.match(localStorage.getItem(TOMBSTONE_KEY), new RegExp(KEY));

  localStorage.setItem(KEY, IMAGE_A);
  assert.equal(await store.getByKey(KEY), '');
  assert.equal(localStorage.getItem(KEY), null);
});

test('IndexedDB 删除事务失败时不写持久删除墓碑，也不谎报成功', async () => {
  const idb = createIndexedDB({ failDelete: true });
  const { store, localStorage } = loadStore({ indexedDB: idb });

  await store.saveByKey(KEY, IMAGE_A);
  await assert.rejects(() => store.removeByKey(KEY), /delete failed/);
  assert.equal(localStorage.getItem(TOMBSTONE_KEY), null);
  assert.equal(await store.getByKey(KEY), IMAGE_A);
});
