import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

const role = { id:'A', name:'林深', persona:'安静的花店店主，回复克制。', createdAt:1 };
const moment = (text) => JSON.stringify({ type:'moment', text, image:false });
await withChatExt({characters:[role],responses:[moment('不应该自动发布'),moment('雨停了，白花开了。'),'我给你留一束，明早可以过来。'],
 extraSeed:{v21_chat_settings_A:{autoPost:false,moments:'关闭'},myProfile:{name:'我自己的显示名',nickname:'我自己的显示名',wechatId:'my-flower-note',id:'private-login-id-73'},user_masks:[],active_mask_id:''}
}, async({page,send,requests})=>{
  await send('今天过得好吗');
  await page.getByText(/朋友圈未执行：当前设置未开启/).waitFor();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.moments||'[]')),[]);
  await send('去发一条朋友圈吧');
  await page.waitForFunction(()=>JSON.parse(localStorage.moments||'[]').some(p=>p.content==='雨停了，白花开了。'));
  await page.evaluate(()=>window.go('moments'));
  const panel = page.locator('#p-moments.active');
  await panel.waitFor();
  const profile=panel.locator('.profile-head');
  await profile.getByText('我自己的显示名',{exact:true}).waitFor();
  assert.equal(await profile.locator('[data-moment-handle]').textContent(),'@my-flower-note');
  assert.equal(await profile.locator('[data-moment-friends]').textContent(),'01');
  assert.doesNotMatch(await profile.textContent(),/ID:004|private-login-id-73/);
  const card=panel.locator('.timeline-item').filter({hasText:'雨停了，白花开了。'});
  await card.locator('[data-fold]').tap();
  await card.locator('.comment-form input').fill('我明天早上去看花，可以吗？');
  await card.locator('.comment-form button.text-action').tap();
  await card.getByText(/我给你留一束/).waitFor();
  let comments=await page.evaluate(()=>JSON.parse(localStorage.moments).find(p=>p.authorId==='A').commentList);
  assert.equal(comments.length,2);
  assert.equal(comments[1].authorId,'A');
  assert.equal(comments[1].replyToId,comments[0].id);
  const duplicate=await page.evaluate((id)=>window.MaoV21Chat.replyToMomentComment(JSON.parse(localStorage.moments)[0].id,id), comments[0].id);
  assert.equal(duplicate.skipped,true);

  assert.match(requests.at(-1).raw,/安静的花店店主/);
  assert.match(requests.at(-1).raw,/我明天早上去看花/);
  await page.goto(new URL('?page=moments',page.url()).href);
  await page.locator('#p-moments.active').waitFor();
  await page.locator('#postList .timeline-item').filter({hasText:'雨停了，白花开了。'}).locator('[data-fold]').tap();
  await page.getByText(/我给你留一束/).waitFor();
  assert.equal(requests.length,3);
});

await withChatExt({characters:[role],
 extraSeed:{v21_chat_settings_A:{autoPost:true,moments:'开启'}},
 responses:[async()=>{await new Promise(resolve=>setTimeout(resolve,300));return moment('在途中关闭，不得发布');}]
},async({page,send,requests})=>{
  await send('今晚花店好安静');
  await page.waitForTimeout(130);
  await page.evaluate(()=>localStorage.v21_chat_settings_A=JSON.stringify({autoPost:false,moments:'开启'}));
  await page.getByText(/朋友圈未执行：当前设置未开启/).waitFor();
  assert.equal(requests.length,1);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.moments||'[]').length),0);
});

