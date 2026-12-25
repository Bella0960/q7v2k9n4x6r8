import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const engineSource=readFileSync(new URL('../encounter/encounter-engine.js',import.meta.url),'utf8');
const manager=readFileSync(new URL('../worldbook/characters/js/characters-manager.js',import.meta.url),'utf8');
const page=readFileSync(new URL('../worldbook/characters/characters.html',import.meta.url),'utf8');
const win={};vm.runInNewContext(engineSource,{window:win});
const {parsePersonaExpansion,mergePersonaExpansion}=win.MAOMAOEncounter;
const reply=JSON.stringify({persona:'幼时在书院求学，习惯晨起临帖。',tone:'称呼对方为阁下，语句简短。',appearance:'乌发束玉冠，眉眼清秀。'});
test('structured or ordinary text works, malformed structured output never overwrites facts',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(parsePersonaExpansion(reply))),JSON.parse(reply));
 assert.equal(parsePersonaExpansion('\x60\x60\x60json\n'+reply+'\n\x60\x60\x60').persona,JSON.parse(reply).persona);
 assert.equal(parsePersonaExpansion('有一段真实细节。').persona,'有一段真实细节。');
 assert.equal(parsePersonaExpansion(''),null);assert.equal(parsePersonaExpansion('{broken'),null);assert.equal(parsePersonaExpansion('{"tone":"only"}'),null);
 const d=parsePersonaExpansion(JSON.stringify({persona:'正文',tone:'说'.repeat(1500),appearance:'发'.repeat(2000)}));assert.equal(d.tone.length,1200);assert.equal(d.appearance.length,1600);
});
test('expansion appends original facts, fills blanks, retains manual or concurrent edits',()=>{
 const d=parsePersonaExpansion(reply);
 const original={persona:'基本资料：沈知序，25岁，古代书生。',tone:'初次见面。',appearance:''};
 const result=mergePersonaExpansion(original,d,'初次见面。',{tone:true,appearance:true});
 assert.ok(result.persona.startsWith(original.persona+'\n\n'));assert.ok(result.tone.startsWith(original.tone+'\n\n'));assert.equal(result.appearance,d.appearance);
 const manual=mergePersonaExpansion({persona:original.persona,tone:'我手写的语气',appearance:'白发绿眼'},d,'初次见面。',{tone:true,appearance:true});
 assert.equal(manual.tone,'我手写的语气');assert.equal(manual.appearance,'白发绿眼');
 const changed=mergePersonaExpansion({persona:'我新改的内容',tone:'',appearance:''},d,'',{tone:false,appearance:false});
 assert.equal(changed.tone,'');assert.equal(changed.appearance,'');assert.ok(changed.persona.startsWith('我新改的内容'));
 assert.equal(mergePersonaExpansion(result,d,'初次见面。',{tone:true,appearance:true}).persona,result.persona);
});
test('profile source preserves structured age, original voice, generation and original entry IDs',()=>{
 assert.match(manager,/Number\.isFinite\(card\.age\).*\{ age: card\.age \}/);
 assert.match(manager,/quote: card\.quote \|\| '', generationProfile: card\.generationProfile/);
 assert.equal((manager.match(/if \(action === 'avatar-autonomy'\)/g)||[]).length,1);
 const pos=page.indexOf('id="btnExpandEncounterPersona"');assert.ok(pos>page.indexOf('id="editRolePersona"')&&pos<page.indexOf('id="editRoleTone"'));
 assert.equal((page.match(/id="btnExpandEncounterPersona"/g)||[]).length,1);
});
test('actual click handler uses one explicit call, preserves role and drafts, refuses stale account',async()=>{
 const start=manager.indexOf("document.getElementById('btnExpandEncounterPersona').addEventListener('click', async function () {");
 const end=manager.indexOf('// MAOMAO 自有格式',start);assert.ok(start>=0&&end>start);
 const code=manager.slice(start,end);
 const fields={editRoleId:{value:''},editRolePersona:{value:'基础资料：书生，25岁。'},editRoleTone:{value:'初次见面。'},editRoleAppearance:{value:''},editRoleName:{value:'沈知序'},editorView:{classList:{contains:()=>false}},btnExpandEncounterPersona:{addEventListener(_event,fn){this.click=fn;}}};
 let calls=0,saved=0,approved=false,switched=false,request;const card={id:'enc_testcard',name:'沈知序',age:25,era:'架空古代',job:'书生',quote:'初次见面。'};
 const window={MAOMAOEncounter:{parsePersonaExpansion,mergePersonaExpansion,getCandidates:()=>({ok:true,value:[card]}),verifyLiveAccountContext:async()=>({ok:true,value:{id:'account-a'}}),checkAccountScope:()=>({ok:true,value:{id:switched?'account-b':'account-a'}})},PhoneAPI:{complete:async req=>{calls++;request=req;return reply}}};
 const context=vm.createContext({document:{getElementById:id=>fields[id]},window,activeEncounterDraftId:card.id,roleStoreReadError:false,persistEditorDraft:()=>{saved++;return true},setSaveStatus:()=>{},confirm:()=>approved,getRoleById:()=>null});
 vm.runInContext(code,context);
 await fields.btnExpandEncounterPersona.click.call(fields.btnExpandEncounterPersona);assert.equal(calls,0);
 approved=true;await fields.btnExpandEncounterPersona.click.call(fields.btnExpandEncounterPersona);assert.equal(calls,1);assert.match(request.user,/age：25/);assert.match(request.user,/era：架空古代/);assert.ok(fields.editRolePersona.value.startsWith('基础资料：书生，25岁。'));assert.match(fields.editRoleTone.value,/阁下/);assert.match(fields.editRoleAppearance.value,/玉冠/);assert.ok(saved>=2);
 fields.editRolePersona.value='新账号原文';switched=true;await fields.btnExpandEncounterPersona.click.call(fields.btnExpandEncounterPersona);assert.equal(fields.editRolePersona.value,'新账号原文');
});
