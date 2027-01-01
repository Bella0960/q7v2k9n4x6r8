import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../shared/js/chat-v21-bridge.js',import.meta.url),'utf8');
const start=source.indexOf('  function installFriendScanEntry()');
const end=source.indexOf('  function install() {',start);
assert.ok(start>=0&&end>start);
function fixture(){
  const urls=[], notices=[];
  const location={href:'https://example.test/chat/v21/home.html',assign:v=>urls.push(v)};
  const nav={onLine:true};
  const scope={ready:true,maskId:'one',lastVerifiedAt:0,isCurrentMask:()=>true,retry:async()=>{scope.lastVerifiedAt=Date.now();}};
  let closes=0, drawers=0;
  const window={__MAO_ACCOUNT_SCOPE__:scope,toast:v=>notices.push(v),closeOverlay:()=>closes++,closeDrawer:()=>drawers++};
  vm.runInNewContext(source.slice(start,end)+'\ninstallFriendScanEntry();',{window,location,navigator:nav,Date});
  return {scope,window,location,nav,urls,notices,closed:()=>[closes,drawers]};
}
test('real scanner entry revalidates and opens the existing same-origin route',async()=>{
  const f=fixture();await f.window.scanQR();assert.deepEqual(f.urls,['../contacts/scan-friend.html']);assert.deepEqual(f.closed(),[1,1]);
});
test('missing scope, offline, stale mask, stale or missing verification fail closed',async()=>{
  for(const modify of [f=>delete f.window.__MAO_ACCOUNT_SCOPE__,f=>f.nav.onLine=false,f=>f.scope.isCurrentMask=()=>false,f=>f.scope.retry=async()=>{},f=>{f.scope.retry=async()=>{};delete f.scope.lastVerifiedAt;}]){
    const f=fixture();modify(f);await f.window.scanQR();assert.deepEqual(f.urls,[]);
  }
});
test('one probe at a time; expired or switched accounts/masks and departed pages cannot navigate',async()=>{
  for(const change of [f=>f.scope.ready=false,f=>f.scope.maskId='two',f=>f.location.href='https://example.test/chat/v21/home.html?page=me',f=>f.window.__MAO_ACCOUNT_SCOPE__={...f.scope}]){
    const f=fixture();let done,calls=0;f.scope.retry=()=>{calls++;return new Promise(resolve=>done=()=>{f.scope.lastVerifiedAt=Date.now();resolve();});};
    const first=f.window.scanQR();await f.window.scanQR();assert.equal(calls,1);change(f);done();await first;assert.deepEqual(f.urls,[]);
  }
});
