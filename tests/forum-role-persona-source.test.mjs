import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../forum/forum.html',import.meta.url),'utf8');
const start=html.indexOf('function forumRoleId('),end=html.indexOf('function buildGeneratedRolePost(',start);
assert.ok(start>=0&&end>start);
const {forumRoleId,forumRoleBio}=runInNewContext(html.slice(start,end)+'\n({forumRoleId,forumRoleBio});');
test('forum reads complete canonical persona and tone without flattening or using stale descriptions',()=>{
 const persona='身份：男性\n职业：图书管理员\n'+'完整设定。'.repeat(650);
 const result=forumRoleBio({persona,tone:'平静、简短',description:'旧资料'});
 assert.ok(result.includes(persona));
 assert.ok(result.includes('平静、简短'));
 assert.ok(!result.includes('旧资料'));
 assert.ok(result.length>1800);
 assert.equal(forumRoleBio({prompt:'旧版人设',speechStyle:'旧版语气'}),'旧版人设\n\n【表达语气】\n旧版语气');
});
test('forum requires a stable author id and checks current profile before dispatch and commit',()=>{
 assert.equal(forumRoleId({name:'同名'}),'');
 assert.equal(forumRoleId({id:'A',name:'同名'}),'A');
 assert.match(html,/requested\.every\(profileStillCurrent\)/);
 assert.match(html,/!request\|\|!profileStillCurrent\(request\)/);
 assert.match(html,/PhoneAPI\.validateMessages\(\[\{role:'system',content:systemPrompt\},\{role:'user',content:prompt\}\]\)\.ok/);
});
