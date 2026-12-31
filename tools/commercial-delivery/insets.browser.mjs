// Run from the repository root with a JDK and Playwright Chromium.
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const dir=await mkdtemp(join(tmpdir(),'mao-insets-'));
try {
  const probe=join(dir,'Probe.java');
  await writeFile(probe,`package com.maomao.phone;
    class Probe {public static void main(String[] args) {
      for(int n:new int[]{72,36,0}) System.out.println(DesktopInsets.script(n));
    }}`);
  execFileSync('javac',['-d',dir,probe,'android/app/src/main/java/com/maomao/phone/DesktopInsets.java']);
  const scripts=execFileSync('java',['-cp',dir,'com.maomao.phone.Probe'],{encoding:'utf8'}).trim().split('\n');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    for(const deviceScaleFactor of [1,2,3]) {
      const page=await browser.newPage({deviceScaleFactor,offline:true});
      await page.setContent('<head><script>'+scripts[0]+'</script></head><body class="maomao-home"><div class="phone-screen"></div></body>');
      const padding=()=>page.locator('.phone-screen').evaluate(el=>parseFloat(getComputedStyle(el).paddingTop));
      assert.equal(await padding(),72/deviceScaleFactor);
      await page.evaluate(scripts[1]);
      await page.evaluate(scripts[1]);
      assert.equal(await padding(),36/deviceScaleFactor);
      assert.equal(await page.locator('style[data-mao-native-insets]').count(),1);
      await page.evaluate(()=>document.body.className='settings');
      assert.equal(await padding(),0);
      await page.evaluate(()=>document.body.className='maomao-home');
      await page.evaluate(scripts[2]);
      assert.equal(await padding(),0);
      // Simulate returning from fullscreen after the page replaced its head.
      await page.evaluate(()=>document.querySelector('style[data-mao-native-insets]').remove());
      await page.evaluate(scripts[0]);
      await page.evaluate(scripts[0]);
      assert.equal(await padding(),72/deviceScaleFactor);
      assert.equal(await page.locator('style[data-mao-native-insets]').count(),1);
      await page.close();
    }
    console.log('PASS pre-body commit, three densities, repeated inset change, non-home and reset');
  } finally {await browser.close();}
} finally {await rm(dir,{recursive:true,force:true});}
