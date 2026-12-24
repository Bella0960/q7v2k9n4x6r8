// Optional licensed model distribution. The worker gates every pack file.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const ARCHIVE='https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2', SHA='82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',DIR='sherpa-onnx-supertonic-3-tts-int8-2026-05-11',CHUNK=20*1024*1024;
const SOURCES=[
 ['duration_predictor.int8.onnx',3700147,'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'],
 ['text_encoder.int8.onnx',36416150,'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'],
 ['vector_estimator.int8.onnx',78400833,'20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd'],
 ['vocoder.int8.onnx',25991073,'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152'],
 ['tts.json',8253,'42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09'],
 ['unicode_indexer.bin',262144,'8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30'],
 ['voice.bin',517168,'67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8']
];
const hash=b=>createHash('sha256').update(b).digest('hex');
export function prepareForeignVoicePack(root){
 const cache=path.join(root,'.cache','mao-foreign-supertonic3'),archive=path.join(cache,'supertonic3-int8.tar.bz2'),out=path.join(cache,'prepared'),manifestPath=path.join(out,'manifest.json');
 fs.mkdirSync(cache,{recursive:true});
 if(!fs.existsSync(archive)||hash(fs.readFileSync(archive))!==SHA){
  const tmp=archive+'.'+process.pid+'.tmp';try{execFileSync('curl',['--fail','--location','--retry','1','--retry-max-time','180','--max-time','180','--output',tmp,ARCHIVE],{stdio:'inherit',timeout:370000});if(hash(fs.readFileSync(tmp))!==SHA)throw Error('Foreign voice archive integrity mismatch');fs.renameSync(tmp,archive);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 }
 if(!fs.existsSync(manifestPath)){
  const temp=path.join(cache,'extract-'+process.pid);fs.mkdirSync(temp,{recursive:true});fs.mkdirSync(out,{recursive:true});
  try{
   execFileSync('tar',['-xjf',archive,'-C',temp,...SOURCES.map(x=>DIR+'/'+x[0])],{timeout:90000});
   const files=[];
   for(const [name,bytes,sha256] of SOURCES){const b=fs.readFileSync(path.join(temp,DIR,name));if(b.length!==bytes||hash(b)!==sha256)throw Error('Foreign voice model integrity '+name);const chunks=[];for(let off=0,i=0;off<b.length;off+=CHUNK,i++){const v=b.subarray(off,off+CHUNK),file=name+'.'+i+'.bin';fs.writeFileSync(path.join(out,file),v);chunks.push({name:file,bytes:v.length,sha256:hash(v)});}files.push({name,bytes,sha256,chunks});}
   fs.writeFileSync(manifestPath,JSON.stringify({version:'supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323',files}));
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
 }
 const m=JSON.parse(fs.readFileSync(manifestPath,'utf8')),result=[['manifest.json',manifestPath]];
 if(m.files.length!==SOURCES.length)throw Error('Foreign pack manifest mismatch');
 m.files.forEach((f,i)=>{const [name,size,sha]=SOURCES[i];if(f.name!==name||f.bytes!==size||f.sha256!==sha)throw Error('Foreign pack wrong file');const h=createHash('sha256');let bytes=0;f.chunks.forEach((chunk,j)=>{if(chunk.name!==name+'.'+j+'.bin')throw Error('Wrong chunk name');const file=path.join(out,chunk.name),b=fs.readFileSync(file);if(b.length!==chunk.bytes||b.length>CHUNK||hash(b)!==chunk.sha256)throw Error('Foreign pack chunk mismatch');h.update(b);bytes+=b.length;result.push([chunk.name,file]);});if(bytes!==size||h.digest('hex')!==sha)throw Error('Foreign pack reconstructed digest mismatch');});return result;
}
