import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const raw=readFileSync(new URL('../worldbook/characters/js/characters-manager.js',import.meta.url),'utf8');
const start=raw.indexOf('function lifeRecordRows(events)'),end=raw.indexOf('function renderLifeView()',start);
assert.ok(start>=0&&end>start);
const {lifeRecordRows,resolveLifeRecord}=new Function(raw.slice(start,end)+'\nreturn {lifeRecordRows,resolveLifeRecord}')();
test('legacy, duplicate and malformed life entries are not conflated',()=>{
  const events=[{title:'旧一'},null,{title:'旧二'},{id:'same',title:'甲'},{id:'same',title:'乙'},'坏行'];
  const rows=lifeRecordRows(events);assert.deepEqual(rows.map(x=>x.index),[0,2,3,4]);
  assert.deepEqual(rows.map(x=>resolveLifeRecord(events,x).title),['旧一','旧二','甲','乙']);
  const selection=rows.at(-1);assert.equal(resolveLifeRecord(events,selection).title,'乙');
  events.splice(selection.index,1);assert.equal(events[3].title,'甲');
  assert.deepEqual(events,[{title:'旧一'},null,{title:'旧二'},{id:'same',title:'甲'},'坏行']);
});
test('a changed snapshot or index never redirects the selected record to another row',()=>{
  const events=[{id:'a',title:'甲'},{id:'b',title:'乙'}],selection=lifeRecordRows(events)[1];
  assert.equal(resolveLifeRecord(events,selection).title,'乙');
  assert.equal(resolveLifeRecord([{id:'b',title:'乙'},{id:'a',title:'甲'}],selection),null);
  assert.equal(resolveLifeRecord([{id:'a',title:'甲'},{id:'b',title:'乙',detail:'新内容'}],selection),null);
  assert.equal(resolveLifeRecord([],selection),null);
});
