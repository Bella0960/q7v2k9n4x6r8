import { chromium, devices } from 'playwright';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
// MODE=list measures repeated list scrolls. Default measures R21 typing.
// The server is local and the contacts and conversations are synthetic.
const listMode = process.env.MODE === 'list';
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const s = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
try {
  const p = await b.newPage({
    ...devices['Pixel 7'],
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  const c = await p.context().newCDPSession(p);
  await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.addInitScript((listMode) => {
    if (listMode) {
      const roles = Array.from({ length: 60 }, (_, i) => ({
        id: 'r' + i,
        name: 'Contact ' + i,
        createdAt: i + 1,
      }));
      localStorage.ai_custom_characters = JSON.stringify(roles);
      for (const r of roles)
        localStorage['chat_history_' + r.id] = JSON.stringify([
          {
            role: 'assistant',
            type: 'text',
            text: 'Test',
            time: 1700000000000,
          },
        ]);
      return;
    }
    localStorage.ai_custom_characters = JSON.stringify([
      { id: 'a0', name: 'Person', createdAt: 1 },
    ]);
    localStorage.chat_history_a0 = JSON.stringify(
      Array.from({ length: 160 }, (_, i) => ({
        mid: 'a0_' + i,
        role: 'assistant',
        type: 'text',
        text: 'Sample ' + i,
        time: 1700000000 + i,
      })),
    );
  }, listMode);
  if (listMode) {
    await p.goto(s.origin + '/index.html');
    await p.locator('[data-drag=app_chat]').first().tap();
    await p.locator('#conversationList .conversation').first().waitFor();
  } else {
    await p.goto(s.origin + '/chat/v21/r21.html?chat=a0');
    await p.locator('#messageInput').tap();
  }
  await p.waitForTimeout(500);
  const ev = [];
  c.on('Tracing.dataCollected', (x) => ev.push(...x.value));
  await c.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline.stack',
  });
  if (listMode) {
    const distance = await p.evaluate(async () => {
      const el = document.querySelector('#conversationList').parentElement;
      let maxTop = 0;
      for (let i = 0; i < 100; i++) {
        const phase = i % 50;
        el.scrollTop = Math.min(phase, 50 - phase) * 80;
        await new Promise((r) => requestAnimationFrame(r));
        maxTop = Math.max(maxTop, el.scrollTop);
      }
      return maxTop;
    });
    if (distance < 1999) throw Error('List did not reach the intended depth');
  } else await p.keyboard.type('abcdefghijklmnopqrstuvwxyz');
  const done = new Promise((r) => c.once('Tracing.tracingComplete', r));
  await c.send('Tracing.end');
  await done;
  const all = {};
  for (const e of ev.filter((e) => e.dur > 0)) {
    const name = e.name + (e.args?.data?.type || '');
    const a = (all[name] ??= [0, 0]);
    a[0]++;
    a[1] += Math.round(e.dur / 10) / 100;
  }
  const calls = {};
  for (const e of ev.filter(
    (e) => e.name === 'FunctionCall' && e.dur > 0 && e.args?.data,
  )) {
    const a = e.args.data,
      k =
        a.url?.split('/').pop().split('?')[0] +
        ' ' +
        a.functionName +
        ' ' +
        a.lineNumber;
    const item = (calls[k] ??= [0, 0]);
    item[0]++;
    item[1] += e.dur;
  }
  console.log(
    JSON.stringify({
      mode: listMode ? 'list' : 'input',
      calls_microseconds: Object.entries(calls)
        .sort((a, b) => b[1][1] - a[1][1])
        .slice(0, 12),
      events_milliseconds: Object.entries(all)
        .sort((a, b) => b[1][1] - a[1][1])
        .slice(0, 18),
    }),
  );
} finally {
  await b.close();
  await s.close();
}
