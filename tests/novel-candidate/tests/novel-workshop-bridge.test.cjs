const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const data=new Map();
const localStorage={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
const legacy={activeId:'w-1',otherRootFlag:'keep',works:[{id:'w-1',title:'旧作品',genre:'悬疑',status:'构思中',setting:'世界观',outline:'大纲',chapters:[{id:'c-1',title:'第一章',body:'原有正文\n第二行',published:true,versions:[{body:'旧版本',at:10}]}],people:[{id:'p1',name:'人物甲',traits:'谨慎'}],timeline:[{id:'t1',title:'旧事件'}],foreshadow:[{id:'f1',title:'旧伏笔',status:'待回收'}],chapterPlans:[{id:'pl1',goal:'旧计划'}],notes:[{id:'n1',type:'读者',reader:'读者甲',text:'原有评论',at:123}],views:9,likes:3,follows:2,unknownField:{preserve:true}}]};
data.set('maomao_novel_author_v1',JSON.stringify(legacy));
data.set('maomao_novel_author_profile_v1',JSON.stringify({name:'旧作者',bio:'作者简介',genre:'悬疑',avatarImage:'img-data'}));
const context={window:null,localStorage,Map,Date,JSON,Array,String,Number,CustomEvent:function(){}};context.window=context;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../novel/js/novel-workshop-legacy-adapter.js'),'utf8'),context);
const bridge=context.NovelWorkshopBridge;let state=bridge.read();
assert.equal(state.books.length,1);assert.equal(state.books[0].title,'旧作品');assert.equal(state.books[0].chapters[0].body,'原有正文\n第二行');assert.equal(state.books[0].people[0].name,'人物甲');assert.equal(state.books[0].timeline[0].title,'旧事件');assert.equal(state.books[0].foreshadow[0].title,'旧伏笔');assert.equal(state.books[0].chapterPlans[0].goal,'旧计划');assert.equal(state.comments[0].text,'原有评论');assert.equal(state.author.name,'旧作者');
state.books[0].chapters[0].content='<div>更新后的正文</div>';state.books[0].chapters[0].updated=456;state.books[0].activeChapterId='c-1';state.comments[0].read=true;
assert.equal(bridge.write(state),true);
const saved=JSON.parse(localStorage.getItem('maomao_novel_author_v1'));
assert.equal(saved.otherRootFlag,'keep');assert.deepEqual(saved.works[0].unknownField,{preserve:true});assert.equal(saved.works[0].chapters[0].body,'更新后的正文');assert.equal(saved.works[0].chapters[0].versions[0].body,'旧版本');assert.equal(saved.works[0].people[0].name,'人物甲');assert.equal(saved.works[0].notes[0].read,true);assert.ok(localStorage.getItem('maomao_novel_author_v1_before_workshop_v1'));

// New comments must receive a stable ID so repeated autosaves do not duplicate them.
state.comments.push({user:'新读者',text:'新增评论',bookId:'w-1',createdAt:789});
assert.equal(bridge.write(state),true);
assert.ok(state.comments[state.comments.length-1].id);
assert.equal(bridge.write(state),true);
const afterRepeatedWrite=JSON.parse(localStorage.getItem('maomao_novel_author_v1'));
assert.equal(afterRepeatedWrite.works[0].notes.filter(n=>n.text==='新增评论').length,1);

// If the first-write backup cannot be created, the canonical store must remain untouched.
const guardedData=new Map([['maomao_novel_author_v1',JSON.stringify(legacy)]]);
const guardedStorage={getItem:k=>guardedData.has(k)?guardedData.get(k):null,setItem:(k,v)=>{if(k==='maomao_novel_author_v1_before_workshop_v1')throw new Error('quota');guardedData.set(k,String(v));},removeItem:k=>guardedData.delete(k)};
const guardedContext={window:null,localStorage:guardedStorage,Map,Date,JSON,Array,String,Number,CustomEvent:function(){}};guardedContext.window=guardedContext;
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../novel/js/novel-workshop-legacy-adapter.js'),'utf8'),guardedContext);
const guardedBridge=guardedContext.NovelWorkshopBridge;const guardedState=guardedBridge.read();guardedState.books[0].title='不得覆盖';
assert.equal(guardedBridge.write(guardedState),false);
assert.equal(JSON.parse(guardedData.get('maomao_novel_author_v1')).works[0].title,'旧作品');
console.log('PASS: legacy round-trip, stable comment IDs, unknown-field/profile/version preservation, and fail-closed backup guard.');

for(const value of ['{','{}','{"works":[{},{}]}','{"works":null}']){
 const store=new Map([[bridge.keys.legacy,value]]);
 const ctx={localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
 ctx.window=ctx;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../novel/js/novel-workshop-legacy-adapter.js'),'utf8'),ctx);
 assert.throws(()=>ctx.NovelWorkshopBridge.read());
 assert.equal(ctx.NovelWorkshopBridge.write({books:[]}),false);
 assert.equal(store.get(bridge.keys.legacy),value);
}
const before=new Map(data);
const originalSet=localStorage.setItem;
localStorage.setItem=(k,v)=>{if(k==='maomao_novel_workshop_meta_v1')throw Error('quota');originalSet(k,v)};
state.books[0].title='not saved';
assert.equal(bridge.write(state),false);
assert.deepEqual(data,before);
localStorage.setItem=originalSet;
assert.equal(bridge.write({books:[]}),false);
data.set(bridge.keys.legacy,'{"works":[]}');
assert.equal(bridge.write(state),false);
assert.equal(data.get(bridge.keys.legacy),'{"works":[]}');
console.log('PASS malformed primary, stale editor, partial failure rollback, missing work');
