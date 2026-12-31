import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {balance,measure} from '../scripts/qa-profile-shards.mjs';

test('weighted bins retain every test exactly once',()=>{
  const rows=[11,9,8,7,6,5].map(ms=>({file:'tests/t'+ms+'.test.mjs',ms}));
  for(const n of [2,3,4]){
    const bins=balance(rows,n);
    assert.deepEqual(bins.flatMap(b=>b.files).sort(),rows.map(r=>r.file).sort());
    assert.equal(bins.length,n);
  }
  assert.deepEqual(balance(rows,2).map(b=>b.ms).sort(),[23,23]);
  for(const bad of [rows[0],{file:'../x.test.mjs',ms:1},{file:'tests/x.test.mjs',ms:NaN}])
    assert.throws(()=>balance([...rows,bad],2));
  assert.throws(()=>balance(rows,8));
});

test('only a transient pre-spawn refusal can retry once',async()=>{
  for(const scenario of ['once','always','failed','signal','late']){
    let count=0;
    const result=await measure('fixture',()=>{
      count++;
      const child=new EventEmitter();
      queueMicrotask(()=>{
        if(scenario==='always'||(scenario==='once'&&count===1))
          return child.emit('error',{code:'EAGAIN'});
        child.emit('spawn');
        if(scenario==='late')child.emit('error',{code:'EAGAIN'});
        child.emit('close',scenario==='failed'?1:0,scenario==='signal'?'SIGTERM':null);
      });
      return child;
    });
    assert.equal(result.ok,scenario==='once');
    assert.equal(count,['once','always'].includes(scenario)?2:1);
  }
});
