import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setImmediate as flush} from 'node:timers/promises';

test('reapply after a missing local wallpaper, clear and retain unrelated style', async()=>{
 const attrs=new Map(),css=new Map([['--other','keep']]),events={};
 const root={style:{setProperty:(k,v)=>css.set(k,v),removeProperty:k=>css.delete(k)},
  setAttribute:(k,v)=>attrs.set(k,v),hasAttribute:k=>attrs.has(k),removeAttribute:k=>attrs.delete(k)};
 const accountId='MAO-AAAAAAAAAAAA',asset='as_'+'A'.repeat(32);
 let reads=0,loads=0,releases=0;
 const stored=JSON.stringify({v:1,liveEnabled:{detail:true},detail:{chatImage:asset}});
 const window={__MAO_ACCOUNT_SCOPE__:{accountId,ready:true},location:{pathname:'/chat/v21/r21.html',href:'https://example.test/chat/v21/r21.html'},
  document:{documentElement:root,currentScript:{src:'https://example.test/shared/js/theme-studio-live.js'},
   addEventListener(){},querySelector:()=>({content:accountId}),getElementById:()=>({classList:{contains:k=>k==='active'},getAttribute:()=>null})},
  localStorage:{getItem:()=>{reads++;return stored;}},
  addEventListener:(k,f)=>{events[k]=f;},
  PhoneStorage:{MediaRepository:class {async toObjectUrl(){loads++;return loads===1?{ok:false}:{ok:true,value:{url:'blob:local',revoke:()=>releases++}};}}}};
 for(const f of ['runtime','assets','live'])runInNewContext(readFileSync(new URL('../shared/js/theme-studio-'+f+'.js',import.meta.url),'utf8'),{window,URL});
 await flush();
 assert.equal(loads,1);
 assert.equal(attrs.has('data-ts-detail-image'),false);
 events['maomao:chat-theme-change']();await flush();
 assert.equal(attrs.get('data-ts-detail-image'),'1');
 assert.equal(reads,2);
 events['maomao:chat-theme-change']();await flush();
 assert.equal(loads,2);
 window.localStorage.getItem=()=>null;
 events.storage({key:null});
 assert.equal(attrs.has('data-ts-detail-image'),false);
 assert.equal(releases,1);
 assert.equal(css.get('--other'),'keep');
});
