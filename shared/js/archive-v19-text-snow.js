/* Archive V19: shared physical text snow, based on original bounded scene effect.
   Latest owner instruction: online, short offline and long offline share one conversation switch.
   Presentation only: never modifies messages, profiles, location or memory. */
(function(root){
  'use strict';
  function key(role, account) {
    role=String(role||'');account=String(account||'');
    return role&&account?'archive_v19_text_snow:'+encodeURIComponent(account)+':'+encodeURIComponent(role):'';
  }
  function account(){
    return root.__MAO_ACCOUNT_SCOPE__?.accountId || root.document.querySelector('meta[name="mao-account-id"]')?.content || '';
  }
  function read(store,k){
    if(!k)return true;
    try{return store.getItem(k)!=='off';}catch(_){return true;}
  }
  function write(store,k,on){
    if(!k)return false;
    try{store.setItem(k,on?'on':'off');return store.getItem(k)===(on?'on':'off');}catch(_){return false;}
  }
  function roleFromUrl(){
    const p=new URLSearchParams(root.location.search);
    return String(p.get('id')||p.get('roleId')||'');
  }
  function currentKey(role){return key(role,account());}
  function enabled(role){return read(root.localStorage,currentKey(role));}
  function setEnabled(role,on){return write(root.localStorage,currentKey(role),!!on);}
  function bindToggle(button,role){
    if(!button||!role)return;
    const value=button.querySelector('.archive-snow-value');
    function refresh(){
      const on=enabled(role);
      button.setAttribute('aria-pressed',String(on));
      if(value)value.textContent=on?'[ ON ]':'[ OFF ]';
      button.disabled=!currentKey(role);
    }
    button.addEventListener('click',function(){
      if(!setEnabled(role,!enabled(role))){
        if(typeof root.showToast==='function')root.showToast('文字积雪设置保存失败');
        else button.setAttribute('title','文字积雪设置保存失败');
      }
      refresh();
    });
    root.addEventListener('pageshow',refresh);
    root.addEventListener('storage',refresh);
    refresh();
  }
  function mount(opts){
    const doc=root.document, area=doc.querySelector(opts.area), role=String(opts.role||roleFromUrl());
    if(!area||!role||area.dataset.archiveSnowMounted==='true')return;
    const canvas=doc.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    canvas.dataset.archiveTextSnow='true';
    canvas.style.cssText='position:fixed;pointer-events:none;z-index:50;display:none;margin:0;padding:0;';
    const ctx=canvas.getContext('2d');if(!ctx)return;
    area.dataset.archiveSnowMounted='true';doc.body.appendChild(canvas);
    const motion=root.matchMedia('(prefers-reduced-motion: reduce)');
    let w=0,h=0,frame=0,last=0,time=0,rectTime=0,rects=[],flakes=[],piles=[],mouse={x:null,y:null,px:null,py:null,radius:50};
    let dpr=0,hostRect=null,rectMap=new Map(),firstTop=Infinity,lastTop=-Infinity;
    // Chat opts in; other scenes retain their original settled snow.
    const meltPiles=opts.meltSettled===true, settleMs=2000, meltMs=5000;
    let suspended=false,lastPreferenceCheck=-Infinity,preferenceKey='',preferenceOn=true;
    // Local storage is synchronous. Sample on the existing geometry cadence,
    // not every animation frame; explicit lifecycle/storage events force a read.
    function preference(t,force){
      const k=currentKey(role);
      if(force||k!==preferenceKey||t-lastPreferenceCheck>=100){
        preferenceKey=k;lastPreferenceCheck=t;
        if(typeof opts.enabled==='function'){
          try{preferenceOn=!!opts.enabled();}catch(_){preferenceOn=read(root.localStorage,k);}
        }else preferenceOn=read(root.localStorage,k);
      }
      return preferenceOn;
    }
    // Keep the same collision candidates, but measure only the ones near the screen.
    let targetsDirty=true,targets=new Set(),nearby=new Set();
    const intersection=typeof root.IntersectionObserver==='function' && typeof root.MutationObserver==='function'
      ? new root.IntersectionObserver(entries=>{
        for(const entry of entries){
          if(entry.isIntersecting&&targets.has(entry.target))nearby.add(entry.target);
          else nearby.delete(entry.target);
        }
        rectTime=0;
      },{rootMargin:'32px'}) : null;
    const mutations=intersection ? new root.MutationObserver(records=>{
      if(records.some(record=>record.type==='attributes' ||
        [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1))){
        targetsDirty=true;
        rectTime=0;
      }
    }) : null;
    function refreshTargets(){
      if(!targetsDirty)return;
      targetsDirty=false;
      const nextTargets=new Set(Array.from(area.querySelectorAll(opts.text)).slice(-250));
      for(const el of targets)if(!nextTargets.has(el)){intersection.unobserve(el);nearby.delete(el);}
      for(const el of nextTargets)if(!targets.has(el))intersection.observe(el);
      targets=nextTargets;
    }
    function allowed(t,force){return !suspended&&!doc.hidden&&!motion.matches&&area.isConnected&&(!opts.active||opts.active())&&preference(t,force);}
    function resize(){
      const a=area.getBoundingClientRect();
      const left=Math.max(0,a.left),top=Math.max(0,a.top),right=Math.min(root.innerWidth,a.right),bottom=Math.min(root.innerHeight,a.bottom);
      const nw=Math.max(0,right-left),nh=Math.max(0,bottom-top),ratio=Math.min(root.devicePixelRatio||1,2);
      if(!hostRect||left!==hostRect.left||top!==hostRect.top||nw!==w||nh!==h){
        canvas.style.left=left+'px';canvas.style.top=top+'px';canvas.style.width=nw+'px';canvas.style.height=nh+'px';
      }
      hostRect={left,top,right,bottom};
      if(nw!==w||nh!==h||ratio!==dpr){w=nw;h=nh;dpr=ratio;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);}
    }
    function collect(){
      firstTop=Infinity;lastTop=-Infinity;
      resize();if(!hostRect||!w||!h){rects=[];rectMap.clear();return;}
      if(intersection)refreshTargets();
      const visibleTargets=intersection ? [...nearby].sort((a,b)=>
        (a.compareDocumentPosition(b)&root.Node.DOCUMENT_POSITION_FOLLOWING)?-1:1)
        : Array.from(area.querySelectorAll(opts.text)).slice(-250);
      rects=visibleTargets.map(el=>{
        const r=el.getBoundingClientRect();
        return {el,top:r.top-hostRect.top,left:Math.max(0,r.left-hostRect.left),right:Math.min(w,r.right-hostRect.left),visible:r.width>0&&r.height>0&&r.top>=hostRect.top&&r.top<=hostRect.bottom&&r.right>hostRect.left&&r.left<hostRect.right};
      }).filter(r=>r.visible&&r.right>r.left);
      rectMap.clear();
      for(const rect of rects){
        rectMap.set(rect.el,rect);
        firstTop=Math.min(firstTop,rect.top);
        lastTop=Math.max(lastTop,rect.top);
      }
    }
    function near(x,y){
      if(mouse.x===null||mouse.y===null)return false;
      const ax=mouse.px??mouse.x,ay=mouse.py??mouse.y,dx=mouse.x-ax,dy=mouse.y-ay;
      const u=dx||dy?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))):0;
      return Math.hypot(x-ax-u*dx,y-ay-u*dy)<mouse.radius;
    }
    function spawn(){
      const z=Math.random()*.8+.2;
      return {x:Math.random()*w,y:-10,z,size:(Math.random()*1.5+.8)*z,speed:(Math.random()+.5)*z,opacity:(Math.random()*.6+.4)*z,swaySpeed:Math.random()*.02+.01,swayOffset:Math.random()*Math.PI*2};
    }
    function dot(x,y,r,opacity,pile){
      ctx.globalAlpha=opacity;
      ctx.beginPath();ctx.arc(x,y,r,pile?Math.PI:0,2*Math.PI);ctx.fill();
    }
    function animate(t){
      frame=0;if(!allowed(t,false)){stop();return;}
      if(!rectTime||t-rectTime>=100){collect();rectTime=t;}
      if(!w||!h){frame=root.requestAnimationFrame(animate);return;}
      const dt=last?Math.min((t-last)/16.67,2):1;last=t;time+=dt;
      // Keep every original alpha and collision. Avoid parsing a CSS color
      // for each flake and pile, and skip rows outside the swept interval.
      ctx.fillStyle='#fff';
      ctx.clearRect(0,0,w,h);
      if(flakes.length<120)flakes.push(spawn());
      for(let i=piles.length-1;i>=0;i--){
        const p=piles[i],r=rectMap.get(p.el);
        const meltAge=meltPiles?Math.max(0,t-p.settledAt-settleMs):0;
        if(!p.el.isConnected||(meltPiles&&meltAge>=meltMs)){piles.splice(i,1);continue;}
        if(!r)continue;
        const x=Math.min(r.right,r.left+p.dx),y=r.top-2-p.layer;
        if(near(x,y)){piles.splice(i,1);continue;}
        dot(x,y,p.r,p.opacity*(1-meltAge/meltMs),true);
      }
      for(let i=flakes.length-1;i>=0;i--){
        const f=flakes[i],prev=f.y;
        f.y+=f.speed*dt;f.x+=Math.sin(time*f.swaySpeed+f.swayOffset)*f.z*dt;
        let done=near(f.x,f.y)||f.y>h;
        if(!done&&!f.overflow&&f.y>=firstTop&&prev<lastTop){
          for(const r of rects){
            if(f.y>=r.top&&prev<r.top&&f.x>r.left&&f.x<r.right){
              const dx=f.x-r.left;let layer=0;
              for(const p of piles){if(p.el===r.el&&Math.abs(p.dx-dx)<4&&++layer===4)break;}
              if(layer<4){piles.push({el:r.el,dx,layer,r:f.size*1.2,opacity:f.opacity,settledAt:t});if(piles.length>600)piles.shift();done=true;}
              else{f.x+=f.x<(r.left+r.right)/2?-5:5;f.overflow=true;}
              break;
            }
          }
        }
        if(done){flakes.splice(i,1);continue;}
        dot(f.x,f.y,f.size,f.opacity,false);
      }
      frame=root.requestAnimationFrame(animate);
    }
    function stop(){
      if(frame)root.cancelAnimationFrame(frame);frame=0;last=0;rectTime=0;
      if(intersection){
        intersection.disconnect();intersection.takeRecords();mutations.disconnect();
        targets.clear();nearby.clear();targetsDirty=true;
      }
      flakes=[];piles=[];rects=[];rectMap.clear();mouse={x:null,y:null,px:null,py:null,radius:50};
      // Drop the backing bitmap while inactive; resize recreates it on resume.
      canvas.width=0;canvas.height=0;w=0;h=0;dpr=0;hostRect=null;
      canvas.style.display='none';
    }
    function sync(){
      if(!allowed(root.performance?.now?.()??Date.now(),true)){stop();return;}
      canvas.style.display='block';
      if(!frame){
        if(mutations)mutations.observe(area,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
        last=0;frame=root.requestAnimationFrame(animate);
      }
    }
    function sweep(e){
      if(!frame||!hostRect)return;
      mouse.px=mouse.x;mouse.py=mouse.y;mouse.x=e.clientX-hostRect.left;mouse.y=e.clientY-hostRect.top;
      piles=piles.filter(p=>{const r=rectMap.get(p.el);return !r||!near(Math.min(r.right,r.left+p.dx),r.top-2-p.layer);});
      flakes=flakes.filter(f=>!near(f.x,f.y));
    }
    for(const type of ['pointerdown','pointermove'])area.addEventListener(type,sweep,{passive:true});
    for(const type of ['pointerup','pointercancel','pointerleave'])area.addEventListener(type,()=>{mouse.x=mouse.y=mouse.px=mouse.py=null;},{passive:true});
    area.addEventListener('scroll',()=>{rectTime=0;},{passive:true});
    root.addEventListener('resize',()=>{rectTime=0;sync();});
    if(meltPiles)root.addEventListener('mao:chat-snow-geometry',()=>{rectTime=0;sync();});
    root.addEventListener('storage',e=>{if(!e.key||e.key.includes('archive_v19_text_snow:'))sync();});
    root.addEventListener('mao:chat-setting-change',()=>{rectTime=0;sync();});
    root.addEventListener('pagehide',()=>{suspended=true;stop();});
    root.addEventListener('pageshow',()=>{suspended=false;sync();});
    doc.addEventListener('visibilitychange',sync);
    if(motion.addEventListener)motion.addEventListener('change',sync);
    else if(motion.addListener)motion.addListener(sync);
    const watched=opts.watch?doc.querySelector(opts.watch):null;
    if(watched&&root.MutationObserver)new root.MutationObserver(sync).observe(watched,{attributes:true,attributeFilter:['hidden','class']});
    sync();
  }
  root.ArchiveV19Snow=Object.freeze({key,read,write,roleFromUrl,enabled,setEnabled,bindToggle,mount});
})(window);
