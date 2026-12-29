import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
for(const engine of ['chromium','webkit']) {
  test('真实聊天文件 UTF-8 writer '+engine,{timeout:120000},()=>{
    execFileSync(process.execPath,['tests/chat-file-writer.browser.mjs'],{env:{...process.env,ENGINE:engine},encoding:'utf8',timeout:110000,stdio:'pipe'});
  });
}
