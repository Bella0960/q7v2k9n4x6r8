import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../shared/js/phone/chat-history-atomic.js', import.meta.url), 'utf8');
const key = id => 'chat_history_' + id;
const rawA = '[{"mid":"old-a","type":"image","assetId":"synthetic-a","extra":{"keep":true}}]';
const rawB = '[{"mid":"old-b","text":"synthetic B"}]';
function storage(seed = {}, options = {}) {
    const data = new Map(Object.entries(seed));
    let writes = 0, reads = 0;
    return {
        getItem(k) { reads++; if (options.read) return options.read(k, data, reads); return data.get(k) ?? null; },
        setItem(k,v) { writes++; if (options.write) return options.write(k, String(v), data); data.set(k, String(v)); },
        bytes:k=>data.get(k), writes:()=>writes, external:(k,v)=>data.set(k,v)
    };
}
function locks() {
    const tails = new Map();
    return { request(name, options, callback) {
        assert.equal(options.mode, 'exclusive');
        const next = (tails.get(name) ?? Promise.resolve()).then(callback);
        tails.set(name, next.catch(()=>{})); return next;
    }};
}
function tab(data, lock = locks(), extra = {}) {
    const window = { localStorage:data, navigator:lock ? {locks:lock} : {}, setTimeout, clearTimeout, ...extra };
    runInNewContext(source,{window,setTimeout,clearTimeout}); return {window, api:window.ChatHistoryAtomic};
}
function assertError(out, code) { assert.equal(out.ok,false); assert.equal(out.error.code,code); }
// Browser API boundary fixture only: real module, synthetic storage, lock and message transport.
// A peer acknowledges prepare before the actual writer's setItem, exposing the await gap.
function coordinated({onQuery,onPrepare,onVisible,peer=true}={}) {
    const a=storage({[key('r')]:rawA}), b=storage({[key('r')]:rawB});
    const listeners=new Map(); let w, meta='MAO-ACCOUNT000001', prepared=null, ch, release;
    const manager={request(name,opts,work){assert.equal(opts.mode,'exclusive');return Promise.resolve().then(work);},
        async query(){onQuery?.(fixture);return {held:peer?[{name:'maomao:chat-history-peer:MAO-ACCOUNT000001::peer'}]:[]};}};
    class Channel {
        constructor(name){this.name=name;ch=this;}
        postMessage(msg){if(msg.phase==='probe') queueMicrotask(()=>this.onmessage?.({data:{sender:'peer',target:msg.sender,token:msg.token,phase:'ready',known:false}}));
            if(msg.phase==='prepare'){prepared=msg;onPrepare?.(fixture);queueMicrotask(()=>this.onmessage?.({data:{sender:'peer',target:msg.sender,token:msg.token,phase:'prepared'}}));}}
        close(){this.closed=true;}
    }
    const account={ready:true,accountId:meta};
    const f=tab(a,manager,{__MAO_ACCOUNT_SCOPE__:account,document:{querySelector:()=>({content:meta})},BroadcastChannel:Channel,
        addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:(n,fn)=>{if(listeners.get(n)===fn)listeners.delete(n);}});
    w=f.window;
    const baseSet=a.setItem.bind(a);a.setItem=(k,v)=>{baseSet(k,v);onVisible?.(fixture);if(prepared)queueMicrotask(()=>ch.onmessage?.({data:{sender:'peer',target:prepared.sender,token:prepared.token,phase:'visible'}}));};
    const fixture={...f,a,b,switchAccount(){meta='MAO-ACCOUNT000002';w.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:meta};w.localStorage=b;},changeMeta(){meta='MAO-ACCOUNT000002';},hide(){listeners.get('pagehide')?.();},close(){listeners.get('pagehide')?.();}};
    return fixture;
}
test('R21-01 corrupt primary remains exact despite valid legacy duplicate',async()=>{for(const raw of ['{broken','{}','']){const d=storage({[key('r')]:raw,phone_data_v2:'{"r":{"chat":{"history":[{"mid":"legacy"}]}}}'});const out=await tab(d).api.appendIf('r',{mid:'new'},undefined,[]);assertError(out,'CORRUPT_DATA');assert.equal(d.bytes(key('r')),raw);assert.equal(d.writes(),0);}});
test('R21-02 empty primary overrides old bucket; old bytes preserved',async()=>{const old='{"r":{"chat":{"history":[{"mid":"legacy"}]}}}';const d=storage({[key('r')]:'[]',phone_data_v2:old});const out=await tab(d).api.initializeIfAbsent('r',[{mid:'welcome'}]);assert.equal(out.ok,true);assert.equal(d.bytes(key('r')),'[]');assert.equal(d.bytes('phone_data_v2'),old);assert.equal(d.writes(),0);});
test('R21-03 malformed legacy buckets are rejected without primary creation',async()=>{for(const old of ['{','[]','{"r":42}','{"r":{"chat":"x"}}','{"r":{"chat":{"history":{}}}}']){const d=storage({phone_data_v2:old});assertError(await tab(d).api.initializeIfAbsent('r',[]),'CORRUPT_DATA');assert.equal(d.bytes(key('r')),undefined);assert.equal(d.bytes('phone_data_v2'),old);assert.equal(d.writes(),0);}});
test('R21-04 concurrent initializers and appends preserve legacy without migration', async () => {
    const old = JSON.stringify({r: {chat: {history: JSON.parse(rawA)}}});
    const data = storage({phone_data_v2: old});
    const lock = locks();
    const a = tab(data, lock).api;
    const b = tab(data, lock).api;
    const outcomes = await Promise.all([
        a.initializeIfAbsent('r', []),
        b.initializeIfAbsent('r', []),
        a.appendIf('r', {mid: 'a'}, undefined, []),
        b.appendIf('r', {mid: 'b'}, undefined, [])
    ]);
    for (const outcome of outcomes) assertError(outcome, 'BACKUP_VERIFICATION_REQUIRED');
    assert.equal(data.writes(), 0);
    assert.equal(data.bytes('phone_data_v2'), old);
});
test('R21-05 quota failure keeps bytes and never signals success',async()=>{const d=storage({[key('r')]:rawA},{write(){const e=new Error('full');e.name='QuotaExceededError';throw e;}});const out=await tab(d).api.appendIf('r',{mid:'new'});assertError(out,'QUOTA_EXCEEDED');assert.equal(out.meta?.writeMayHavePersisted,undefined);assert.equal(d.bytes(key('r')),rawA);});
test('R21-06 silently dropped write is VERIFY_FAILED without uncertainty',async()=>{const d=storage({[key('r')]:rawA},{write(){}});const out=await tab(d).api.appendIf('r',{mid:'new'});assertError(out,'VERIFY_FAILED');assert.equal(out.meta?.writeMayHavePersisted,undefined);assert.equal(d.bytes(key('r')),rawA);});
test('R21-07 committed write then throw is verified, not duplicated',async()=>{const d=storage({[key('r')]:rawA},{write(k,v,m){m.set(k,v);throw Error('after commit');}});const api=tab(d).api;const msg={mid:'new',assetId:'synthetic-blob'};const first=await api.appendIf('r',msg);assert.equal(first.ok,true);assert.equal(first.meta.verifiedAfterWriteError,true);const again=await api.appendIf('r',msg);assert.equal(again.ok,true);assert.equal(again.meta.alreadyPersisted,true);assert.equal(d.writes(),1);});
test('R21-08 unreadable post-write state preserves uncertainty marker',async()=>{let wrote=false;const d=storage({[key('r')]:rawA},{write(k,v,m){m.set(k,v);wrote=true;},read(k,m){if(wrote)throw Error('read blocked');return m.get(k)??null;}});const out=await tab(d).api.appendIf('r',{mid:'new'});assertError(out,'DB_UNAVAILABLE');assert.equal(out.meta.writeMayHavePersisted,true);assert.equal(JSON.parse(d.bytes(key('r'))).at(-1).mid,'new');});
test('R21-09 no locks or denied lock never writes',async()=>{const d=storage({[key('r')]:rawA});assertError(await tab(d,null).api.appendIf('r',{mid:'new'}),'LOCK_UNAVAILABLE');assertError(await tab(d,{request:()=>Promise.reject(Error('denied'))}).api.appendIf('r',{mid:'new'}),'LOCK_FAILED');assert.equal(d.writes(),0);});
test('R21-10 stale destructive edit cannot erase appended message',async()=>{const d=storage({[key('r')]:rawA});const l=locks();const a=tab(d,l).api,b=tab(d,l).api;assert.equal((await b.appendIf('r',{mid:'new'})).ok,true);assertError(await a.replaceIfUnchanged('r',JSON.parse(rawA),[]),'CONFLICT');assert.equal(JSON.parse(d.bytes(key('r'))).at(-1).mid,'new');});
test('R21-11 guard rejects or throws without mutating stored bytes',async()=>{const d=storage({[key('r')]:rawA});const a=tab(d).api;assertError(await a.appendIf('r',{mid:'new'},list=>{list[0].extra.keep=false;return false;}),'STALE_CONTEXT');assertError(await a.appendIf('r',{mid:'new'},()=>{throw Error('guard');}),'GUARD_FAILED');assert.equal(d.bytes(key('r')),rawA);assert.equal(d.writes(),0);});
test('R21-12 same-mid conflicting batch must not partially append',async()=>{const d=storage({[key('r')]:rawA});assertError(await tab(d).api.appendManyIf('r',[{mid:'x',text:'a'},{mid:'x',text:'b'}]),'CONFLICT');assert.equal(d.bytes(key('r')),rawA);});
test('R21-13 ordinary peer-coordinated append preserves fields',async t=>{const f=coordinated();t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assert.equal(out.ok,true);assert.deepEqual(JSON.parse(f.a.bytes(key('r'))),[...JSON.parse(rawA),{mid:'new'}]);});
test('R21-14 legacy write during peer prepare must not be overwritten',async t=>{const newer=JSON.stringify([...JSON.parse(rawA),{mid:'legacy-new'}]);const f=coordinated({onPrepare:f=>f.a.external(key('r'),newer)});t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assert.equal(out.ok,false);assert.equal(f.a.bytes(key('r')),newer);assert.equal(f.a.writes(),0);});
test('R21-15 account scope changes during probe must not touch either account',async t=>{const f=coordinated({peer:false,onQuery:f=>f.switchAccount()});t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assertError(out,'ACCOUNT_SCOPE_UNAVAILABLE');assert.equal(f.a.bytes(key('r')),rawA);assert.equal(f.b.bytes(key('r')),rawB);assert.equal(f.b.writes(),0);});
test('R21-16 account scope changes during prepare must not cross-write',async t=>{const f=coordinated({onPrepare:f=>f.switchAccount()});t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assertError(out,'ACCOUNT_SCOPE_UNAVAILABLE');assert.equal(f.a.bytes(key('r')),rawA);assert.equal(f.b.bytes(key('r')),rawB);assert.equal(f.b.writes(),0);});
test('R21-17 pagehide during probe must not save after coordinator closes',async t=>{const f=coordinated({peer:false,onQuery:f=>f.hide()});t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assert.equal(out.ok,false);assert.equal(f.a.bytes(key('r')),rawA);assert.equal(f.a.writes(),0);});
test('R21-18 declared account changes inside guard must reject write',async()=>{let meta='MAO-ACCOUNT000001';const d=storage({[key('r')]:rawA});const f=tab(d,locks(),{__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:meta},document:{querySelector:()=>({content:meta})}});const out=await f.api.appendIf('r',{mid:'new'},()=>{meta='MAO-ACCOUNT000002';return true;});assertError(out,'ACCOUNT_SCOPE_UNAVAILABLE');assert.equal(d.bytes(key('r')),rawA);});
test('R21-19 pagehide during peer prepare is a definite pre-write refusal',async t=>{const f=coordinated({onPrepare:f=>f.hide()});t.after(()=>f.close());const out=await f.api.appendIf('r',{mid:'new'});assert.equal(out.ok,false);assert.equal(out.meta?.writeMayHavePersisted,undefined);assert.equal(f.a.bytes(key('r')),rawA);assert.equal(f.a.writes(),0);});
test('R21-20 fresh initialization refuses legacy history inserted during prepare', async t => {
    const late = JSON.stringify({r: {chat: {history: [{mid: 'legacy-new'}]}}});
    const f = coordinated({onPrepare: fixture => fixture.a.external('phone_data_v2', late)});
    t.after(() => f.close());
    f.a.external(key('r'), null);
    const out = await f.api.initializeIfAbsent('r', []);
    assertError(out, 'CONFLICT');
    assert.equal(f.a.bytes(key('r')), null);
    assert.equal(f.a.writes(), 0);
    assert.equal(f.a.bytes('phone_data_v2'), late);
});
test('R21-21 replay must not report old stored state after guard changed history',async()=>{const d=storage({[key('r')]:rawA});const latest=JSON.stringify([{mid:'other'}]);const out=await tab(d).api.appendIf('r',JSON.parse(rawA)[0],()=>{d.external(key('r'),latest);return true;});assert.equal(out.ok,false);assert.equal(d.bytes(key('r')),latest);assert.equal(d.writes(),0);});

