import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lP6cWQAAAABJRU5ErkJggg==';

// 带图朋友圈：正式生图可用时发布真实图片动态；点赞/取消后作者头像与配图都保持
const charWithImage = [{ id: 'A', name: '林深', persona: 'CHARACTER_PERSONA_ALPHA', signature: '角色签名', createdAt: 1, avatar: png, appearanceDescription: '黑色长发，浅色风衣' }];
await withChatExt({
  characters: charWithImage,
  imageModel: 'mock-image-model',
  responses: ['山里的光。', '一个女孩站在山谷边，柔和的自然光。'],
  defaultTextSnow: false
}, async ({ page, requests, send }) => {
  await send('发一条带照片的朋友圈');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'momentShare'));
  const posts = await page.evaluate(() => JSON.parse(localStorage.moments || '[]'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].authorId, 'A');
  assert.equal(posts[0].content, '山里的光。');
  assert.equal(posts[0].imageAssetIds.length, 1);
  assert.ok(requests.some(r => /\/images\/generations/.test(r.url)), 'must call formal image generation endpoint');
  const imageReq = requests.find(r => /\/images\/generations/.test(r.url));
  assert.equal(imageReq.body.model, 'mock-image-model');

  await page.goto(new URL('?page=moments', page.url()).href);
  await page.reload();
  await page.locator('#p-moments.active').waitFor();
  const item = page.locator('#postList .timeline-item').first();
  await item.waitFor();
  await item.getByText('山里的光。', { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const el = document.querySelector('#postList .timeline-item .paperpic .photo');
    return !!el && /blob:|data:image/.test(el.style.backgroundImage || '');
  });
  const authorBefore = await item.locator('.author .photo').evaluate(el => el.style.backgroundImage);
  const picBefore = await item.locator('.paperpic .photo').evaluate(el => el.style.backgroundImage);
  assert.match(authorBefore, /data:image/);
  assert.match(picBefore, /blob:|data:image/);

  await item.locator('.momentbar button').filter({ hasText: '赞' }).first().click();
  await page.waitForFunction(() => JSON.parse(localStorage.moments || '[]')[0].liked === true);
  await page.waitForTimeout(100);
  assert.match(await item.locator('.author .photo').evaluate(el => el.style.backgroundImage), /data:image/);
  assert.match(await item.locator('.paperpic .photo').evaluate(el => el.style.backgroundImage), /blob:|data:image/);
  assert.match(await item.locator('.momentbar button').first().innerText(), /已赞/);

  // 取消点赞不影响其他图片和作者头像
  await item.locator('.momentbar button').first().click();
  await page.waitForFunction(() => JSON.parse(localStorage.moments || '[]')[0].liked !== true);
  await page.waitForTimeout(100);
  assert.match(await item.locator('.author .photo').evaluate(el => el.style.backgroundImage), /data:image/);
  assert.match(await item.locator('.paperpic .photo').evaluate(el => el.style.backgroundImage), /blob:|data:image/);

  await page.reload();
  await page.locator('#p-moments.active').waitFor();
  await page.locator('#postList .timeline-item .paperpic').waitFor();
  assert.match(await page.locator('#postList .timeline-item .author .photo').first().evaluate(el => el.style.backgroundImage), /data:image/);
});

// 要求带图但生图不可用：仍真实发布文字动态，不伪造图片附件
await withChatExt({ responses: ['只有文字的傍晚。'], defaultTextSnow: false }, async ({ page, requests, send }) => {
  await send('发一条带照片的朋友圈');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'momentShare'));
  const posts = await page.evaluate(() => JSON.parse(localStorage.moments || '[]'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].content, '只有文字的傍晚。');
  assert.equal((posts[0].imageAssetIds || []).length, 0);
  const journal = await page.evaluate(() => JSON.parse(localStorage.v21_chat_action_journal_v1 || '[]'));
  assert.ok(journal.some(j => j.status === 'image_skipped' && j.code === 'PHOTO_SERVICE_UNAVAILABLE'));
  assert.equal(requests.some(r => /\/images\/generations/.test(r.url)), false);
  await page.goto(new URL('?page=moments', page.url()).href);
  await page.reload();
  await page.locator('#p-moments.active').getByText('只有文字的傍晚。', { exact: true }).waitFor();
  assert.equal(await page.locator('#postList .timeline-item .paperpic').count(), 0);
});
