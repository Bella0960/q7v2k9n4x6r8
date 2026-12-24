// R3 outer archive. The signed screens remain the single editor for shared settings.
(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const groups = {
    '02':['role-depth','api-profiles','model-manager','role-images','api-logs'],
    '03':['voice-bindings'], '04':['context-permissions'],
    '05':['wallpaper-manager','icon-manager','font-manager','theme-manager','desktop-display'],
    '08':['mcp-add'], '09':['role-chat-preferences','sound-settings','chat-beauty'],
    '10':['call-audio'], '12':['module-backup','backup-security'], '13':['runtime-logs']
  };
  const editors = {
    'voice-bindings':'#openBindings','context-permissions':'#openPermissions',
    'wallpaper-manager':'[data-open="wallpaperPage"]','icon-manager':'[data-open="iconsPage"]',
    'font-manager':'[data-open="fontsPage"]','desktop-display':'[data-open="desktopPage"]',
    'theme-manager':'[data-open="scopePage"]','mcp-add':'#addService',
    'role-chat-preferences':'[data-open-sub="rolePage"]','sound-settings':'[data-open-sub="soundPage"]'
  };
  const chooser = byId('holoOverlay'), list = chooser.querySelector('.holo-list');
  const example = list.firstElementChild.cloneNode(true);
  list.style.cssText = 'max-height:70dvh;overflow:auto';
  let owner, panel,modelEpoch=0,modelController=null;
  function display(node,visible) {
    node.inert = !visible;
    node.classList.toggle('active',visible);
  }
  function close() {
    if(panel?.id==='sub-model-manager'){modelEpoch++;modelController?.abort();modelController=null;}
    if (panel) display(panel,false);
    panel = null;
    display(chooser,false);
    if (owner) owner.focus({preventScroll:true});
  }
  function intercept(node,fn) {
    node.onclick = null;
    node.addEventListener('click',event=>{
      event.stopImmediatePropagation();
      event.preventDefault();
      fn();
    },true);
  }
  intercept(chooser.querySelector('.holo-close'),close);
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && (panel || !chooser.inert)) close();
  },true);
  // An Apple deep link can leave native CSS transitions pending at their
  // initial frame even though the requested Settings sheet is already active.
  // Never change the signed transition/curves or other Settings entry paths.
  function settleIconDeepLink(editor) {
    const deck=byId('deck'),directory=byId('launchpad'),nav=byId('deckUi');
    if(!editor||!deck?.hasAttribute('data-mao-apple-paint')||!editor.classList.contains('active'))return;
    let timer,done=false;
    const pending=new MutationObserver(()=>{
      if(!editor.classList.contains('active')||!deck.classList.contains('active')||byId('backNum')?.textContent.trim()!=='05')cancel();
    });
    function cancel(){
      if(done)return;
      done=true;clearTimeout(timer);pending.disconnect();
      window.removeEventListener('pagehide',cancel);document.removeEventListener('visibilitychange',cancel);
    }
    pending.observe(editor,{attributes:true,attributeFilter:['class']});
    pending.observe(deck,{attributes:true,attributeFilter:['class']});
    const number=byId('backNum');if(number)pending.observe(number,{childList:true});
    window.addEventListener('pagehide',cancel,{once:true});
    document.addEventListener('visibilitychange',cancel,{once:true});
    timer=setTimeout(()=>{
      cancel();
      if(document.hidden||!editor.isConnected||!editor.classList.contains('active')||
         !deck.classList.contains('active')||deck.inert||number?.textContent.trim()!=='05')return;
      const shell=getComputedStyle(deck),page=getComputedStyle(editor);
      if(page.visibility==='visible'&&Number(page.opacity)>.05&&Number(shell.opacity)>.05)return;
      const exact=[
        [directory,['opacity','transform']], [deck,['opacity']], [nav,['opacity']],
        [editor,['opacity','visibility','transform']]
      ];
      for(const [node,properties] of exact){
        for(const movement of node?.getAnimations?.()||[]){
          if(properties.includes(movement.transitionProperty)&&movement.playState!=='finished'){
            try{movement.finish();}catch(_){}
          }
        }
      }
    },600);
  }
  function open(id,fromDeepLink=false) {
    if (editors[id]) {
      close();
      owner.click();
      const host=document.querySelector('[data-v9-page="'+owner.querySelector('.lp-num').textContent.trim()+'"]');
      const activate=()=>{
        const button=host.shadowRoot?.querySelector(editors[id]);
        if (button) {
          button.click();
          if(fromDeepLink&&id==='icon-manager')settleIconDeepLink(host.shadowRoot.querySelector('#iconsPage'));
          // Reuse the confirmed R3 source page verbatim; only its exit destination
          // depends on the explicit workbench route. Native save/close handlers run first.
          const query=new URLSearchParams(location.search);
          const workbenchEditors={'font-manager':'#fontsPage','icon-manager':'#iconsPage','theme-manager':'#scopePage','desktop-display':'#desktopPage'};
          if(query.get('workbench')==='1'&&query.get('sub')===id&&Object.prototype.hasOwnProperty.call(workbenchEditors,id)){
            const editor=host.shadowRoot.querySelector(workbenchEditors[id]);
            if(editor){
              const back=editor.querySelector('[data-close]');
              if(back)back.setAttribute('aria-label','返回美化工作台');
              let entered=editor.classList.contains('active');
              const observer=new MutationObserver(()=>{
                if(editor.classList.contains('active'))entered=true;
                else if(entered){observer.disconnect();location.href='../theme-studio/workbench.html';}
              });
              observer.observe(editor,{attributes:true,attributeFilter:['class']});
              window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
            }
          }
        }
        else if (attempts++<100) requestAnimationFrame(activate);
      };
      let attempts=0;
      activate();
      return;
    }
    if (id==='api-logs') { location.href='../tools/api-logs.html'; return; }
    if (window.R3Subpages && window.R3Subpages.canHandle(id)) {
      display(chooser,false);
      panel=byId('sub-'+id);
      display(panel,true);
      panel.querySelector('[data-sub-back]').focus({preventScroll:true});
      window.R3Subpages.open(id,{close});
      return;
    }
    display(chooser,false);
    panel=byId('sub-'+id);
    display(panel,true);
    panel.querySelector('[data-sub-back]').focus({preventScroll:true});
    if (id==='role-depth') loadDepth();
    if (id==='api-profiles') profiles();
    if (id==='model-manager') models();
    if (id==='runtime-logs') diagnostics();
  }
  Object.entries(groups).forEach(([key,ids])=>{
    const item=document.querySelector('.lp-item[data-idx="'+(Number(key)-1)+'"]');
    item.title='长按或按 Shift + Enter 查看二级设置';
    function menu(event) {
      event.preventDefault();
      owner=item;
      list.replaceChildren();
      for (const id of ids) {
        const button=example.cloneNode(true);
        button.removeAttribute('data-api');
        button.classList.remove('active');
        button.querySelector('.holo-name').textContent=byId('sub-'+id).querySelector('h2').textContent;
        button.querySelector('.holo-desc').textContent=id.toUpperCase().replaceAll('-',' ');
        intercept(button,()=>open(id));
        list.appendChild(button);
      }
      chooser.setAttribute('aria-label',item.querySelector('.lp-name').textContent);
      display(chooser,true);
      list.firstElementChild.focus({preventScroll:true});
    }
    item.addEventListener('contextmenu',menu);
    item.addEventListener('keydown',e=>{if(e.shiftKey && e.key==='Enter')menu(e)});
  });
  document.querySelectorAll('.subpage[id^="sub-"]').forEach(page=>{
    intercept(page.querySelector('[data-sub-back]'),close);
    const selfManaged=['sub-role-depth','sub-runtime-logs','sub-module-backup','sub-role-images','sub-chat-beauty','sub-call-audio','sub-model-manager'];
    if(!selfManaged.includes(page.id)) intercept(page.querySelector('.sub-save'),close);
  });
  const depthKey='system-terminal-role-depth-preview';
  const depthPanel=byId('sub-role-depth');
  const depthSave=depthPanel.querySelector('.sub-save');
  const sources=Array.from(depthPanel.querySelectorAll('[data-depth-source]'));
  let previousDepth;
  function loadDepth(){
    try {
      previousDepth=localStorage.getItem(depthKey);
      const saved=JSON.parse(previousDepth)||{depth:4,mode:'balanced',sources:sources.map(el=>el.dataset.depthSource)};
      if(!Array.isArray(saved.sources) || !(Number(saved.depth)>=1 && Number(saved.depth)<=8) ||
        !['deep','compact','balanced'].includes(saved.mode) || (saved.version && saved.version!==1)) throw Error();
      byId('roleDepthRange').value=saved.depth;
      byId('roleDepthValue').textContent=saved.depth+' / 8';
      byId('roleDepthMode').querySelector('[data-value="'+saved.mode+'"]').click();
      sources.forEach(el=>el.classList.toggle('on',saved.sources.includes(el.dataset.depthSource)));
      depthSave.disabled=false;
      depthSave.textContent='[ SAVE ]';
    }catch{depthSave.disabled=true;depthSave.textContent='[ READ ERROR ]'}
  }
  depthSave.addEventListener('click',e=>{
    e.preventDefault();e.stopImmediatePropagation();
    try{
      if(previousDepth!==localStorage.getItem(depthKey))throw Error();
      const raw=JSON.stringify({version:1,depth:byId('roleDepthRange').value,mode:byId('roleDepthMode').dataset.value,
        sources:sources.filter(el=>el.classList.contains('on')).map(el=>el.dataset.depthSource)});
      localStorage.setItem(depthKey,raw);
      if(localStorage.getItem(depthKey)!==raw)throw Error();
      close();
    }catch{depthSave.textContent='[ RETRY ]'}
  },true);
  const registry=window.MAOMAOBackupRegistry;
  // The archive engine is independent from the Settings directory. Look it
  // up at action time, without queuing account-sensitive file operations.
  const moduleExport=byId('moduleBackupExport'), moduleInput=byId('moduleRestoreInput');
  const archiveNotice=byId('sub-module-backup').querySelector('.sub-intro');
  const archiveDescription=archiveNotice.textContent;
  function showArchiveUnavailable() {
    archiveNotice.setAttribute('role','status');
    archiveNotice.textContent='备份组件未就绪，请稍后重试。未执行导入或导出。';
  }
  const archiveScript=byId('settingsBackupEngine');
  archiveScript?.addEventListener('load',()=>{archiveNotice.textContent=archiveDescription;},{once:true});
  const scope=byId('backupModuleSelect');
  const selectedScope=scope.value;
  scope.replaceChildren(...registry.list().map(entry=>new Option(entry.label,entry.id)));
  if(registry.get(selectedScope))scope.value=selectedScope;
  intercept(moduleExport,()=>{const engine=window.MAOMAOBackupEngine;if(engine)engine.exportScope(scope.value);else showArchiveUnavailable();});
  moduleInput.addEventListener('change',e=>{
    e.stopImmediatePropagation();
    const file=e.target.files[0];
    e.target.value='';
    const engine=window.MAOMAOBackupEngine;
    if (file && registry.get(scope.value)) {if(engine)engine.importFile(file,scope.value);else showArchiveUnavailable();}
  },true);
  byId('sub-backup-security').querySelector('.sub-intro').append(' 普通备份不含本地音乐音频。');
  function diagnostics(){
    const rows=panel.querySelectorAll('.mini-list-item span:last-child');
    rows[0].textContent=document.readyState.toUpperCase();
    try { rows[1].textContent=localStorage.length+' ITEMS'; } catch {rows[1].textContent='UNAVAILABLE'}
    rows[2].textContent='NOT CHECKED';
  }
  intercept(byId('runtimeLogExport'),()=>{
    diagnostics();
    const blob=new Blob([panel.querySelector('.mini-list').innerText],{type:'text/plain'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);link.download='runtime-summary.txt';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  });
  const profileList=byId('apiProfileList'), row=profileList.firstElementChild.cloneNode(true);
  const note=byId('sub-api-profiles').querySelector('.sub-meta');
  function profiles(){
    profileList.replaceChildren();
    try {
      const rows=JSON.parse(localStorage.getItem('api_profiles_v1')??'[]');
      const current=localStorage.getItem('api_active_profile') || '';
      if(!Array.isArray(rows)||new Set(rows.map(r=>String(r?.id))).size!==rows.length)throw Error();
      for(const r of rows){
        const el=row.cloneNode(true);
        el.querySelector('span').textContent=r.name||r.provider||'PROFILE';
        const btn=el.querySelector('button');
        btn.textContent=String(r.id)===current?'[ ACTIVE ]':'[ SWITCH ]';
        intercept(btn,()=>{
          close();owner.click();
          const select=()=>{
            const host=document.querySelector('[data-v9-page="02"]')?.shadowRoot;
            if(!host && attempts++<100)return requestAnimationFrame(select);
            Array.from(host?.querySelectorAll('.holo-option')||[]).find(b=>b.dataset.provider===String(r.id))?.click();
          };
          let attempts=0;select();
        });
        profileList.appendChild(el);
      }
      note.textContent='凭据仅在 AI 与连接中编辑';
    } catch {note.textContent='配置不可读，已保留原数据'}
  }
  byId('sub-api-profiles').querySelector('.sub-save').textContent='[ DONE ]';
  intercept(byId('apiProfileAdd'),()=>{
    const name=byId('apiProfileName').value.trim();
    if(!name){note.textContent='请填写名称';return}
    try {
      const rows=JSON.parse(localStorage.getItem('api_profiles_v1')??'[]');
      if(!Array.isArray(rows)||rows.some(r=>!r?.id))throw Error();
      if(!rows.length && localStorage.getItem('api_settings')) {
        note.textContent='旧版单方案尚未迁移，已保留配置';return;
      }
      const provider=byId('apiProfileProvider').value;
      rows.push({id:crypto.randomUUID(),name,provider,baseUrl:'',apiKey:'',model:'',temperature:0.7,maxTokens:4096});
      const raw=JSON.stringify(rows);
      localStorage.setItem('api_profiles_v1',raw);
      if(localStorage.getItem('api_profiles_v1')!==raw)throw Error();
      byId('apiProfileName').value='';
      profiles();
    } catch {note.textContent='创建失败，请检查配置和本机存储'}
  });
  const modelsList=byId('modelList'), sample=modelsList.firstElementChild.cloneNode(true);
  const status=byId('modelFetchStatus'), field=byId('newModelId');
  let snapshot,modelConfig;
  const modelStamp=()=>JSON.stringify(['api_profiles_v1','api_active_profile','api_settings'].map(k=>localStorage.getItem(k)));
  function selectedModelConfig(){
    const listRaw=localStorage.getItem('api_profiles_v1'),id=localStorage.getItem('api_active_profile'),mirror=JSON.parse(localStorage.getItem('api_settings')||'null');
    // The main editor owns legacy migration and explicit profile selection.
    // This secondary menu cannot guess an old transport identity.
    if(listRaw===null||!id||!mirror||typeof mirror!=='object')throw Error('selection');
    const rows=JSON.parse(listRaw);
    if(!Array.isArray(rows)||new Set(rows.map(r=>String(r?.id))).size!==rows.length)throw Error('profiles');
    const active=rows.find(r=>r&&String(r.id)===id);
    const keys=['id','name','provider','baseUrl','apiKey','model','temperature','maxTokens','topP','memoryCount','prompt','replyBubbleMode','bubbleMode','fallbackModels'];
    if(!active||keys.some(k=>JSON.stringify(active[k])!==JSON.stringify(mirror[k])))throw Error('selection');
    const cfg=window.PhoneStorage?.getApiConfig?.();
    if(!cfg||cfg.configurationError)throw Error('configuration');
    return cfg;
  }
  function modelOption(id){
    const el=sample.cloneNode(true);
    el.firstElementChild.textContent=id;
    el.lastElementChild.textContent='[ SELECT ]';
    el.tabIndex=0;el.setAttribute('role','button');
    el.onclick=()=>{field.value=id};
    el.onkeydown=e=>{if(e.key==='Enter')el.click()};
    modelsList.appendChild(el);
  }
  function models(){
    modelEpoch++;modelController?.abort();modelController=null;snapshot=null;modelConfig=null;
    modelsList.replaceChildren();field.value='';
    try{
      const nextStamp=modelStamp(),nextConfig=selectedModelConfig();
      if(nextStamp!==modelStamp())throw Error('selection changed');
      snapshot=nextStamp;modelConfig=nextConfig;
      if(modelConfig?.model){field.value=modelConfig.model;modelOption(modelConfig.model)}
      status.textContent='仅操作当前 AI 方案。图片接口未接入。';
    }catch{snapshot=null;modelConfig=null;status.textContent='请先在 AI 与连接中确认当前方案'}
  }
  byId('sub-model-manager').querySelectorAll('.sub-chip,input:not(#newModelId)').forEach(el=>el.disabled=true);
  intercept(byId('modelAddBtn'),()=>{if(field.value.trim())modelOption(field.value.trim())});
  intercept(byId('fetchModelsBtn'),async()=>{
    const epoch=modelEpoch;
    let controller,timer;
    try {
      const raw=snapshot,cfg=modelConfig;
      if(!cfg?.apiKey||!raw||raw!==modelStamp())throw Error();
      const url=new URL(cfg.baseUrl.replace(/\/+$/,'')+'/models');
      if(url.protocol!=='https:' && url.hostname!=='127.0.0.1')throw Error();
      modelController?.abort();controller=new AbortController();modelController=controller;
      timer=setTimeout(()=>controller.abort(),12000);
      const res=await fetch(url,{headers:{Authorization:'Bearer '+cfg.apiKey},redirect:'error',signal:controller.signal});
      if(!res.ok)throw Error();
      const {data}=await res.json();
      if(!Array.isArray(data)||snapshot!==raw||modelStamp()!==raw||modelEpoch!==epoch||modelController!==controller)throw Error();
      modelsList.replaceChildren();
      data.forEach(r=>{if(typeof r?.id==='string')modelOption(r.id)});
      status.textContent=modelsList.childElementCount+' MODELS';
    }catch{if(modelEpoch===epoch&&(!controller||modelController===controller))status.textContent='无法拉取，请检查当前方案与网络'}
    finally{if(timer)clearTimeout(timer);if(modelController===controller)modelController=null;}
  });
  intercept(byId('sub-model-manager').querySelector('.sub-save'),()=>{
    if(!field.value.trim()||!snapshot||snapshot!==modelStamp()){status.textContent='请填写模型或刷新方案';return}
    const targetModel=field.value.trim(),stamp=snapshot;
    close();owner.click();
    const select=()=>{
      const host=document.querySelector('[data-v9-page="02"]')?.shadowRoot;
      if(!host && attempts++<100)return requestAnimationFrame(select);
      if(host&&stamp===modelStamp()){host.getElementById('modelName').value=targetModel;host.getElementById('saveConfig').click()}else if(host){host.getElementById('pingStatus').textContent='API 方案已变化，请重新选择模型'}
    };
    let attempts=0;select();
  });

  /* Stable destinations for old entry points. Query and hash never carry credentials. */
  const legacyTargets={
    '#api':{page:'02'}, '#appearance':{page:'05',sub:'wallpaper-manager'},
    '#icons':{page:'05',sub:'icon-manager'}, '#fonts':{page:'05',sub:'font-manager'},
    '#beauty':{page:'09',sub:'chat-beauty'}, '#role-images':{page:'02',sub:'role-images'}
  };
  function openDestination(target) {
    if(!target)return false;
    const item=document.querySelector('.lp-item[data-idx="'+(Number(target.page)-1)+'"]');
    if(!item || (target.sub && !(groups[target.page]||[]).includes(target.sub)))return false;
    item.click();
    if(!target.sub)return true;
    let attempts=0;
    const activate=()=>{
      if(attempts++>100)return;
      owner=item;
      const host=document.querySelector('[data-v9-page="'+target.page+'"]');
      if(window.R3Subpages?.canHandle(target.sub) || host?.shadowRoot || !editors[target.sub]) open(target.sub,true);
      else requestAnimationFrame(activate);
    };
    setTimeout(activate,1050);
    return true;
  }
  window.R3Sections={open:openDestination};
  window.addEventListener('load',()=>{
    const query=new URLSearchParams(location.search), alias=legacyTargets[location.hash]||{};
    const sub=query.get('sub')||alias.sub||'';
    const inferred=Object.keys(groups).find(key=>groups[key].includes(sub));
    const page=query.get('page')||alias.page||inferred||'';
    if(/^(0[1-9]|1[0-3])$/.test(page))openDestination({page,sub});
  },{once:true});
})();
