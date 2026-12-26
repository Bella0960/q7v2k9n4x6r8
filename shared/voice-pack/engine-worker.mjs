import * as ort from './runtime/ort.wasm.bundle.min.mjs';
import {phonemizeMandarin} from './mandarin-phonemize.mjs';
let session=null,loading=null,manifest=null,vocab=null,voiceCache=new Map(),busy=false;
ort.env.wasm.numThreads=self.crossOriginIsolated?Math.min(4,navigator.hardwareConcurrency||1):1;
ort.env.wasm.wasmPaths=new URL('./runtime/',import.meta.url).href;
const MODEL_SHA='6fecfd4acbca77f759df4236dfd67b029942147cc04c033999e794d950cad467';
const CACHE='mao-builtin-voice-kokoro-6fecfd4acbca-v1';
const CHUNK_SHA=["f6b0bc247a2e9b5c6e76be2d21c9123a5dcc31a91507ed18b78734d1f0140147", "1ab1c5b100e398932c1efbca367e0e525a72c814ac3c18231ce567dc0ea1a989", "83dad0299262c9caadac342405632fe309f6a24bf940f989a2e6cd27fbaeff6d", "5b2520552140d86086692fedbf58b5214b9395dcab491d4126ddb84c634e734d", "07690786c6ccc44d08388f91008f801f399949408fbcefc7d5fd5f64791fa1e7", "fc1bc15cf149d00990b03aeedfa11b2095d7695fbc3d1195240a014251857955"];
const VOICE_SHA={zf_001:'0a89ec12bb93fb9c74077924daf02568baad64e1f869389f5aaee01a386035f8',zf_002:'452f96e1e3c20b14b228b5336a8d7e833b105f837d98ef53b4ddfce18eed39bf',zm_010:'73b088f7e0dc47adca4d6a642ee68843df90ff56ec2800c29d96609989d6de0a',zm_011:'ec4d7d934b9aa47e0e98e6ec802bb7b0a221be6f1b67d923d33b7082d9bbfe9f',zm_029:'ff78cb9f64d43fe6179c9479257775bea94dc31eade9362b0c630749025d8ecd',zm_095:'4d4dac7245ea4c4c4740137fca229932055e376aed2b1ad7cd0e3e3859a13b75',zm_012:'50d1986f71ea1a2b3ab1bfc0c95bedc59e8de45e650bc5bde87fd99ceb83cdfb',zm_025:'cbb4cd1df85b5dde4cf742c61d9b93e179574935c1162d06604bc4be6a8e990d',zm_037:'535ec47cb6ed66c203f61ace51eddbc7a13ecaca2458c1d8d5a928fb3db4b315',zm_054:'4f7aeb1627fa1d406bcc1a83e4eeb8b014509dca492dec0ae7dd4d0d1cdbe8b3',zm_064:'6e712d18758f2d8654c97fb274c23b5148dbafc1027ee6539446d4c8aff308cd',zm_091:'6ab4a21b702ec57161f48e350de3fa0b0bd1d13a890657398cfa21452d85a9b3'};
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
// Public model bytes only: use versioned IndexedDB rather than CacheStorage.
// WebKit's ephemeral test context can discard CacheStorage responses on a
// document change; IndexedDB retains the installed voice pack across routes.
let packDb;
function openPackDb(){
 if(packDb)return packDb;
 packDb=new Promise((resolve,reject)=>{
  const req=indexedDB.open(CACHE,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('assets'))req.result.createObjectStore('assets');};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('cache-unavailable'));req.onblocked=()=>reject(Error('cache-unavailable'));
 });return packDb;
}
async function dbOp(mode,method,key,value){
 const db=await openPackDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('assets',mode),store=tx.objectStore('assets');let result;
  const req=method==='put'?store.put(value,key):store[method](key);
  req.onsuccess=()=>{result=req.result;};
  tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(Error('cache-unavailable'));tx.onabort=()=>reject(Error('cache-unavailable'));
 });
}
async function bytes(url,item,onProgress){
 const target=new URL(url,import.meta.url),key=target.href+'#'+item.sha256;
 let stored=await dbOp('readonly','get',key);
 if(stored){
  const a=new Uint8Array(stored);
  if(a.length===item.bytes&&hex(await crypto.subtle.digest('SHA-256',a))===item.sha256){onProgress?.(a.length,'cache');return a;}
  await dbOp('readwrite','delete',key);
 }
 onProgress?.(0,'network');
 const r=await fetch(target,{cache:'no-cache'});if(!r.ok)throw Error('pack-fetch');
 let a;
 if(r.body?.getReader&&onProgress){
  a=new Uint8Array(item.bytes);let offset=0,last=0;const reader=r.body.getReader();
  try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>a.length)throw Error('pack-integrity');a.set(value,offset);offset+=value.length;const now=performance.now();if(now-last>200||offset===a.length){onProgress(offset,'network');last=now;}}}finally{reader.releaseLock();}
  if(offset!==a.length)throw Error('pack-integrity');
 }else{a=new Uint8Array(await r.arrayBuffer());onProgress?.(a.length,'network');}
 if(a.length!==item.bytes||hex(await crypto.subtle.digest('SHA-256',a))!==item.sha256)throw Error('pack-integrity');
 await dbOp('readwrite','put',key,a.buffer);
 return a;
}
const MANIFEST_KEY='verified-manifest:'+MODEL_SHA;
const VOCAB_ITEM={bytes:4944,sha256:'5715a60b09d5e4b9074435d68c6ccd5675b9d48b220e109fdea3cda681e23d15'};
async function readVocab(onProgress){const b=await bytes('phoneme-vocab.json',VOCAB_ITEM,onProgress);const parsed=JSON.parse(new TextDecoder().decode(b));if(!parsed?.model?.vocab||typeof parsed.model.vocab!=='object')throw Error('pack-integrity');return parsed.model.vocab;}
function validManifest(m){
 const ids=Object.keys(VOICE_SHA);
 return m?.modelSha256===MODEL_SHA&&m.modelBytes===114261456&&m.sampleRate===24000&&Array.isArray(m.chunks)&&m.chunks.length===6&&
   m.chunks.every((x,i)=>x.name==='model-'+String(i).padStart(2,'0')+'.bin'&&x.bytes===(i<5?20*1024*1024:114261456-5*20*1024*1024)&&x.sha256===CHUNK_SHA[i])&&
   Array.isArray(m.voices)&&m.voices.length===ids.length&&m.voices.every((v,i)=>v.id===ids[i]&&VOICE_SHA[v.id]===v.sha256&&v.bytes===522240);
}
async function getManifest(){
 if(validManifest(manifest))return manifest;
 const cached=await dbOp('readonly','get',MANIFEST_KEY);
 if(validManifest(cached)){manifest=cached;return manifest;}
 const r=await fetch(new URL('pack/manifest.json',import.meta.url),{cache:'no-cache'});
 if(!r.ok)throw Error('pack-fetch');
 const current=await r.json();if(!validManifest(current))throw Error('pack-integrity');
 await dbOp('readwrite','put',MANIFEST_KEY,current);manifest=current;return manifest;
}
async function load(){
 if(session)return;
 if(loading)return loading;
 loading=(async()=>{
  manifest=await getManifest();
  vocab=await readVocab();
  const total=manifest.modelBytes;const model=new Uint8Array(total);let pos=0;postMessage({kind:'progress',bytes:0,total});
  for(const item of manifest.chunks){const b=await bytes('pack/'+item.name,item,(n,source)=>postMessage({kind:'progress',bytes:pos+n,total,source}));model.set(b,pos);pos+=b.byteLength;postMessage({kind:'progress',bytes:pos,total});}
  if(pos!==total)throw Error('pack-length');
  postMessage({kind:'initializing',bytes:pos,total});
  try{session=await ort.InferenceSession.create(model,{executionProviders:['wasm']});}catch(_){throw Error('engine-init');}
  postMessage({kind:'ready',threads:ort.env.wasm.numThreads});
 })();
 try{await loading;}finally{loading=null;}
}
async function speak(message){
 if(busy)throw Error('busy');busy=true;
 try{
  await load();
  const voice=manifest.voices.find(x=>x.id===message.voice);if(!voice)throw Error('unknown-voice');
  if(!voiceCache.has(voice.id)){const b=await bytes('voices/'+voice.id+'.bin',voice);voiceCache.set(voice.id,new Float32Array(b.buffer));}
  const tokens=[0,...[...phonemizeMandarin(String(message.text))].map(x=>{if(!(x in vocab))throw Error('unknown-phoneme');return vocab[x];}),0];
  if(tokens.length>200)throw Error('sentence-too-long');
  const offset=Math.min(Math.max(tokens.length-2,0),509)*256;
  const style=voiceCache.get(voice.id).slice(offset,offset+256);
  const t=performance.now();
  const output=await session.run({tokens:new ort.Tensor('int64',BigInt64Array.from(tokens,BigInt),[1,tokens.length]),style:new ort.Tensor('float32',style,[1,256]),speed:new ort.Tensor('float32',Float32Array.of(Math.max(.5,Math.min(2,Number(message.speed)||1))),[1])});
  const pcm=Float32Array.from(output[session.outputNames[0]].data);
  let power=0;for(const x of pcm){if(!Number.isFinite(x))throw Error('nonfinite-audio');power+=x*x;}
  const rms=Math.sqrt(power/pcm.length);if(!pcm.length||rms<1e-5)throw Error('silent-audio');
  postMessage({kind:'audio',voice:voice.id,pcm,sampleRate:manifest.sampleRate,ms:Math.round(performance.now()-t),rms},[pcm.buffer]);
 }finally{busy=false;}
}
// Explicit installation is user-initiated; it does not create AudioContext
// or synthesize speech. Each verified model/voice chunk is kept in the same
// public versioned database as normal playback. Closing the page cancels.
async function prepare(){
 if(busy)throw Error('busy');busy=true;
 try{
  const m=await getManifest(),total=m.modelBytes+m.voices.reduce((n,v)=>n+v.bytes,0)+VOCAB_ITEM.bytes;let pos=0;
  postMessage({kind:'progress',bytes:0,total});
  // Each exact model chunk and each voice embedding has a pinned digest.
  // Verifying every pinned piece and length proves the complete concatenation
  // without allocating the full 114 MiB model or an inference session.
  for(const item of m.chunks){await bytes('pack/'+item.name,item,(n,source)=>postMessage({kind:'progress',bytes:pos+n,total,source}));pos+=item.bytes;postMessage({kind:'progress',bytes:pos,total});}
  vocab=await readVocab((n,source)=>postMessage({kind:'progress',bytes:pos+n,total,source}));pos+=VOCAB_ITEM.bytes;postMessage({kind:'progress',bytes:pos,total});
  let count=0;
  for(const voice of m.voices){await bytes('voices/'+voice.id+'.bin',voice,(n,source)=>postMessage({kind:'progress',bytes:pos+n,total,source}));pos+=voice.bytes;postMessage({kind:'progress',bytes:pos,total});postMessage({kind:'voice-progress',count:++count,total:m.voices.length,bytes:pos,modelTotal:total});}
  if(pos!==total)throw Error('pack-length');
  postMessage({kind:'installed',verified:true});
 }finally{busy=false;}
}
async function status(){
 // getKey checks existence without materializing the 114 MiB payload; the
 // full hash check still runs on installation/playback before any use.
 let count=0;for(let i=0;i<CHUNK_SHA.length;i++){const name='model-'+String(i).padStart(2,'0')+'.bin',key=new URL('pack/'+name,import.meta.url).href+'#'+CHUNK_SHA[i];if(await dbOp('readonly','getKey',key)!==undefined)count++;}
 let v=0;for(const id of Object.keys(VOICE_SHA)){const key=new URL('voices/'+id+'.bin',import.meta.url).href+'#'+VOICE_SHA[id];if(await dbOp('readonly','getKey',key)!==undefined)v++;}
 const metadata=validManifest(await dbOp('readonly','get',MANIFEST_KEY))&&await dbOp('readonly','getKey',new URL('phoneme-vocab.json',import.meta.url).href+'#'+VOCAB_ITEM.sha256)!==undefined;
 postMessage({kind:'status',chunks:count,voices:v,metadata,installed:count===6&&v===Object.keys(VOICE_SHA).length&&metadata});
}
self.onmessage=async e=>{try{if(e.data.action==='speak')await speak(e.data);else if(e.data.action==='load')await load();else if(e.data.action==='prepare')await prepare();else if(e.data.action==='status')await status();else throw Error('invalid-action');}catch(error){postMessage({kind:'error',reason:String(error.message||'failed')});}};
