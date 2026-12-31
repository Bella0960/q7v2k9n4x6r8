import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const contacts='chat/contacts/contacts.html',moments='chat/moments/moments.html';
function redirect(file,search){
 const html=read(file),scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1,'compatibility document has only one redirect script');
 assert.doesNotMatch(html,/<script[^>]+src=|<link\b|<style\b|localStorage|sessionStorage|indexedDB|fetch\(|<iframe|<img\b|phone-mockup/);
 assert.ok(Buffer.byteLength(html)<1024,'no old document content should remain');
 let path;
 runInNewContext(scripts[0][1],{URLSearchParams,location:{search,replace(v){assert.equal(path,undefined);path=v;}}});
 assert.ok(path);
 return new URL(path,'https://example.test/'+file);
}
test('old contacts compatibility entry redirects only to R21 and preserves the allowed add flag',()=>{
 const url=redirect(contacts,'?add=1&page=evil&next=https%3A%2F%2Fevil.invalid');
 assert.equal(url.origin,'https://example.test');assert.equal(url.pathname,'/chat/v21/r21.html');
 assert.deepEqual([...url.searchParams],[['page','contacts'],['add','1']]);
 assert.deepEqual([...redirect(contacts,'?add=other').searchParams],[['page','contacts']]);
});
test('old moments compatibility route preserves exact publication ID and never forwards arbitrary targets',()=>{
 const post='post=中文&x';const url=redirect(moments,'?publishedPostId='+encodeURIComponent(post)+'&page=bad&redirect=https://evil.invalid');
 assert.equal(url.origin,'https://example.test');assert.equal(url.pathname,'/chat/v21/r21.html');
 assert.deepEqual([...url.searchParams],[['page','moments'],['publishedPostId',post]]);
 assert.deepEqual([...redirect(moments,'?publishedPostId=').searchParams],[['page','moments']]);
});
test('actual product navigation targets the approved R21 page, not old source documents',()=>{
 const callers=['chat/chat/chat-settings.html','chat/contacts/real-friends.html','worldbook/characters/js/characters-manager.js','forum/post-create.html','shared/js/chat-home-r34-drawer.js','shared/js/phone/phone_apps.js'];
 for(const file of callers){assert.doesNotMatch(read(file),/(?:contacts\/contacts\.html|moments\/moments\.html|href="\.\/contacts\.html")/,'active old navigation: '+file);assert.match(read(file),/v21\/r21\.html\?page=(?:contacts|moments)/);}
 const live=read('chat/v21/r21.html');assert.match(live,/create\('contacts',rootnav\('contacts'\)/);assert.match(live,/create\('moments',rootnav\('moments'/);
 assert.match(read('shared/js/chat-v21-bridge.js'),/requestOwnerMomentReplies\(publishedPostId\)/);
});

test('the retired personal-home page reaches the same Moments route and dead skin resources are gone',()=>{
 const url=redirect('chat/moments/my-moments.html','?page=bad&next=https://evil.invalid');
 assert.equal(url.pathname,'/chat/v21/r21.html');
 assert.deepEqual([...url.searchParams],[['page','moments']]);
 assert.throws(()=>read('shared/js/atmosphere-my-home.js'),{code:'ENOENT'});
 assert.throws(()=>read('shared/css/atmosphere-my-home.css'),{code:'ENOENT'});
 assert.match(read('profile/profile.html'),/href="\.\.\/chat\/v21\/r21\.html\?page=moments"/);
});
