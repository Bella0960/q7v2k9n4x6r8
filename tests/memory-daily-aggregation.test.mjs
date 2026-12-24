import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const win={};vm.runInNewContext(fs.readFileSync(new URL('../shared/js/phone/memory_recall.js',import.meta.url),'utf8'),{window:win});
const R=win.MemoryRecall;
const timestamp=(day,hour=12)=>new Date(2026,11,day,hour,0,0).getTime();
const input=(n,day,importance=3)=>({content:'用户和角色完成当天重要事项第'+n+'项，在约好的地点碰面并讨论了下一次需要解决的具体难题。',category:'plot',episodeAt:timestamp(day),importance,evidence:[{id:'source-'+n,date:timestamp(day)}]});
test('all batches from a calendar day create one pending narrative, preserve existing scoped records and days',()=>{
 const foreign={id:'foreign',accountId:'B',sourceRoleId:'x',content:'kept'};
 const legacy={id:'legacy',source:'turn-extraction',sourceTurnId:'123',sourceReplyIds:['x'],content:'Original extracted fact',status:'pending',sourceRoleId:'r'};
 const rows=[foreign,legacy];
 for(let i=0;i<150;i+=5) R.dailyUpsert(rows,Array.from({length:5},(_,j)=>input(i+j,22,i+j>140?5:2)),{accountId:'A',roleId:'r'});
 R.dailyUpsert(rows,[input(151,23,5)],{accountId:'A',roleId:'r'});
 assert.equal(rows.length,4);assert.deepEqual(rows.slice(0,2),[foreign,legacy]);
 const d=rows[2];assert.equal(d.episodeDay,'2026-12-22');
 assert.ok(d.content.length<=1000);assert.equal(d.dailyItems.length,120);assert.match(d.content,/第149项/);assert.match(d.content,/第14[1-8]项/);
 assert.equal(rows[3].episodeDay,'2026-12-23');
 const snapshot=JSON.stringify(rows);R.dailyUpsert(rows,[input(151,23,5)],{accountId:'A',roleId:'r'});assert.equal(JSON.stringify(rows),snapshot);
});
test('approved/fixed summaries are not overwritten by pending additions; explicit approval coalesces separately',()=>{
 const list=[];const opts={roleId:'r',accountId:'A'};
 R.dailyUpsert(list,[input(1,22)],opts);list[0].status='confirmed';
 const approved=JSON.stringify(list[0]);
 R.dailyUpsert(list,[input(2,22)],opts);
 assert.equal(JSON.stringify(list[0]),approved);
 assert.equal(list[1].status,'pending');assert.equal(list.length,2);
 list[1].status='confirmed';R.dailyCollapseApproved(list,'r','A','2026-12-22');
 assert.equal(list[0].status,'confirmed');assert.ok(list[0].content.includes('第1项'));assert.ok(list[0].content.includes('第2项'));
 assert.equal(list[1].hiddenInV21,true);
 list[0].status='fixed';const fixed=JSON.stringify(list[0]);R.dailyUpsert(list,[input(3,22)],opts);assert.equal(JSON.stringify(list[0]),fixed);
});
test('missing dates stay undated and private/other-role facts cannot suppress real additions',()=>{
 const list=[{content:input(1,22).content,accountId:'other'},{content:input(1,22).content,hidden:true}];
 R.dailyUpsert(list,[{...input(1,22),episodeAt:null}],{roleId:'r',accountId:'A'});
 assert.equal(list.at(-1).episodeDay,'undated');assert.equal(list.at(-1).episodeAt,null);
});
test('approval does not silently promote undisplayed candidate facts, later reviewed details are query-recallable',()=>{
 const opts={roleId:'r',accountId:'A'},list=[];
 const facts=Array.from({length:25},(_,i)=>input(i,22,3));
 R.dailyUpsert(list,facts,opts);
 const pending=list[0],shown=R.dailyCompose(pending.dailyItems).items.map(x=>x.content);
 pending.status='confirmed';R.dailyApprove(pending);
 assert.equal(pending.dailyItems.length,shown.length);
 assert.ok(pending.dailyItems.every(x=>shown.includes(x.content)));
 assert.equal(pending.dailyEvidenceItems.length,25);
 const forgotten=facts.find(x=>!shown.includes(x.content));
 assert.ok(!R.dailyRecallText(pending,forgotten.content).includes(forgotten.content));
 // The user subsequently reviews another pending day supplement.
 const late={...input(999,22,5),content:'双方明确约定去参观巴黎卢浮宫的特别展厅，已经确定周末出门但尚未购票。'};
 R.dailyUpsert(list,[late],opts);
 list[1].status='confirmed';R.dailyApprove(list[1]);R.dailyCollapseApproved(list,'r','A','2026-12-22');
 assert.match(R.dailyRecallText(list[0],'卢浮宫展厅'),/卢浮宫/);
});
test('serialized budget handles long and escaped messages, and preserves marked source tail',()=>{
 const raw='开头事件'+('\u0001'.repeat(4300))+'最后重要的约定';
 const projection=R.dailyEvidenceProjection(raw);
 assert.equal(projection.partial,true);
 assert.match(projection.text,/开头事件/);assert.match(projection.text,/最后重要的约定/);
 assert.ok(R.dailyEvidenceBudget([{text:projection.text}]));
 const rows=Array.from({length:30},()=>({text:'长'.repeat(910)}));
 assert.equal(R.dailyEvidenceBudget(rows),false);
 assert.equal(R.dailyEvidenceBudget(rows.slice(0,10)),true);
});
test('same wording on different days retains repeated events but stable facts dedupe',()=>{
 const list=[],opts={roleId:'r',accountId:'A'};
 const event=input(1,22);
 R.dailyUpsert(list,[event],opts);
 R.dailyUpsert(list,[{...event,episodeAt:timestamp(23)}],opts);
 assert.equal(list.length,2);
 const fact={...input(777,22),memoryType:'fact',category:'detail'};
 R.dailyUpsert(list,[fact],opts);
 R.dailyUpsert(list,[{...fact,episodeAt:timestamp(24)}],opts);
 assert.equal(list.length,2);
});
