import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const raw = readFileSync(new URL('../forum/forum-detail.html',import.meta.url),'utf8');
const body = raw.slice(raw.indexOf('  function appendManualForumReply('),raw.indexOf('  let manualForumReplyBusy='));
function fixture(posts, replyToIdx=-1){
  let stored=JSON.stringify(posts);
  const env={replyToIdx,commentDraftVersion:0,localStorage:{getItem:()=>stored,setItem:(_,v)=>{stored=v;}}};
  env.cancelReply=()=>{env.replyToIdx=-1;};
  vm.runInNewContext(body,env);
  return {env,read:()=>JSON.parse(stored)};
}
test('late manual reply keeps newer likes, comments and other posts',()=>{
  const anchor={id:'anchor',text:'原留言'};
  const old={id:'p',likes:1,comments:[anchor]};
  const latest={id:'p',likes:5,comments:[{id:'recent',text:'另一窗口新增留言'},anchor]};
  const other={id:'q',likes:7,comments:[]};
  const {env,read}=fixture([latest,other],0);
  const newReply={text:'网友的新回复'};
  env.appendManualForumReply(old,newReply);
  assert.deepEqual(read(),[{...latest,comments:[...latest.comments,newReply]},other]);
  assert.equal(old.comments[1],anchor);
  assert.equal(env.replyToIdx,1);
  assert.equal(env.commentDraftVersion,1);
});
test('late manual reply never restores a deleted post',()=>{
  const {env,read}=fixture([]);
  const old={id:'p',comments:[]};
  assert.throws(()=>env.appendManualForumReply(old,{text:'迟到的回复'}),/帖子已删除/);
  assert.deepEqual(read(),[]);
  assert.deepEqual(old.comments,[]);
});
test('storage errors leave the visible post intact',()=>{
  const old={id:'p',comments:[]};
  const {env}=fixture([old]);
  env.localStorage.setItem=()=>{};
  assert.throws(()=>env.appendManualForumReply(old,{text:'网友的新回复'}),/未保存/);
  assert.deepEqual(old.comments,[]);
});
