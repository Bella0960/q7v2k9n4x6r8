import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../shared/js/phone/chat-regex-policy.js',import.meta.url),'utf8');const window={};vm.runInNewContext(source,{window});const policy=window.ChatRegexPolicy;
const rule=(pattern,replacement='OK',more={})=>({name:'fixture',enabled:true,pattern,replacement,...more});
test('dangerous nested quantifiers, lookaround, repeated groups and overlapping repeats fail promptly without losing text',()=>{
 const original='a'.repeat(34)+'!';const start=performance.now();
 for(const pattern of ['^(a+)+$','(a|aa)+$','(a*)*b','a+a+b','(?<=a)b','(a)\\1','(foo){2}','a{1,32}a*']){
  const d=policy.applyTextDetailed(original,[rule(pattern)]);assert.equal(d.text,original);assert.equal(d.skipped.length,1,pattern);assert.equal(policy.validateRule(rule(pattern)).ok,false,pattern);
 }
 assert.ok(performance.now()-start<200,'unsafe cases never reach RegExp execution');
});
test('ordinary literal, safe capture and a single variable atom continue preserving their semantics',()=>{
 assert.equal(policy.applyText('你好\n你好',[rule('你好','您好')]),'您好\n您好');
 assert.equal(policy.applyText('ID 1234',[rule('(\\d{4})','[$1]')]),'ID [1234]');
 assert.equal(policy.applyText('a   b',[rule('\\s+',' ')]),'a b');
 assert.equal(policy.applyText('one two',[rule('one|two','yes')]),'yes yes');
});
test('large input does not truncate, unsafe saved data remains byte identical and is not sent to prompt',()=>{
 const old=[rule('^(a+)+$'),rule('a+','Z')];const raw=JSON.stringify(old);const storage={getItem:()=>raw};
 const huge='a'.repeat(100000)+'!';const d=policy.applyTextDetailed(huge,old);assert.equal(d.text,huge);assert.equal(d.skipped.length,2);assert.equal(storage.getItem(),raw);assert.ok(!policy.buildSystemRules(storage).includes('^(a+)+$'));
 assert.equal(policy.validateRule(rule('a',"$'" )).ok,false);
});
test('exact built-ins stay compatible, and unclosed repeated XML is linear',()=>{
 const built=(id,pattern,replacement)=>rule(pattern,replacement,{id,builtin:true});
 assert.equal(policy.applyText('```json\n x \n```',[built('r_builtin_codeblock','^```(?:json)?\\s*([\\s\\S]*?)\\s*```$','$1')]),'x');
 assert.equal(policy.applyText('before<output>a\nb</output>after',[built('r_builtin_xml','<output>([\\s\\S]*?)</output>','$1')]),'beforea\nbafter');
 const many='<output>'.repeat(100000);const t=performance.now();assert.equal(policy.applyText(many,[built('r_builtin_xml','<output>([\\s\\S]*?)</output>','$1')]),many);assert.ok(performance.now()-t<300);
 assert.equal(policy.applyText('{a} {b}',[built('r_builtin_missingcomma','\\}\\s*\\{','},{')]),'{a},{b}');
 assert.equal(policy.applyText('not JSON } {',[built('r_builtin_missingcomma','\\}\\s*\\{','},{')]),'not JSON } {');
 assert.equal(policy.applyText('aaaa!',[built('r_builtin_xml','^(a+)+$','OK')]),'aaaa!');
});
