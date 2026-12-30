import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const w={};vm.runInNewContext(readFileSync('shared/js/phone/r21-photo-turn.js','utf8'),{window:w});
const c={account:'acct',type:'role',id:'A'}, pic=i=>({mid:'p'+i,role:'user',type:'image',photoAssetId:'asset'+i});
const ids=(a,t,extra={})=>{const m={role:'user',mid:'ask',type:'text',text:t,...extra};return Array.from(w.MaoR21PhotoTurn.select([...a,m],t,m,c)?.rows||[],x=>x.mid)};
test('select only intentionally referenced images from the bounded local conversation',()=>{
 const a=[pic(1),pic(2),pic(3)];
 assert.deepEqual(ids(a,'看看这个照片'),['p3']);assert.deepEqual(ids(a,'请比较这两张照片'),['p2','p3']);
 assert.deepEqual(ids(a,'看看第一张'),['p1']);assert.deepEqual(ids(a,'这张照片好看吗？我们一起去。'),['p3']);
 assert.deepEqual(ids(a,'别把照片发给模型'),[]);assert.deepEqual(ids(a,'有什么好用的图片编辑软件？'),[]);
 assert.deepEqual(ids(a,'这是哪里？',{quote:{mid:'p2'}}),['p2']);
 assert.deepEqual(ids([...a,{...pic(4),accountId:'foreign'}],'看一下这张照片'),[]);
 assert.deepEqual(ids(a.map(p=>({...p,recalled:true})),'看看刚发的照片'),[]);
 assert.deepEqual(ids([...a,{role:'user',type:'text',mid:'u',text:'换个话题'}],'好看吗？'),[]);
});
test('natural follow-ups right after a fresh picture still reach the pixels',()=>{
 const a=[pic(1)];
 for(const t of ['好看吗？','给你看看','怎么样？','收到没？','你觉得呢？','看看这个','这张照片呢？','你看到我发的图了吗？','能看清吗？'])
  assert.deepEqual(ids(a,t),['p1'],t);
 // Unrelated, declined, or topic-changed follow-ups never revive the picture.
 assert.deepEqual(ids(a,'晚饭吃什么？'),[]);
 assert.deepEqual(ids(a,'不要看我刚发的照片。'),[]);
 assert.deepEqual(ids([...a,{role:'user',mid:'u',type:'text',text:'换个话题，聊聊天气。'}],'好看吗？'),[]);
 assert.deepEqual(ids([{...pic(1),accountId:'foreign'}],'好看吗？'),[]);
 assert.deepEqual(ids([{...pic(1),ownerRoleId:'B'}],'好看吗？'),[]);
});
