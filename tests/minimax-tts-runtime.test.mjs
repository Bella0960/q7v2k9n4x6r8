import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/js/chat-tts.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(initial = {}) {
  const cfg = { enabled: true, apiKey: 'synthetic-key', ...initial };
  const requests = [], players = [], revoked = [], usage = [];
  let response = { status: 200, code: 0, hex: 'ff0102' }, seq = 0;
  class AudioControl {
    constructor(url) { this.url = url; players.push(this); }
    play() { return new Promise((resolve, reject) => { this.start = resolve; this.fail = reject; }); }
    pause() { this.paused = true; }
    removeAttribute() {}
  }
  const sandbox = {
    Blob, Audio: AudioControl, AbortController, setTimeout, clearTimeout,
    PhoneUsageLedger: { begin(meta) { usage.push({meta}); return meta; }, finish(token,result) { const item=usage.find(x=>x.meta===token); if(item)item.result=result; } },
    URL: {createObjectURL: () => 'blob:fixture/' + ++seq, revokeObjectURL: url => revoked.push(url)},
    localStorage: {getItem(key) { return key === 'minimax_tts_config' ? JSON.stringify(cfg) :
      key === 'chat_voice_id_role-a' ? 'role-voice' : null; }},
    fetch: async (url, init) => {
      requests.push({url, auth: init.headers.Authorization, body: JSON.parse(init.body)});
      const {status, code, hex} = response;
      return {ok: status === 200, status, text: async () => JSON.stringify({
        base_resp: {status_code: code, status_msg: 'provider echoed synthetic-key'}, data: {audio: hex}
      })};
    }
  };
  runInNewContext(source, sandbox);
  return {cfg, requests, players, revoked, usage, tts: sandbox.MaomaoTTS,
    respond(next) { response = { status: 200, code: 0, hex: 'ff0102', ...next }; }};
}

test('holds success until native playback and reuses a verified warm clip without a second request', async () => {
  const f = setup({model:'speech-02', version:'global'});
  const states = []; let settled = false;
  const pending = f.tts.speak('中文试听', {roleId:'role-a', onState: s => states.push(s)}).then(r => { settled = true; return r; });
  await tick();
  assert.equal(settled,false);
  assert.deepEqual(states,['loading']);
  assert.equal(f.requests[0].url,'https://api.minimax.io/v1/t2a_v2');
  assert.equal(f.requests[0].body.model,'speech-02-turbo');
  assert.equal(f.requests[0].body.output_format,'hex');
  assert.equal(f.requests[0].body.audio_setting.format,'mp3');
  assert.equal(f.requests[0].body.text,'中文试听');
  assert.equal(f.requests[0].body.voice_setting.voice_id,'role-voice');
  f.players[0].start();
  assert.equal((await pending).played,true);
  assert.deepEqual(states,['loading','playing']);
  const repeat = f.tts.speak('中文试听',{roleId:'role-a'});
  assert.equal(f.players.length,2,'warm playback starts directly on repeat tap');
  f.players[1].start();
  assert.equal((await repeat).cached,true);
  assert.equal(f.requests.length,1);
  assert.equal(f.usage.length,1,'cached playback must not count as a request');
  assert.equal(f.usage[0].meta.feature,'tts');assert.equal(f.usage[0].meta.roleId,'role-a');assert.equal(f.usage[0].result.state,'success');assert.equal(f.usage[0].result.usage,undefined);
  assert.ok(!JSON.stringify(f.usage).includes('synthetic-key'));assert.ok(!JSON.stringify(f.usage).includes('中文试听'));
  assert.deepEqual(f.revoked,[]);
  f.tts.clearCache();
  assert.deepEqual(f.revoked,['blob:fixture/1']);
});

test('decoder rejection revokes corrupt audio, does not mark playback, and allows a fresh retry', async () => {
  const f = setup(), states = [];
  let pending = f.tts.speak('测试',{onState: s => states.push(s)});
  await tick();
  assert.equal(f.requests[0].url,'https://api.minimax.cn/v1/t2a_v2');
  assert.equal(f.requests[0].body.model,'speech-01-turbo');
  f.players[0].fail(Object.assign(new Error('decode'),{name:'NotSupportedError'}));
  await assert.rejects(pending,{code:'AUDIO_DECODE'});
  assert.deepEqual(states,['loading','error']);
  assert.deepEqual(f.revoked,['blob:fixture/1']);
  pending = f.tts.speak('测试');
  await tick();
  assert.equal(f.requests.length,2);
  f.players[1].start();
  assert.equal((await pending).cached,false);
  f.tts.clearCache();
});

test('stopping a pending decoder aborts silently and cannot cache a late result', async () => {
  const f = setup({model:'speech-02-hd',groupId:'legacy+group'}), states = [];
  const pending = f.tts.speak('停止测试',{onState: s => states.push(s)});
  await tick();
  assert.equal(f.requests[0].url,'https://api.minimaxi.com/v1/t2a_v2?GroupId=legacy%2Bgroup');
  assert.equal(f.requests[0].body.model,'speech-02-hd');
  f.tts.stop();
  assert.equal((await pending).aborted,true);
  f.players[0].start(); await tick();
  assert.deepEqual(states,['loading']);
  assert.deepEqual(f.revoked,['blob:fixture/1']);
});

test('separates provider problems, leaves bare 429 ambiguous, and does not expose raw messages', async () => {
  const f = setup();
  for (const [status, code, expected] of [[200,1008,'QUOTA'],[200,2053,'QUOTA'],[200,1002,'RATE_LIMIT'],
    [429,0,'HTTP_429'],[200,2049,'CREDENTIALS'],[200,2042,'VOICE'],[200,2022,'MODEL']]) {
    f.respond({status,code});
    await assert.rejects(f.tts.speak('测试失败'), error => error.code === expected && !error.message.includes('synthetic-key'));
  }
  assert.equal(f.players.length,0);
  assert.equal(f.requests.length,7,'no hidden retries');
  assert.equal(f.usage.length,7);assert.ok(f.usage.every(e=>e.result.state==='error'&&e.result.usage===undefined));assert.equal(f.usage[3].result.status,429);assert.ok(!JSON.stringify(f.usage).includes('synthetic-key'));
});
