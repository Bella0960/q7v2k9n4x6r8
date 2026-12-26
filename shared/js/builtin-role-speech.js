(function(root){
 'use strict';
 const CHINESE=Object.freeze([
   {voiceURI:'mao-builtin-zh-v1:zf_001',name:'中文女声 01',lang:'zh-CN',id:'zf_001'},
   {voiceURI:'mao-builtin-zh-v1:zf_002',name:'中文女声 02',lang:'zh-CN',id:'zf_002',recommended:true},
   {voiceURI:'mao-builtin-zh-v1:zm_010',name:'中文男声 01',lang:'zh-CN',id:'zm_010'},
   {voiceURI:'mao-builtin-zh-v1:zm_011',name:'中文男声 02',lang:'zh-CN',id:'zm_011'},
   {voiceURI:'mao-builtin-zh-v1:zm_029',name:'中文男声 03',lang:'zh-CN',id:'zm_029'},
   {voiceURI:'mao-builtin-zh-v1:zm_095',name:'中文男声 04',lang:'zh-CN',id:'zm_095'},
   {voiceURI:'mao-builtin-zh-v1:zm_012',name:'中文男声 05',lang:'zh-CN',id:'zm_012'},
   {voiceURI:'mao-builtin-zh-v1:zm_025',name:'中文男声 06',lang:'zh-CN',id:'zm_025'},
   {voiceURI:'mao-builtin-zh-v1:zm_037',name:'中文男声 07',lang:'zh-CN',id:'zm_037'},
   {voiceURI:'mao-builtin-zh-v1:zm_054',name:'中文男声 08',lang:'zh-CN',id:'zm_054'},
   {voiceURI:'mao-builtin-zh-v1:zm_064',name:'中文男声 09',lang:'zh-CN',id:'zm_064'},
   {voiceURI:'mao-builtin-zh-v1:zm_091',name:'中文男声 10',lang:'zh-CN',id:'zm_091'}
 ].map(Object.freeze));
 const FOREIGN_VERSION='supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323',LICENSE_KEY='mao_foreign_voice_license_accepted_v1';
 const languageNames={en:'英语',ja:'日语',ko:'韩语'},languageTags={en:'en-US',ja:'ja-JP',ko:'ko-KR'};
 const foreignVoices=Object.freeze(Object.keys(languageNames).flatMap(lang=>['M','F'].flatMap(gender=>Array.from({length:5},(_,i)=>Object.freeze({voiceURI:'mao-builtin-foreign-v1:'+lang+':'+gender+(i+1),name:languageNames[lang]+(gender==='M'?'男声':'女声')+' '+String(i+1).padStart(2,'0'),lang:languageTags[lang],id:gender+(i+1),engine:'foreign',language:lang})))));
 const voices=Object.freeze([...CHINESE,...foreignVoices]);
 function packFor(uri){return voices.find(v=>v.voiceURI===uri)?.engine==='foreign'?'foreign':'chinese';}
 function licenseAccepted(){try{return root.__MAO_ACCOUNT_SCOPE__?.ready===true&&root.localStorage.getItem(LICENSE_KEY)===FOREIGN_VERSION;}catch{return false;}}
 async function licenseStatus(){try{const r=await root.fetch('/api/voice-license/status',{credentials:'same-origin',cache:'no-store'});const v=await r.json();if(r.ok&&v.version===FOREIGN_VERSION){if(v.accepted)root.localStorage.setItem(LICENSE_KEY,FOREIGN_VERSION);else root.localStorage.removeItem(LICENSE_KEY);return !!v.accepted;}}catch{}return licenseAccepted();}
 async function acceptLicense(){try{const r=await root.fetch('/api/voice-license/accept',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({accepted:true,version:FOREIGN_VERSION})});const v=await r.json();if(r.ok&&v.accepted===true&&v.version===FOREIGN_VERSION){root.localStorage.setItem(LICENSE_KEY,FOREIGN_VERSION);return true;}}catch{}return false;}
 const presets=Object.freeze({
  natural:Object.freeze({pitch:1,rate:.95,volume:1,pause:.16,brightness:0}),
  soft:Object.freeze({pitch:1.02,rate:.90,volume:.94,pause:.24,brightness:-1}),
  deep:Object.freeze({pitch:.94,rate:.90,volume:1,pause:.26,brightness:-1.5}),
  clear:Object.freeze({pitch:1,rate:1.02,volume:1,pause:.12,brightness:1})
 });
 let worker=null,workerPack=null,workerReady=false,ctx=null,gain=null,tone=null,source=null,active=null,epoch=0,idle=0,between=0;
 const compatible=()=>!!(root.Worker&&root.WebAssembly&&root.BigInt&&root.crypto?.subtle&&(root.AudioContext||root.webkitAudioContext));
 const number=(v,lo,hi,fallback)=>Number.isFinite(+v)?Math.max(lo,Math.min(hi,+v)):fallback;
 function clearIdle(){root.clearTimeout(idle);idle=0;}
 function releaseWorker(){if(worker)worker.terminate();worker=null;workerPack=null;workerReady=false;}
 function parkWorker(){
  clearIdle();if(root.document.hidden){stop(true);return;}
  // At most one foreground engine, for the existing 30s idle window. No
  // background polling, second model, or unbounded keep-alive.
  idle=root.setTimeout(()=>{if(!active)stop(true);},30000);
 }
 function stop(silent,keepWarm){
  const previous=active;
  // Only reuse a fully initialized worker after it has returned its PCM.
  // An interrupted download or inference must terminate, otherwise a late
  // audio message could be attributed to the next requested voice.
  const retain=keepWarm===true&&worker&&workerReady&&!root.document.hidden&&
    (!previous||(!previous.preparing&&!previous.inFlight));
  epoch++;active=null;if(!retain||previous)clearIdle();root.clearTimeout(between);between=0;
  if(source){try{source.onended=null;source.stop();}catch{}source=null;}
  if(ctx){try{ctx.close();}catch{}ctx=null;gain=null;tone=null;}
  if(retain){if(!idle)parkWorker();}else releaseWorker();
  if(previous?.preparing&&!silent)previous.onState('cancelled','下载已暂停，下次可继续。');
 }
 function split(text){
  const pieces=String(text).match(/[^。！？；，、.!?;]+[。！？；，、.!?;]*|[。！？；，、.!?;]+/g)||[];
  const out=[];let current='';
  for(const piece of pieces){for(const c of piece){if(current.length>=35){out.push(current);current='';}current+=c;}if(current.length>=8&&/[。！？；.!?;]$/.test(current)){out.push(current);current='';}}
  if(current.trim())out.push(current);return out.filter(x=>x.trim());
 }
 function splitForeign(text,lang){
  const chunks=String(text).match(/[^。！？.!?]+[。！？.!?]*|[。！？.!?]+/g)||[],out=[];
  for(const piece of chunks){let rest=piece.trim();while(rest.length>100){let i=lang==='en'||lang==='ko'?rest.lastIndexOf(' ',100):100;if(i<20)i=100;out.push(rest.slice(0,i));rest=rest.slice(i).trim();}if(rest)out.push(rest);}return out;
 }
 function fail(item,message){if(active!==item)return;stop(true);item.onState('error',message);}
 function startWorker(pack){
  pack=pack==='foreign'?'foreign':'chinese';if(worker&&workerPack===pack)return worker;if(worker)releaseWorker();workerPack=pack;
  worker=new root.Worker(pack==='foreign'?'/shared/foreign-voice-pack/foreign-engine.mjs':'/shared/voice-pack/engine-worker.mjs',{type:'module',name:'mao-local-voice'});
  const startedWorker=worker;
  worker.onerror=e=>{if(worker!==startedWorker)return;console.warn('Voice worker initialization failed:',e.message);if(active)fail(active,'内置语音引擎未能启动。');else releaseWorker();};
  worker.onmessage=e=>{
   const item=active,d=e.data||{};if(worker!==startedWorker||!item||item.epoch!==epoch)return;if(item.preparing&&!item.isCurrent()){stop();return;}
   if(d.kind==='progress'){const percent=Math.min(100,Math.round(d.bytes/d.total*100)),label=d.source==='network'?'正在下载缺失的语音资源':d.source==='cache'?'正在读取校验本机语音资源':'正在检查语音包';item.onState('pending',label+' '+percent+'% · '+Math.floor(d.bytes/1048576)+' / '+Math.ceil(d.total/1048576)+' MiB'+(percent===100?' · 校验中':''),{percent,phase:'resources',source:d.source||'checking'});return;}
   if(d.kind==='initializing'&&!item.preparing){item.onState('pending','正在初始化本机引擎'+(d.components?' '+d.component+' / '+d.components:'')+'（首次可能较慢）…',{phase:'initializing'});return;}
   if(d.kind==='ready'&&!item.preparing){workerReady=true;item.onState('pending','本机引擎已准备，正在合成声音…',{phase:'synthesis'});return;}
   if(d.kind==='voice-progress'&&item.preparing){const percent=Math.min(100,Math.round(d.bytes/d.modelTotal*100));item.onState('pending','正在校验声线 '+d.count+' / '+d.total,{percent,phase:'resources'});return;}
   if(d.kind==='installed'&&item.preparing){if(d.verified!==true){fail(item,'语音包未返回完整校验结果，请重新检查。');return;}active=null;parkWorker();item.onState('installed',item.pack==='foreign'?'外语资源已下载并校验（日语、韩语、英语）。首次试听需初始化本机引擎。':'普通话资源已下载并校验（12 款声线）。首次试听需初始化本机引擎。',{percent:100,phase:'verified'});return;}
   if(d.kind==='error'){
    const reason={ 'license-required':'请先在外语声线页确认使用许可。','cache-unavailable':'设备无法保存语音包，可能存储不足或浏览器限制。','pack-fetch':'语音包下载失败，请检查网络后重试。','pack-integrity':'语音包校验失败，已拒绝播放。','engine-init':'本机语音引擎初始化失败，已校验的资源仍保留。关闭其他页面后重试，或选择免费本机声线。','unknown-phoneme':'当前中文包暂不能朗读这段文字。','silent-audio':'声线合成异常，请重试。','nonfinite-audio':'声线合成异常，请重试。' };
    fail(item,reason[d.reason]||'内置音色暂不可用，未调用付费服务。');return;
   }
   if(d.kind!=='audio'||!ctx)return;
   item.inFlight=false;
   if(!item.isCurrent()){stop();return;}
   try{
    const b=ctx.createBuffer(1,d.pcm.length,d.sampleRate);b.copyToChannel(d.pcm,0);
    source=ctx.createBufferSource();source.buffer=b;source.playbackRate.value=item.pitchRatio;source.connect(tone||gain);
    source.onended=()=>{if(active!==item)return;source=null;if(++item.index<item.parts.length){if(root.document.hidden&&!item.background){stop();return;}if(item.pause>0){item.onState('pending','句间停顿…');between=root.setTimeout(()=>{between=0;send(item);},Math.round(item.pause*1000));}else send(item);}else{active=null;parkWorker();item.onState('ended');}};
    source.start();item.onState('playing');
   }catch{fail(item,'内置语音播放失败。');}
  };
  return worker;
 }
 function send(item){if(active!==item)return;if(!item.isCurrent()){stop();return;}item.onState('pending','正在合成内置语音…');item.inFlight=true;try{startWorker(item.pack).postMessage({action:'speak',voice:item.voice.id,lang:item.voice.language,text:item.parts[item.index],speed:item.speed});}catch(_){fail(item,'内置语音引擎未能启动。');}}
 function speak(text,options){
  const o=options||{},onState=typeof o.onState==='function'?o.onState:()=>{};
  const v=voices.find(x=>x.voiceURI===o.voice?.uri);
  if(!v||!compatible()){onState('error','此设备暂不支持内置语音；可选系统声音。');return false;}
  if(v.engine!=='foreign'&&/[A-Za-z]/.test(String(text))){onState('error','当前中文包仅支持普通话，混合英语语音包仍待接入。');return false;}
  if(v.engine==='foreign'&&!licenseAccepted()){onState('error','请先在外语声线页确认使用许可。');return false;}
  const parts=v.engine==='foreign'?splitForeign(text,v.language):split(text);if(!parts.length)return false;
  if(active){stop(false,true);}else clearIdle();
  try{
   if(!ctx||ctx.state==='closed'){ctx=new (root.AudioContext||root.webkitAudioContext)();gain=ctx.createGain();gain.connect(ctx.destination);tone=ctx.createBiquadFilter();tone.type='highshelf';tone.frequency.value=2400;tone.connect(gain);}
   gain.gain.value=number(o.volume,0,1,1);if(tone)tone.gain.value=number(o.brightness,-3,3,0);
   const ratio=number(o.pitch,.5,2,1),item={epoch:++epoch,voice:v,pack:v.engine==='foreign'?'foreign':'chinese',parts,index:0,inFlight:false,pitchRatio:ratio,speed:number(number(o.rate,.5,2,1)/ratio,.5,2,1),pause:number(o.pause,0,.8,.16),background:o.background===true,isCurrent:typeof o.isCurrent==='function'?o.isCurrent:()=>true,onState};
   active=item;
   Promise.resolve(ctx.resume()).then(()=>send(item)).catch(()=>fail(item,'设备拒绝播放。'));
   return true;
  }catch{onState('error','内置语音暂时无法使用。');stop();return false;}
 }
 function prepare(options){
  const o=options||{},onState=typeof o.onState==='function'?o.onState:()=>{};
  if(!compatible()){onState('error','此设备暂不支持内置语音。');return false;}
  const pack=o.pack==='foreign'?'foreign':'chinese';if(pack==='foreign'&&!licenseAccepted()){onState('error','请先确认外语模型使用许可。');return false;}
  if(active||workerReady)stop();else clearIdle();
  try{const item={epoch:++epoch,preparing:true,pack,background:false,onState,isCurrent:typeof o.isCurrent==='function'?o.isCurrent:()=>true};active=item;onState('pending','开始检查和下载语音包…',{percent:0});startWorker(pack).postMessage({action:'prepare'});return true;}
  catch(_){stop(true);onState('error','暂时无法下载语音包，请重试。');return false;}
 }
 function checkPack(pack,callback){
  if(typeof pack==='function'){callback=pack;pack='chinese';}if(pack==='foreign'&&!licenseAccepted()){callback({installed:false,licenseRequired:true});return;}
  if(!compatible()){callback({installed:false,unsupported:true});return;}
  // A status-only worker never loads the model or synthesizes audio.
  let w,timer,done=false;function finish(v){if(done)return;done=true;root.clearTimeout(timer);w?.terminate();callback(v);}
  try{w=new root.Worker(pack==='foreign'?'/shared/foreign-voice-pack/foreign-engine.mjs':'/shared/voice-pack/engine-worker.mjs',{type:'module',name:'mao-voice-status'});w.onmessage=e=>{if(e.data.kind==='status')finish(e.data);else if(e.data.kind==='error')finish({installed:false,unknown:true});};w.onerror=()=>finish({installed:false,unknown:true});timer=root.setTimeout(()=>finish({installed:false,unknown:true}),8000);w.postMessage({action:'status'});}catch(_){finish({installed:false,unknown:true});}
 }
 root.addEventListener('pagehide',()=>stop());
 root.document.addEventListener('visibilitychange',()=>{if(root.document.hidden&&(!active||!active.background||!source))stop();});
 root.MaoBuiltinSpeech={voices:()=>voices.slice(),presets,compatible,speak,prepare,checkPack,packFor,licenseAccepted,licenseStatus,acceptLicense,isPreparing:()=>!!active?.preparing,stop:()=>stop(),stopPlayback:()=>stop(false,true)};
})(window);
