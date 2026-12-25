import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../shared/js/chat-v21-chat-runtime.js',import.meta.url),'utf8');
test('human details only accept short self-authored content with no history or recipient target',()=>{
 const from=source.indexOf('  function validateHumanChatDetail('),to=source.indexOf('  NS.validateHumanChatDetail',from);
 assert.ok(from>=0&&to>from);
 const validate=new Function(source.slice(from,to)+';return validateHumanChatDetail;')();
 for(const wire of [{type:'chat_typo',text:'晚安哇哇',correction:'晚安哇'},{type:'chat_recall',text:'想了想还是不说'}])assert.ok(validate(wire));
 for(const wire of [
  {type:'chat_recall',text:'删掉',targetMid:'user'},
  {type:'chat_typo',text:'好',correction:'好'},
  {type:'chat_typo',text:'',correction:'好'},
  {type:'chat_recall',text:'x'.repeat(81)},
  {type:'chat_recall',text:'a\nb'},
  {type:'chat_recall',text:'x',roleId:'other'},
  {type:'CHAT_RECALL',text:'x'},
  {type:'chat_recall',text:'',target:'assistant'}
 ])assert.equal(validate(wire),null);
});
