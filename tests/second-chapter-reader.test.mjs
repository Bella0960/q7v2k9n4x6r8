import test from 'node:test';
import assert from 'node:assert/strict';
import {QuickTravel,approveCasting} from '../second-chapter/quick-travel.js';
import {readerPalette,starterScenes,scriptScenes} from '../second-chapter/script.js';
import {seeds} from '../second-chapter/shelf.js';
import {draftWorld} from '../second-chapter/studio-controller.js';
function runtime(seed){
  const w=draftWorld({...seed,quest:''},1);
  w.scenes=starterScenes(seed.title);
  w.roles=[approveCasting({id:'a',name:'陆衡'},w,{actorId:'a',proposal:{name:'陆衡',identity:'访客',speech:'温和',location:'scene',personality:['守时']}})];
  const args={accountId:'reader',campaignId:'story',spec:{title:seed.title,worlds:[w]},profile:{profileRef:'book',tokenLimit:100000},isCurrentAccount:()=>true,transport:async()=>assert.fail('unwanted API call')};
  return {q:new QuickTravel(args),args};
}
for(const [i,seed] of seeds.entries())test('reading '+seed.title+' shows the right prop and respects both audiences after reload',()=>{
  for(const index of [0,1]){
    const {q,args}=runtime(seed),v=q.view();
    assert.equal(v.setting,seed.scene);assert.equal(v.chapter,1);
    assert.equal(readerPalette(v.genre),['snow','night','rain'][i]);
    assert.equal(v.beat.prop,['letter','ticket','photo'][i]);
    assert.equal(v.beat.choices[0].result,undefined);assert.equal(v.tick,0);
    q.decide({number:1,index});
    const r=QuickTravel.restore({...args,checkpoint:q.checkpoint()});
    assert.equal(r.history()[0].prop,v.beat.prop);assert.equal(r.view().tick,1);
    assert.equal(r.perspective({actorId:'a'}).total,index);assert.equal(r.view().budget.used,0);
    assert.ok(r.view().beat.number>1);
  }
});
test('unrecognized prop rejected and legacy scene retains no illustrated action',()=>{
  const rows=structuredClone(starterScenes(seeds[0].title));rows[0].prop='constructor';
  assert.throws(()=>scriptScenes(rows));delete rows[0].prop;assert.throws(()=>scriptScenes(rows));delete rows[1].whenTold;assert.equal(scriptScenes(rows)[0].prop,undefined);
  assert.equal(readerPalette('自定义'),'ink');
});
