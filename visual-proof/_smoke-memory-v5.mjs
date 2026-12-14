import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => { const u = r.request().url(); if (!u.startsWith(ORIGIN)) return r.abort(); return r.continue(); });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 160)));
p.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 160)); });

const now = Date.now();
await p.addInitScript(([now]) => {
  localStorage.setItem('ai_custom_characters', JSON.stringify([
    { id: 'TEST_M_A', name: 'Aki', avatar: 'data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2010%2010%22%3E%3Crect%20width%3D%2210%22%20height%3D%2210%22%20fill%3D%22%23ccc%22/%3E%3C/svg%3E' },
    { id: 'TEST_M_B', name: 'Amber' }
  ]));
  localStorage.setItem('chat_memories_TEST_M_A', JSON.stringify([
    { id: 'mA1', content: '今天他跟我去了街角的咖啡馆，外面的雪下得很大。<span>好开心</span>只要看着他认真的样子，就觉得时间过得很慢。', category: 'plot', importance: 4, status: 'confirmed', createdAt: now - 86400000 * 3 },
    { id: 'mA2', content: '设备重启的第五次。我们在屏幕两端沉默了很久。那种不用说话也能感受到的安静，比任何语言都让我觉得踏实。', category: 'detail', importance: 3, status: 'pending', createdAt: now - 86400000 * 2 },
    { id: 'mA3', content: '他记住了我不喜欢太吵的地方。', category: 'preference', importance: 5, status: 'fixed', createdAt: now - 3600000 }
  ]));
  localStorage.setItem('chat_history_TEST_M_A', JSON.stringify([
    { role: 'user', text: '今天下雪了，我们去咖啡馆吧', time: now - 90000000 },
    { role: 'received', text: '好啊，我记得你喜欢靠窗的位置，雪落在玻璃上很好看。', time: now - 89900000 },
    { role: 'user', text: '你还记得上次说的观测站吗', time: now - 80000000 }
  ]));
  localStorage.setItem('chat_memories_TEST_M_B', JSON.stringify([
    { id: 'mB1', content: 'Amber 递给我一张老唱片。', category: 'detail', importance: 3, status: 'confirmed', createdAt: now - 1000 }
  ]));
}, [now]);

await p.goto(ORIGIN + '/worldbook/memory/memory.html', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(900);

const snap = await p.evaluate(() => {
  const q = s => document.querySelector(s);
  const blocks = Array.from(document.querySelectorAll('.mem-block')).map(b => ({
    id: b.id,
    active: b.classList.contains('active'),
    date: b.querySelector('.m-date') ? b.querySelector('.m-date').textContent : '',
    loc: b.querySelector('.m-loc') ? b.querySelector('.m-loc').textContent : '',
    mood: b.querySelector('.m-mood') ? b.querySelector('.m-mood').textContent : '',
    text: (b.querySelector('.m-text, .encrypted-text') || {}).className,
    trigger: !!b.querySelector('.mao-record-trigger')
  }));
  return {
    title: document.title,
    strips: Array.from(document.querySelectorAll('.strip-item')).map(x => x.textContent.trim()),
    indexTrigger: !!q('#maoIndexTrigger'),
    studioInPhone: !!document.querySelector('#phoneTheme > #maoStudio'),
    indexInContainer: !!document.querySelector('.memory-container > #maoIndex'),
    blocks,
    api: typeof window.MAOMemorySpace,
    role: window.MAOMemorySpace && window.MAOMemorySpace.roleId(),
    empty: !!q('.mao-empty')
  };
});
console.log(JSON.stringify(snap, null, 2));
console.log('ERRORS', errs);
await br.close();
