import assert from 'node:assert/strict';
import {chromium} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const serve=await startPwaBuiltServer(),b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
try {
const p=await b.newPage({viewport:{width:411,height:818},isMobile:true,hasTouch:true,serviceWorkers:'block'});
await p.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-FONTFIXTURE01',role:'user',status:'active'}}}));
// Synthetic TrueType fixture from FontTools FontBuilder: only A (a triangle) and .notdef.
const font={name:'audit-triangle.ttf',mimeType:'font/ttf',buffer:Buffer.from('AAEAAAAKAIAAAwAgT1MvMkUhRJkAAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlmGN8uDwAAAcwAAAAYaGVhZDBtWb4AAACsAAAANmhoZWEF3gJaAAAA5AAAACRobXR4AyAAAAAAAYgAAAAGbG9jYQAMAAAAAAHEAAAABm1heHAABAAFAAABCAAAACBuYW1lIqFJnQAAAeQAAAE+cG9zdAAoAAAAAAMkAAAAJgABAAAAAQAAMPZpOV8PPPUAAwPoAAAAAOdNixEAAAAA502LEQBkAAACWAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAK8AGQAZAJYAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwK8AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACvAAAAGQAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAAwAAAABAGQAAAJYArwAAgAAMxMTZPr6Arz9RAAAAAoAfgABAAAAAAABAA4AAAABAAAAAAACAAcADgABAAAAAAADABUAFQABAAAAAAAEABYAKgABAAAAAAAGABUAFQADAAEECQABABwAQAADAAEECQACAA4AXAADAAEECQADACoAagADAAEECQAEACwAlAADAAEECQAGACoAakF1ZGl0IFRyaWFuZ2xlUmVndWxhckF1ZGl0VHJpYW5nbGUtUmVndWxhckF1ZGl0IFRyaWFuZ2xlIFJlZ3VsYXIAQQB1AGQAaQB0ACAAVAByAGkAYQBuAGcAbABlAFIAZQBnAHUAbABhAHIAQQB1AGQAaQB0AFQAcgBpAGEAbgBnAGwAZQAtAFIAZQBnAHUAbABhAHIAQQB1AGQAaQB0ACAAVAByAGkAYQBuAGcAbABlACAAUgBlAGcAdQBsAGEAcgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAACQAAA==','base64')};
const bad={name:'broken.ttf',mimeType:'font/ttf',buffer:Buffer.from('test fixture: not a font')};
const active=()=>p.evaluate(()=>localStorage.getItem('active_font_preset_id'));
await p.goto(serve.origin+'/settings/font-settings.html');await p.locator('#fontFileInput').setInputFiles(font);await p.locator('#fontSchemeName').fill('元字体复核');await p.locator('#saveFontPresetBtn').click();
await p.locator('#fontHint').filter({hasText:'已保存并应用'}).waitFor();const previous=await active();assert.ok(previous);
assert.ok(await p.evaluate(async()=> (await document.fonts.load('14px MAOMAOUserFont','A')).length>0));
await p.locator('#fontFileInput').setInputFiles(bad);await p.locator('#fontSchemeName').fill('损坏样本');await p.locator('#saveFontPresetBtn').click();await p.locator('#fontHint').filter({hasText:'无法解析'}).waitFor();assert.equal(await active(),previous);
await p.reload();assert.equal(await active(),previous);
await p.goto(serve.origin+'/settings/settings.html?page=05&sub=font-manager');const form=p.locator('#fontFile.hidden-file');await form.waitFor({state:'attached'});await form.setInputFiles(bad);
await p.getByText(/FONT NOT SAVED.*无法解析/).last().waitFor({timeout:7000});assert.equal(await active(),previous);
await form.setInputFiles(font);await p.getByText(/自定义字体已启用/).last().waitFor({timeout:7000});assert.notEqual(await active(),previous);
console.log('Font: real TTF, bad TTF, existing scheme preserved and refresh, both Settings entries passed.');
}finally{await b.close();await serve.close()}
