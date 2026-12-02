import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync('shared/js/phone/phone_context.js', 'utf8');
const api = readFileSync('shared/js/phone/phone_api.js', 'utf8');
const timeline = readFileSync('shared/js/phone/role-public-timeline.js', 'utf8');
test('final messages count all text and encoded images', () => {
  const window = {};
  runInNewContext(api, {window, console});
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
    RoleWorldbookBindings:{filterBooks:()=>({ok:true,books:[]})},
    PhoneStorage:{getWorldbooks:()=>[],getCharacters:()=>[{id:'a'}],result:{getMoments:()=>({ok:true,value:records})}}
  };
  runInNewContext(timeline, {window});
  runInNewContext(api, {window, console});
  runInNewContext(source, {window, TextEncoder});
  const context = window.PhoneContext.prepareChatPrivacy('a');
  assert.match(context.text,/synthetic fixture/);
  context.verify();
  records = [];
  assert.throws(()=>context.verify(), /CHAT_PERMISSION_CHANGED/);
  account = 'fixture-b';
  assert.throws(()=>context.verify(), /CHAT_SCOPE_CHANGED/);
});

test('budget removes only old complete turns and preserves required content', () => {
  const window = {};
  runInNewContext(api, {window, console});
  runInNewContext(source, {window, TextEncoder});
  const system = {role:'system',content:'身份与协议'};
  const user = {role:'user',content:'保留😀'};
  const assistant = {role:'assistant',content:'保留多气泡'};
  const messages = [system, {role:'user',content:'旧'}, {role:'assistant',content:'😀'.repeat(25000)},
    {role:'assistant',content:'同一个旧回合'}, user, assistant];
  assert.ok(window.PhoneContext.fitChatMessages(messages).ok);
  assert.deepEqual(messages,[system,user,assistant]);
  assert.equal(window.PhoneContext.fitChatMessages([{role:'system',content:'中'.repeat(25000)},user]).ok,false);
});

test('budget drops optional system sections in priority order without cutting protocol or current message', () => {
  const window = {};
  runInNewContext(api, {window, console});
  runInNewContext(source, {window, TextEncoder});
  const recall = '\n\n【召回】' + '😀'.repeat(24000);
  const dynamics = '\n\n【动态】公开内容';
  const protocol = '【身份】角色\n【协议】保留😀';
  const messages = [{role:'system',content:protocol + dynamics + recall}, {role:'user',content:'当前请求'}];
  assert.ok(window.PhoneContext.fitChatMessages(messages, {}, [recall,dynamics]).ok);
  assert.equal(messages[0].content, protocol + dynamics);
  assert.equal(messages[1].content, '当前请求');
});
