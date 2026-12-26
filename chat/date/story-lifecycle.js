// A scene notebook. This module makes no network requests or model calls.
(function(root){
'use strict';
function makeKey(owner,role,story){return 'date_story_life_v1_'+encodeURIComponent(JSON.stringify([owner,role,story]));}
function ended(owner,role,story){const m=JSON.parse(localStorage.getItem(makeKey(owner,role,story))||'null');return m?.account===owner&&m?.role===role&&m?.story===story&&m?.state==='ended';}
function bind(c){
 const $=id=>document.getElementById(id),fold=$('dateStoryReview'),out=$('dateStoryReviewRows'),facts=$('dateStoryFactList'),field=$('dateStoryFactText'),status=$('dateStoryLifeStatus'),end=$('dateStoryFinish'),resume=$('dateStoryResume'),remember=$('dateStoryRemember');
 const owner=c.account, role=c.role, story=c.story, key=makeKey(owner,role,story);
 const live=()=>{try{return !!owner&&c.live()&&c.exists();}catch{return false;}}, note=t=>{status.textContent=t;};
 function meta(){
   const raw=localStorage.getItem(key);if(raw===null)return {state:'open',rev:''};
   const s=JSON.parse(raw);
   if(!s||s.account!==owner||s.role!==role||s.story!==story||!['open','ended'].includes(s.state)||typeof s.rev!=='string')throw Error('本篇状态无法读取，原记录保留。');
   return s;
 }
 function revision(){try{return meta().rev;}catch{return 'unreadable';}}
 function closed(){try{return meta().state==='ended';}catch{return true;}}
 function refresh(){
   fold.hidden=!!c.preview||!c.valid();if(fold.hidden)return;
   const done=closed();end.hidden=done;resume.hidden=!done;
   $('dateStoryPhase').textContent=done?'已结束 · 可以回顾或恢复':'进行中';
   c.sync(done);
   if(!fold.open||!live())return;
   const rows=c.rows();out.replaceChildren();
   const visible=rows.filter(m=>!m.isError&&!m.silent&&!m.sendFailed&&['assistant','received','user','sent'].includes(m.role)&&typeof(m.text||m.content)==='string'&&(m.text||m.content).trim());
   const count=document.createElement('p');count.textContent=visible.length?'本篇共 '+visible.length+' 条 · 最近的原文':'本篇还没有内容。';out.append(count);
   visible.slice(-4).forEach(m=>{const p=document.createElement('p');p.textContent=(m.role==='assistant'||m.role==='received'?c.name:'你')+'：'+String(m.text||m.content).slice(0,180);out.append(p);});
   renderFacts();
 }
 async function exclusive(fn){return root.navigator.locks?root.navigator.locks.request('mao:date-story:'+key,fn):fn();}
 async function guardedHistory(fn){const rev=revision();return exclusive(()=>!closed()&&c.live()&&revision()===rev?fn():null);}
 async function change(next){
  if(!live()||c.busy())return note('请等当前保存完成。');
  try{await exclusive(()=>{if(!live()||c.busy())throw Error();const prev=meta();if(prev.state===next)return;const v=JSON.stringify({account:owner,role,story,state:next,rev:id(),at:Date.now()});
   localStorage.setItem(key,v);if(!live()||localStorage.getItem(key)!==v)throw Error();});
   known=revision();c.invalidate();note(next==='ended'?'本篇已结束，原文保留，没有新增角色记忆。':'本篇已恢复，可以接着写。');refresh();
  }catch{note('没有保存本篇状态，请重试；原文未改动。');}
 }
 function id(){return root.crypto.randomUUID?.()||Array.from(root.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
 function memoryList(){
  const s=root.MemoryRecall?.getMemoriesResult(role);if(s?.ok&&Array.isArray(s.value))return s.value;
  // NOT_FOUND may also mask an unreadable legacy bucket: a first fact can
  // initialize only two demonstrably empty sources, never repair/reset one.
  if(s?.error?.code==='NOT_FOUND'){
   try{
    if(localStorage.getItem('chat_memories_'+role)===null){
     const raw=localStorage.getItem('phone_data_v2');if(raw===null)return [];
     const obj=JSON.parse(raw),record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
     if(record(obj)&&(!Object.hasOwn(obj,role)||(record(obj[role])&&!Object.hasOwn(obj[role],'memories'))))return [];
    }
   }catch(_){}
  }
  throw Error('角色记忆暂不可读，未更改。');
 }
 function isMine(m){return m?.source==='date-story-confirmed'&&['confirmed','fixed'].includes(m.status)&&!m.hiddenInV21&&!m.dailyArchived&&!m.deleted&&m.ownerAccountId===owner&&m.sourceRoleId===role&&m.sourceDateStoryId===story&&typeof m.id==='string'&&m.id.startsWith('date_fact_');}
 function unchanged(m){const {dateOriginalSnapshot,...rest}=m;return dateOriginalSnapshot===JSON.stringify(rest);}
 function renderFacts(){
   facts.replaceChildren();
   try{for(const m of memoryList().filter(isMine)){
     const row=document.createElement('div'),text=document.createElement('span'),b=document.createElement('button');
     row.className='setting-row';text.textContent=m.content;b.type='button';b.className='plain-btn';b.textContent=unchanged(m)?'撤销记住':'已在记忆空间改过';b.disabled=!unchanged(m);b.addEventListener('click',()=>mutate('undo',m));row.append(text,b);facts.append(row);
   }}catch(e){note(e.message);}
 }
 function normalized(t){return String(t||'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();}
 let busy=false;
 async function mutate(action,expected){
  if(busy||!live()||c.busy())return;
  const content=field.value.trim();
  if(action==='add'&&(!content||content.length>240))return note('请亲自写下一条想让角色记住的事实（1–240字）。');
  const recheck=()=>{if(!live()||c.busy()||(action==='add'&&field.value.trim()!==content))throw Error('角色、剧情或文字已变化；没有保存。');};
  busy=true;remember.disabled=true;
  try{meta();
   recheck();const commit=()=>{
    recheck();const list=memoryList(), next=list.slice();
    if(action==='add'){
      if(list.some(m=>normalized(m?.content||m?.text)===normalized(content)))return '已有相同的记忆条目，保留原来的状态。';
      if(list.length>=300)throw Error('角色记忆已满，请先到记忆空间整理；未覆盖旧记忆。');
      const at=Date.now(),m={id:'date_fact_'+id(),content,category:'plot',importance:3,status:'confirmed',createdAt:at,lastReinforcedAt:at,reinforcementCount:1,source:'date-story-confirmed',sourceRoleId:role,ownerAccountId:owner,sourceDateStoryId:story};m.dateOriginalSnapshot=JSON.stringify(m);next.push(m);
    }else{
      const i=list.findIndex(m=>m?.id===expected.id);if(i<0||!isMine(list[i])||!unchanged(list[i])||JSON.stringify(list[i])!==JSON.stringify(expected))throw Error('记忆已被修改，原记录保留。');
      next.splice(i,1);
    }
    if(!root.PhoneStorage?.saveMemories||JSON.stringify(memoryList())!==JSON.stringify(list)||!root.PhoneStorage.saveMemories(role,next))throw Error('记忆未保存，请重试。');
    if(action==='add')field.value='';return action==='add'?'已确认：只有这条事实写入了角色记忆。':'这条事实已撤销，剧情原文保留。';
   };
   const lock='maomao:memory-summary:'+JSON.stringify([owner,role]);
   note(root.navigator.locks?await root.navigator.locks.request(lock,commit):commit());
  }catch(e){note(e.message||'记忆未保存。');}finally{busy=false;remember.disabled=false;if(live())renderFacts();}
 }
 end.addEventListener('click',()=>change('ended'));resume.addEventListener('click',()=>change('open'));remember.addEventListener('click',()=>mutate('add'));fold.addEventListener('toggle',refresh);
 let known=revision();function reconcile(){if(!c.live())return;const newRev=revision();if(newRev!==known){known=newRev;c.invalidate();}refresh();}
 window.addEventListener('storage',e=>{if(!e.key||e.key.includes('date_story_life_v1_'))reconcile();});
 window.addEventListener('pageshow',reconcile);window.addEventListener('focus',reconcile);
 return {refresh,closed,revision,guardedHistory};
}
root.MaoDateStoryLifecycle={bind,ended};
})(window);
