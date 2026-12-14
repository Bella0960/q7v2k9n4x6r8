import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await c.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if (u.includes('/api/')) return r.fulfill({status:200,contentType:'application/json',body:'{}'}); return r.continue(); });
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 150)));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
let pass=0, fail=0;
const check=(n,ok,x='')=>{console.log((ok?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));ok?pass++:fail++;};

// 覆盖生效检测：直接调用函数看真实键写入
const r1 = await p.evaluate(() => {
  window.saveTTS();
  return { cfg: JSON.parse(localStorage.getItem('minimax_tts_config') || 'null'), preview: localStorage.getItem('system-terminal-tts-preview') };
});
check('03 TTS写真实键minimax_tts_config', r1.cfg && typeof r1.cfg === 'object', JSON.stringify(r1.cfg));
check('03 TTS无预览键残留', !r1.preview, String(r1.preview));

const r2 = await p.evaluate(() => {
  const el = document.getElementById('protocolText'); if (el) el.value = '测试协议内容';
  window.saveProtocol();
  return { saved: Object.keys(localStorage).filter(k => k.startsWith('chat_rp_protocol_')), preview: localStorage.getItem('system-terminal-protocol-preview') };
});
check('07 协议按真实角色ID隔离', r2.saved.length === 1, JSON.stringify(r2.saved));
check('07 协议无预览键残留', !r2.preview, String(r2.preview));

const r3 = await p.evaluate(() => {
  window.saveRegexRules();
  return { real: localStorage.getItem('regex_rules'), preview: localStorage.getItem('system-terminal-regex-preview') };
});
check('06 正则写真实键', r3.real !== null, String(r3.real));

const r4 = await p.evaluate(() => {
  const url = document.getElementById('baseUrl'); if (url) url.value = 'https://api.example.com';
  window.saveApiProfiles();
  return JSON.parse(localStorage.getItem('api_profiles_v1') || '[]');
});
check('02 API方案写真实键', Array.isArray(r4) && r4.length > 0, JSON.stringify(r4));

// 假服务如实提示（不伪造成功）
const r5 = await p.evaluate(() => {
  const msgs=[];
  const orig=window.toast; window.toast=m=>{msgs.push(m);};
  window.ping(); window.testNotification(); window.generatePairCode();
  window.toast=orig;
  return msgs;
});
check('B类如实提示不造假', r5.length===3 && r5.every(m=>!m.includes('成功')&&!m.includes('已连接')), JSON.stringify(r5));

check('零JS错误', errs.length===0, errs.join('|'));
console.log('RESULT pass='+pass+' fail='+fail);
await br.close();
