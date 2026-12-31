import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const contacts = read('chat/contacts/contacts.html');
const page = read('chat/contacts/npc-friends.html');
const npc = read('shared/js/phone/npc-social.js');
const nav = read('shared/js/nav.js');
const worker = read('worker.js');
const scope = read('shared/js/mao-account-scope.js');
const sw = read('sw.js');
const api = read('shared/js/phone/phone_api.js');

test('NPC request entry uses existing Contacts layout and routes to original page', () => {
  assert.match(contacts, /location\.replace\('\.\.\/v21\/r21\.html\?/);
  assert.doesNotMatch(contacts, /<script[^>]*src=/);
  const live=read('chat/v21/r21.html');
  const directory=read('shared/js/chat-v21-bridge.js');
  assert.match(live, /create\('contacts',rootnav\('contacts'\)\+window\.MaoRootContacts\.template\(folder,row,members,pic\)/);
  assert.match(directory, /class="contact-directory"/);
  assert.match(directory, /go\('contactRequests'\)/);
  // The original NPC page is independently retained; its live menu integration
  // is pre-existing and must not be inferred from the unreachable old HTML.
  assert.match(page, /NPC 好友申请/);
  assert.match(page, /data-action="accept"/);
  assert.match(page, /data-action="decline"/);
  assert.match(page, /data-action="block"/);
});

test('opt-in NPC AI runs only on foreground chat or Contacts', () => {
  assert.match(nav, /currentPage === 'chat\.html' \|\| currentPage === 'contacts\.html'/);
  assert.match(nav, /npc-social\.js\?v=20261108i/);
  assert.match(npc, /enabled: value\.enabled === true/);
  assert.match(npc, /npc_friend_requests_v2_/);
  assert.match(npc, /signal: controller\.signal/);
});

test('existing authenticated MAO Worker scopes NPC HTML and local data per account', () => {
  assert.match(worker, /url\.pathname\.toLowerCase\(\)\.endsWith\('\.html'\)/);
  // Account metadata is now scoped by the trusted Worker environment too.
  assert.match(worker, /await injectAccountScope\(response, authorizedAccount, env, url\)/);
  assert.match(worker, /isVerifiedFounderSession\(account, env\)/);
  assert.match(worker, /isVerifiedFounderSession\(authorizedAccount, env\)/);
  assert.match(worker, /mao-account-scope\.js/);
  assert.match(scope, /__mao_account_v1__/);
  assert.match(scope, /scopedStorage\(rawLocalStorage\)/);
  assert.match(page, /phone_storage\.js/);
});

test('PWA includes NPC assets and preserves secured account navigation', () => {
  assert.ok(Number(sw.match(/const CACHE_NAME = 'phone-app-pwa-v(\d+)'/)?.[1] || 0) >= 267,
    'SW cache version must include the welcome asset refresh baseline');
  assert.match(sw, /chat\/contacts\/npc-friends\.html/);
  assert.match(sw, /shared\/js\/phone\/npc-social\.js\?v=20261108i/);
  assert.match(sw, /accountPath/);
  assert.match(sw, /no-store/);
});


test('QA PhoneAPI truthfully advertises abort support required by NPC discovery', () => {
  assert.match(api, /NS\.supportsAbortSignal = true/);
  assert.match(api, /async function completeRequest\(opts, structured\) \{\s*opts = opts \|\| \{\};/);
  assert.match(api, /var externalSignal = opts\.signal/);
  assert.match(api, /externalSignal\.addEventListener\('abort', onCallerAbort/);
  assert.match(api, /NS\.completeJSON = function \(opts\)/);
  assert.match(api, /NS\.complete = function \(opts\) \{\s*return completeRequest\(opts, false\)/);
  assert.match(api, /NS\.completeJSON = function \(opts\) \{\s*return completeRequest\(opts, true\)/);
  assert.match(api, /signal: controller\.signal/);
  assert.match(api, /global\.addEventListener\('pagehide', onCallerAbort/);
  assert.match(api, /externalSignal\.removeEventListener\('abort', onCallerAbort/);
  assert.match(npc, /supportsAbortSignal === true/);
});
