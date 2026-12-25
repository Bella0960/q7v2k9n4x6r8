/* Run the newly required entry-point checks in both engines through the existing
 * full Node QA gate. No real model or account calls: each script supplies mocks. */
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
const scripts=['tests/couple-ambient-motion.browser.mjs','tests/couple-no-static-demo.browser.mjs','tests/memory-business.browser.mjs'];
for (const engine of ['chromium','webkit']) {
  test('couple archive, moving gradient and memory perspective '+engine, {timeout:240000}, () => {
    // Required engines are installed by the existing QA runner before Node discovery.
    // Missing tooling is a failure, not a silent skip.
    assert.ok(existsSync(engine==='webkit'?webkit.executablePath():process.env.CHROMIUM_PATH||chromium.executablePath()),engine+' not installed');
    for(const script of scripts){
      const {status,signal,error,stdout,stderr}=spawnSync(process.execPath,[script],{env:{...process.env,ENGINE:engine},encoding:'utf8',timeout:75000,maxBuffer:4*1024*1024});
      assert.equal(status,0,`${script} (${engine}) ${signal||''} ${error?.message||''}\n${stdout}\n${stderr}`);
    }
  });
}
