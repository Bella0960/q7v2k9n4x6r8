import * as ort from '../voice-pack/runtime/ort.wasm.bundle.min.mjs';
import {UnicodeProcessor, Style, TextToSpeech} from './supertonic-helper.mjs';
const VERSION='supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323';
const FILES=[
 ['duration_predictor.int8.onnx',3700147,'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'],
 ['text_encoder.int8.onnx',36416150,'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'],
 ['vector_estimator.int8.onnx',78400833,'20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd'],
 ['vocoder.int8.onnx',25991073,'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152'],
 ['tts.json',8253,'42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09'],
 ['unicode_indexer.bin',262144,'8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30'],
 ['voice.bin',517168,'67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8']
];
const CHUNK=20*1024*1024,TOTAL=FILES.reduce((n,f)=>n+f[1],0),LANGS=['en','ja','ko'],CACHE='mao-foreign-voice-supertonic3-3cadd1ee',manifestKey='verified-manifest:'+VERSION;
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
ort.env.wasm.numThreads=self.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||1):1;
ort.env.wasm.wasmPaths=new URL('../voice-pack/runtime/',import.meta.url).href;
let db,loading,tts,styleBytes,busy=false;
function open(){if(db)return db;db=new Promise((ok,no)=>{const r=indexedDB.open(CACHE,1);r.onupgradeneeded=()=>r.result.createObjectStore('assets');r.onsuccess=()=>ok(r.result);r.onerror=r.onblocked=()=>no(Error('cache-unavailable'));});return db;}
async function dbOp(mode,method,key,value){const d=await open();return new Promise((ok,no)=>{const tx=d.transaction('assets',mode),s=tx.objectStore('assets'),r=method==='put'?s.put(value,key):s[method](key);let result;r.onsuccess=()=>{result=r.result};tx.oncomplete=()=>ok(result);tx.onerror=tx.onabort=()=>no(Error('cache-unavailable'));});}
function valid(m){return m?.version===VERSION&&m.files?.length===FILES.length&&m.files.every((f,i)=>{const [name,bytes,digest]=FILES[i];return f.name===name&&f.bytes===bytes&&f.sha256===digest&&f.chunks?.length===Math.ceil(bytes/CHUNK)&&f.chunks.every((c,j)=>c.name===name+'.'+j+'.bin'&&c.bytes===Math.min(CHUNK,bytes-j*CHUNK)&&/^[a-f0-9]{64}$/.test(c.sha256));});}
async function manifest(){const cached=await dbOp('readonly','get',manifestKey);if(valid(cached))return cached;
 const r=await fetch(new URL('pack/manifest.json',import.meta.url),{credentials:'same-origin',cache:'no-store'});if(r.status===403)throw Error('license-required');if(!r.ok)throw Error('pack-fetch');const m=await r.json();if(!valid(m))throw Error('pack-integrity');await dbOp('readwrite','put',manifestKey,m);return m;}
const key=c=>c.name+'#'+c.sha256;
async function chunk(c,progress){let b=await dbOp('readonly','get',key(c));if(b&&b.byteLength===c.bytes&&await sha(b)===c.sha256){progress(c.bytes,'cache');return new Uint8Array(b);}
 if(b)await dbOp('readwrite','delete',key(c));progress(0,'network');const r=await fetch(new URL('pack/'+c.name,import.meta.url),{credentials:'same-origin',cache:'no-store'});if(r.status===403)throw Error('license-required');if(!r.ok)throw Error('pack-fetch');
 const a=new Uint8Array(c.bytes);let n=0,last=0;
 if(r.body?.getReader){const reader=r.body.getReader();try{while(true){const {done,value}=await reader.read();if(done)break;if(n+value.length>a.length)throw Error('pack-integrity');a.set(value,n);n+=value.length;if(performance.now()-last>200||n===a.length){last=performance.now();progress(n,'network');}}}finally{reader.releaseLock();}}else{const b=new Uint8Array(await r.arrayBuffer());if(b.length!==a.length)throw Error('pack-integrity');a.set(b);n=a.length;progress(n,'network');}
 if(n!==c.bytes||await sha(a)!==c.sha256)throw Error('pack-integrity');await dbOp('readwrite','put',key(c),a.buffer);return a;}