const seed=[{mid:'mid_rewrite_one',role:'user',type:'text',text:'原来这一条',time:12345,translation:'old-translated',innerVoice:'old-heart'}];
await withChatExt({characters:[role],extraSeed:{chat_history_A:seed},responses:['改写预览一','改写确认后这一条']},async({page,requests})=>{
  const original=()=>page.evaluate(()=>JSON.parse(localStorage.chat_history_A)[0].text);
  async function preview() {
    await page.evaluate(()=>window.messageMenu(0));
    await page.locator('#r12Menu button').filter({hasText:'改写'}).tap();
    await page.locator('#r12Commit').filter({hasText:'GEN'}).tap();
    await page.locator('#r12Commit').filter({hasText:'APPLY'}).waitFor();
  }
  await preview();
  assert.equal(await original(),'原来这一条');
  await page.locator('#overlay .actions button').filter({hasText:'CANCEL'}).tap();
  assert.equal(await original(),'原来这一条');
  await preview();
  await page.locator('#r12Commit').filter({hasText:'APPLY'}).tap();
  await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A)[0].text==='改写确认后这一条');
  assert.match(requests.at(-1).raw,/原来这一条/);
  const updated=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A)[0]);
  assert.equal(updated.mid,seed[0].mid);
  assert.equal(updated.translation,undefined);
  assert.equal(updated.innerVoice,undefined);
  await page.reload();
  await page.locator('#chatStream').getByText('改写确认后这一条',{exact:true}).waitFor();
});

await withChatExt({characters:[role,{id:'B',name:'苏白',persona:'角色乙',createdAt:2}]},async({page})=>{
  // Valid data URLs keep the deterministic race test entirely off the network.
  const a='data:image/gif;base64,R0lGODlhAQABAIAAAAUEBA==';
  const b='data:image/gif;base64,R0lGODlhAQABAIAAAAcHBw==';
  await page.evaluate(({a,b})=>{
    const store=window.MAOMAOWallpaperStore, read=store.getByKey.bind(store);
    window.heldBackgrounds=[];
    store.getByKey=function(key){
      if(key==='chat_bg_A') return new Promise(resolve=>window.heldBackgrounds.push(()=>resolve(a)));
      if(key==='chat_bg_B') return Promise.resolve(b);
      return read(key);
    };
    window.v21OpenConversation('A','role','林深');window.renderRoute('chat');
  },{a,b});
  await page.waitForFunction(()=>window.heldBackgrounds.length>0);
  await page.evaluate(()=>{window.v21OpenConversation('B','role','苏白');window.renderRoute('chat')});
  await page.waitForFunction(value=>document.querySelector('#p-chat').style.backgroundImage.includes(value),b);
  await page.evaluate(()=>window.heldBackgrounds.forEach(release=>release()));
  await page.waitForTimeout(160);
  assert.match(await page.locator('#p-chat').getAttribute('style'),/AAAcHBw/);
  assert.equal(await page.evaluate(()=>window.MaoV21Chat.current().id),'B');
  const newest='data:image/gif;base64,R0lGODlhAQABAIAAAA8PDw==';
  await page.evaluate(({b,newest})=>{
    const store=window.MAOMAOWallpaperStore, previous=store.getByKey.bind(store);
    window.resolveOldB=null;
    store.getByKey=key=>key==='chat_bg_B' ? new Promise(r=>{window.resolveOldB=()=>r(b)}) : previous(key);
    window.renderRoute('chat');
  },{b,newest});
  await page.waitForFunction(()=>typeof window.resolveOldB==='function');
  await page.evaluate(async fresh=>{
    await window.v21R4SaveBgValue('chat_bg_B',fresh);
    window.v21R4ApplyBgValue('chat_bg_B',fresh);
    window.resolveOldB();
  },newest);
  await page.waitForTimeout(160);
  assert.match(await page.locator('#p-chat').getAttribute('style'),/AAA8PDw/);

});

await withChatExt({characters:[role],responses:[async()=>{await new Promise(resolve=>setTimeout(resolve,400));return '这条已删除，不应写回。';}],
 extraSeed:{moments:[{id:'role_delayed_post',authorId:'A',author:'林深',content:'延迟回评测试',commentList:[],comments:0}]}
},async({page})=>{
  const saved=await page.evaluate(()=>window.MaoV21Chat.addMomentComment('role_delayed_post',{text:'这条评论会删除'}));
  assert.ok(saved.ok);
  const requested=page.waitForRequest(req=>req.url().includes('/chat/completions'));
  const response=page.evaluate(id=>window.MaoV21Chat.replyToMomentComment('role_delayed_post',id),saved.comment.id);
  await requested;
  await page.evaluate(id=>window.MaoV21Chat.deleteMomentComment('role_delayed_post',id),saved.comment.id);
  const finished=await response;
  assert.equal(finished.skipped,true);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.moments)[0].commentList),[]);
});
