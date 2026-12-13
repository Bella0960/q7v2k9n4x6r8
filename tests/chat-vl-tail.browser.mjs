// npm run build first. Exercise the same 2,000-message route as perf/gate.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch();
  for (const mode of ['smooth', 'resize', 'normal']) {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    await page.route('**/*', r => r.request().url().startsWith(server.origin + '/') ? r.continue() : r.abort());
    await page.addInitScript(mode => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{id:'perf-gate', name:'性能测试'}]));
      localStorage.setItem('chat_history_perf-gate', JSON.stringify(Array.from({length:2000}, (_,i)=>({
        role:i%2?'assistant':'user', text:'第 '+i+' 条历史消息，模拟长会话渲染压力。',
        time:Date.now()-(2000-i)*60000, mid:'perf-mid-'+i
      }))));
      const observer = new MutationObserver(() => {
        const stage = document.getElementById('chat-messages');
        if (!stage) return;
        if (mode === 'smooth') stage.style.scrollBehavior = 'smooth';
        if (!stage.querySelector('.vl-window .msg-row')) return;
        if (mode === 'resize') stage.style.setProperty('max-height','180px','important');
        observer.disconnect();
      });
      observer.observe(document,{childList:true,subtree:true});
    },mode);
    await page.goto(server.origin+'/chat/chat/chat-detail.html?id=perf-gate');
    const stage = page.locator('#chat-messages');
    await stage.evaluate(async el => {
      await document.fonts.ready;
      for(let i=0;i<10;i++) await new Promise(requestAnimationFrame);
    });
    const last = stage.locator('.vl-window .msg-row[data-idx="1999"]');
    await last.waitFor({state:'visible',timeout:3000});
    assert.ok(await last.evaluate(row=>{
      const box=row.getBoundingClientRect(), viewport=row.closest('#chat-messages').getBoundingClientRect();
      return box.bottom <= viewport.bottom+1 && box.bottom > viewport.top;
    }),mode+' last row must be inside chat viewport');
    await stage.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
    await stage.locator('.vl-window .msg-row[data-idx="0"]').waitFor({timeout:3000});
    await page.setViewportSize({width:375,height:740});
    await stage.evaluate(async el=>{
      for(let i=0;i<6;i++) await new Promise(requestAnimationFrame);
    });
    assert.ok(await stage.evaluate(el=>el.scrollTop<100),'do not pull readers back to the tail');
    console.log('PASS',mode);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
