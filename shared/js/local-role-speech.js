(function (root) {
  'use strict';
  const synth = root.speechSynthesis;
  const doc = root.document;
  const key = 'mao_local_role_speech_v1:';
  let epoch = 0, active = null;
  function account() {
    const scope = root.__MAO_ACCOUNT_SCOPE__;
    const marker = doc.querySelector('meta[name="mao-account-id"]');
    return !marker ? (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(root.location.hostname) ? 'local' : '') : scope?.ready && scope.accountId === marker.content ? scope.accountId : '';
  }
  function nameKey(roleId) {
    const owner = account(), id = String(roleId || '');
    // The verified account-scope storage proxy provides the physical partition.
    return owner && id ? key + encodeURIComponent(id) : '';
  }
  function number(value, lo, hi, fallback) {
    return value == null || !Number.isFinite(+value) ? fallback : Math.min(hi, Math.max(lo, +value));
  }
  function clean(value) {
    const v = value || {};
    return {mode: ['local','builtin','minimax'].includes(v.mode) ? v.mode : 'off',
      voice: v.voice && v.voice.uri ? {uri: String(v.voice.uri), name: String(v.voice.name), lang: String(v.voice.lang)} : null,
      pitch: number(v.pitch,0,2,1), rate: number(v.rate,.5,2,1), volume: number(v.volume,0,1,1),
      pause:number(v.pause,0,.8,.16),brightness:number(v.brightness,-3,3,0),
      background: v.background === true};
  }
  function read(roleId) {
    const k = nameKey(roleId);
    try { return clean(k ? JSON.parse(root.localStorage.getItem(k)) : null); }
    catch (_) { return clean(null); }
  }
  function save(roleId, value) {
    const k = nameKey(roleId);
    if (!k) return false;
    try {
      const raw = JSON.stringify(clean(value));
      root.localStorage.setItem(k, raw);
      if (root.localStorage.getItem(k) !== raw) return false;
      if (active?.roleId === String(roleId)) stop();
      return true;
    } catch (_) { return false; }
  }
  function voices(mode) {
    if(mode==='builtin')return root.MaoBuiltinSpeech?.voices?.() || [];
    try { return (synth?.getVoices() || []).filter(v => v?.localService === true && v.voiceURI); }
    catch (_) { return []; }
  }
  function identity(v) { return {uri:v.voiceURI,name:v.name,lang:v.lang}; }
  function matches(v, pref) { return !!pref && v.voiceURI === pref.uri && v.name === pref.name && v.lang === pref.lang; }
  function listen(handler) {
    synth?.addEventListener?.('voiceschanged',handler);
    return () => synth?.removeEventListener?.('voiceschanged',handler);
  }
  function stop(forceRelease) {
    const haltBuiltin=()=>{
      const pack=root.MaoBuiltinSpeech;
      if(forceRelease===true||!pack?.stopPlayback)pack?.stop?.();else pack.stopPlayback();
    };
    const item = active;
    epoch++;active=null;
    if (!item) { haltBuiltin();return; }
    item.observer?.disconnect();
    root.clearTimeout(item.startTimer);
    if (item.mode === 'local') { try { synth.cancel(); } catch (_) {} }
    if (item.mode === 'builtin') haltBuiltin();
    if (item.mode === 'minimax') root.MaomaoTTS?.stop?.();
    item.update('idle');
  }
  function speak(roleId, text, options) {
    const opt = options || {}, update = typeof opt.onState === 'function' ? opt.onState : () => {};
    const owner = account(), id = String(roleId || ''), p = opt.localPreview ? clean({...opt.localPreview,mode:opt.localPreview.mode==='builtin'?'builtin':'local',background:opt.allowPreviewBackground===true&&opt.localPreview.background===true}) : read(id);
    if (!owner || !id || doc.hidden || (opt.isCurrent && !opt.isCurrent()) || root.navigator.userActivation?.isActive === false) return false;
    const value = String(text || '').trim().slice(0,2000);
    if (opt.expectedMode && p.mode!==opt.expectedMode) { update('error','播放方式已变更，请重新选择。');return false; }
    if (!value || p.mode === 'off') return false;
    const voice = (p.mode === 'local'||p.mode==='builtin') && voices(p.mode).find(v=>matches(v,p.voice));
    if (p.mode === 'local' && (!voice || typeof root.SpeechSynthesisUtterance !== 'function')) {
      update('error','本机声线不可用，请到设置 03 重新选择。');return false;
    }
    if (p.mode==='builtin'&&(!voice||!root.MaoBuiltinSpeech?.compatible?.())) {
      update('error','当前设备暂不适用内置声音，请选择其他免费方式。');return false;
    }
    if (p.mode === 'minimax' && !root.MaomaoTTS?.isConfigured?.(id)) {
      update('error','MiniMax 未开启或尚未配置。');return false;
    }
    if(active)stop();else epoch++;
    if(p.mode!=='builtin')root.MaoBuiltinSpeech?.stop?.();
    if (p.mode==='local'||p.mode==='builtin') root.MaomaoTTS?.stop?.();
    const idEpoch = epoch;
    var item = active = {owner,roleId:id,mode:p.mode,background:p.background,update,started:false,anchor:opt.anchor,observer:null,startTimer:0};
    if (opt.watchRoot && opt.anchor && typeof root.MutationObserver === 'function') {
      item.observer = new root.MutationObserver(()=>{
        if (active===item && !opt.anchor.isConnected) stop(true);
      });
      // One observer only while this user-initiated turn is active. A tail
      // append that preserves the button must not interrupt its playback.
      item.observer.observe(opt.watchRoot,{subtree:true,childList:true});
    }
    const current = () => {
      if (idEpoch!==epoch || !active) return false;
      if (account()!==owner || (opt.isCurrent && !opt.isCurrent()) ||
          (doc.hidden && !((p.mode==='local'||p.mode==='builtin') && p.background && active.started))) {stop(true);return false;}
      return true;
    };
    function finish(message) {
      if (!current()) return;
      active.observer?.disconnect();
      root.clearTimeout(active.startTimer);
      epoch++;active=null;
      if (message) update('error',message);
      else update('idle');
    }
    function started() { if (current()) { root.clearTimeout(active.startTimer);active.started=true;update('playing'); } }
    update('pending');
    try {
      if (p.mode==='local') {
        const u=new root.SpeechSynthesisUtterance(value);
        u.voice=voice;u.lang=voice.lang;u.pitch=p.pitch;u.rate=p.rate;u.volume=p.volume;
        u.onstart=started;u.onend=()=>finish();
        u.onerror=()=>finish('设备未能播放这条语音，文字仍可查看。');
        item.startTimer=root.setTimeout(function roleSpeechStartDeadline(){
          if(!current()||item.started)return;
          finish('设备没有开始播放，请重试或重新选择本机声线。');
          try{synth.cancel();}catch(_){}
        },5000);
        synth.speak(u);
      } else if(p.mode==='builtin') {
        const ok=root.MaoBuiltinSpeech.speak(value,{voice:p.voice,pitch:p.pitch,rate:p.rate,volume:p.volume,pause:p.pause,brightness:p.brightness,background:p.background,isCurrent:current,onState:(s,msg)=>{
          if(s==='playing')started();else if(s==='ended')finish();else if(s==='error')finish(msg||'内置语音未能播放。');else if(s==='pending'&&current())update('pending',msg);
        }});
        if(!ok){finish('内置语音不可用。');return false;}
      } else {
        // Only an explicit MiniMax selection AND playback click can reach the
        // pre-existing configured paid transport. Never a local fallback.
        Promise.resolve(root.MaomaoTTS.speak(value,{roleId:id,onState:(s)=>{
          if(s==='playing') started();
          if(s==='ended') finish();
          if(s==='error') finish('MiniMax 未能播放，文字仍可查看。');
        }})).catch(()=>finish('MiniMax 未能播放，文字仍可查看。'));
      }
      return true;
    } catch (_) {finish('未能播放，文字仍可查看。');return false;}
  }
  // Settings always auditions the visible draft, not a differently saved
  // role binding. In particular a new free selection can never silently use
  // a previous MiniMax mode. Catalog previews remain foreground-only.
  function audition(roleId,text,draft,options) {
    const opt=options||{},update=typeof opt.onState==='function'?opt.onState:()=>{};
    const p=clean(draft),saved=read(roleId);
    if(p.mode==='off'){update('error','当前已关闭播放，请先选择声音方式。');return false;}
    if(p.mode==='minimax'){
      if(saved.mode!=='minimax'){update('error','请先保存此角色的 MiniMax 播放方式。');return false;}
      return speak(roleId,text,{...opt,expectedMode:'minimax'});
    }
    if(!p.voice){update('error',p.mode==='builtin'?'请先选择内置声线。':'本机声线不可用，请重新选择。');return false;}
    const sameLocal=p.mode==='local'&&saved.mode==='local'&&saved.voice&&
      ['uri','name','lang'].every(k=>saved.voice[k]===p.voice[k])&&
      ['pitch','rate','volume','pause','brightness','background'].every(k=>saved[k]===p[k]);
    return speak(roleId,text,{...opt,localPreview:p,allowPreviewBackground:!!sameLocal&&p.background});
  }
  root.addEventListener('pagehide',()=>stop(true));
  root.addEventListener('mao:conversation-open',()=>stop(true));
  root.addEventListener('storage',()=>{if(active && account()!==active.owner)stop(true);});
  doc.addEventListener('visibilitychange',()=>{
    if (!active) return;
    if (account()!==active.owner || (doc.hidden && !((active.mode==='local'||active.mode==='builtin') && active.started && active.background && read(active.roleId).background))) stop(true);
  });
  root.MaoRoleSpeech={read,save,voices,identity,matches,listen,speak,audition,stop,isActive:anchor=>!!active&&active.anchor===anchor};
})(window);
