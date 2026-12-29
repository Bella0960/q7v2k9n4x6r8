import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

// Both archives share the visibility projection. Keep existing file coverage
// and exercise the actual group album entry in both supported browser engines.
for (const engine of ['chromium','webkit']) {
  for (const file of ['group-file-archive.browser.mjs','group-image-archive.browser.mjs']) {
    test(file + ' ' + engine, {timeout:125000}, () => {
      const env={...process.env,ENGINE:engine};
      const result=spawnSync(process.execPath,['tests/'+file],{env,encoding:'utf8',timeout:115000,maxBuffer:4*1024*1024});
      assert.ifError(result.error);
      assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
      assert.match(result.stdout,/PASS (?:real group file archive|actual group album)/);
    });
  }
}
