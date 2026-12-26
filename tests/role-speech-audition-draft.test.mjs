import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../shared/js/local-role-speech.js',import.meta.url),'utf8');
function fixture(){
 const events=new Map(),saved=new Map(),spoken=[],builtin=[],paid=[],states=[];let cancel=0;
 const os={localService:true,voiceURI:'os:local',name:'系统本机',lang:'zh-CN'};
 const remote={localService:false,voiceURI:'os:remote',name:'远程',lang:'zh-CN'};
 const voice={voiceURI:'mao-builtin-zh-v1:zm_010',name:'中文男声 01',lang:'zh-CN'};
 const doc={hidden:false,querySelector:()=>({content:'MAO-ABCDEFGHIJKL'}),addEventListener:(event,callback)=>events.set(event,callback)};
 const window={
  __MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'MAO-ABCDEFGHIJKL'},
  location:{hostname:'fixture.invalid'},document:doc,navigator:{userActivation:{isActive:true}},
  localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v))},
  speechSynthesis:{getVoices:()=>[os,remote],speak:u=>spoken.push(u),cancel(){cancel++;}},
  SpeechSynthesisUtterance:function(text){this.text=text;},
  MaoBuiltinSpeech:{voices:()=>[voice],compatible:()=>true,speak:(text,o)=>{builtin.push({text,o});return true;},stop(){}},
  MaomaoTTS:{isConfigured:()=>true,speak:(text,o)=>{paid.push({text,o});return Promise.resolve();},stop(){}},
  setTimeout:()=>1,clearTimeout(){},addEventListener(){}
 };
 runInNewContext(source,{window});
 const api=window.MaoRoleSpeech, identity=v=>api.identity(v), option={onState:(s,m)=>states.push({s,m})};
 return {api,identity,os,remote,voice,spoken,builtin,paid,states,option,doc,events,cancel:()=>cancel};
}
test('free local audition uses exact unsaved draft, never previous saved MiniMax mode',()=>{
 const f=fixture(); f.api.save('a',{mode:'minimax'});
 assert.equal(f.api.audition('a','你好，我选择免费试听。',{mode:'local',voice:f.identity(f.os),pitch:.85,rate:1.24,volume:.66},f.option),true);
 assert.equal(f.paid.length,0);assert.equal(f.builtin.length,0);assert.equal(f.spoken.length,1);
 const u=f.spoken[0]; assert.deepEqual([u.voice.voiceURI,u.lang,u.pitch,u.rate,u.volume,u.text],['os:local','zh-CN',.85,1.24,.66,'你好，我选择免费试听。']);
 assert.equal(f.api.read('a').mode,'minimax');assert.equal(f.api.read('b').mode,'off');
});
test('builtin free audition and off/missing selection cannot fall back to a stored provider',()=>{
 const f=fixture(); f.api.save('a',{mode:'minimax'});
 assert.equal(f.api.audition('a','你好',{mode:'builtin',voice:f.identity(f.voice),pitch:.94,rate:.9,volume:.98,pause:.26,brightness:-1.5},f.option),true);
 assert.equal(f.paid.length,0);assert.equal(f.builtin.length,1);
 assert.equal(f.builtin[0].text,'你好');assert.equal(f.builtin[0].o.voice.uri,f.voice.voiceURI);
 assert.equal(f.api.read('a').mode,'minimax');
 f.api.stop();
 assert.equal(f.api.audition('a','不应播',{mode:'off'},f.option),false);
 assert.match(f.states.at(-1).m,/已关闭播放/);
 assert.equal(f.api.audition('a','不应播',{mode:'local'},f.option),false);
 assert.match(f.states.at(-1).m,/重新选择/);
 assert.equal(f.api.audition('a','远程不得自动使用',{mode:'local',voice:f.identity(f.remote)},f.option),false);
 assert.equal(f.paid.length,0);assert.equal(f.spoken.length,0);
});
test('only an explicit saved MiniMax draft may invoke its existing configured path (stubbed)',()=>{
 const f=fixture();f.api.save('a',{mode:'local',voice:f.identity(f.os)});
 assert.equal(f.api.audition('a','不应拨云端',{mode:'minimax'},f.option),false);
 assert.match(f.states.at(-1).m,/请先保存/);
 assert.equal(f.paid.length,0);assert.equal(f.spoken.length,0);
 f.api.save('a',{mode:'minimax'});
 assert.equal(f.api.speak('a','不得串到云端',{expectedMode:'local',...f.option}),false);
 assert.equal(f.paid.length,0);
 assert.equal(f.api.audition('a','已明确选择的合成测试',{mode:'minimax'},f.option),true);
 assert.equal(f.paid.length,1);assert.equal(f.paid[0].text,'已明确选择的合成测试');
});
test('a user-activated local draft needs no prior saved role binding and does not persist it',()=>{
 const f=fixture();
 assert.equal(f.api.read('a').mode,'off');
 assert.equal(f.api.audition('a','输入什么就试听什么',{mode:'local',voice:f.identity(f.os)},f.option),true);
 assert.equal(f.spoken[0].text,'输入什么就试听什么');
 assert.equal(f.api.read('a').mode,'off');
 assert.equal(f.paid.length,0);
});

test('only an unchanged saved local background preference survives hiding; unsaved free preview remains foreground-only',()=>{
 const f=fixture(),draft={mode:'local',voice:f.identity(f.os),background:true};
 f.api.save('a',draft);
 const anchor={};
 assert.equal(f.api.audition('a','保存的原声线',draft,{...f.option,anchor}),true);
 f.spoken[0].onstart();f.doc.hidden=true;f.events.get('visibilitychange')();
 assert.equal(f.api.isActive(anchor),true);assert.equal(f.cancel(),0);
 f.doc.hidden=false;f.api.stop();
 assert.equal(f.api.audition('a','不同的免费草稿',{...draft,rate:1.25},{...f.option,anchor}),true);
 f.spoken[1].onstart();f.doc.hidden=true;f.events.get('visibilitychange')();
 assert.equal(f.api.isActive(anchor),false);assert.equal(f.cancel(),2);
});
