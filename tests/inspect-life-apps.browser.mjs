import {installLifeFixture} from './life-browser-scope.mjs';
/**
 * 第二批生活应用浏览器持久化验收。
 * 从真实 phone.html 加载 ESM，验证日历/备忘录/相册写入、刷新恢复、关联和角色隔离。
 * 当前覆盖应用服务与存储层；不把它表述为旧查手机 UI 已完成交互验收。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.INSPECT_LIFE_APPS_QA_PORT || 4189);
const origin = `http://127.0.0.1:${port}`;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath, [
  viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'
], { stdio: 'ignore' });

let browser;
const errors = [];

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error(`Vite preview 提前退出：${server.exitCode}`);
    try {
      const response = await fetch(`${origin}/inspect-phone/phone.html?id=role-a`, {
        signal: AbortSignal.timeout(500)
      });
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Vite preview 未就绪');
}

async function openRole(context, roleId) {
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(`${roleId}: ${error.message}`));
  await page.goto(`${origin}/inspect-phone/phone.html?id=${encodeURIComponent(roleId)}`, {
    waitUntil: 'domcontentloaded'
  });
  await page.waitForFunction(() => {
    const api = window.MaoInspectLife;
    return !!(api && (api.getDefault() || api.getBootstrapError()));
  }, null, { timeout: 10000 });
  const bootstrapError = await page.evaluate(() => {
    const error = window.MaoInspectLife.getBootstrapError();
    return error ? (error.code || error.message || String(error)) : null;
  });
  assert.equal(bootstrapError, null, `生活应用初始化失败：${bootstrapError}`);
  return page;
}

try {
  await waitServer();
  browser = await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});

  for (const width of [390, 768]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 768 ? 1024 : 844 },
      isMobile: width < 600,
      hasTouch: width < 600,
      serviceWorkers: 'block'
    });
    await installLifeFixture(context);
    await context.addInitScript(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([
        { id: 'role-a', name: '小林' },
        { id: 'role-b', name: '阿澈' }
      ]));
    });

    const page = await openRole(context, 'role-a');
    const saved = await page.evaluate(async () => {
      const core = window.MaoInspectLife.getDefault();
      const now = Date.now();
      const result = await core.activity.recordActivity({
        title: '去旧书店',
        occurredAt: now,
        calendar: { title: '去旧书店', startsAt: now + 3600000, category: 'personal' },
        note: { title: '想买一本画册', category: 'idea' },
        album: { description: '书店门口的光', category: 'travel', takenAt: now }
      });
      return {
        correlationId: result.correlationId,
        ok: result.ok,
        calendarId: result.calendar?.id,
        noteId: result.note?.id,
        albumId: result.album?.id,
        keys: {
          calendar: core.calendar.repository.key,
          notes: core.notes.repository.key,
          album: core.album.repository.key
        }
      };
    });
    assert.equal(saved.ok, true);
    assert.ok(saved.correlationId);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.MaoInspectLife?.getDefault());

    const restored = await page.evaluate((correlationId) => {
      const core = window.MaoInspectLife.getDefault();
      const calendar = core.calendar.list();
      const notes = core.notes.list();
      const photos = core.album.list();
      const events = core.events.correlation(correlationId);
      return {
        calendarCount: calendar.length,
        notesCount: notes.length,
        albumCount: photos.length,
        calendarTitle: calendar[0]?.title || '',
        noteTitle: notes[0]?.title || '',
        albumDescription: photos[0]?.description || '',
        eventCount: events.length,
        correlationMatched: [
          calendar[0]?.correlationId,
          notes[0]?.correlationId,
          photos[0]?.correlationId
        ].every(id => id === correlationId),
        keys: {
          calendar: core.calendar.repository.key,
          notes: core.notes.repository.key,
          album: core.album.repository.key
        }
      };
    }, saved.correlationId);

    assert.equal(restored.calendarCount, 1);
    assert.equal(restored.notesCount, 1);
    assert.equal(restored.albumCount, 1);
    assert.equal(restored.calendarTitle, '去旧书店');
    assert.equal(restored.noteTitle, '想买一本画册');
    assert.equal(restored.albumDescription, '书店门口的光');
    assert.equal(restored.eventCount, 4);
    assert.equal(restored.correlationMatched, true);
    assert.deepEqual(restored.keys, saved.keys);

    const pageB = await openRole(context, 'role-b');
    const isolated = await pageB.evaluate(() => {
      const core = window.MaoInspectLife.getDefault();
      return {
        calendar: core.calendar.list().length,
        notes: core.notes.list().length,
        album: core.album.list().length
      };
    });
    assert.deepEqual(isolated, { calendar: 0, notes: 0, album: 0 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth + 1,
      `${width}px 出现横向溢出：${JSON.stringify(overflow)}`);

    await page.close();
    await pageB.close();
    await context.close();
  }

  assert.deepEqual(errors, [], `浏览器出现未捕获异常：${errors.join('\n')}`);
  console.log('INSPECT_LIFE_APPS_BROWSER_OK 390/768 refresh/correlation/isolation');
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
