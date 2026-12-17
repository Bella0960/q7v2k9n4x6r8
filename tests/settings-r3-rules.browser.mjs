import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer();
const browser=await chromium.launch();
try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(4000);
  await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await page.goto(server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded'});
  await page.locator('.lp-item[data-idx="5"]').click();
  const host=page.locator('.v9-shadow-host[data-v9-page="06"]');
  const el=s=>host.locator(s);
  await el('#addRuleButton').click();
  await el('#ruleNameInput').fill('Fixture');
  await el('#rulePatternInput').fill('sample');
  const read=()=>page.evaluate(()=>localStorage.getItem('regex_rules'));
  const before=await read();
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(k==='regex_rules'&&!window.allowRules)throw new Error('fixture');
      return write.call(this,k,v);
    };
  });
  const submit=()=>el('#ruleForm').evaluate(form=>form.requestSubmit());
  await submit();
  assert.equal(await read(),before);
  assert.match(await el('#toast').textContent(),/未保存/);
  assert.equal(await el('#ruleNameInput').inputValue(),'Fixture');
  await page.evaluate(()=>window.allowRules=true);
  await submit();
  const saved=await read();
  assert.equal(JSON.parse(saved).filter(x=>x.name==='Fixture').length,1);
  const row=el('.rule-item').filter({hasText:'Fixture'});
  await row.locator('.rule-main').click();
  const remove=row.getByRole('button',{name:/DELETE/});
  await remove.click();
  assert.match(await el('#confirmCopy').textContent(),/无法撤销/);
  await el('[data-close-confirm]').last().click();
  assert.equal(await read(),saved);
  await remove.click();
  await page.evaluate(()=>window.allowRules=false);
  await el('#confirmDeleteButton').click();
  assert.equal(await read(),saved);
  assert.match(await el('#toast').textContent(),/未保存/);
  await page.evaluate(()=>window.allowRules=true);
  await el('#confirmDeleteButton').click();
  assert.ok(!JSON.parse(await read()).some(x=>x.name==='Fixture'));
  console.log('PASS isolated rule save/delete failure, retry and cancel');
} finally {await browser.close();await server.close();}
