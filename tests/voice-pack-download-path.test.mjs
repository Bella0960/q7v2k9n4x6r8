import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const zh=read('shared/voice-pack/engine-worker.mjs'),foreign=read('shared/foreign-voice-pack/foreign-engine.mjs'),client=read('shared/js/builtin-role-speech.js');
const sha=b=>createHash('sha256').update(b).digest('hex');
const section=(source,from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert.ok(a>=0&&b>a);return source.slice(a,b);};

test('Mandarin download verifies every exact asset and metadata without loading a synthesis session',async()=>{
 const visited=[],events=[];let failed=false;
 const model={modelBytes:17,chunks:[{name:'model-00.bin',bytes:10},{name:'model-01.bin',bytes:7}],voices:[{id:'m1',bytes:3},{id:'f1',bytes:4}]};
 const source=section(zh,'async function prepare(){','async function status(){');
 const context={getManifest:async()=>model,VOCAB_ITEM:{bytes:2},readVocab:async f=>{visited.push('vocab');f(2);return {};},postMessage:m=>events.push(m),bytes:async(path,item,f)=>{visited.push(path);if(failed&&path.includes('f1'))throw Error('pack-integrity');f(item.bytes);return new Uint8Array(item.bytes);},load(){throw Error('download must not initialize ONNX');},ort:{InferenceSession:{create(){throw Error('must not run');}}}};
 const p=runInNewContext('let busy=false,vocab=null;'+source+'\nprepare',context);
 await p();
 assert.deepEqual(visited,['pack/model-00.bin','pack/model-01.bin','vocab','voices/m1.bin','voices/f1.bin']);
 assert.equal(events.at(-1).kind,'installed');assert.equal(events.at(-1).verified,true);
 assert.equal(events.filter(x=>x.kind==='progress').at(-1).bytes,26);
 assert.equal(events.filter(x=>x.kind==='progress').at(-1).total,26);
 assert.ok(!events.some(x=>['initializing','ready','audio'].includes(x.kind)));
 failed=true;events.length=0;
 await assert.rejects(p(),/pack-integrity/);assert.ok(!events.some(x=>x.kind==='installed'));
 failed=false;await p();assert.equal(events.at(-1).verified,true,'retry after failed verification remains possible');
});
test('foreign download verifies each complete file digest and does not initialize ONNX sessions',async()=>{
 const events=[],visited=[];let corrupt=false;
 const assets=[[Uint8Array.of(1,2),Uint8Array.of(3)],[Uint8Array.of(4,5)]];
 const files=assets.map((chunks,i)=>({name:'f'+i,bytes:chunks.reduce((n,b)=>n+b.length,0),sha256:sha(Buffer.concat(chunks.map(x=>Buffer.from(x)))),chunks:chunks.map((b,j)=>({name:i+':'+j,bytes:b.length}))}));
 const src=section(foreign,'async function verifiedFile(f,tracker){','async function load(){');
 const context={manifest:async()=>({files}),TOTAL:5,postMessage:m=>events.push(m),sha:async b=>sha(b),chunk:async(c,f)=>{visited.push(c.name);const [i,j]=c.name.split(':').map(Number);const b=Uint8Array.from(assets[i][j]);if(corrupt&&i===1)b[0]^=255;f(b.length);return b;},load(){throw Error('download must not initialize ONNX');},ort:{InferenceSession:{create(){throw Error('must not run');}}},Uint8Array};
 const p=runInNewContext('let busy=false;'+src+'\nprepare',context);
 await p();assert.deepEqual(visited,['0:0','0:1','1:0']);assert.equal(events.at(-1).verified,true);
 assert.equal(events.filter(x=>x.kind==='progress').at(-1).bytes,5);
 assert.ok(!events.some(x=>['initializing','ready','audio'].includes(x.kind)));
 corrupt=true;events.length=0;await assert.rejects(p(),/pack-integrity/);assert.ok(!events.some(x=>x.kind==='installed'));
 corrupt=false;await p();assert.equal(events.at(-1).kind,'installed');
});
test('cached Mandarin manifest still validates pinned fields and all distinct voices, vocabulary digest matches the shipped asset',()=>{
 const constants=section(zh,'const MODEL_SHA=','const hex=');
 const valid=section(zh,'function validManifest(m){','async function getManifest(){');
 const fixture=runInNewContext(constants+valid+'\n({valid:validManifest,model:MODEL_SHA,chunks:CHUNK_SHA,voices:VOICE_SHA})',{});
 const m={modelSha256:fixture.model,modelBytes:114203914,sampleRate:24000,chunks:Array.from(fixture.chunks,(sha256,i)=>({name:'model-'+String(i).padStart(2,'0')+'.bin',bytes:i<5?20*1024*1024:114203914-5*20*1024*1024,sha256})),voices:Object.entries(fixture.voices).map(([id,sha256])=>({id,sha256,bytes:522240}))};
 assert.equal(fixture.valid(m),true);
 assert.equal(fixture.valid({...m,voices:Array.from({length:12},()=>m.voices[0])}),false);
 assert.equal(fixture.valid({...m,sampleRate:48000}),false);
 const digest=zh.match(/VOCAB_ITEM=\{bytes:(\d+),sha256:'([a-f0-9]+)'\}/);assert.ok(digest);
 const vocab=read('shared/voice-pack/phoneme-vocab.json');
 assert.equal(Buffer.byteLength(vocab),Number(digest[1]));assert.equal(sha(vocab),digest[2]);
});
function clientFixture(){
 const workers=[],states=[];let contexts=0;
 class Worker{constructor(){workers.push(this);}postMessage(m){this.sent=m;}terminate(){this.terminated=true;}emit(data){this.onmessage?.({data});}}
 class AudioContext{constructor(){contexts++;this.state='running';this.destination={};}createGain(){return {gain:{value:0},connect(){}};}createBiquadFilter(){return {gain:{value:0},frequency:{value:0},connect(){}};}resume(){return Promise.resolve();}close(){}}
 const document={hidden:false,addEventListener(){}};
 const window={Worker,AudioContext,document,WebAssembly,BigInt,crypto:{subtle:{}},clearTimeout(){},setTimeout(){return 1;},addEventListener(){},console};
 runInNewContext(client,{window,console});const api=window.MaoBuiltinSpeech,observe=(state,message,info)=>states.push({state,message,info});
 return {api,workers,states,observe,contexts:()=>contexts};
}
test('download success requires explicit complete verification and does not create AudioContext',()=>{
 const f=clientFixture();assert.equal(f.api.prepare({onState:f.observe}),true);
 const worker=f.workers.at(-1);assert.equal(worker.sent.action,'prepare');assert.equal(f.contexts(),0);
 worker.emit({kind:'progress',bytes:20,total:20});
 assert.match(f.states.at(-1).message,/100%.*校验中/);
 assert.equal(f.states.at(-1).state,'pending');
 worker.emit({kind:'installed'});assert.equal(f.states.at(-1).state,'error');assert.match(f.states.at(-1).message,/完整校验/);
 assert.equal(f.api.prepare({onState:f.observe}),true);f.workers.at(-1).emit({kind:'installed',verified:true});
 assert.equal(f.states.at(-1).state,'installed');assert.match(f.states.at(-1).message,/首次试听需初始化/);assert.equal(f.contexts(),0);
});
test('first playback initialization is distinct from downloading/playing and failure retains cached resources for retry',async()=>{
 const f=clientFixture(); const voice=f.api.voices().find(v=>v.lang==='zh-CN');
 assert.equal(f.api.speak('你好',{voice:{uri:voice.voiceURI},onState:f.observe}),true);
 await new Promise(r=>setImmediate(r));const worker=f.workers.at(-1);
 assert.equal(worker.sent.action,'speak');assert.equal(f.contexts(),1);
 worker.emit({kind:'initializing'});assert.equal(f.states.at(-1).state,'pending');assert.match(f.states.at(-1).message,/初始化本机引擎/);
 worker.emit({kind:'error',reason:'engine-init'});assert.equal(f.states.at(-1).state,'error');assert.match(f.states.at(-1).message,/已校验的资源仍保留.*重试/);
 assert.ok(worker.terminated);assert.equal(f.api.speak('你好',{voice:{uri:voice.voiceURI},onState:f.observe}),true);
 await new Promise(r=>setImmediate(r));assert.equal(f.workers.at(-1).sent.action,'speak');
 assert.ok(!f.states.some(s=>s.state==='playing'),'no fake playback success without PCM');
});
