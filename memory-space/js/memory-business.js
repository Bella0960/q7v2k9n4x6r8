'use strict';
// Translate V5 display objects to the worldbook/memory contract.
window.MaoMemorySpace = function ({data,cats,say,ask,render,selectRole,menuFor}) {
  const $=id=>document.getElementById(id);
  const scope=MaoNotebook;
  const codes=['plot','key','detail','anniversary','preference'];
  const fields={mode:'mode',turns:'turns',min:'minChars',max:'maxOutput',core:'coreThreshold',
    long:'longThreshold',coremax:'coreMax',longmax:'longMax'};
  const configKey='memory_summary_config';
  const role=()=>data.roles[data.active];
  const date=value=>{
    const d=new Date(value);
    return isNaN(d)?'—':String(d.getMonth()+1).padStart(2,'0')+'.'+String(d.getDate()).padStart(2,'0');
  };
  function load(id) {
    const r=scope.role(id);
    const original=PhoneStorage.getMemories(id);
    const history=scope.history(id).map((m,i)=>({id:String(m.id??i),time:date(m.timestamp??m.time??m.createdAt),text:m.text}));
    const mem=[];
    original.forEach((m,i)=>{
      if (!scope.scoped(m,id) || typeof (m.content??m.text)!=='string') return;
      mem.push({id:'existing-'+i,index:i,text:m.content??m.text,cat:cats[codes.indexOf(m.category)]||cats[2],
        importance:Number(m.importance)||3,status:m.status||'confirmed',source:m.sourceMessageId});
    });
    return {...r,original,mem,history,remind:localStorage.getItem('chat_summary_auto_'+id)!=='0',
      interval:Number(localStorage.getItem('chat_summary_interval_'+id))||20,
      processed:Number(localStorage.getItem('chat_summary_processed_'+id))||0,
      recent:Number(data.config.recentByRole?.[id])||30};
  }
  function settings() {
    const v=JSON.parse(localStorage.getItem(configKey)||'{}');
    if(!v || Array.isArray(v) || typeof v!=='object') throw Error();
    return v;
  }
  function init(){
    try {
      const v=settings();
      for(const [key,field] of Object.entries(fields)) {
        if(typeof v[field]===typeof data.config[key] && (key!=='mode'||['merge','separate'].includes(v.mode))) data.config[key]=v[field];
      }
      data.config.recentByRole=v.recentByRole;
    } catch { say('总结配置无法读取'); }
    data.roles=Object.create(null);
    for(const r of scope.roles()) data.roles[r.id]={id:r.id,name:r.name};
    const current=String(PhoneStorage.getCurrentContactId()||'');
    data.active=data.roles[current]?current:Object.keys(data.roles)[0]||'';
    if(data.active) data.roles[data.active]=load(data.active);
  }
  function persist(kind) {
    const id=data.active,r=role();
    try {
      scope.role(id);
      if(kind==='config'||kind==='recent'){
        const v=settings();
        if(kind==='recent') v.recentByRole={...v.recentByRole,[id]:r.recent};
        else for(const [key,field] of Object.entries(fields)) v[field]=data.config[key];
        localStorage.setItem(configKey,JSON.stringify(v));
        data.config.recentByRole=v.recentByRole;
      } else if(kind==='remind'||kind==='interval'){
        localStorage.setItem('chat_summary_'+(kind==='remind'?'auto':'interval')+'_'+id,
          kind==='remind'?(r.remind?'1':'0'):String(r.interval));
      } else {
        if(JSON.stringify(PhoneStorage.getMemories(id))!==JSON.stringify(r.original)) throw Error();
        const next=[];
        r.original.forEach((m,index)=>{
          if(!scope.scoped(m,id)||typeof (m.content??m.text)!=='string'){next.push(m);return}
          const item=r.mem.find(x=>x.index===index);
          if(!item) return;
          const copy={...m};
          if(item.text!==(m.content??m.text)){
            copy.content=item.text;
            if('text' in copy) copy.text=item.text;
          }
          if(item.cat!==(cats[codes.indexOf(m.category)]||cats[2])) copy.category=codes[cats.indexOf(item.cat)];
          if(item.status!==(m.status||'confirmed')) copy.status=item.status;
          next.push(copy);
        });
        for(const item of r.mem.filter(m=>m.index==null)){
          next.push({id:crypto.randomUUID(),content:item.text,category:codes[cats.indexOf(item.cat)]||'detail',
            importance:item.importance,status:item.status,createdAt:Date.now(),source:item.origin||'manual',
            sourceRoleId:id,sourceMessageId:item.source,mergedFrom:item.mergedFrom,
            ...(scope.account?{accountId:scope.account}:{})});
        }
        if(!PhoneStorage.saveMemories(id,next)) throw Error();
      }
      data.roles[id]=load(id);
      $('toolResult').replaceChildren();
      return true;
    } catch {
      try {data.roles[id]=load(id)} catch {location.reload()}
      render();
      return false;
    }
  }
  function edit(item) {
    const r=role();
    if(!r) return;
    ask(item?'编辑记忆':'新增记忆','',()=>{
      if(role()!==r || !text.value.trim()) return say('未保存，请检查角色及正文');
      const m=item||{id:crypto.randomUUID(),importance:3,status:'confirmed'};
      m.text=text.value.trim();m.cat=cat.value;
      if(!item) r.mem.push(m);
      say(persist()?'已保存':'保存失败，请刷新后重试');render();
    });
    const text=document.createElement('textarea'),cat=document.createElement('select');
    text.rows=5;text.value=item?.text||'';text.style.width='100%';
    for(const c of cats) cat.add(new Option(c,c));
    cat.value=item?.cat||cats[2];
    $('modalText').append(cat,text);text.focus();
  }
  let busy=false;
  async function run(r,source,category,cursor) {
    if(busy||r!==role()) return;
    busy=true;
    try {
      scope.role(r.id);
      if(JSON.stringify(load(r.id).history)!==JSON.stringify(r.history) ||
         JSON.stringify(PhoneStorage.getMemories(r.id))!==JSON.stringify(r.original)) throw Error();
      const merge=!!category;
      const input=source.map(x=>x.text.slice(0,900)).join('\n');
      const result=await PhoneAPI.completeJSON({
        system:(merge?'将同类记忆合并为一条，保留事实。':'从对话提取独立事实。')+
          '仅返回 JSON 数组，每项含 content、category、importance（1至5）。可用分类：'+
          (merge?codes[cats.indexOf(category)]:source.categories.join(','))+'。不得编造。总字数上限 '+data.config.max,
        user:input,timeoutMs:30000
      });
      scope.role(r.id);
      if(r!==role() || JSON.stringify(load(r.id).history)!==JSON.stringify(r.history)) throw Error();
      const list=Array.isArray(result.data)?result.data:result.data?.memories;
      if(!Array.isArray(list)||!list.length || list.length>30 || (merge&&list.length!==1)) throw Error();
      const additions=list.map(m=>{
        if(typeof m.content!=='string'||!m.content.trim()||(!merge&&!source.categories.includes(m.category))) throw Error();
        const importance=Math.max(1,Math.min(5,Math.round(Number(m.importance)||3)));
        return {id:crypto.randomUUID(),text:m.content.trim(),cat:category||cats[codes.indexOf(m.category)],importance,
          status:merge||importance>=4?'confirmed':'pending',origin:merge?'ai-merge':'manual-summary',
          mergedFrom:merge?source.map(x=>r.original[x.index]):undefined};
      });
      if(merge) {
        if(r.mem.some(x=>!source.includes(x) && x.text===additions[0].text)) throw Error();
        r.mem=r.mem.filter(x=>!source.includes(x));
      }
      for(const m of additions) if(!r.mem.some(x=>x.text===m.text)) r.mem.push(m);
      if(!persist()) return say('保存失败，进度未推进');
      if(cursor!=null) {
        try {localStorage.setItem('chat_summary_processed_'+r.id,String(cursor));role().processed=cursor}
        catch {render();return say('记忆已保存，进度保存失败')}
      }
      render();say('整理已保存');
    } catch {say('整理失败，请检查 API、返回格式或角色变化')}
    finally {busy=false}
  }
  function summary(batch,selected) {
    const r=role();
    const source=batch?r.history.slice(r.processed,r.processed+30):r.history.slice(-Math.min(30,r.recent));
    if(!source.length||!selected.size)return say('没有可整理的消息或分类');
    source.categories=[...selected].map(x=>codes[cats.indexOf(x)]);
    ask('确认总结？',source.length+' 条对话 · '+[...selected].join('、'),()=>run(r,source,null,batch?r.processed+source.length:null));
  }
  function merge() {
    const r=role();
    const groups=['剧情','生活细节','互动偏好'].map(c=>r.mem.filter(x=>x.cat===c&&x.status==='confirmed'));
    const rows=groups.find(g=>g.length>=3)?.slice(0,10);
    if(!rows)return say('同类已确认记忆至少需要三条');
    ask('确认合并？',rows[0].cat+' · '+rows.length+' 条合并为一条，原文随合并结果保留。',()=>run(r,rows,rows[0].cat));
  }
  function mount(){
    const strip=document.querySelector('.avatar-strip'),avatar=strip.querySelector('.strip-item');
    const template=$('block_a1'),list=$('memList');
    const trigger=strip.querySelector('.mao-index-trigger');strip.replaceChildren();list.replaceChildren();
    function show(id){
      Object.values(typingTimers).forEach(clearInterval);
      data.roles[id]=load(id);selectRole(id);
      for(const a of strip.children)a.classList.toggle('active',a.dataset.role===id);
      list.replaceChildren();
      const r=role(),entries=r.history.slice(-40).reverse();
      if(!entries.length)list.textContent='暂无聊天记录';
      entries.forEach((m,i)=>{
        const block=template.cloneNode(true),key='entry'+i;
        block.id='block_'+key;block.classList.toggle('active',i===0);
        block.querySelector('.m-date').textContent=m.time;
        const loc=block.querySelector('.m-loc');
        loc.removeAttribute('onclick');loc.textContent=r.name;
        const head=block.querySelector('.m-head');head.onclick=()=>toggleMemory(key);
        const text=block.querySelector('.m-text');
        text.id='text_'+key;text.textContent=i?'SECURE':m.text;textData[key]=escapeText(m.text);
        if(i)text.classList.add('encrypted-text');
        const b=document.createElement('button');
        b.className='mao-record-trigger';b.textContent='[ ... ]';b.onclick=()=>menuFor(m.id);
        block.querySelector('.m-controls').prepend(b);list.append(block);
      });
    }
    for(const [i,r] of Object.values(data.roles).entries()){
      const a=avatar.cloneNode(true);a.dataset.role=r.id;a.onclick=()=>show(r.id);
      a.querySelector('.strip-name').textContent=String(i+1).padStart(2,'0')+' / '+r.name.toUpperCase();
      const image=a.querySelector('.strip-avatar');
      image.style.backgroundImage=/^(data:image\/|https:\/\/|blob:)/.test(r.avatar)?'url('+JSON.stringify(r.avatar)+')':'none';
      strip.append(a);
    }
    strip.append(trigger);
    if(data.active)show(data.active);else list.textContent='暂无角色';
    const add=document.createElement('button');add.className='op';add.textContent='[ ADD ]';
    add.id='addMemory';add.onclick=()=>edit();add.disabled=!role();$('library').before(add);
    $('scope').onchange=e=>show(e.target.value);
  }
  function escapeText(text){const el=document.createElement('div');el.textContent=text;return el.innerHTML}
  return {init,persist,edit,merge,summary,mount};
};