async function verifiedFile(f,tracker){
 const a=new Uint8Array(f.bytes);let pos=0;
 for(const c of f.chunks){const value=await chunk(c,(n,source)=>postMessage({kind:'progress',bytes:tracker.bytes+n,total:TOTAL,source}));a.set(value,pos);pos+=value.length;tracker.bytes+=value.length;postMessage({kind:'progress',bytes:tracker.bytes,total:TOTAL});}
 if(pos!==f.bytes||await sha(a)!==f.sha256)throw Error('pack-integrity');
 return a;
}
async function prepare(){
 if(busy)throw Error('busy');busy=true;
 try{
  const m=await manifest(),tracker={bytes:0};postMessage({kind:'progress',bytes:0,total:TOTAL});
  // The manifest's chunk digests are checked by chunk(); additionally verify
  // EACH complete file against its pinned upstream digest before reporting
  // installed. Retain no ONNX sessions or all-model aggregate in download mode.
  for(const f of m.files)await verifiedFile(f,tracker);
  if(tracker.bytes!==TOTAL)throw Error('pack-integrity');
  postMessage({kind:'installed',verified:true});
 }finally{busy=false;}
}
async function load(){if(tts)return;if(loading)return loading;
 loading=(async()=>{const m=await manifest(),tracker={bytes:0};postMessage({kind:'progress',bytes:0,total:TOTAL});
  const sessions=[];
  for(let i=0;i<4;i++){
   let b=await verifiedFile(m.files[i],tracker);
   postMessage({kind:'initializing',component:i+1,components:4,bytes:tracker.bytes,total:TOTAL});
   try{sessions.push(await ort.InferenceSession.create(b,{executionProviders:['wasm']}));}catch(_){throw Error('engine-init');}
   b=null;
  }
  const cfg=JSON.parse(new TextDecoder().decode(await verifiedFile(m.files[4],tracker))),index=new Int32Array((await verifiedFile(m.files[5],tracker)).buffer);
  const style=await verifiedFile(m.files[6],tracker),view=new DataView(style.buffer);if([10,50,256,10,8,16].some((n,i)=>view.getBigUint64(i*8,true)!==BigInt(n)))throw Error('pack-integrity');
  styleBytes=new Float32Array(style.buffer,48);tts=new TextToSpeech(cfg,new UnicodeProcessor(index),...sessions);postMessage({kind:'ready'});})();try{await loading;}finally{loading=null;}}
async function status(){const m=await dbOp('readonly','get',manifestKey);if(!valid(m)){postMessage({kind:'status',installed:false,chunks:0,voices:0});return;}let count=0,needed=0;for(const f of m.files)for(const c of f.chunks){needed++;if(await dbOp('readonly','getKey',key(c))!==undefined)count++;}postMessage({kind:'status',installed:count===needed,chunks:count,total:needed,voices:count===needed?10:0});}
async function speak(message){if(busy)throw Error('busy');busy=true;try{await load();const v=/^([FM])([1-5])$/.exec(message.voice),lang=message.lang;if(!v||!LANGS.includes(lang))throw Error('unknown-voice');const sid=Number(v[2])-1+(v[1]==='M'?5:0);const ttl=styleBytes.slice(sid*50*256,(sid+1)*50*256),dp=styleBytes.slice(128000+sid*128,128000+(sid+1)*128),style=new Style(new ort.Tensor('float32',ttl,[1,50,256]),new ort.Tensor('float32',dp,[1,8,16]));const value=String(message.text||'').trim();if(!value||value.length>120)throw Error('sentence-too-long');const started=performance.now(),r=await tts.call(value,lang,style,4,Math.max(.5,Math.min(2,Number(message.speed)||.95))),pcm=Float32Array.from(r.wav);let power=0;for(const x of pcm){if(!Number.isFinite(x))throw Error('nonfinite-audio');power+=x*x;}const rms=Math.sqrt(power/pcm.length);if(!pcm.length||rms<1e-5)throw Error('silent-audio');postMessage({kind:'audio',voice:message.voice,pcm,sampleRate:tts.sampleRate,ms:Math.round(performance.now()-started),rms},[pcm.buffer]);}finally{busy=false;}}
self.onmessage=async e=>{try{const m=e.data||{};if(m.action==='status')await status();else if(m.action==='prepare')await prepare();else if(m.action==='speak')await speak(m);else throw Error('invalid-action');}catch(e){postMessage({kind:'error',reason:String(e.message||'failed')});}};
