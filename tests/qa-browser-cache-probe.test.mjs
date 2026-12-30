import {test} from 'node:test';
import assert from 'node:assert/strict';
import {probe,classify} from '../scripts/qa-install-webkit.mjs';

test('launch alone is insufficient, and failed page checks close the browser',async()=>{
  let closed=0;
  const engine={launch:async()=>({newPage:async()=>{throw Error('page failed')},close:async()=>closed++})};
  assert.equal(await probe(engine),'launch');
  assert.equal(closed,1);
});
test('browser error categories never include the original path',()=>{
  for(const [message,code] of [['EACCES','permission'],["Executable doesn't exist",'path'],['Missing libraries','dependencies'],['Timeout','timeout'],['crashed','launch']]){
    assert.equal(classify(message+' /private/path'),code);
  }
});
test('the pinned engines must render content',async()=>{
  const {chromium,webkit}=await import('playwright');
  for(const engine of [chromium,webkit])assert.equal(await probe(engine),'ready');
});
