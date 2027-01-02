import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';

const source=readFileSync('settings/js/backup.js','utf8').replace(
  '    // 新功能使用 MAOMAOBackupRegistry.register()',
  '    window.backupTest={backupTargets,dumpDatabase,restoreDatabase}; //');
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8>'}));
    await page.goto('https://fixture.invalid/');
    await page.addScriptTag({content:source});
    const result=await page.evaluate(async()=>{
      const owner='MAO-AAAAAAAAAAAA';
      window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:owner};
      const api=window.backupTest;
      const def=api.backupTargets().find(x=>x.db==='mao-couple-personal-portrait');
      const restore=rows=>api.restoreDatabase(def.db,def.version,def.stores,{personal:rows},false,true);
      const dump=async()=>(await api.dumpDatabase(def.db,def.version,def.stores)).data.personal;
      const canvas=document.createElement('canvas');
      const jpeg=canvas.toDataURL('image/jpeg');
      const rows=[owner,JSON.stringify([owner,'partner','test-role'])].map(__key=>({__key,__value:jpeg}));
      await restore(rows);
      const snapshot=await dump();
      await restore([]);
      const empty=(await dump()).length;
      await restore(JSON.parse(JSON.stringify(snapshot)));
      let rejected=0;
      for(const invalid of [{__key:'MAO-BBBBBBBBBBBB',__value:jpeg},{__key:owner,__value:'bad'}]){
        try{await restore([invalid]);}catch{rejected++;}
      }
      await api.restoreDatabase(def.db,def.version,def.stores,undefined,false,true);
      const actual=await dump();
      return {empty,rejected,count:actual.length,same:rows.every(r=>actual.some(a=>a.__key===r.__key&&a.__value===r.__value))};
    });
    assert.deepEqual(result,{empty:0,rejected:2,count:2,same:true});
    console.log(engine.name(),'PASS');
  }finally{await browser.close();}
}