test('damaged rows in primary or legacy history are preserved until repaired', async () => {
    const damaged = '[{"mid":"old"},null,"broken"]';
    const old = '{"r":{"chat":{"history":' + damaged + '}}}';
    for (const seed of [{ [key('r')]: damaged }, { phone_data_v2: old }]) {
        const data = storage(seed);
        const api = tab(data).api;
        assertError(await api.appendIf('r', { mid: 'new' }, undefined, []), 'CORRUPT_DATA');
        assert.equal(data.writes(), 0);
        for (const [name, bytes] of Object.entries(seed)) assert.equal(data.bytes(name), bytes);
        data.external(key('r'), '[{"text":"recovered legacy row"}]');
        assert.equal((await api.appendIf('r', { mid: 'new' })).ok, true);
        assert.deepEqual(JSON.parse(data.bytes(key('r'))), [{ text: 'recovered legacy row' }, { mid: 'new' }]);
    }
});

test('legacy migration handles role IDs that match inherited object properties', async () => {
    const data = storage({ phone_data_v2: '{}' });
    const api = tab(data).api;
    assert.equal((await api.initializeIfAbsent('constructor', [{ text: 'legacy row without mid' }])).ok, true);
    assert.deepEqual(JSON.parse(data.bytes(key('constructor'))), [{ text: 'legacy row without mid' }]);
    assert.equal(data.bytes('phone_data_v2'), '{}');
});

test('replay detects a conflicting duplicate anywhere in the stored history', async () => {
    const original = { mid: 'same', text: 'original' };
    const raw = JSON.stringify([original, { mid: 'same', text: 'different' }]);
    const data = storage({ [key('r')]: raw });
    assertError(await tab(data).api.appendIf('r', original), 'CONFLICT');
    assert.equal(data.bytes(key('r')), raw);
    assert.equal(data.writes(), 0);
});
