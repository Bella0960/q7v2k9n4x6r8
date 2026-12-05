import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const backupSource=read('settings/js/backup.js'),registrySource=read('settings/js/backup-modules.js');
const K='chat_memories_A', ROOT='phone_data_v2';
const parent={id:'p',content:'old',status:'superseded-fixed',sourceRoleId:'A',source:'manual'};
const child={id:'c',content:'new',status:'fixed',source:'user-correction',sourceRoleId:'A',sourceMemoryIds:['p']};
const chain=[parent,child], initial={[K]:JSON.stringify(chain),diary_entry_001:'keep'};
function fixture(seed=initial,opts={}) {
 const storage=Object.assign(Object.create(null),seed);
 Object.defineProperties(storage,{
   getItem:{value(k){return Object.hasOwn(this,k)?this[k]:null;}},
   setItem:{value(k,v){if(!(opts.drop && opts.drop(k)))this[k]=String(v);}},
   removeItem:{value(k){if(!(opts.keep && opts.keep(k)))delete this[k];}},
   clear:{value(){if(opts.clearThrows)throw Error('clear unavailable');for(const k of Object.keys(this))this.removeItem(k);}},
   key:{value(i){return Object.keys(this)[i]??null;}}
 });
 const window={}, document={getElementById:()=>null}, quiet={warn(){},log(){},error(){}};
 new Function('window',registrySource)(window);
 const anchor='    // 新功能使用 MAOMAOBackupRegistry.register()';
 const source=backupSource.replace(anchor,'    window.__probe={restore,restoreScoped,restoreIncoming,verifyRestore,validateBackupPayload};\n'+anchor);
 new Function('window','document','localStorage','console',source)(window,document,storage,quiet);
 return {storage,api:window.__probe};
}
const report=(f,data)=>f.api.validateBackupPayload({__backup:{},data},'');
test('complete revision chain and legacy string memories accepted without mutation',()=>{const f=fixture();assert.equal(report(f,{[K]:JSON.stringify(chain),[ROOT]:JSON.stringify({B:{memories:{items:['legacy',{content:'old'}]}}})}).ok,true);assert.equal(f.storage.getItem(K),initial[K]);});
test('withdrawn child and restored parent accepted',()=>{const f=fixture();assert.equal(report(f,{[K]:JSON.stringify([{...parent,status:'fixed'},{...child,status:'withdrawn'}])}).ok,true);});
for(const records of [[child],[parent],[parent,{...child,sourceRoleId:'B'}],[parent,child,{...child,id:'c2'}],[parent,{...child,sourceMemoryIds:['c']}],[parent,null]])test('invalid revision chain rejected '+JSON.stringify(records),()=>{const f=fixture();assert.equal(report(f,{[K]:JSON.stringify(records)}).ok,false);assert.equal(f.storage.getItem(K),initial[K]);});
test('malformed primary or legacy memory payload rejected before import',()=>{const f=fixture();for(const data of [{[K]:'{bad'},{[K]:'{}'},{[ROOT]:'{bad'},{[ROOT]:JSON.stringify({A:{memories:{items:{}}}})}])assert.equal(report(f,data).ok,false);});
test('full restore silent memory write failure triggers failure and original snapshot rollback',()=>{let armed=true;const f=fixture(initial,{drop:k=>k===K&&armed?(armed=false,true):false});assert.equal(f.api.restoreIncoming({[K]:JSON.stringify([{...parent,status:'confirmed'}])},null,initial),false);assert.equal(f.api.restore(initial),true);assert.equal(f.storage.getItem(K),initial[K]);assert.equal(f.api.verifyRestore(initial).ok,true);});
test('full restore detects silent removal and clear exception',()=>{let f=fixture(initial,{keep:k=>k==='diary_entry_001'});assert.equal(f.api.restoreIncoming({[K]:initial[K]},null,initial),false);f=fixture(initial,{clearThrows:true});assert.equal(f.api.restore(initial),false);assert.equal(f.storage.getItem(K),initial[K]);});
test('scope restore rejects invalid keys before deletion',()=>{const f=fixture();assert.equal(f.api.restoreScoped({diary_entry_001:'bad'},'characters'),false);assert.equal(f.storage.getItem(K),initial[K]);assert.equal(f.storage.getItem('diary_entry_001'),'keep');});
test('scoped memory restore detects silent deletion and leaves other module untouched',()=>{const f=fixture(initial,{keep:k=>k===K});assert.equal(f.api.restoreScoped({},'characters'),false);assert.equal(f.storage.getItem('diary_entry_001'),'keep');});
test('successful full and scoped restore preserve revision bytes',()=>{const f=fixture();assert.equal(f.api.restoreIncoming({[K]:initial[K]},null,initial),true);assert.equal(f.storage.getItem(K),initial[K]);assert.equal(f.api.restoreScoped({[K]:initial[K]},'characters'),true);assert.equal(f.storage.getItem(K),initial[K]);});
