import { chromium } from "playwright";
const B = "http://127.0.0.1:5173/";
const br = await chromium.launch({ headless: true, args: ["--no-sandbox", "--no-proxy-server"] });
// chat-search 搜索实测
{
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: "block" });
  await c.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'una1', name: 'Una' }]));
    localStorage.setItem('chat_history_una1', JSON.stringify([
      { type: 'text', from: 'una1', text: '今天观测站的设备又重启了', time: '21:04', date: '2026-12-13' },
      { type: 'text', from: 'me', text: '雪停了吗', time: '21:06', date: '2026-12-13' },
      { type: 'text', from: 'una1', text: '还没有，气象台说周末转晴', time: '21:07', date: '2026-12-13' }
    ]));
  });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message.slice(0, 60)));
  await p.goto(B + "chat/chat/chat-search.html?roleId=una1", { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  // 空 query 状态
  const empty = await p.evaluate(() => document.getElementById('searchResults')?.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) || '(无结果容器)');
  await p.fill('#searchInput', '雪');
  await p.waitForTimeout(400);
  const results = await p.evaluate(() => {
    const list = document.getElementById('searchResults');
    const items = Array.from(list.querySelectorAll('button,.search-result,[class*="result"]')).map(x => x.textContent.trim().replace(/\s+/g, ' ').slice(0, 40));
    return { count: items.length, items: items.slice(0, 3), raw: list.textContent.trim().replace(/\s+/g, ' ').slice(0, 80) };
  });
  console.log('chat-search 空态 =>', empty);
  console.log('chat-search 搜「雪」 =>', JSON.stringify(results, null, 1));
  console.log('JS 错误 =>', errs.length ? errs.join('|') : '无');
  await c.close();
}
// avatar-manager 交互实测
{
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: "block" });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message.slice(0, 60)));
  await p.goto(B + "chat/chat/avatar-manager.html", { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const toggles = Array.from(document.querySelectorAll('button,[role="button"]')).filter(x => (x.textContent || '').trim()).slice(0, 6).map(x => (x.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16));
    return { title: document.querySelector('h1,.page-title,.archive-settings-hero-title')?.textContent.trim().replace(/\s+/g, ' ').slice(0, 20), buttons: toggles };
  });
  console.log('avatar-manager =>', JSON.stringify(r));
  console.log('JS 错误 =>', errs.length ? errs.join('|') : '无');
  await c.close();
}
await br.close(); console.log('done');
