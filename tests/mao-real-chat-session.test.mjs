import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const page = readFileSync(new URL('../chat/contacts/real-chat.html', import.meta.url), 'utf8');
const client = page.slice(page.indexOf('const $=id'), page.indexOf('async function setupDevice'));

function session(fetch) {
  const nodes = new Map();
  const revoked = [];
  const document = {getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, {textContent:'', classList:{toggle(){}}});
    return nodes.get(id);
  }};
  const api = runInNewContext(client + `
    owner={id:'MAO-AAAAAAAAAAAA'};
    $('peerTitle').textContent='好友';
    $('log').textContent='已解密消息';
    activeUrls.add('blob:private');
    ({api,stop});
  `, {
    document, fetch, AbortController, setTimeout, clearTimeout, location:{search:''}, URLSearchParams,
    URL:{revokeObjectURL(url){revoked.push(url);}}, discardRecording(){}
  });
  return {...api, nodes, revoked};
}

test('authoritative session and friendship failures clear decrypted content', async () => {
  for (const [status, code] of [[401,'SOCIAL_LOGIN_REQUIRED'], [403,'IDENTITY_AUTHORITY_CHANGED'],
    [409,'SOCIAL_FRIENDSHIP_CHANGED'], [409,'E2EE_KEY_CHANGED']]) {
    const client = session(async () => Response.json({ok:false,error:{code}}, {status}));
    await assert.rejects(client.api('/api/social/e2ee/keys'));
    assert.equal(client.nodes.get('log').textContent, '');
    assert.equal(client.nodes.get('peerTitle').textContent, '私人对话');
    assert.deepEqual(client.revoked, ['blob:private']);
    await assert.rejects(client.api('/api/social/e2ee/keys'), /会话已关闭/);
  }
});

test('a transient failure can be retried, and a response arriving after close is discarded', async () => {
  let respond;
  const client = session(() => new Promise(resolve => {respond=resolve;}));
  const first = client.api('/api/social/e2ee/keys');
  respond(Response.json({ok:false}, {status:503}));
  await assert.rejects(first, error => error.retryable === true);
  assert.equal(client.nodes.get('log').textContent, '已解密消息');

  const retry = client.api('/api/social/e2ee/keys');
  client.stop();
  respond(Response.json({ok:true}));
  await assert.rejects(retry, /会话已关闭/);
});

test('online and visible-page recovery uses the same closed-session-guarded message sync', () => {
  assert.match(page, /window\.addEventListener\('online',\(\)=>fetchMessages\(\)\)/);
  assert.match(page, /document\.addEventListener\('visibilitychange',\(\)=>\{\s*if\(document\.visibilityState==='visible'&&!closed\)fetchMessages\(\);\s*\}\)/);
  const start = page.indexOf('async function fetchMessages(){');
  const end = page.indexOf('\n// The attachment fetch', start);
  assert.ok(start >= 0 && end > start);
  const source = page.slice(start, end);
  assert.match(source, /if\(closed\|\|!owner\|\|!device\|\|polling\)return/);
  assert.match(source, /if\(closed\|\|epoch!==identityEpoch\)return/);
});

test('received media failures stay scoped to the active epoch and friendship', async () => {
  const start = page.indexOf('async function loadMediaForBubble(');
  const end = page.indexOf('function mediaReady()', start);
  assert.ok(start >= 0 && end > start);
  let attempts = 0;
  const context = {
    closed:false, identityEpoch:1, friendshipId:'friendship', peer:'peer',
    async api() {
      attempts++;
      throw Object.assign(new Error('fixture'), {retryable: attempts === 1});
    }
  };
  const bubble = { textContent:'', title:'' };
  const load = runInNewContext(page.slice(start,end) + '\nloadMediaForBubble',context);
  await load({id:'image1',kind:'image'}, {}, bubble, 1, 'friendship', {});
  assert.equal(attempts,1);
  assert.equal(bubble.textContent,'图片暂时无法加载');

  context.identityEpoch = 2;
  const staleBubble = { textContent:'unchanged', title:'' };
  await load({id:'image2',kind:'image'}, {}, staleBubble, 1, 'friendship', {});
  assert.equal(staleBubble.textContent,'unchanged', 'a stale epoch must not replace visible media');

  context.identityEpoch = 1;
  const otherBubble = { textContent:'unchanged', title:'' };
  await load({id:'image3',kind:'image'}, {}, otherBubble, 1, 'other-friendship', {});
  assert.equal(otherBubble.textContent,'unchanged',
    'a different friendship relation must not write into the active conversation');
});
