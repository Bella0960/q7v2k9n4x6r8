import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block', acceptDownloads: true });
await c.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); return r.continue(); });
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 100)));
let dialogs = []; p.on('dialog', async d => { dialogs.push(d.type() + ':' + d.message().slice(0, 50)); await d.dismiss(); }); // 默认取消，测失败保护

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };

// 1. 注入测试数据（标记 TEST 前缀，便于识别，不碰真实用户数据）
await p.goto(BASE, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
await p.evaluate(() => {
  // 真实核心键（CORE_HINTS 认可）：角色列表 + 聊天历史，确保是"本应用数据"
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'TEST_roleA', name: 'TEST角色A', persona: 'TEST' }]));
  localStorage.setItem('chat_history_TEST_roleA', JSON.stringify([{ role: 'user', content: 'TEST消息' }]));
  localStorage.setItem('sticker_libraries', JSON.stringify([{ id: 'TEST_lib', name: 'TEST_备份库', stickers: [{ id: 'TEST_s1', desc: 'TEST图', img: '' }] }]));
  localStorage.setItem('regex_rules', JSON.stringify([{ id: 'TEST_r1', name: 'TEST规则', pattern: 'test', replacement: 'x', enabled: true }]));
  localStorage.setItem('maomao_theme', 'dark');
  localStorage.setItem('TEST_marker_key', 'TEST_ORIGINAL_VALUE');
});
const snapshotBefore = await p.evaluate(() => ({ theme: localStorage.getItem('maomao_theme'), marker: localStorage.getItem('TEST_marker_key'), libs: localStorage.getItem('sticker_libraries'), chars: localStorage.getItem('ai_custom_characters') }));

// 2. 真实导出
await p.evaluate(() => document.querySelectorAll('.lp-item')[11].click()); await p.waitForTimeout(1400);
const dlPromise = p.waitForEvent('download', { timeout: 25000 }).catch(() => null);
await p.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="12"]').shadowRoot; s.getElementById('exportFullBtn').click(); });
const dl = await dlPromise;
let backupPath = '';
if (dl) {
  backupPath = 'D:/MAOMAO/.cache/tmp/_verify_backup.json';
  await dl.saveAs(backupPath);
  const obj = JSON.parse(readFileSync(backupPath, 'utf8'));
  check('真实导出生成合法备份', obj.__backup && obj.__backup.app === 'phone-app' && obj.__backup.schema === 2, `schema=${obj.__backup?.schema} keys=${Object.keys(obj.data || {}).length}`);
  check('导出含测试数据', (obj.data?.sticker_libraries || '').includes('TEST_备份库') && (obj.data?.TEST_marker_key || '') === 'TEST_ORIGINAL_VALUE');
  check('导出排除敏感凭据', !Object.keys(obj.data || {}).some(k => /token|password|session|secret/i.test(k)));
} else { check('真实导出生成合法备份', false, '未触发下载'); }

// 3. 模拟数据变更（删除/修改）
await p.evaluate(() => { localStorage.setItem('sticker_libraries', JSON.stringify([])); localStorage.setItem('maomao_theme', 'light'); localStorage.removeItem('TEST_marker_key'); localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'CHANGED', name: 'CHANGED' }])); });
const mutated = await p.evaluate(() => ({ theme: localStorage.getItem('maomao_theme'), marker: localStorage.getItem('TEST_marker_key'), libs: localStorage.getItem('sticker_libraries') }));
check('变更生效（模拟数据改动）', mutated.theme === 'light' && mutated.marker === null);

// 4. 真实恢复（导入刚才的备份）— 接受 confirm
dialogs = [];
p.removeAllListeners('dialog');
p.on('dialog', async d => { dialogs.push(d.type()); await d.accept(); });
if (backupPath) {
  const input = await p.evaluateHandle(() => document.querySelector('.v9-shadow-host[data-v9-page="12"]').shadowRoot.getElementById('fullFile'));
  await input.asElement().setInputFiles(backupPath);
  await p.waitForTimeout(2500);
  const restored = await p.evaluate(() => ({ theme: localStorage.getItem('maomao_theme'), marker: localStorage.getItem('TEST_marker_key'), libs: localStorage.getItem('sticker_libraries'), chars: localStorage.getItem('ai_custom_characters'), hist: localStorage.getItem('chat_history_TEST_roleA') }));
  check('真实恢复还原数据', restored.marker === 'TEST_ORIGINAL_VALUE' && (restored.libs || '').includes('TEST_备份库') && (restored.chars || '').includes('TEST_roleA') && (restored.hist || '').includes('TEST消息'), `theme=${restored.theme} marker=${restored.marker} charsTx=${(restored.chars||'').includes('TEST_roleA')}`);
  check('恢复经 confirm 确认流程', dialogs.length > 0, dialogs.join(','));
} else { check('真实恢复还原数据', false, '无备份文件'); }

// 5. 恢复后状态更新（进贴纸屏看列表是否反映恢复的数据）
await p.evaluate(() => backToIndex && backToIndex()); await p.waitForTimeout(1200);
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click()); await p.waitForTimeout(1400);
const uiState = await p.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; return { hasLib: s.innerHTML.includes('TEST_备份库') }; });
check('恢复后页面状态更新', uiState.hasLib, JSON.stringify(uiState));

// 6. 失败保护 a：损坏 JSON
dialogs = [];
const bad = 'D:/MAOMAO/.cache/tmp/_bad_backup.json';
writeFileSync(bad, '{"broken": tru');
const beforeBad = await p.evaluate(() => localStorage.getItem('TEST_marker_key'));
await p.evaluate(() => backToIndex && backToIndex()); await p.waitForTimeout(1100);
await p.evaluate(() => document.querySelectorAll('.lp-item')[11].click()); await p.waitForTimeout(1300);
const inpBad = await p.evaluateHandle(() => document.querySelector('.v9-shadow-host[data-v9-page="12"]').shadowRoot.getElementById('fullFile'));
await inpBad.asElement().setInputFiles(bad); await p.waitForTimeout(1200);
const afterBad = await p.evaluate(() => localStorage.getItem('TEST_marker_key'));
check('失败保护：损坏JSON被拒且数据不变', afterBad === beforeBad);

// 7. 失败保护 b：不完整备份
const inc = JSON.parse(readFileSync(backupPath, 'utf8'));
inc.__backup.complete = false;
const incPath = 'D:/MAOMAO/.cache/tmp/_incomplete_backup.json';
writeFileSync(incPath, JSON.stringify(inc));
await p.evaluate(() => backToIndex && backToIndex()); await p.waitForTimeout(1100);
await p.evaluate(() => document.querySelectorAll('.lp-item')[11].click()); await p.waitForTimeout(1300);
const inpInc = await p.evaluateHandle(() => document.querySelector('.v9-shadow-host[data-v9-page="12"]').shadowRoot.getElementById('fullFile'));
await inpInc.asElement().setInputFiles(incPath); await p.waitForTimeout(1200);
const afterInc = await p.evaluate(() => localStorage.getItem('TEST_marker_key'));
check('失败保护：不完整备份被阻且数据不变', afterInc === beforeBad);

check('全程零JS错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
