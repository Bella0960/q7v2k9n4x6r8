import { chromium } from "playwright";
const B = "http://127.0.0.1:5173/";
const br = await chromium.launch({ headless: true, args: ["--no-sandbox", "--no-proxy-server"] });
// 1. chat-settings 归档分组终态
{
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: "block" });
  const p = await c.newPage();
  await p.goto(B + "chat/chat/chat-settings.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(600);
  const res = await p.evaluate(() => {
    const idx = document.getElementById('archiveSettingsIndex');
    const f2 = idx.querySelectorAll(':scope > .archive-settings-folder-body > details.archive-settings-folder')[2];
    const rows = Array.from(f2.querySelectorAll(':scope > .archive-settings-folder-body > .settings-card')).map(cd => {
      const row = cd.querySelector('.action-row');
      return (row?.dataset.archiveIndex || '?') + ':' + (row?.querySelector('.action-title')?.textContent.trim() || '?');
    });
    return rows;
  });
  console.log("归档分组 =>", JSON.stringify(res));
  await c.close();
}
// 2. files.html：注入一条真实文件消息后聚合
{
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: "block" });
  await c.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'una1', name: 'Una' }]));
    localStorage.setItem('chat_history_una1', JSON.stringify([
      { type: 'file', from: 'me', time: '21:04', date: '2026-12-13', file: { name: '观测站冬季设备维护手册 v2.0', size: 4404019, kind: 'PDF' } },
      { type: 'text', from: 'una1', text: '收到，我看看。' },
      { type: 'file', from: 'una1', time: '09:20', date: '2026-12-12', file: { name: '“窗外的雪” 原片无滤镜底片', size: 2202009, kind: 'IMG' } }
    ]));
  });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message.slice(0, 60)));
  await p.goto(B + "chat/chat/files.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(500);
  const res = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.file-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim().slice(0, 70));
    const hero = document.querySelector('.fa-hero-title')?.textContent.trim().replace(/\s+/g, ' ');
    return { hero, rowCount: document.querySelectorAll('.file-row').length, rows };
  });
  console.log("files 页 =>", JSON.stringify(res, null, 1));
  await p.click('.file-row');
  await p.waitForTimeout(250);
  const ov = await p.evaluate(() => ({ open: document.getElementById('fileOverlay').classList.contains('show'), name: document.getElementById('ovName').textContent }));
  console.log("预览弹层 =>", JSON.stringify(ov));
  await p.screenshot({ path: 'visual-proof/files-page-390.png' });
  console.log("JS 错误 =>", errs.length ? errs.join('|') : "无");
  await c.close();
}
// 3. 空态
{
  const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: "block" });
  const p = await c.newPage();
  await p.goto(B + "chat/chat/files.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(400);
  const empty = await p.evaluate(() => document.getElementById('fileList').textContent.trim());
  console.log("空态 =>", empty);
  await c.close();
}
await br.close(); console.log("done");
