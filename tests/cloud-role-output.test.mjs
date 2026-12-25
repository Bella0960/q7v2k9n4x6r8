import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCloudRoleOutput} from '../worker/lib/cloud-role-output.js';
const modern=(message={},choice={})=>({object:'chat.completion',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'Welcome!',refusal:null,tool_calls:null,...message},...choice}]});
test('real REST chat completion and legacy binding response are both accepted',()=>{
  assert.equal(parseCloudRoleOutput(modern()),'Welcome!');
  assert.equal(parseCloudRoleOutput({response:'  早上好。  '}),'早上好。');
  assert.equal(parseCloudRoleOutput({...modern(),response:'Welcome!'}),'Welcome!');
});
test('malformed modern results, ambiguous envelopes, refused or tool output fail closed',()=>{
  const bad=[null,undefined,42,[],{}, {response:''}, {response:' '}, {response:'x'},
    {response:'https://bad.example/'},{response:'<script>'},{response:'hello\nthere'},
    {response:'好'.repeat(221)}, {response:'抱歉，我无法生成'}, {response:'I cannot assist'},
    {choices:[],response:'fallback'},{choices:[{},{}],response:'fallback'},
    {...modern(),response:'different'},{...modern(),success:false},{...modern(),errors:[{}]},
    {...modern(),errors:'bad'},modern({role:'tool'}),modern({content:[{text:'Hello'}]}),
    modern({refusal:'Cannot'}),modern({tool_calls:[{}]}),modern({function_call:{}}),
    modern({}, {finish_reason:'tool_calls'}),modern({}, {finish_reason:'length'}),
    modern({}, {finish_reason:'content_filter'}),modern({}, {index:1}),
    {response:'legacy',finish_reason:'length'}, {response:'legacy',tool_calls:[{}]}];
  for(const value of bad) assert.equal(parseCloudRoleOutput(value),'',JSON.stringify(value));
});
