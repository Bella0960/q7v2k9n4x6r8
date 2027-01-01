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
      const pageErrors=[];
      for(const match of stderr.matchAll(/^FILE_WRITER_PAGEERROR=(.{1,1000})$/gm)){
        if(pageErrors.length>=8)break;
        try{
          const row=JSON.parse(match[1]);
          if(!/^[a-z-]{1,36}$/.test(row.stage)||!/^(?:Error|TypeError|ReferenceError|SyntaxError|RangeError|SecurityError|AbortError|NetworkError|QuotaExceededError|InvalidStateError|NotAllowedError|DOMException|OtherError)$/.test(row.name)||
             !/^(?:missing-reference|undefined-object|null-object|not-callable|network-failure|operation-aborted|storage-denied|other)$/.test(row.classification)||
             !Array.isArray(row.frames)||row.frames.length>6||row.frames.some(frame=>typeof frame!=='string'||!/^\/(?:shared\/js|chat\/v21|assets)\/[A-Za-z0-9_.\/-]{1,150}\.(?:js|mjs|html):\d{1,7}:\d{1,7}$/.test(frame)))continue;
          pageErrors.push({stage:row.stage,name:row.name,classification:row.classification,frames:row.frames});
        }catch{}
      }
      throw new Error(`UTF-8 writer ${engine} failed at ${stage} (inner line ${line}); pageerrors=${JSON.stringify(pageErrors)}`,{cause:error});
    }
  });
}
