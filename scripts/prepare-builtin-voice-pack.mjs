// Build-only public voice assets; no user data, cloud inference, or provider keys.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const ARCHIVE_URL='https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2';
const ARCHIVE_SHA='259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c';
const MODEL_SHA='05d793700b0b507f760c183c0e39bdd6a97b43d32fdc7bf7b54a5179f1b11222';
const DIR='kokoro-int8-multi-lang-v1_1';
const CHUNK=20*1024*1024;
const VOICE_BYTES=522240;
const VOICES=[['zf_001',3],['zf_002',4],['zm_010',59],['zm_011',60],['zm_029',68],['zm_095',98],['zm_012',61],['zm_025',67],['zm_037',74],['zm_054',80],['zm_064',88],['zm_091',97]];
const MATCHING_VOICE_SHA=['0a89ec12bb93fb9c74077924daf02568baad64e1f869389f5aaee01a386035f8','452f96e1e3c20b14b228b5336a8d7e833b105f837d98ef53b4ddfce18eed39bf','73b088f7e0dc47adca4d6a642ee68843df90ff56ec2800c29d96609989d6de0a','ec4d7d934b9aa47e0e98e6ec802bb7b0a221be6f1b67d923d33b7082d9bbfe9f','ff78cb9f64d43fe6179c9479257775bea94dc31eade9362b0c630749025d8ecd','4d4dac7245ea4c4c4740137fca229932055e376aed2b1ad7cd0e3e3859a13b75','50d1986f71ea1a2b3ab1bfc0c95bedc59e8de45e650bc5bde87fd99ceb83cdfb','cbb4cd1df85b5dde4cf742c61d9b93e179574935c1162d06604bc4be6a8e990d','535ec47cb6ed66c203f61ace51eddbc7a13ecaca2458c1d8d5a928fb3db4b315','4f7aeb1627fa1d406bcc1a83e4eeb8b014509dca492dec0ae7dd4d0d1cdbe8b3','6e712d18758f2d8654c97fb274c23b5148dbafc1027ee6539446d4c8aff308cd','6ab4a21b702ec57161f48e350de3fa0b0bd1d13a890657398cfa21452d85a9b3'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFileSync(p);
function hashFile(p){return sha(read(p));}
function run(c,a,o={}){return execFileSync(c,a,{stdio:['ignore','pipe','inherit'],...o});}
function getArchive(cache){
 const dest=path.join(cache,'kokoro-int8-v1.1.tar.bz2');
 if(fs.existsSync(dest)&&hashFile(dest)===ARCHIVE_SHA)return dest;
 const tmp=dest+'.'+process.pid+'.tmp';
 try{
   run('curl',['--fail','--location','--retry','1','--retry-max-time','150','--max-time','150','--output',tmp,ARCHIVE_URL],{timeout:310000});
   if(hashFile(tmp)!==ARCHIVE_SHA)throw Error('Official voice archive hash mismatch');
   fs.renameSync(tmp,dest);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 return dest;
}
function getSource(archive,name,maxBuffer){return run('tar',['-xOf',archive,DIR+'/'+name],{maxBuffer,timeout:60000});}
export function prepareBuiltinVoicePack(projectRoot){
 const cache=path.join(projectRoot,'.cache','mao-builtin-voice-v1');
 const deps=path.join(projectRoot,'scripts','voice-runtime');
 fs.mkdirSync(cache,{recursive:true});
 // Install exact isolated runtime lock, not into the product npm dependency graph.
 const depHash=hashFile(path.join(deps,'package-lock.json'));
 const marker=path.join(cache,'runtime-lock.txt');
 const runtime=path.join(deps,'node_modules','onnxruntime-web','dist');
 if(!fs.existsSync(marker)||read(marker).toString()!==depHash||!fs.existsSync(path.join(runtime,'ort.wasm.bundle.min.mjs'))){
   run(process.platform==='win32'?'npm.cmd':'npm',['ci','--prefix',deps,'--ignore-scripts','--no-audit','--no-fund'],{timeout:180000});
   fs.writeFileSync(marker,depHash);
 }
 const archive=getArchive(cache);
 const out=path.join(cache,'prepared-'+MODEL_SHA.slice(0,12)+'-voices'+VOICES.length);const manifestPath=path.join(out,'pack','manifest.json');
 if(!fs.existsSync(manifestPath)){
  fs.mkdirSync(path.join(out,'pack'),{recursive:true});fs.mkdirSync(path.join(out,'voices'),{recursive:true});
  const model=getSource(archive,'model.int8.onnx',140*1024*1024);
  if(sha(model)!==MODEL_SHA)throw Error('Voice model integrity failure');
  const allVoices=getSource(archive,'voices.bin',60*1024*1024);
  if(allVoices.length!==103*VOICE_BYTES)throw Error('Voice embedding shape mismatch');
  const chunks=[];
  for(let i=0,offset=0;offset<model.length;i++,offset+=CHUNK){
    const b=model.subarray(offset,offset+CHUNK);const name='model-'+String(i).padStart(2,'0')+'.bin';
    fs.writeFileSync(path.join(out,'pack',name),b);chunks.push({name,bytes:b.length,sha256:sha(b)});
  }
  const voices=VOICES.map(([id,index])=>{
    const b=allVoices.subarray(index*VOICE_BYTES,(index+1)*VOICE_BYTES);fs.writeFileSync(path.join(out,'voices',id+'.bin'),b);
    return{id,bytes:b.length,sha256:sha(b)};
  });
  // Verify every exact upstream individual embedding.
  if(!voices.every((v,i)=>v.sha256===MATCHING_VOICE_SHA[i]))throw Error('Voice identity mismatch');
  fs.writeFileSync(manifestPath,JSON.stringify({modelBytes:model.length,modelSha256:MODEL_SHA,chunks,voices,sampleRate:24000},null,2));
 }
 const manifest=JSON.parse(read(manifestPath));
 if(manifest.modelSha256!==MODEL_SHA||manifest.voices.length!==VOICES.length)throw Error('Voice pack manifest mismatch');
 const files=[['pack/manifest.json',manifestPath]];
 const modelHash=createHash('sha256');let modelSize=0;
 manifest.chunks.forEach((c,i)=>{if(c.name!=='model-'+String(i).padStart(2,'0')+'.bin')throw Error('Voice chunk path invalid');const f=path.join(out,'pack',c.name);const bytes=read(f);if(bytes.length!==c.bytes||sha(bytes)!==c.sha256)throw Error('Voice chunk invalid');modelHash.update(bytes);modelSize+=bytes.length;files.push(['pack/'+c.name,f]);});
 if(modelHash.digest('hex')!==MODEL_SHA||modelSize!==114203914||manifest.modelBytes!==modelSize)throw Error('Voice pack does not match pinned model');
 manifest.voices.forEach((v,i)=>{if(v.id!==VOICES[i][0]||v.bytes!==VOICE_BYTES||v.sha256!==MATCHING_VOICE_SHA[i])throw Error('Voice identity invalid');const f=path.join(out,'voices',v.id+'.bin');if(hashFile(f)!==v.sha256)throw Error('Voice embedding invalid');files.push(['voices/'+v.id+'.bin',f]);});
 for(const n of ['ort.wasm.bundle.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']) files.push(['runtime/'+n,path.join(runtime,n)]);
 files.push(['runtime/pinyin-pro.mjs',path.join(deps,'node_modules','pinyin-pro','dist','index.mjs')]);
 return files;
}
