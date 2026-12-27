/* Only explicitly enrolled roles. No background timers or device creation. */
(function(w){
  'use strict';
  const base=document.currentScript.src;
  const scope=w.__MAO_ACCOUNT_SCOPE__;
  const account=scope?.accountId;
  if(!account||!scope.ready||document.querySelector('meta[name="mao-account-id"]')?.content!==account)return;
  const key='role_daily_v1_'+account;
  const read=(k,f)=>JSON.parse(localStorage.getItem(k)||JSON.stringify(f));
  const live=()=>w.__MAO_ACCOUNT_SCOPE__?.accountId===account&&w.__MAO_ACCOUNT_SCOPE__.ready&&
    document.querySelector('meta[name="mao-account-id"]')?.content===account;
  const roles=()=>read('ai_custom_characters',[]);
  const role=id=>roles().find(r=>String(r?.id)===id);
  const prefs=id=>read('v21_chat_settings_'+id,{});
  const allowed=id=>live()&&role(id)&&!prefs(id).blocked&&!read('chat_blocked_ids',[]).map(String).includes(id)
    &&!w.PhoneStorage?.BlockedRoles?.isBlocked(id);
  const policies=()=>read(key,[]);
  const policy=id=>policies().find(p=>p.id===id);
  function remember(id,entry){
    if(!live())throw Error('账号已切换');
    let rows=policies().filter(p=>p.id!==id);
    if(entry)rows.push({id,revision:entry.revision,posts:!!entry.posts,comments:!!entry.comments});
    localStorage.setItem(key,JSON.stringify(rows));
  }
  function publicText(p){
    if(!p||!p.id||p.authorId!=='me'||p.byAI||p.visibility!=='public'||p.draft||p.isDraft||
       p.deletedInV21||p.deleted||p.revoked||p.hidden||p.deletedAt||p.revokedAt||p.retracted||
       p.active===false||p.status&&p.status!=='published'||p.accountId&&p.accountId!==account||
       p.audience?.length||p.visibleTo?.length||typeof p.content!=='string'||!p.content.trim()||
       /[<>\x00-\x1f]|https?:\/\//i.test(p.content))return '';
    return p.content.trim().slice(0,320);
  }
  async function token(p){
    const data=new TextEncoder().encode(JSON.stringify([account,p.id,p.content]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
  }
  const comments=p=>Array.isArray(p.commentList)?p.commentList:Array.isArray(p.comments)?p.comments:[];
  const already=(p,id)=>comments(p).some(c=>String(c.roleId||c.authorId)===id&&!c.replyToId);
  const latest=id=>read('moments',[]).filter(p=>publicText(p)&&Number(p.time)>Date.now()-3*86400000&&!already(p,id))
    .sort((a,b)=>b.time-a.time)[0];
  async function share(id){
    const cfg=policy(id);
    if(!cfg?.comments||!allowed(id))return;
    const p=latest(id),target=p?await token(p):null;
    const fresh=latest(id);
    if(!allowed(id)||policy(id)?.revision!==cfg.revision||fresh?.id!==p?.id||fresh?.content!==p?.content)return;
    await w.MaomaoCloud.syncPublicMoment(id,{revision:cfg.revision,target,excerpt:publicText(p)});
  }
  async function save(id,data,envelope,active){
    if(!allowed(id)||!navigator.locks||!active())return false;
    const event='cloud_'+envelope.serverMessageId;
    const cfg=policy(id);
    if(!cfg||cfg.revision!==data.cloudContextRevision)return false;
    const post=cfg.posts&&data.post,comment=cfg.comments&&data.comment;
    if(!post&&!comment)return true;
    return navigator.locks.request('maomao-moments-ai-publish-v1',async()=>{
      if(!active()||!allowed(id))return false;
      const raw=localStorage.getItem('moments'),list=JSON.parse(raw??'[]');
      if(!Array.isArray(list))return false;
      const actor=role(id),time=Number(envelope.createdAt);
      if(!Number.isSafeInteger(time)||time<=0)return false;
      const name=actor.name||actor.nickname||'角色',avatar=actor.avatar||actor.avatarUrl||'';
      let changed=false;
      if(post){
        const old=list.find(x=>x.id===event);
        if(old&&(String(old.authorId)!==id||old.content!==post))return false;
        if(!old){
          list.unshift({id:event,time,authorId:id,author:name,avatar,content:post,images:[],likes:0,
            liked:false,comments:0,commentList:[],byAI:true,visibility:'public',source:'cloud_autonomous'});
          changed=true;
        }
      }
      if(comment){
        for(const p of list){
          if(!publicText(p)||Number(p.time)<time-3*86400000||await token(p)!==data.target)continue;
          if(!already(p,id)){
            p.commentList=comments(p).concat({id:event+'_comment',time,roleId:id,authorId:id,authorName:name,
              name,avatar,content:comment,byAI:true,source:'cloud_autonomous'});
            p.commentsCount=p.commentList.length;
            p.comments=Array.isArray(p.comments)?p.commentList.slice():p.commentsCount;
            changed=true;
          }
          break;
        }
      }
      if(!active()||!allowed(id)||policy(id)?.revision!==cfg.revision||localStorage.getItem('moments')!==raw)return false;
      if(changed){
        const serialized=JSON.stringify(list);
        localStorage.setItem('moments',serialized);
        if(localStorage.getItem('moments')!==serialized)return false;
        w.dispatchEvent(new CustomEvent('mao:role-moments-saved'));
      }
      return true;
    });
  }
  let loading;
  function load(){
    if(!loading)loading=Promise.all([['MaomaoCloud','cloud-push-client'],['MaomaoCloudAtomicInbox','cloud-push-atomic-inbox'],
      ['ChatHistoryAtomic','phone/chat-history-atomic']].map(([symbol,path])=>w[symbol]||new Promise((ok,fail)=>{
        const script=document.createElement('script');
        script.src=new URL(path+'.js'+new URL(base).search,base).href;
        script.onload=ok;script.onerror=fail;document.head.appendChild(script);
      }))).catch(e=>{loading=null;throw e;});
    return loading;
  }
  async function verify(){
    if(!live()||document.hidden)return false;
    const r=await fetch('/api/accounts/me',{cache:'no-store',headers:{'x-mao-account-context':account}});
    const me=(await r.json()).account;
    return live()&&r.ok&&me?.id===account&&me.status==='active';
  }
  async function resume(){
    if(!live()||document.hidden||!policies().length)return;
    await load();
    const cloud=w.MaomaoCloud;
    if(!cloud._internal.readDevice()||!await verify())return;
    for(const {id,revision} of policies()){
      if(!live()||document.hidden)return;
      try{
        if(!allowed(id)){
          if(prefs(id).blocked||read('chat_blocked_ids',[]).map(String).includes(id))await cloud.setCharacterAutonomy(id,false);
          continue;
        }
        const receiver=w.MaomaoCloudAtomicInbox.create({accountId:account,roleId:id,cloud,allowInitialize:true,
          verifySession:verify,isActive:()=>!!allowed(id)&&policy(id)?.revision===revision});
        await receiver.sync();
        await share(id);
      }catch{ /* Retry from the durable outbox on the next foreground event. */ }
    }
  }
  const run=()=>resume().catch(()=>{});
  w.MaoRoleLife={save,share,remember,resume};
  if(location.pathname.endsWith('/cloud-inbox.html'))return;
  w.addEventListener('pageshow',run);
  w.addEventListener('online',run);
  document.addEventListener('visibilitychange',run);
  w.addEventListener('mao:owner-moment-change',()=>{if(live()&&policies().length)load().then(()=>Promise.all(policies().map(p=>share(p.id)))).catch(()=>{});});
  w.addEventListener('mao:chat-setting-change',e=>{
    const {id,key,value}=e.detail||{};
    if(!id||!live()||!policy(String(id)))return;
    if(key==='blocked'&&value===true||key==='proactive'&&value===false)
      load().then(()=>live()&&w.MaomaoCloud.setCharacterAutonomy(String(id),false)).catch(()=>{});
  });
})(window);
