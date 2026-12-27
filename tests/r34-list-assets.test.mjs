import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeR34Source,r34Helpers} from '../scripts/r34-list-assets.mjs';
const read=f=>fs.readFileSync(f,'utf8');
test('specialization fails closed if a detail-only installer has an unguarded or indirect caller',()=>{
 const src='(function(){ var isR21=/r21/.test(location.pathname); function installR21(){ window.detailOnlyMarker=1; } if(isR21)installR21(); })();';
 assert.doesNotMatch(makeR34Source(src),/detailOnlyMarker/);
 assert.throws(()=>makeR34Source(src.replace('if(isR21)installR21();','installR21();')),/Unguarded/);
 assert.throws(()=>makeR34Source(src.replace('if(isR21)installR21();','var call=installR21;if(isR21)call();')),/Unguarded/);
 assert.throws(()=>makeR34Source(src.replace('if(isR21)installR21();','if(isR21)installR21();eval("installR21()");')),/Dynamic/);
 assert.throws(()=>makeR34Source(src.replace('function installR21()', 'function unrecognized()')),/declarations/);
});
test('only the built list selects the small versioned scripts; detail keeps all original entry points',()=>{
 const root='dist/',readDist=f=>read(root+f),release=JSON.parse(readDist('pwa-release.json')).release;
 const home=readDist('chat/v21/home.html'),detail=readDist('chat/v21/r21.html'),sw=readDist('sw.js');
 for(const name of r34Helpers){
  const compact='shared/js/'+name+'.r34.js',full='shared/js/'+name+'.js';
  const compactRef=compact+'?mao_rev='+release,fullRef=full+'?mao_rev='+release;
  assert.ok(home.includes(compactRef)&&!home.includes(fullRef));
  assert.ok(detail.includes(fullRef)&&!detail.includes(compactRef));
  const shell=sw.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1];
  const core=sw.match(/const BUILD_CORE_ASSETS = (\[[^;]*\]);/)[1];
  assert.ok(shell.includes(compactRef),'same release scope for install prefetch');
  assert.ok(!core.includes(compactRef),'keep protected core inventory limited to root/account');
  assert.ok(Buffer.byteLength(readDist(compact))<Buffer.byteLength(readDist(full))*.4);
  assert.ok(!read('chat/v21/home.html').includes('.r34.js'),'unbuilt dev keeps canonical sources');
 }
 const detailOnly={'chat-v21-bridge':'window.r12FavoriteIndex','chat-v21-p0':'r5RunAutoTranslation'};
 for(const [n,s] of Object.entries(detailOnly)){
   assert.ok(readDist('shared/js/'+n+'.js').includes(s),'real detail integration preserved');
   assert.ok(!readDist('shared/js/'+n+'.r34.js').includes(s),'detail-only implementation not shipped to list');
 }
});
