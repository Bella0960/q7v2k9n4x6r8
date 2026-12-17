import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';

const CATEGORIES = [
  ['chats', 'chat_history_b16', '[{"mid":"m1","role":"user","type":"text","text":"keep-chat"}]'],
  ['themes', 'beauty_chat_global_v1', '{"v":1,"vars":{"myBubbleRadiusTL":14}}'],
  ['characters', 'worldbook_b16', '{"entries":[{"title":"keep-world"}]}'],
  ['reading', 'reading_books_b16', '[{"id":"b1","title":"book"}]'],
  ['diary', 'diary_entries_b16', '[{"id":"d1","text":"diary"}]'],
  ['wallet', 'wallet_balance_b16', '{"balance":128}'],
  ['media', 'sticker_libraries_b16', '[{"id":"lib1"}]'],
  ['forum', 'forum_config', '{"name":"forum"}'],
  ['moments', 'moments', '[{"id":"mo1"}]'],
  ['games', 'game_save_b16', '{"level":3}'],
  ['cafe', 'maomao_cafe_state_v1', '{"day":2}'],
  ['music', 'music_recent', '["t1"]'],
  ['friends', 'friend_list_b16', '[{"id":"f1"}]'],
  ['shopping', 'cart_items_b16', '[{"id":"c1"}]'],
  ['settings', 'myProfile', '{"name":"Mao"}'],
  ['other', '_backup_other_marker_', '"other-orig"']
];
const BASELINE = {
  chat_history_baseline: '[{"text":"baseline-chat"}]',
  ai_custom_characters: '[{"id":"baseline-role","name":"Baseline","persona":"keep"}]',
  worldbook_baseline: '{"entries":[{"title":"baseline-world"}]}',
  sticker_baseline: '[{"id":"baseline-sticker"}]',
  settings_baseline: '{"theme":"light"}'
};
const SECRETS = {
  api_settings: JSON.stringify({apiKey: 'sk-secret-b16', baseUrl: 'https://api.example.invalid/v1'}),
  minimax_tts_config: JSON.stringify({apiKey: 'mm-secret-b16', groupId: 'g'}),
  maomao_session_token: 'session-secret-b16'
};

