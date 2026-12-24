(function(root){
 'use strict';
 const voices=Object.freeze([
   {voiceURI:'mao-builtin-zh-v1:zf_001',name:'中文女声 01',lang:'zh-CN',id:'zf_001'},
   {voiceURI:'mao-builtin-zh-v1:zf_002',name:'中文女声 02',lang:'zh-CN',id:'zf_002',recommended:true},
   {voiceURI:'mao-builtin-zh-v1:zm_010',name:'中文男声 01',lang:'zh-CN',id:'zm_010'},
   {voiceURI:'mao-builtin-zh-v1:zm_011',name:'中文男声 02',lang:'zh-CN',id:'zm_011'},
   {voiceURI:'mao-builtin-zh-v1:zm_029',name:'中文男声 03',lang:'zh-CN',id:'zm_029'},
   {voiceURI:'mao-builtin-zh-v1:zm_095',name:'中文男声 04',lang:'zh-CN',id:'zm_095'}
 ].map(Object.freeze));
 const presets=Object.freeze({
  natural:Object.freeze({pitch:1,rate:.95,volume:1,pause:.16,brightness:0}),
  soft:Object.freeze({pitch:1.02,rate:.90,volume:.94,pause:.24,brightness:-1}),
  deep:Object.freeze({pitch:.94,rate:.90,volume:1,pause:.26,brightness:-1.5}),
  clear:Object.freeze({pitch:1,rate:1.02,volume:1,pause:.12,brightness:1})
 });
 let worker=null,ctx=null,gain=null,tone=null,source=null,active=null,epoch=0,idle=0,between=0;
 const compatible=()=>!!(root.Worker&&root.WebAssembly&&root.BigInt&&root.crypto?.subtle&&(root.AudioContext||root.webkitAudioContext));
 const number=(v,lo,hi,fallback)=>Number.isFinite(+v)?Math.max(lo,Math.min(hi,+v)):fallback;
 function clearIdle(){root.clearTimeout(idle);idle=0;}
 function releaseWorker(){if(worker)worker.terminate();worker=null;}
 function stop(){
  epoch++;active=null;clearIdle();root.clearTimeout(between);between=0;
  if(source){try{source.onended=null;source.stop();}catch{}source=null;}
  if(ctx){try{ctx.close();}catch{}ctx=null;gain=null;tone=null;}
  releaseWorker();
 }
 function split(text){
  const pieces=String(text).match(/[^。！？；，、.!?;]+[。！？；，、.!?;]*|[。！？；，、.!?;]+/g)||[];
  const out=[];let current='';
  for(const piece of pieces){for(const c of piece){if(current.length>=35){out.push(current);current='';}current+=c;}if(current.length>=8&&/[。！？；.!?;]$/.test(current)){out.push(current);current='';}}
  if(current.trim())out.push(current);return out.filter(x=>x.trim());
 }
 function fail(item,message){if(active!==item)return;stop();item.onState('error',message);}
 function startWorker(){
  if(worker)return worker;
  worker=new root.Worker('/shared/voice-pack/engine-worker.mjs',{type:'module',name:'mao-local-voice'});
  worker.onerror=()=>{if(active)fail(active,'内置语音引擎未能启动。');else releaseWorker();};
  worker.onmessage=e=>{
   const item=active,d=e.data||{};if(!item||item.epoch!==epoch)return;
   if(d.kind==='progress'){item.onState('pending','首次语音包准备 '+Math.min(100,Math.round(d.bytes/d.total*100))+'%');return;}
   if(d.kind==='ready'){item.onState('pending','语音引擎已准备，正在合成…');return;}
   if(d.kind==='error'){
    const reason={ 'cache-unavailable':'设备无法保存语音包，可能存储不足或浏览器限制。','pack-fetch':'语音包下载失败，请检查网络后重试。','pack-integrity':'语音包校验失败，已拒绝播放。','unknown-phoneme':'当前中文包暂不能朗读这段文字。','silent-audio':'声线合成异常，请重试。','nonfinite-audio':'声线合成异常，请重试。' };
    fail(item,reason[d.reason]||'内置音色暂不可用，未调用付费服务。');return;
   }
   if(d.kind!=='audio'||!ctx)return;
   if(!item.isCurrent()){stop();return;}
   try{
    const b=ctx.createBuffer(1,d.pcm.length,d.sampleRate);b.copyToChannel(d.pcm,0);
    source=ctx.createBufferSource();source.buffer=b;source.playbackRate.value=item.pitchRatio;source.connect(tone||gain);
    source.onended=()=>{if(active!==item)return;source=null;if(++item.index<item.parts.length){if(root.document.hidden&&!item.background){stop();return;}if(item.pause>0){item.onState('pending','句间停顿…');between=root.setTimeout(()=>{between=0;send(item);},Math.round(item.pause*1000));}else send(item);}else{active=null;clearIdle();idle=root.setTimeout(()=>{if(!active)stop();},30000);item.onState('ended');}};
    source.start();item.onState('playing');
   }catch{fail(item,'内置语音播放失败。');}
  };
  return worker;
 }
 function send(item){if(active!==item)return;if(!item.isCurrent()){stop();return;}item.onState('pending','正在合成内置语音…');startWorker().postMessage({action:'speak',voice:item.voice.id,text:item.parts[item.index],speed:item.speed});}
 function speak(text,options){
  const o=options||{},onState=typeof o.onState==='function'?o.onState:()=>{};
  const v=voices.find(x=>x.voiceURI===o.voice?.uri);
  if(!v||!compatible()){onState('error','此设备暂不支持内置语音；可选系统声音。');return false;}
  if(/[A-Za-z]/.test(String(text))){onState('error','当前中文包仅支持普通话，混合英语语音包仍待接入。');return false;}
  const parts=split(text);if(!parts.length)return false;
  if(active){stop();}else clearIdle();
  try{
   if(!ctx||ctx.state==='closed'){ctx=new (root.AudioContext||root.webkitAudioContext)();gain=ctx.createGain();gain.connect(ctx.destination);tone=ctx.createBiquadFilter();tone.type='highshelf';tone.frequency.value=2400;tone.connect(gain);}
   gain.gain.value=number(o.volume,0,1,1);if(tone)tone.gain.value=number(o.brightness,-3,3,0);
   const ratio=number(o.pitch,.5,2,1),item={epoch:++epoch,voice:v,parts,index:0,pitchRatio:ratio,speed:number(number(o.rate,.5,2,1)/ratio,.5,2,1),pause:number(o.pause,0,.8,.16),background:o.background===true,isCurrent:typeof o.isCurrent==='function'?o.isCurrent:()=>true,onState};
   active=item;
   Promise.resolve(ctx.resume()).then(()=>send(item)).catch(()=>fail(item,'设备拒绝播放。'));
   return true;
  }catch{onState('error','内置语音暂时无法使用。');stop();return false;}
 }
 root.addEventListener('pagehide',stop);
 root.document.addEventListener('visibilitychange',()=>{if(root.document.hidden&&(!active||!active.background||!source))stop();});
 root.MaoBuiltinSpeech={voices:()=>voices.slice(),presets,compatible,speak,stop};
})(window);
