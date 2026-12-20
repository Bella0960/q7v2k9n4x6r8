import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
const text = '今天路过山谷，听见了风声。';
await withChat([JSON.stringify({type:'moment',text})], async ({page,requests,send}) => {
  await send('请发一条朋友圈');
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A).some(m=>m.type==='momentShare'));
  assert.match(requests[0].raw,/动态正文/);
  const posts = await page.evaluate(()=>JSON.parse(localStorage.moments));
  assert.equal(posts.length,1);
  assert.equal(posts[0].authorId,'A');
  assert.equal(posts[0].author,'林深');
  assert.equal(posts[0].content,text);
  await page.goto(new URL('?page=moments',page.url()).href);
  await page.reload();
  await page.locator('#p-moments.active').getByText(text,{exact:true}).first().waitFor();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.moments)),posts);
});