const server = await startPwaBuiltServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, serviceWorkers: 'block'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 120)));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(server.origin + '/settings/settings.html');
  const settings = page.url();

  async function openModuleBackup() {
    await page.locator('[data-idx="11"]').press('Shift+Enter');
    await page.locator('#holoOverlay .holo-item').first().click();
    await page.waitForFunction(() => document.getElementById('sub-module-backup')?.classList.contains('active'));
  }
  await openModuleBackup();

  async function download(fn) {
    const event = page.waitForEvent('download');
    await fn();
    const file = await event;
    const text = await readFile(await file.path(), 'utf8');
    return {name: file.suggestedFilename(), text};
  }

  await page.evaluate(({baseline, secrets}) => {
    localStorage.clear();
    for (const [key, value] of [...Object.entries(baseline), ...Object.entries(secrets)]) {
      localStorage.setItem(key, value);
    }
  }, {baseline: BASELINE, secrets: SECRETS});

  const exported = {};
  for (const [scope, key, original] of CATEGORIES) {
    await page.evaluate(({key, original}) => localStorage.setItem(key, original), {key, original});
    await page.selectOption('#backupModuleSelect', scope);
    const file = await download(() => page.click('#moduleBackupExport'));
    assert.match(file.name, new RegExp('-' + scope + '\\.json$'));
    const parsed = JSON.parse(file.text);
    assert.equal(parsed.__backup.app, 'phone-app');
    assert.equal(parsed.__backup.schema, 2);
    assert.equal(parsed.__backup.scope, scope);
    assert.equal(parsed.data[key], original);
    assert.equal(await page.evaluate(obj => MAOMAOBackupEngine.validate(obj) || '', parsed), '');
    for (const secret of ['sk-secret-b16', 'mm-secret-b16', 'session-secret-b16']) {
      assert.ok(!file.text.includes(secret), scope + ' export leaked secret');
    }
    assert.ok(Object.prototype.hasOwnProperty.call(parsed.data, key), scope + ' export missing module key');
    for (const [otherScope, otherKey] of CATEGORIES) {
      if (otherScope !== scope) assert.ok(!Object.prototype.hasOwnProperty.call(parsed.data, otherKey), scope + ' exported foreign module key ' + otherKey);
    }
    const extraKeys = await page.evaluate(({scope, keys}) => keys.filter(k => !MAOMAOBackupRegistry.belongsTo(scope, k)), {scope, keys: Object.keys(parsed.data)});
    assert.deepEqual(extraKeys, [], scope + ' exported unowned keys');
    exported[scope] = file.text;
    // Mutate only this module's key, then restore through the real module import UI.
    await page.evaluate(({key}) => localStorage.setItem(key, JSON.stringify({changed: true})), {key});
    await page.selectOption('#backupModuleSelect', scope);
    const restoreInput = page.locator('#moduleRestoreInput');
    await restoreInput.setInputFiles({name: 'restore-' + scope + '.json', mimeType: 'application/json', buffer: Buffer.from(file.text)});
    await page.waitForFunction(({key, original}) => localStorage.getItem(key) === original, {key, original});
    await page.waitForTimeout(1000);
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    if (!page.url().startsWith(server.origin)) await page.goto(settings);
    await openModuleBackup();
    const state = await page.evaluate(({baseline, secrets, key, original}) => {
      const otherKeys = Object.keys(baseline).filter(k => k !== key);
      return {
        restored: localStorage.getItem(key) === original,
        baselineOk: otherKeys.every(k => localStorage.getItem(k) === baseline[k]),
        secretsOk: Object.keys(secrets).every(k => localStorage.getItem(k) === secrets[k])
      };
    }, {baseline: BASELINE, secrets: SECRETS, key, original});
    assert.equal(state.restored, true, scope + ' restore mismatch');
    assert.equal(state.baselineOk, true, scope + ' overwrote unrelated baseline');
    assert.equal(state.secretsOk, true, scope + ' lost local secrets');
    console.log('PASS category', scope);
  }

  // Pre-import validation rejects tampered files without touching current data.
  const tampered = JSON.parse(exported.forum);
  tampered.__backup.count = 999;
  tampered.data.forum_config = '{"name":"tampered"}';
  const rejected = await page.evaluate(obj => MAOMAOBackupEngine.validate(obj) || '', tampered);
  assert.equal(typeof rejected, 'string');
  await page.evaluate(() => {
    localStorage.setItem('forum_config', '{"name":"keep-forum"}');
    const box = document.getElementById('toastBox') || document.getElementById('toastMsg');
    if (box) box.textContent = '';
  });
  const tamperedBuffer = Buffer.from(JSON.stringify(tampered));
  await page.selectOption('#backupModuleSelect', 'forum');
  await page.locator('#moduleRestoreInput').setInputFiles({name: 'tampered.json', mimeType: 'application/json', buffer: tamperedBuffer});
  await page.waitForFunction(() => {
    const box = document.getElementById('toastBox') || document.getElementById('toastMsg');
    return box && box.textContent.trim().length > 0;
  });
  const rejectedToast = await page.evaluate(() => (document.getElementById('toastBox') || document.getElementById('toastMsg')).textContent);
  assert.ok(!/导入成功/.test(rejectedToast), 'tampered payload must not restore');
  assert.equal(await page.evaluate(() => localStorage.getItem('forum_config')), '{"name":"keep-forum"}');
  console.log('PASS validation rejects tampered payload');

  // Failure during write rolls back to the pre-import state and keeps unrelated data.
  await page.evaluate(() => localStorage.setItem('wallet_balance_b16', '{"balance":999}'));
  await page.selectOption('#backupModuleSelect', 'wallet');
  const rollbackResult = await page.evaluate(async text => {
    const original = Storage.prototype.setItem;
    let failedOnce = false;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'wallet_balance_b16' && !failedOnce) {
        failedOnce = true;
        throw new Error('simulated write failure');
      }
      return original.call(this, key, value);
    };
    try {
      MAOMAOBackupEngine.importFile(new File([text], 'wallet.json', {type: 'application/json'}), 'wallet');
      await new Promise(resolve => setTimeout(resolve, 900));
    } finally {
      Storage.prototype.setItem = original;
    }
    return {
      failedOnce,
      wallet: localStorage.getItem('wallet_balance_b16'),
      baseline: localStorage.getItem('chat_history_baseline')
    };
  }, exported.wallet);
  assert.equal(rollbackResult.failedOnce, true);
  assert.equal(rollbackResult.wallet, '{"balance":999}');
  assert.equal(rollbackResult.baseline, BASELINE.chat_history_baseline);
  console.log('PASS failed restore rolls back');

  // Ordinary scoped backups do not package local music audio bytes (music/full do).
  const audioCheck = await page.evaluate(async text => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('maomao-media-store', 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('wallpapers')) db.createObjectStore('wallpapers');
        if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', {keyPath: 'id'});
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['audio'], 'readwrite');
        tx.objectStore('audio').put({id: 'track-b16', blob: new Blob([new Uint8Array([1, 2, 3, 4, 5, 77, 88])], {type: 'audio/mpeg'})});
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
    localStorage.setItem('music_local_tracks', JSON.stringify([{id: 'track-b16', source: 'local', name: 'song'}]));
    return true;
  });
  assert.equal(audioCheck, true);
  await page.selectOption('#backupModuleSelect', 'chats');
  const chatsAudio = await download(() => page.click('#moduleBackupExport'));
  const chatsParsed = JSON.parse(chatsAudio.text);
  assert.ok(!chatsAudio.text.includes('AQIDBAVNWA=='), 'ordinary backup packaged local audio bytes');
  assert.equal(chatsParsed.__backup.warnings.audioMetadataOnly, true);
  assert.equal(chatsParsed.__backup.complete, false);
  await page.selectOption('#backupModuleSelect', 'music');
  const musicAudio = await download(() => page.click('#moduleBackupExport'));
  assert.ok(musicAudio.text.includes('AQIDBAVNWA=='), 'music backup must include local audio bytes');
  console.log('PASS ordinary backup excludes local music audio bytes');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}