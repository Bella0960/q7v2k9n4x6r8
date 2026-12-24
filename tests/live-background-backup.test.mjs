import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const backup=readFileSync(new URL('../settings/js/backup.js',import.meta.url),'utf8');
const registry=readFileSync(new URL('../settings/js/backup-modules.js',import.meta.url),'utf8');
test('new role live assets are included with existing media category and retain legacy key mapping',()=>{
 const box={};runInNewContext(registry,box);const reg=box.MAOMAOBackupRegistry;
 assert.equal(reg.list().length,16);assert.equal(reg.belongsTo('media','maomao_live_bg_v2'),true);
 assert.equal(reg.belongsTo('other','maomao_live_bg_v1'),true);
 assert.deepEqual(Array.from(reg.databasesFor('media',[{db:'maomao-assets'}]).map(x=>x.db)),['maomao-assets']);
});
test('missing or malformed live reference cannot proceed into destructive backup restore',()=>{
 const start=backup.indexOf('function musicBackupBlobEncoded(value)'),end=backup.indexOf('function backupMissingMusicBytes(obj)',start);
 const code=backup.slice(start,end),run=archive=>runInNewContext(code+'\nbackupMissingMusicImages(archive)',{archive});
 const asset='as_'+'A'.repeat(32),data={maomao_live_bg_v2:JSON.stringify({'MAO-TEST::role':{type:'asset',assetId:asset}})};
 assert.equal(run({data,indexedDB:{}}),true);
 assert.equal(run({data,indexedDB:{'maomao-assets':{blobs:[{assetId:asset,blob:'AAE='}]}}}),true);
 const db={blobs:[{assetId:asset,blob:'AAE=',mimeType:'image/png'}],assets:[{assetId:asset,type:'image',mimeType:'image/png',size:2}],refs:[{assetId:asset,refs:[{ownerType:'live-background',ownerId:'MAO-TEST::role'}]}]};
 assert.equal(run({data,indexedDB:{'maomao-assets':db}}),false);
 assert.equal(run({data,indexedDB:{'maomao-assets':{...db,refs:[{assetId:asset,refs:[{ownerType:'live-background',ownerId:'WRONG'}]}]}}}),true);
 assert.equal(run({data,indexedDB:{'maomao-assets':{...db,assets:[{...db.assets[0],size:3}]}}}),true);
 assert.equal(run({data:{maomao_live_bg_v2:'{bad'},indexedDB:{}}),true);
 assert.equal(run({data:{maomao_live_bg_v2:JSON.stringify({'a::b':{type:'preset',key:'sunset'}})},indexedDB:{}}),false);
 assert.equal(run({data:{maomao_live_bg_v1:'{"type":"preset","key":"midnight"}'},indexedDB:{}}),false);
});
