import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
const actions=[
  {type:'location',text:'虚拟灯塔',address:'海岸'},
  {type:'anniversary',text:'相遇',date:'2026-01-01'},
  {type:'gift',text:'纸花'},
  {type:'music',text:'夜曲',artist:'测试'},
  {type:'narration',text:'起风了'}
];
await withChat(actions.map(a=>JSON.stringify(a)), async ({page,send})=>{
  for(const a of actions) {
    await send('请发'+a.type);
    await page.waitForFunction(t=>JSON.parse(localStorage.chat_history_A).some(m=>m.type===t),a.type);
  }
  await page.reload();
  for(const sel of ['.location-slip','.anniversary','.ticket','.music-ticket','.narration']) {
    await page.locator('#chatStream '+sel).first().waitFor();
  }
  const rows=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.role==='assistant'));
  assert.deepEqual(rows.map(m=>m.type),actions.map(a=>a.type));
  assert.equal(rows[0].location.virtual,true);
  assert.equal(rows[1].anniversary.date,actions[1].date);
  assert.equal(new Set(rows.map(m=>m.actionId)).size,5);
});
