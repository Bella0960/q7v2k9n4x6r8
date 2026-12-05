import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const backupSource=read('settings/js/backup.js'),registrySource=read('settings/js/backup-modules.js');
const K='chat_memories_A', A='chat_memory_archive_v1_A', C='chat_summary_processed_A';
function fixture(seed={[K]:'[]'},opts={}){
 const storage=Object.assign(Object.create(null),seed);let readCount=0;
 Object.defineProperties(storage,{getItem:{value(k){readCount++;if(opts.throwKey===k)throw Error('read unavailable');if(opts.changeAt===readCount)this.other='new';return Object.hasOwn(this,k)?this[k]:null;}},setItem:{value(k,v){this[k]=String(v);}},removeItem:{value(k){delete this[k];}},clear:{value(){for(const k of Object.keys(this))delete this[k];}},key:{value(i){return Object.keys(this)[i]??null;}}});
 const window={},document={getElementById:()=>null},quiet={warn(){},error(){},log(){}};
 new Function('window',registrySource)(window);
 const anchor='    // 新功能使用 MAOMAOBackupRegistry.register()';
 const source=backupSource.replace(anchor,'    window.__probe={snapshot,verifyRestore,validateBackupPayload};\n'+anchor);
 new Function('window','document','localStorage','console',source)(window,document,storage,quiet);
 return {storage,api:window.__probe};
}
test('recovery capture retains exact private local snapshot and archive bytes',()=>{const seed={[K]:'[]',[A]:'{"revision":"r1","hidden":["id:1:1"]}',[C]:'7',mao_session_token:'fixture'};const f=fixture(seed);const snap=f.api.snapshot(false,false,true);assert.deepEqual({...snap},seed);assert.equal(f.api.verifyRestore(snap,true).ok,true);assert.equal(Object.hasOwn(f.api.snapshot(true,true), 'mao_session_token'),false);});
test('strict recovery capture aborts instead of silently omitting unreadable keys',()=>{const f=fixture(undefined,{throwKey:K});assert.throws(()=>f.api.snapshot(false,false,true));});
test('new data during snapshot capture cannot be omitted from recovery point',()=>{const f=fixture(undefined,{changeAt:1});assert.throws(()=>f.api.snapshot(false,false,true));});
test('exact verification detects inserted and changed keys after preparation',()=>{const f=fixture();const snap=f.api.snapshot(false,false,true);f.storage.setItem('other','new');assert.equal(f.api.verifyRestore(snap,true).ok,false);assert.deepEqual(f.api.verifyRestore(snap,true).extra,['other']);assert.equal(f.api.verifyRestore(snap).ok,true);f.storage.setItem(K,'[{}]');assert.equal(f.api.verifyRestore(snap,true).ok,false);});
test('archive and cursor bytes validate without changing storage',()=>{const f=fixture();const validate=data=>f.api.validateBackupPayload({__backup:{},data},'').ok;assert.equal(validate({[A]:'{"revision":"r1","hidden":["id:1:1"]}',[C]:'7'}),true);for(const raw of ['{bad','{}','{"hidden":[1]}'])assert.equal(validate({[A]:raw}),false);for(const raw of ['-1','1.5','nan','9007199254740992'])assert.equal(validate({[C]:raw}),false);assert.equal(f.storage.getItem(K),'[]');});
test('actual import checks exact recovery snapshot after asynchronous IDB preparation and before overwrite',()=>{const a=backupSource.indexOf('var idbPrep ='),b=backupSource.indexOf('if (!sameAccount() || !verifyRestore(rpSnap,true).ok)',a),c=backupSource.indexOf('var ok = restoreIncoming(incoming, scope, rpSnap)',b);assert.ok(a>=0&&b>a&&c>b);assert.match(backupSource.slice(b,c),/return;/);});
