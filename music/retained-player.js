// Optional retained document. Audio and artwork never leave the original player.
(() => {
  'use strict';
  const controls = Array.from(document.querySelectorAll('[data-music-retain]'));
  const audio = document.getElementById('audioPlayer'), scope = window.__MAO_ACCOUNT_SCOPE__;
  let sessionEnded=false;
  const account = scope && scope.accountId, valid = () => !sessionEnded && !!account && window.__MAO_ACCOUNT_SCOPE__ === scope && scope.ready === true;
  const lockName = 'mao-music-retain-v1:' + account;
  const key = 'music_retained_owner_v1', commandKey = 'music_retained_stop_v1';
  const uid = (window.crypto && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : '';
  const supported = !!uid && !!navigator.locks && !!account;
  let authSignal=null,checkSerial=0;
  let owner = '', held = false, acquiring = false, releaseLock = null, desktop = null, approval = 0, poll = 0, staleCheck = false, retired = false, active = false;
  function read() { try { return localStorage.getItem(key) || ''; } catch (_) { return ''; } }
  function say(text) { if (typeof window.toast === 'function') window.toast(text); }
  let rendered=null;
  function paint() { const state=owner+':'+active;if(state===rendered)return;rendered=state;controls.forEach(el => { el.textContent = !owner ? '后台播放' : owner === uid ? '返回桌面' : '停止后台播放'; el.setAttribute('aria-label', !owner ? '后台播放：保留本页，另开桌面' : owner === uid ? '返回后台播放的桌面' : '停止另一音乐页面的后台播放'); }); const stop=document.getElementById('musicRetainEnd');if(stop)stop.hidden=!active; }
  function unlock(){if(releaseLock){const r=releaseLock;releaseLock=null;held=false;r();}}
  function stopHere(){ if (!audio.paused || (typeof playPending!=='undefined' && playPending)) { try{stopPlayback();musicEmitPlayback('pause');}catch(_){audio.pause();} } }
  function leave(stop,retainLock=false){ const wasActive=active; active=false;++checkSerial;if(authSignal){authSignal.close();authSignal=null;} ++approval;clearInterval(poll);poll=0; if (stop)stopHere(); if(wasActive && valid() && read()===uid){try{localStorage.removeItem(key);}catch(_){}}
    owner=valid()?read():''; if(!valid())desktop=null; if(!retainLock)unlock(); paint(); }
  function refresh(){ if(!valid()){if(active || held)leave(true);return;} owner=read();if(active && owner!==uid){leave(true);return;}
    if(owner && owner!==uid)stopHere();paint(); }
  // Web Locks prove an owner document still exists; no timeout-based steals from sleeping phones.
  async function sweep(){if(!supported||!valid()||staleCheck||active||held||!read())return; staleCheck=true;
    try{await navigator.locks.request(lockName,{ifAvailable:true},lock=>{if(lock && valid() && read())localStorage.removeItem(key);});}catch(_){}finally{staleCheck=false;refresh();}}
  function arm(){if(!supported||!valid()||acquiring||held||retired||audio.paused||read())return;acquiring=true;
    navigator.locks.request(lockName,{ifAvailable:true},lock=>{if(!lock||!valid()||retired||audio.paused||read())return;held=true;return new Promise(resolve=>{releaseLock=resolve;});}).catch(()=>{}).finally(()=>{acquiring=false;}); }
  function forbid(interactive,recheck){if(!account)return false;if(!valid())return true;if(interactive||recheck)owner=read();if(!owner||owner===uid)return false;
    if(interactive){say('另一音乐页面正在播放。可切回原播放器，或点「停止后台播放」后在这里播放。');sweep();}return true;}
  window.MaoRetainedMusic=Object.freeze({forbid});
  function listenForSessionChange(){
    if(authSignal||typeof BroadcastChannel!=='function')return;
    try{authSignal=new BroadcastChannel('mao-session-transition-v1');authSignal.onmessage=async e=>{
      if(e.data!=='session-changed'||!active)return;
      const serial=++checkSerial;
      try{const r=await fetch('/api/accounts/me',{credentials:'same-origin',cache:'no-store'}), data=await r.json();
        if(serial!==checkSerial || !active)return;
        if(!valid() || r.status===401 || r.status===403 || r.status===409 || (r.ok && (!data.account || data.account.id!==account || data.account.status!=='active' || data.account.role!==scope.role))){sessionEnded=true;leave(true);location.replace('/account/index.html');}
      }catch(_){/* Scope's normal signed session heartbeat remains in force. */}};}catch(_){}
  }
  function openDesktop(){
    if(!valid()||!supported){say('这个浏览器不支持保留播放器，请留在音乐页收听。');return;}
    refresh();
    if(owner && owner!==uid){
      try {localStorage.setItem(commandKey,JSON.stringify({target:owner,at:Date.now(),id:uid}));say('已请求原播放器停止；停止后可在这里播放。');}catch(_){say('没有发出停止请求，请切回原音乐页。');}sweep();return;
    }
    if(audio.paused || !audio.currentSrc){say('请先播放一首音乐，再点后台播放。');return;}
    if(!held){arm();say('播放器尚未就绪，或另一页正在播放；请稍后再点。');return;}
    let reusable=false;try{reusable=!!desktop&&!desktop.closed&&desktop.location.origin===location.origin&&desktop.__MAO_ACCOUNT_SCOPE__?.ready===true&&desktop.__MAO_ACCOUNT_SCOPE__.accountId===account;}catch(_){}
    if(reusable && active){try{desktop.focus();return;}catch(_){}}
    if(!active){try{localStorage.setItem(key,uid);if(read()!==uid)throw Error();}catch(_){say('当前浏览器不能保留播放状态，音乐仍在本页。');return;}}
    active=true;owner=uid;listenForSessionChange();paint();
    try{if(reusable)desktop.focus();else desktop=window.open('../index.html','_blank');if(!desktop||desktop===window||desktop.closed)throw Error();desktop.opener=null;}catch(_){leave(false,true);say('没有打开新桌面。音乐仍在本页，可允许本网站打开新标签后再试。');return;}
    const child=desktop,serial=++approval;let n=0;function verify(){if(serial!==approval||!active)return;
      let ready=false,denied=false;try{const s=child.__MAO_ACCOUNT_SCOPE__;ready=!child.closed&&child.location.origin===location.origin&&s?.ready===true&&s.accountId===account;
        denied=child.closed||(s?.ready===true&&s.accountId!==account)||child.location.pathname.startsWith('/account/');}catch(_){denied=true;}
      if(ready){say('新桌面已打开，请保留原音乐页。要停止可回到音乐页点「停止后台播放」。');return;}
      if(denied || ++n>=80){const revoke=denied && !child.closed;leave(revoke,!revoke);say('未能确认同账号的新桌面，没有启用后台模式。');return;}setTimeout(verify,150);}
    setTimeout(verify,30);clearInterval(poll);poll=setInterval(()=>{if(!valid())leave(true);},1200);
  }
  controls.forEach(el=>el.addEventListener('click',event=>{if(!event.isTrusted)return;if(typeof closeNPMenu==='function')closeNPMenu();openDesktop();}));
  document.getElementById('musicRetainEnd')?.addEventListener('click',()=>{leave(true);say('后台播放已停止。');});
  window.addEventListener('storage',e=>{if(!valid()){if(active||held)leave(true);return;}const k=String(e.key||'');
    if(!k||k===key||k.endsWith('__'+key)){refresh();if(!owner&&!audio.paused)arm();}
    if((k===commandKey||k.endsWith('__'+commandKey))&&active){try{if(JSON.parse(e.newValue).target===uid){leave(true);say('后台播放已停止。');}}catch(_){}}
  });
  audio.addEventListener('play',()=>{if(forbid(false))stopHere();else arm();});audio.addEventListener('pause',()=>{if(!active)unlock();});
  audio.addEventListener('timeupdate',()=>{if(active && !valid())leave(true);});
  window.addEventListener('pagehide',()=>{retired=true;leave(false);});
  window.addEventListener('pageshow',()=>{retired=false;refresh();sweep();if(!audio.paused)arm();});
  window.addEventListener('focus',()=>{refresh();sweep();});
  refresh();sweep();
})();
