import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../encounter/encounter-engine.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../encounter/encounter.html',import.meta.url),'utf8');
function fresh(seed=982451653){
 const values=new Map();
 const localStorage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
 const window={location:{hostname:'localhost'},localStorage,crypto:{getRandomValues(a){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[0]=seed;return a;}}};
 const ctx=vm.createContext({window});vm.runInContext(source,ctx);
 return {engine:window.MAOMAOEncounter,values};
}
function pick(engine){const card=engine.generate();assert.equal(card.ok,true,card.error);return card.value}
test('historical and cultivation preferences are real selectable filters with broad original roles',()=>{
 assert.match(html,/'架空古代','修仙仙侠','东方幻想'/);
 for(const [era,needed] of [['架空古代',['将军','书生','御史','捕快','琴师','匠人','商行掌柜']],['修仙仙侠',['剑修','医修','丹修','符修','阵修','器修','散修','宗门弟子','魔修']]]){
  const {engine}=fresh();assert.equal(engine.savePreferences({world:era,gender:'男',type:'普通相遇'}).ok,true);
  const jobs=new Set(),traits=new Set(),objects=new Set(),fates=new Set(),names=new Set();
  for(let i=0;i<550;i++){
   const c=pick(engine);assert.equal(c.era,era);assert.equal(c.gender,'男');assert.ok(c.age>=21&&c.age<=39);assert.ok(!names.has(c.name));names.add(c.name);
   assert.equal(c.generationProfile,'historical-v3');assert.doesNotMatch(c.object+c.fate+c.quote,/咖啡店|公交卡|通勤|耳机|工作岗位|胶片/);
   assert.notEqual(c.job,'女官');jobs.add(c.job);traits.add(c.trait);objects.add(c.object);fates.add(c.fate);
   assert.ok(c.choices.every(ch=>engine.storyOpening(c,ch).includes(c.name)));
   assert.ok(engine.formatBrief(c).includes(c.job));
  }
  assert.ok(jobs.size>=35,era+' professions '+jobs.size);for(const job of needed)assert.ok(jobs.has(job),era+' missing '+job);
  assert.ok(traits.size>=10);assert.ok(objects.size>=12);assert.ok(fates.size>=10);
 }
});
test('ordinary draws keep modern people as majority and both new genres visibly represented',()=>{
 const {engine}=fresh(192837);const counts={};
 for(let i=0;i<1000;i++){const c=pick(engine);counts[c.era]=(counts[c.era]||0)+1}
 assert.ok(counts['现代都市']>=650&&counts['现代都市']<=850,JSON.stringify(counts));
 assert.ok(counts['架空古代']>=40&&counts['修仙仙侠']>=40,JSON.stringify(counts));
 assert.ok(Object.keys(counts).length>=7,JSON.stringify(counts));
});
test('masked/objects/blind/story and saved role profiles remain usable in each new world',()=>{
 for(const era of ['架空古代','修仙仙侠']){
  const {engine}=fresh();for(const type of ['以物识人','性格盲测','蒙面档案','命运分支']){
   assert.equal(engine.savePreferences({world:era,type,gender:'女'}).ok,true);const c=pick(engine);assert.equal(c.type,type);
   if(type==='以物识人'){const choices=engine.getObjectOptions(c);assert.equal(choices.length,3);assert.ok(choices.includes(c.job));}
   if(type==='性格盲测'){const choices=engine.getBlindOptions(c);assert.equal(choices.length,3);assert.ok(choices.includes(c.trait));}
   if(type==='蒙面档案')assert.equal(engine.getMaskedClues(c).length,3);
   assert.equal(engine.saveCandidate(c).ok,true);assert.equal(engine.getCandidates().value.find(item=>item.id===c.id).era,era);
  }
 }
});
test('legacy ancient cards still use their previous object choices and original saved story',()=>{
 const {engine}=fresh();const c={id:'enc_example',era:'架空古代',species:'人类',gender:'男',job:'将军',type:'以物识人',generationProfile:'expanded-v2',trait:'温柔克制',name:'沈知序',object:'一张从未寄出的明信片',choices:['留在熟悉的地方','踏上一段未知旅程']};
 const previous=['游医','将军','女官','书院先生','画师','镖师','古籍修复师','商行掌柜'];
 const options=engine.getObjectOptions(c);assert.equal(options.length,3);assert.ok(options.includes(c.job));assert.ok(options.every(x=>previous.includes(x)));
 assert.match(engine.storyOpening(c,c.choices[0]),/选择守住熟悉的生活/);
});
