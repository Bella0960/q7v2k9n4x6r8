// 第四轮文件/照片/贴纸持久化专项：正式 IndexedDB 媒体仓储 + sticker_libraries + 角色贴纸收藏 + 刷新/重开/隔离/清理。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const MOCK_BASE = 'https://mock-maomao.test/v1';
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PNG_BUFFER = Buffer.from(PNG_B64, 'base64');

function sseFor(text) {
  return String(text).match(/[\s\S]{1,5}/g)
    .map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  let replyText = '收到啦[[MAOMAO_STICKER:1]]';
  const requests = [];
  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    }
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    requests.push(payload);
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sseFor(replyText)
    });
  });
  await context.addInitScript((seed) => {
    if (localStorage.getItem('__p0_media_seeded')) return;
    localStorage.setItem('__p0_media_seeded', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify(seed.roles));
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('sticker_libraries', '[]');
    localStorage.setItem('chat_history_A', '[]');
    localStorage.setItem('chat_history_B', '[]');
  }, {
    roles: [
      { id: 'A', name: '测试角色', persona: 'A persona', createdAt: 1 },
      { id: 'B', name: '角色B', persona: 'B persona', createdAt: 1 }
    ],
    profile: {
      id: 'gp_media_1', name: '媒体测试方案', provider: 'custom', baseUrl: MOCK_BASE,
      apiKey: 'synthetic-media-key', model: 'mock-media-model', temperature: 0.5, maxTokens: 512
    }
  });

  async function openRole(page, id, name) {
    await page.goto(server.origin + '/chat/v21/r21.html?id=' + id, { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    await page.evaluate(({ id, name }) => {
      try { window.MaoV21Chat.open({ id, name, type: 'role' }); window.MaoV21Chat.refresh(); } catch (_) {}
      try { window.openChat(name, 'role', id); } catch (_) {}
      try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
    }, { id, name });
    await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    await page.locator('#chatStream').waitFor({ timeout: 8000 });
    await page.waitForFunction(() => typeof window.MAOMAOWallpaperStore !== 'undefined' && window.PhoneStorage && typeof window.PhoneStorage.MediaRepository === 'function', null, { timeout: 8000 });
  }
  const rawA = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  const rawB = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_B') || '[]'));
  const librarySnapshot = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sticker_libraries') || '[]'));
  const pageErrors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await openRole(page, 'A', '测试角色');

  // 1) 聊天内导入贴纸：写入正式 sticker_libraries + IndexedDB，不再产生临时 blob URL。
  await page.evaluate(() => window.extraMatrixAction(2));
  await page.locator('#overlay .chat-sticker-grid').waitFor({ timeout: 5000 });
  const [stickerChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#overlay .chat-sticker-grid button[aria-label="导入表情包"]').click()
  ]);
  await stickerChooser.setFiles({ name: '灰猫.png', mimeType: 'image/png', buffer: PNG_BUFFER });
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.getItem('sticker_libraries') || '[]').some((lib) => lib && lib.id === 'lib_chat_imported' && Array.isArray(lib.stickers) && lib.stickers.length === 1); } catch (_) { return false; }
  }, null, { timeout: 10000 });
  let libraries = await librarySnapshot(page);
  let imported = libraries.find((lib) => lib.id === 'lib_chat_imported').stickers[0];
  assert.match(imported.id, /^sticker_[a-z0-9_]+$/, '导入贴纸应生成稳定 sticker id');
  assert.equal(imported.mediaKey, 'sticker_media_' + imported.id, 'mediaKey 必须符合正式贴纸媒体命名契约');
  assert.equal(imported.img, '', 'localStorage 不保存贴纸图片二进制');
  const libraryRaw = JSON.stringify(libraries);
  assert.equal(/blob:|data:image/i.test(libraryRaw), false, '贴纸档案不得保存 blob URL 或 data URL 图片');
  const idbSticker = await page.evaluate(async (key) => await window.MAOMAOWallpaperStore.getByKey(key), imported.mediaKey);
  assert.match(String(idbSticker), /^data:image\/png;base64,/, '贴纸图片必须持久化在 IndexedDB 媒体存储');
  await page.waitForFunction(() => document.querySelectorAll('#overlay .chat-sticker-grid img').length >= 1 && document.querySelector('#overlay .chat-sticker-grid img').naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});

  // 2) 编辑页收藏 -> 角色专属 tab 只显示已收藏的正式贴纸。
  await page.locator('#overlay button', { hasText: '[ EDIT ]' }).click();
  await page.locator('#overlay .b1-sticker button[aria-label^="查看"]').first().waitFor({ timeout: 5000 });
  await page.locator('#overlay .b1-sticker button[aria-label^="查看"]').first().click();
  await page.locator('#v21FormalStickerPreview').waitFor({ timeout: 5000 });
  await page.waitForFunction(() => { const img = document.getElementById('v21FormalStickerPreview'); return !!(img && img.naturalWidth > 0); }, null, { timeout: 8000 });
  await page.locator('#v21FormalFavRow').click();
  assert.equal(await page.locator('#v21FormalFavValue').innerText(), '[ ON ]');
  const favRaw = await page.evaluate(() => localStorage.getItem('chat_sticker_favorites_v1_A') || '');
  assert.match(favRaw, new RegExp('lib_chat_imported::' + imported.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '角色收藏必须写入正式收藏键');
  await page.locator('#v21FormalStickerBack').click();
  await page.locator('#overlay button', { hasText: '[ 测试角色 ]' }).click();
  const sendStickerBtn = page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').first();
  await sendStickerBtn.waitFor({ timeout: 5000 });
  await page.waitForFunction(() => { const img = document.querySelector('#overlay .chat-sticker-grid img'); return !!(img && img.naturalWidth > 0); }, null, { timeout: 8000 });
  await sendStickerBtn.click();
  await page.waitForFunction((sid) => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    return h.some((m) => m.type === 'sticker' && m.stickerId === sid);
  }, imported.id, { timeout: 8000 });
  let raw = await rawA(page);
  const manualSticker = raw.find((m) => m.type === 'sticker' && m.stickerId === imported.id);
  assert.equal(String(manualSticker.photo || ''), '', '新贴纸消息历史只存 stickerId，不存图片二进制');
  await page.waitForFunction(() => document.querySelectorAll('#chatStream .sticker-photo').length >= 1 && document.querySelector('#chatStream .sticker-photo').naturalWidth > 0, null, { timeout: 8000 }).catch(async () => {
    await page.waitForFunction(() => document.querySelectorAll('#chatStream img').length >= 1, null, { timeout: 4000 });
  });

  // 3) AI 角色回复带表情标记：系统提示注入正式角色贴纸库；流式/落库不泄露标记，附发独立图片消息。
  await page.locator('#messageInput').fill('你好呀');
  await page.locator('.composer button.send').click();
  await page.waitForFunction((sid) => {
    const h = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    return h.some((m) => m.role === 'assistant' && /收到啦/.test(m.text || '')) &&
      h.some((m) => m.role === 'assistant' && m.type === 'sticker' && m.stickerId === sid);
  }, imported.id, { timeout: 15000 });
  raw = await rawA(page);
  const assistantText = raw.find((m) => m.role === 'assistant' && /收到啦/.test(m.text || ''));
  const assistantSticker = raw.find((m) => m.role === 'assistant' && m.type === 'sticker');
  assert.equal(/\[\[MAOMAO_STICKER/.test(String(assistantText.text || '')), false, '落库正文不得包含隐藏表情标记');
  assert.equal(assistantText.text, '收到啦');
  assert.equal(assistantSticker.stickerId, imported.id, 'AI 附发表情应引用正式 stickerId');
  assert.equal(/data:image|blob:/i.test(JSON.stringify(assistantSticker)), false, 'AI 表情消息历史不保存图片二进制或 blob URL');
  assert.match(String(requests[0].messages[0].content), /【角色专属表情库】/, '单聊系统提示应注入角色专属表情库');
  assert.match(String(requests[0].messages[0].content), /灰猫/, '系统提示应包含收藏贴纸描述');
  const streamText = await page.locator('#chatStream').innerText();
  assert.equal(/MAOMAO_STICKER/.test(streamText), false, '聊天界面不得闪现或残留机器标记');
  assert.match(streamText, /收到啦/);

  // 4) 刷新恢复：贴纸档案、收藏、消息贴纸图片仍从 IndexedDB 恢复正常。
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await openRole(page, 'A', '测试角色');
  await page.waitForFunction(() => document.querySelectorAll('#chatStream .sticker-photo').length >= 2, null, { timeout: 10000 }).catch(async () => {
    await page.waitForFunction(() => document.querySelectorAll('#chatStream img').length >= 2, null, { timeout: 4000 });
  });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('#chatStream .sticker-photo, #chatStream img')).some((img) => img.naturalWidth > 0), null, { timeout: 8000 });
  await page.evaluate(() => window.chatStickerMenu('role'));
  await page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').first().waitFor({ timeout: 5000 });
  await page.evaluate(() => window.closeOverlay());

  // 5) 角色 B 隔离：看不到角色 A 的贴纸收藏/历史，AI 系统提示也不带角色 A 的表情库。
  await openRole(page, 'B', '角色B');
  assert.deepEqual(await rawB(page), [], '角色 B 初始聊天历史应独立为空');
  await page.evaluate(() => window.chatStickerMenu('role'));
  await page.locator('#overlay .chat-sticker-grid').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('#overlay .chat-sticker-grid button[aria-label^="发送表情"]').count(), 0, '未收藏贴纸的角色 tab 不显示角色 A 的收藏');
  await page.evaluate(() => window.closeOverlay());
  replyText = '普通回复B';
  const reqCountBeforeB = requests.length;
  await page.locator('#messageInput').fill('B你好');
  await page.locator('.composer button.send').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_B') || '[]').some((m) => /普通回复B/.test(m.text || '')), null, { timeout: 15000 });
  assert.equal(requests.length, reqCountBeforeB + 1);
  assert.equal(/【角色专属表情库】/.test(String(requests[requests.length - 1].messages[0].content)), false, '角色 B 不应读取角色 A 的专属表情收藏');
  assert.equal((await rawB(page)).some((m) => m.type === 'sticker'), false, '角色 B 历史不应出现角色 A 的贴纸消息');

  // 6) 照片与文件：经正式媒体仓储落盘 assetId；刷新、同源新页面重开、隔离均可恢复。
  await openRole(page, 'A', '测试角色');
  const [photoChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.evaluate(() => window.matrixAction(0))
  ]);
  await photoChooser.setFiles({ name: '照片.png', mimeType: 'image/png', buffer: PNG_BUFFER });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => m.type === 'image' && m.photoAssetId), null, { timeout: 10000 });
  raw = await rawA(page);
  const photoMsg = raw.find((m) => m.type === 'image' && m.photoAssetId);
  assert.match(photoMsg.photoAssetId, /^as_[A-Z2-7]{32}$/, '照片消息应保存正式媒体 assetId');
  assert.equal(String(photoMsg.photo || '').includes('blob:'), false, '新照片消息绝不保存临时 blob URL');
  assert.ok(!photoMsg.photo || /^data:image\/jpeg;base64,/.test(photoMsg.photo), '小载荷可保留旧签收 data URL 镜像，否则只存 assetId');
  const photoDataUrl = await page.evaluate(async (id) => await window.MaoV21Chat.mediaDataUrl(id), photoMsg.photoAssetId);
  assert.match(String(photoDataUrl), /^data:image\/jpeg;base64,/, '照片应由 IndexedDB 媒体仓储还原');
  await page.waitForFunction(() => { const el = document.querySelector('#chatStream .paperpic .photo'); return !!(el && /data:image\/jpeg/.test(el.style.backgroundImage || '')); }, null, { timeout: 8000 });

  await page.evaluate(() => window.matrixAction(2));
  await page.locator('#overlay button', { hasText: '发送本地文件' }).waitFor({ timeout: 5000 });
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#overlay button', { hasText: '发送本地文件' }).click()
  ]);
  await fileChooser.setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello persistent file content') });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => m.type === 'file' && m.file && m.file.assetId), null, { timeout: 10000 });
  raw = await rawA(page);
  const fileMsg = raw.find((m) => m.type === 'file' && m.file && m.file.assetId);
  assert.match(fileMsg.file.assetId, /^as_[A-Z2-7]{32}$/, '文件消息应保存正式媒体 assetId');
  assert.equal(String(fileMsg.file.url || '').includes('blob:'), false, '新文件消息绝不保存临时 blob URL');
  assert.ok(!fileMsg.file.url || /^data:text\/plain/i.test(fileMsg.file.url), '小文件可保留旧签收 data URL 镜像，否则只存 assetId');
  const fileDataUrl = await page.evaluate(async (id) => await window.MaoV21Chat.mediaDataUrl(id), fileMsg.file.assetId);
  assert.match(String(fileDataUrl), /^data:text\/plain/i, '文件应由媒体仓储还原并可用于下载');
  const restoredFileText = /;base64,/i.test(String(fileDataUrl))
    ? Buffer.from(String(fileDataUrl).split(',')[1], 'base64').toString('utf8')
    : decodeURIComponent(String(fileDataUrl));
  assert.match(restoredFileText, /hello persistent file content/);
  await page.waitForFunction(() => /notes\.txt/.test(document.getElementById('chatStream').innerText), null, { timeout: 8000 });

  // 新建文本文件同样走正式媒体仓储。
  await page.evaluate(() => window.v21NewTextFile());
  await page.locator('#v21FileName').fill('手记');
  await page.locator('#v21FileText').fill('新建文本内容');
  await page.locator('#overlay button', { hasText: '[ SEND ]' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => m.type === 'file' && m.file && m.file.created === true && m.file.name === '手记.txt'), null, { timeout: 10000 });
  raw = await rawA(page);
  const textFileMsg = raw.find((m) => m.type === 'file' && m.file && m.file.created === true && m.file.name === '手记.txt');
  assert.match(textFileMsg.file.assetId, /^as_[A-Z2-7]{32}$/, '新建文本文件也应写入正式媒体仓储');
  assert.equal(String(textFileMsg.file.url || '').includes('blob:'), false, '新建文本文件历史绝不保存 blob URL');
  assert.ok(!textFileMsg.file.url || /^data:text\/plain/i.test(textFileMsg.file.url), '新建文本文件小载荷兼容旧镜像，否则只存 assetId');

  // 刷新 + 同源新页面（模拟 PWA 关闭后重开）恢复图片与文件，并保持角色/账号隔离。
  const reopen = await context.newPage();
  reopen.on('pageerror', (e) => pageErrors.push('reopen: ' + e.message));
  await openRole(reopen, 'A', '测试角色');
  await reopen.waitForFunction(() => { const el = document.querySelector('#chatStream .paperpic .photo'); return !!(el && /data:image\/jpeg/.test(el.style.backgroundImage || '')); }, null, { timeout: 10000 });
  assert.match(await reopen.locator('#chatStream').innerText(), /notes\.txt/);
  await reopen.waitForFunction(() => document.querySelectorAll('#chatStream .sticker-photo').length >= 2, null, { timeout: 10000 }).catch(async () => {
    await reopen.waitForFunction(() => document.querySelectorAll('#chatStream img').length >= 2, null, { timeout: 4000 });
  });
  const reopenedB = await context.newPage();
  await openRole(reopenedB, 'B', '角色B');
  assert.equal((await rawB(reopenedB)).some((m) => m.type === 'image' || m.type === 'file'), false, '角色 B 不应读取到角色 A 的照片或文件历史');
  await reopenedB.close();
  await reopen.close();

  // 7) 删除会话后的资源清理：媒体引用与无引用资产从 IndexedDB 移除，角色 B 不受影响。
  await page.bringToFront();
  const photoAssetId = photoMsg.photoAssetId;
  const fileAssetId = fileMsg.file.assetId;
  const textFileAssetId = textFileMsg.file.assetId;
  await page.evaluate(() => window.v21R4DeleteChat());
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.getItem('chat_history_A') || '[]').length === 0; } catch (_) { return false; }
  }, null, { timeout: 8000 });
  // 8) 上传失败与异常恢复：错误文件类型不产生幽灵消息；媒体仓储失败时小文件安全退回 data URL，不丢消息。
  // 删除会话会路由回首页，随后用新的同源页面验证清理结果与异常恢复。
  await page.close();
  const after = await context.newPage();
  after.on('pageerror', (e) => pageErrors.push('after: ' + e.message));
  await openRole(after, 'A', '测试角色');
  await after.waitForFunction(async (ids) => {
    const repo = new window.PhoneStorage.MediaRepository();
    for (const id of ids) {
      const res = await repo.getAsset(id);
      if (res && res.ok !== false) return false;
    }
    return true;
  }, [photoAssetId, fileAssetId, textFileAssetId], { timeout: 8000 });
  await after.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_B') || '[]').some((m) => /普通回复B/.test(m.text || '')), null, { timeout: 8000 });
  assert.equal((await rawB(after)).some((m) => /普通回复B/.test(m.text || '')), true, '删除角色 A 会话不得影响角色 B 历史');
  const [badChooser] = await Promise.all([
    after.waitForEvent('filechooser'),
    after.evaluate(() => window.matrixAction(0))
  ]);
  await badChooser.setFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
  await after.locator('.toast').filter({ hasText: '请选择图片文件' }).waitFor({ timeout: 5000 });
  assert.equal((await rawA(after)).length, 0, '非法图片上传不应产生消息');
  await after.evaluate(() => {
    window.__origPutBlob = window.PhoneStorage.MediaRepository.prototype.putBlob;
    window.PhoneStorage.MediaRepository.prototype.putBlob = async function () { return { ok: false, error: { code: 'MOCK_STORAGE_DENIED' } }; };
  });
  await after.evaluate(() => window.matrixAction(2));
  const [fallbackChooser] = await Promise.all([
    after.waitForEvent('filechooser'),
    after.locator('#overlay button', { hasText: '发送本地文件' }).click()
  ]);
  await fallbackChooser.setFiles({ name: 'fallback.txt', mimeType: 'text/plain', buffer: Buffer.from('fallback content') });
  await after.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some((m) => m.type === 'file' && m.file && m.file.name === 'fallback.txt'), null, { timeout: 8000 });
  raw = await rawA(after);
  const fallbackMsg = raw.find((m) => m.type === 'file' && m.file && m.file.name === 'fallback.txt');
  assert.match(String(fallbackMsg.file.url || ''), /^data:text\/plain/, '媒体仓储失败时小文件应退回持久 data URL，确保消息不丢');
  await after.evaluate(() => { window.PhoneStorage.MediaRepository.prototype.putBlob = window.__origPutBlob; });

  assert.deepEqual(pageErrors, [], '过程中不应出现未捕获页面错误');
  console.log('P0_MEDIA_STICKER_PERSISTENCE_PASS', JSON.stringify({
    stickerId: imported.id,
    photoAssetId,
    fileAssetId,
    textFileAssetId,
    requests: requests.length,
    libraries: (await librarySnapshot(after)).length,
    historyB: (await rawB(after)).length
  }));
} finally {
  if (browser) await browser.close();
  await server.close();
}