
(() => {
  'use strict';
  const STORAGE_KEY='call_settings_v19_preview';
  const DEFAULTS={call_default_type:'voice',call_video_bg:'plain',call_ringtone:true,call_dnd:false,call_ai_initiate:false};
  const BG_LABELS={plain:{name:'浅灰',desc:'以浅灰作为初始背景'},gradient:{name:'柔和渐变',desc:'以低对比度渐变作为背景'},blur:{name:'虚化氛围',desc:'以柔和虚化作为背景'}};
  const $=id=>document.getElementById(id);
  let config=readConfig();let toastTimer=0;
  function readConfig(){
    try{
      const raw=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');
      const data=raw&&typeof raw==='object'?raw:{};
      return {
        call_default_type:['voice','video'].includes(data.call_default_type)?data.call_default_type:DEFAULTS.call_default_type,
        call_video_bg:Object.prototype.hasOwnProperty.call(BG_LABELS,data.call_video_bg)?data.call_video_bg:DEFAULTS.call_video_bg,
        call_ringtone:typeof data.call_ringtone==='boolean'?data.call_ringtone:DEFAULTS.call_ringtone,
        call_dnd:typeof data.call_dnd==='boolean'?data.call_dnd:DEFAULTS.call_dnd,
        call_ai_initiate:typeof data.call_ai_initiate==='boolean'?data.call_ai_initiate:DEFAULTS.call_ai_initiate
      };
    }catch(_){return {...DEFAULTS};}
  }
  function saveConfig(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(config));return true;}catch(_){toast('预览存储不可用');return false;}}
  function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),1500);}
  function render(){
    document.querySelectorAll('[data-type]').forEach(btn=>{const active=btn.dataset.type===config.call_default_type;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));});
    $('videoBgBtn').textContent='[ '+BG_LABELS[config.call_video_bg].name+' ]';
    $('videoBgDesc').textContent=BG_LABELS[config.call_video_bg].desc;
    document.querySelectorAll('[data-toggle]').forEach(btn=>{const on=!!config[btn.dataset.toggle];btn.textContent=on?'[ ON ]':'[ OFF ]';btn.classList.toggle('off',!on);btn.setAttribute('aria-pressed',String(on));});
    document.querySelectorAll('[data-bg]').forEach(btn=>{const active=btn.dataset.bg===config.call_video_bg;btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));btn.querySelector('.mark').textContent=active?'[ SELECTED ]':'';});
  }
  function update(patch,message){const previous={...config};config={...config,...patch};if(!saveConfig()){config=previous;render();return;}render();if(message)toast(message);}
  function openOverlay(id){const el=$(id);if(!el)return;el.classList.add('open');el.setAttribute('aria-hidden','false');}
  function closeOverlay(id){const el=$(id);if(!el)return;el.classList.remove('open');el.setAttribute('aria-hidden','true');}
  document.querySelectorAll('[data-type]').forEach(btn=>btn.addEventListener('click',()=>update({call_default_type:btn.dataset.type},'已保存 · '+(btn.dataset.type==='voice'?'语音通话':'视频通话'))));
  document.querySelectorAll('[data-toggle]').forEach(btn=>btn.addEventListener('click',()=>{const key=btn.dataset.toggle;update({[key]:!config[key]},'已保存 · '+({call_ringtone:'来电铃声',call_dnd:'免打扰',call_ai_initiate:'AI 主动通话'}[key]));}));
  $('videoBgBtn').addEventListener('click',()=>openOverlay('videoOverlay'));
  document.querySelectorAll('[data-bg]').forEach(btn=>btn.addEventListener('click',()=>{update({call_video_bg:btn.dataset.bg},'已保存 · '+BG_LABELS[btn.dataset.bg].name);closeOverlay('videoOverlay');}));
  document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>closeOverlay(btn.dataset.close)));
  document.querySelectorAll('.overlay').forEach(overlay=>overlay.addEventListener('click',e=>{if(e.target===overlay)closeOverlay(overlay.id);}));
  $('resetBtn').addEventListener('click',()=>openOverlay('resetOverlay'));
  $('confirmReset').addEventListener('click',()=>{config={...DEFAULTS};if(saveConfig()){render();toast('已恢复初始设置');}closeOverlay('resetOverlay');});
  $('backBtn').addEventListener('click',()=>{if(history.length>1)history.back();else toast('独立样机 · 无上一页');});
  function toggleTranslation(el){const pair=(el.dataset.i18n||'').split('|');if(pair.length!==2)return;const current=el.dataset.language||'en';const next=current==='en'?1:0;el.dataset.language=next===1?'zh':'en';if(el.id==='navTitle'){el.querySelector('strong').textContent=pair[next];}else{el.textContent=pair[next];}}
  document.querySelectorAll('[data-i18n]').forEach(el=>{el.addEventListener('click',e=>{if(el.id==='navTitle'&&e.target.closest('button'))return;e.stopPropagation();toggleTranslation(el);});});
  $('navTitle').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleTranslation($('navTitle'));}});
  render();
  window.__callPreview={storageKey:STORAGE_KEY,defaults:{...DEFAULTS},read:()=>({...config}),render,openOverlay,closeOverlay};
})();
