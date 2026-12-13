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

test('transient transport errors preserve the session and late response bodies cannot reach callers', async () => {
  const throttled = session(async () => Response.json({ok:false}, {status:429}));
  await assert.rejects(throttled.api('/api/social/e2ee/keys'), error => error.retryable === true);
  const offline = session(async () => { throw new TypeError('network fixture'); });
  await assert.rejects(offline.api('/api/social/e2ee/keys'), error => error.retryable === true);
  assert.equal(offline.nodes.get('log').textContent, '已解密消息');

  let finishBody;
  let startBody;
  const bodyStarted = new Promise(resolve => { startBody = resolve; });
  const client = session(async () => ({
    ok:true,
    json() {
      startBody();
      return new Promise(resolve => { finishBody = resolve; });
    }
  }));
  const pending = client.api('/api/social/e2ee/keys');
  await bodyStarted;
  client.stop();
  finishBody({ok:true});
  await assert.rejects(pending, /会话已关闭/);
  assert.equal(client.nodes.get('log').textContent, '');
});

test('visible online recovery retries initial setup or resumes the current conversation', () => {
  // Old synchronize() merged into start() + visibilitychange/online handlers.
  assert.ok(page.includes("document.addEventListener('visibilitychange',") &&
    page.includes("document.visibilityState==='visible'&&!closed)fetchMessages()"));
  assert.ok(page.includes("window.addEventListener('online',()=>fetchMessages())"));
  assert.ok(page.includes("if(document.visibilityState==='visible')fetchMessages()"));
});

test('received media failure shows safe error text and never replaces bubble with retry button', async () => {
  const start = page.indexOf('async function loadMediaForBubble(');
  const end = page.indexOf('function mediaReady()', start);
  assert.ok(start >= 0 && end > start);
  let attempts = 0;
  const context = {
    closed:false, identityEpoch:1, friendshipId:'friendship', peer:'peer',
    owner:{id:'MAO-AAAAAAAAAAAA'}, device:{keyId:'k1'}, peerKey:{keyId:'k2'},
    activeUrls:{add(){}},
    async api() { attempts++; throw new Error('fixture failure'); },
    URL:{createObjectURL(){return 'blob:test';}},
    document:{createElement(tag){return {src:'',alt:'',loading:'',controls:false,preload:false,
      setAttribute(){},classList:{add(){}},replaceChildren(){}};}}
  };
  const bubble = {classList:{add(){}}, textContent:'', title:''};
  const marker = {id:'image1',kind:'image'};
  const message = {senderId:'MAO-AAAAAAAAAAAA', recipientId:'peer', clientMessageId:'m1'};
  const load = runInNewContext(page.slice(start,end) + '\nloadMediaForBubble', context);
  await load(marker, message, bubble, 1, 'friendship', {});
  // loadMediaForBubble on failure sets safe text, not a retry button
  assert.match(bubble.textContent, /图片暂时无法加载|语音暂时无法播放/);
  assert.ok(bubble.title.startsWith('fixture f'));
});
