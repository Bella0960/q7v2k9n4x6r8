import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const bridge=read('shared/js/chat-v21-bridge.js');
const r21=read('chat/v21/r21.html');
test('contacts template/controller extraction is inert until explicitly called, R21 remains owner',()=>{
 const start=bridge.indexOf('  function contactRootTemplate('),end=bridge.indexOf('  var params = new URLSearchParams',start);
 assert.ok(start>=0&&end>start);
 const scope={window:{}};
 vm.runInNewContext(bridge.slice(start,end),scope); // No document, storage or network fixture.
 const C=scope.window.MaoRootContacts;
 assert.ok(Object.isFrozen(C));
 for(const key of ['template','createRenderer','toggle','bindActions'])assert.equal(typeof C[key],'function');
 const template=C.template((i,cn,en,body)=>'<folder>'+i+cn+en+body+'</folder>',(i,n,v,act)=>'<row>'+i+n+v+act+'</row>',[],()=>'<unused>');
 assert.match(template,/<div class="scroll pad contacts"><div class="contact-directory">/);
 assert.match(template,/openPersona\(-1\)/);assert.match(template,/go\('contactRequests'\)/);assert.match(template,/go\('contactGroups'\)/);
 assert.match(template,/<div class="letter">A<\/div><div class="letter">R<\/div><div class="letter">U<\/div>/);
 let reads=0;
 const render=C.createRenderer({listContacts(){reads++;return {roles:[],groups:[]}}},x=>x,x=>x);
 assert.equal(typeof render,'function');assert.equal(reads,0);
 assert.match(r21,/create\('contacts',rootnav\('contacts'\)\+window\.MaoRootContacts\.template\(folder,row,members,pic\)\)/);
 assert.match(bridge,/window\.MaoRootContacts\.createRenderer\(runtime, escapeHtml, safeImage\)/);
 assert.match(bridge,/window\.MaoRootContacts\.bindActions\(runtime, showProfile\)/);
 // No switch of root ownership yet; R34 still navigates to the authenticated R21 document.
 assert.match(bridge,/location\.href = 'r21\.html\?page=' \+ encodeURIComponent\(page\)/);
});
