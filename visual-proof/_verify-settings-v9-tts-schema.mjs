// 03 语音合成：V9 写入的 minimax_tts_config 必须被项目正式 TTS 设置页按同一 schema 读取。
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => (r.request().url().startsWith('http://127.0.0.1:5173/') ? r.continue() : r.abort()));
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await p.goto(BASE + 'settings/settings.html', { waitUntil: 'domcontentloaded' });
await p.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('minimax_tts_config', JSON.stringify({
    enabled: true, version: 'global', model: 'speech-01',
    apiKey: 'synthetic-tts-key', groupId: 'synthetic-group'
  }));
});
await p.goto(BASE + 'settings/minimax-tts.html', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1200);
const state = await p.evaluate(() => {
  const toggle = document.getElementById('enableToggle');
  const key = document.getElementById('apiKey');
  const group = document.getElementById('groupId');
  const selected = document.querySelector('.model-card.active');
  return {
    enabled: toggle ? Boolean(toggle.checked) : 'NO_TOGGLE',
    keyType: key ? key.getAttribute('type') : 'NO_KEY',
    keyValue: key ? key.value : '',
    group: group ? group.value : '',
    selectedModel: selected ? (selected.dataset.model || selected.textContent.trim().slice(0, 20)) : ''
  };
});
const ok = state.keyValue === 'synthetic-tts-key' && state.group === 'synthetic-group' &&
  state.enabled === true && state.selectedModel === 'speech-01' && state.keyType === 'password';
console.log((ok ? 'PASS ' : 'FAIL ') + '03 TTS 配置被正式页面按同一 schema 读取 :: ' + JSON.stringify(state));
console.log((errs.length ? 'FAIL ' : 'PASS ') + '03 零 JS 错误 :: ' + errs.join('|'));
await br.close();
process.exit(ok && !errs.length ? 0 : 1);
