
(()=>{
  'use strict';
  const MODULES=[
    {id:'chats',label:'聊天与会话',code:'CHATS'},
    {id:'themes',label:'主题、美化与字体',code:'THEMES'},
    {id:'characters',label:'角色、记忆与世界书',code:'CHARACTERS'},
    {id:'reading',label:'书架与阅读',code:'READING'},
    {id:'diary',label:'日记、备忘与生活记录',code:'DIARY'},
    {id:'wallet',label:'钱包与交易',code:'WALLET'},
    {id:'media',label:'图片、壁纸与本地媒体',code:'MEDIA'},
    {id:'forum',label:'论坛与帖子',code:'FORUM'},
    {id:'moments',label:'朋友圈与动态',code:'MOMENTS'},
    {id:'games',label:'游戏与剧情进度',code:'GAMES'},
    {id:'cafe',label:'咖啡馆经营',code:'CAFE'},
    {id:'music',label:'音乐与播放记录',code:'MUSIC'},
    {id:'friends',label:'联系人与好友',code:'FRIENDS'},
    {id:'shopping',label:'外卖与商城订单',code:'SHOPPING'},
    {id:'settings',label:'设置与个人资料',code:'SETTINGS'},
    {id:'other',label:'其他未分类本机数据',code:'OTHER'}
  ];
  const $=id=>document.getElementById(id);
  let selected='chats', pendingScope='', toastTimer=0;
  const overlays=['moduleOverlay','fileOverlay','exportOverlay'];
  function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),1900);}
  function open(id){$(id).classList.add('open');$(id).setAttribute('aria-hidden','false');}
  function close(id){$(id).classList.remove('open');$(id).setAttribute('aria-hidden','true');}
  function renderModule(){const item=MODULES.find(x=>x.id===selected)||MODULES[0];$('selectedModuleName').textContent=item.label;$('selectedModuleCode').textContent=item.code+' / MODULE '+String(MODULES.indexOf(item)+1).padStart(2,'0')+' OF 16';document.querySelectorAll('.module-option').forEach(btn=>{const active=btn.dataset.module===selected;btn.classList.toggle('active',active);btn.querySelector('.selected').textContent=active?'[ SELECTED ]':'';});}
  function renderModules(){const list=$('moduleList');list.replaceChildren();MODULES.forEach((item,index)=>{const btn=document.createElement('button');btn.type='button';btn.className='module-option';btn.dataset.module=item.id;btn.innerHTML='<span class="no">'+String(index+1).padStart(2,'0')+'</span><span><strong></strong><small></small></span><span class="selected"></span>';btn.querySelector('strong').textContent=item.label;btn.querySelector('small').textContent=item.code;btn.addEventListener('click',()=>{selected=item.id;renderModule();close('moduleOverlay');toast('已选择 · '+item.label);});list.appendChild(btn);});renderModule();}
  function showExport(scope){pendingScope=scope||'';$('exportDialogTitle').textContent=scope?'分类档案导出':'本机档案导出';$('fileWarning').textContent='';$('exportOverlay').querySelector('.panel-copy').textContent=scope?'正式项目会调用现有模块注册表，只导出「'+(MODULES.find(x=>x.id===scope)?.label||scope)+'」归属的数据；分类备份不会清空其他模块。':'正式项目由原有 schema 2 备份引擎读取真实 localStorage 与已登记 IndexedDB，并生成 JSON 文件。';open('exportOverlay');}
  function validateArchive(obj,requestedScope){
    if(!obj||typeof obj!=='object')return {error:'文件不是有效的 JSON 对象'};
    const meta=obj.__backup;
    if(!meta||typeof meta!=='object')return {error:'缺少 __backup 元信息'};
    if(meta.app!=='phone-app')return {error:'应用标识不符，拒绝识别'};
    if(typeof meta.schema!=='number'||meta.schema<1||meta.schema>2)return {error:'备份版本不受当前项目支持'};
    if(!obj.data||typeof obj.data!=='object'||Array.isArray(obj.data))return {error:'data 段缺失或格式错误'};
    const scope=meta.scope||'';
    if(scope&&!MODULES.some(x=>x.id===scope))return {error:'无法识别备份所属模块'};
    if(requestedScope&&scope!==requestedScope)return {error:'文件分类与当前选择不一致'};
    if(!requestedScope&&scope)return {error:'这是分类备份，请使用「恢复所选模块」'};
    if(meta.complete===false)return {error:'这份备份标记为不完整，正式项目会阻止自动恢复'};
    const hasIdb=obj.indexedDB&&typeof obj.indexedDB==='object';
    if(!Object.keys(obj.data).length&&!(scope&&hasIdb&&Object.keys(obj.indexedDB).length))return {error:'备份内容为空'};
    if(!scope){const hints=['ai_custom_characters','phone_data_v2','myProfile','chat_history_'];const looks=Object.keys(obj.data).some(k=>hints.some(h=>k.indexOf(h)===0));if(!looks)return {error:'找不到本应用核心数据，疑似选错文件'};}
    return {meta,scope,keys:Object.keys(obj.data).length,idb:meta.indexedDB&&typeof meta.indexedDB==='object'?meta.indexedDB:{},hasIdb};
  }
  function showFile(file,requestedScope){
    if(!file)return;
    const reader=new FileReader();
    reader.onload=()=>{
      let obj;try{obj=JSON.parse(String(reader.result));}catch(_){toast('检查失败 · 不是合法 JSON');return;}
      const result=validateArchive(obj,requestedScope);
      if(result.error){toast('检查未通过 · '+result.error);return;}
      const m=result.meta;const idbCount=Object.values(result.idb).reduce((n,v)=>n+(Number(v)||0),0);
      const moduleLabel=result.scope?(MODULES.find(x=>x.id===result.scope)?.label||result.scope):'全量档案';
      const summary=[['FILE',file.name],['SCHEMA','VERSION '+m.schema],['EXPORTED',m.exportedAt?String(m.exportedAt).slice(0,10):'—'],['LOCAL KEYS',String(result.keys)],['INDEXED DB',result.hasIdb?String(idbCount)+' RECORDS':'NOT INCLUDED'],['SCOPE',moduleLabel]];
      $('fileSummary').replaceChildren();summary.forEach(([label,value])=>{const div=document.createElement('div');const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=value;div.append(small,strong);$('fileSummary').appendChild(div);});
      $('fileKicker').textContent='ARCHIVE / VALIDATION PASSED';$('fileDialogTitle').textContent='文件结构已识别';$('fileIntro').textContent='已读取备份元信息。当前独立样机只做文件检查，不执行数据恢复。';
      $('fileWarning').textContent=m.schema<2?'这是旧版备份：正式项目兼容读取 localStorage，但不会恢复 IndexedDB 媒体与书籍数据。':'结构检查通过；正式恢复仍会要求二次确认，并建立本机恢复点。';
      open('fileOverlay');
    };
    reader.onerror=()=>toast('检查失败 · 文件读取错误');reader.readAsText(file);
  }
  $('chooseModuleBtn').addEventListener('click',()=>open('moduleOverlay'));
  $('exportFullBtn').addEventListener('click',()=>showExport(''));
  $('exportModuleBtn').addEventListener('click',()=>showExport(selected));
  $('importFullBtn').addEventListener('click',()=>{$('fullFile').click();});
  $('importModuleBtn').addEventListener('click',()=>{$('moduleFile').click();});
  $('fullFile').addEventListener('change',e=>{const file=e.target.files&&e.target.files[0];e.target.value='';showFile(file,'');});
  $('moduleFile').addEventListener('change',e=>{const file=e.target.files&&e.target.files[0];e.target.value='';showFile(file,selected);});
  document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>close(btn.dataset.close)));
  overlays.forEach(id=>$(id).addEventListener('click',e=>{if(e.target===$(id))close(id);}));
  $('fileDoneBtn').addEventListener('click',()=>close('fileOverlay'));
  $('guideBtn').addEventListener('click',()=>showExport(''));
  $('backBtn').addEventListener('click',()=>{if(history.length>1)history.back();else toast('独立样机 · 无上一页');});
  function toggleTranslation(el){const pair=(el.dataset.i18n||'').split('|');if(pair.length!==2)return;const next=(el.dataset.language||'en')==='en'?1:0;el.dataset.language=next===1?'zh':'en';if(el.id==='navTitle')el.querySelector('strong').textContent=pair[next];else el.textContent=pair[next];}
  document.querySelectorAll('[data-i18n]').forEach(el=>el.addEventListener('click',e=>{e.stopPropagation();toggleTranslation(el);}));
  $('navTitle').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleTranslation($('navTitle'));}});
  renderModules();
  window.__dataArchivePreview={modules:MODULES.map(x=>({...x})),selected:()=>selected,validateArchive,open,close};

  /* V9 真实业务：接正式备份/恢复引擎（复用 settings/js/backup.js，不显示旧版界面） */
  try {
    const eng = window.MAOMAOBackupEngine;
    if (eng && typeof eng.exportAll === 'function') {
      const stop = (handler) => (e) => { e.stopImmediatePropagation(); e.preventDefault(); handler(e); };
      const ex = document.getElementById('exportFullBtn');
      if (ex) ex.addEventListener('click', stop(() => { eng.exportAll(); }), true);
      const exm = document.getElementById('exportModuleBtn');
      if (exm) exm.addEventListener('click', stop(() => { eng.exportScope(typeof selected!=='undefined' ? selected : ''); }), true);
      const ff = document.getElementById('fullFile');
      if (ff) ff.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value=''; if (f) eng.importFile(f); }, true);
      const mf = document.getElementById('moduleFile');
      if (mf) mf.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value=''; if (f) eng.importFile(f, typeof selected!=='undefined' ? selected : ''); }, true);
    }
  } catch(e) {}

})();