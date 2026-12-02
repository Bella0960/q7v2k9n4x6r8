import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

function transport(withGate = true, respond) {
  const calls = [];
  const window = {PhoneStorage:{getApiConfig:()=>({model:'fixture',apiKey:'fixture',baseUrl:'https://example.invalid/v1'}),pushApiLog(){}}};
  const context = {window, AbortController, TextDecoder, setTimeout, clearTimeout,
    requestAnimationFrame: fn => fn(), fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (respond) return respond(body);
      return body.stream
        ? new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n')
        : Response.json({choices:[{message:{content:'{}'}}]});
    }};
  for (const name of [...(withGate ? ['phone_api'] : []), 'phone_stream']) {
    runInNewContext(readFileSync('shared/js/phone/' + name + '.js','utf8'), context);
  }
  return {window,calls};
}

test('all three chat entry points reject overflow before fetch', async () => {
  const {window,calls} = transport();
  const messages = [{role:'user',content:'😀'.repeat(24001)}];
  await assert.rejects(window.PhoneAPI.complete({messages}), /FINAL_PAYLOAD_BUDGET/);
  await assert.rejects(window.PhoneAPI.completeJSON({messages}), /FINAL_PAYLOAD_BUDGET/);
  const stream = await window.PhoneStream.chat({model:'fixture',apiKey:'fixture',baseUrl:'https://example.invalid/v1',messages,fallbackModels:[]});
  assert.equal(stream.ok,false);
  assert.equal(calls.length,0);
});

test('legal transport preserves wire shape; missing shared gate refuses streaming', async () => {
  const {window,calls} = transport();
  const messages = [{role:'user',content:'合成😀'}];
  const options = {model:'fixture',apiKey:'fixture',baseUrl:'https://example.invalid/v1',messages};
  assert.equal(await window.PhoneAPI.complete({messages}), '{}');
  assert.equal((await window.PhoneAPI.completeJSON({messages})).ok,true);
  assert.equal((await window.PhoneStream.chat(options)).ok,true);
  assert.deepEqual(calls.map(body=>body.stream),[false,false,true]);
  assert.deepEqual(calls.map(body=>body.messages),[messages,messages,messages]);
  const absent = transport(false);
  assert.equal((await absent.window.PhoneStream.chat(options)).ok,false);
  assert.equal(absent.calls.length,0);
});


test('streaming fallback rechecks authorization before the second request', async () => {
  let allowed = true;
  const {window, calls} = transport(true, () => {
    allowed = false;
    return new Response('', {status: 503});
  });
  const result = await window.PhoneStream.chat({
    model: 'fixture', fallbackModels: ['backup'], apiKey: 'fixture',
    baseUrl: 'https://example.invalid/v1',
    messages: [{role: 'system', content: '合成'}],
    verifyDispatch() {
      if (!allowed) throw new Error('context revoked');
    }
  });
  assert.deepEqual(calls.map(body => body.model), ['fixture']);
  assert.equal(result.error.kind, 'config');
});
