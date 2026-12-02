import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync('shared/js/phone/phone_context.js', 'utf8');
const timeline = readFileSync('shared/js/phone/role-public-timeline.js', 'utf8');
test('final messages count all text and encoded images', () => {
  const window = {};
  runInNewContext(source, {window, TextEncoder});
  const check = window.PhoneContext.checkFinalMessages;
  assert.ok(check([{role:'system',content:'😀'.repeat(23990)}]).ok);
  assert.equal(check([{role:'system',content:'中'.repeat(24001)}]).ok, false);
  assert.equal(check([{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,'+'A'.repeat(4*1024*1024)}}]}]).ok, false);
});

test('pending chat privacy check rejects account changes and removed posts', () => {
  const post = {authorId:'a', visibility:'public', time:Date.now(), content:'synthetic fixture'};
  let records = [post];
  let account = 'fixture-a';
  const window = {
    document:{querySelector:()=>({content:account})},
    __MAO_ACCOUNT_SCOPE__:{ready:true,accountId:account,role:'super_admin'},
    localStorage:{getItem:()=>null},
    PhoneStorage:{getCharacters:()=>[{id:'a'}],result:{getMoments:()=>({ok:true,value:records})}}
  };
  runInNewContext(timeline, {window});
  runInNewContext(source, {window, TextEncoder});
  const context = window.PhoneContext.prepareChatPrivacy('a');
  assert.match(context.text,/synthetic fixture/);
  context.verify();
  records = [];
  assert.throws(()=>context.verify(), /CHAT_PERMISSION_CHANGED/);
  account = 'fixture-b';
  assert.throws(()=>context.verify(), /CHAT_SCOPE_CHANGED/);
});
