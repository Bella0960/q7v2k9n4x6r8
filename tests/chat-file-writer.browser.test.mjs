import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
for(const engine of ['chromium','webkit']) {
  test('真实聊天文件 UTF-8 writer '+engine,{timeout:120000},()=>{
    try {
      execFileSync(process.execPath,['tests/chat-file-writer.browser.mjs'],{env:{...process.env,ENGINE:engine},encoding:'utf8',timeout:110000,stdio:'pipe'});
    } catch (error) {
      const stderr=String(error.stderr || '');
      const stage=/^FILE_WRITER_STAGE=([a-z-]+)$/m.exec(stderr)?.[1] || 'process';
      const line=/chat-file-writer\.browser\.mjs:(\d+):/.exec(stderr)?.[1] || 'unknown';
      throw new Error(`UTF-8 writer ${engine} failed at ${stage} (inner line ${line})`,{cause:error});
    }
  });
}
