const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
const browser=await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});
try{
const page=await browser.newPage({serviceWorkers:'block',hasTouch:true,isMobile:true});
page.setDefaultTimeout(2800);
const errors=[];
page.on('pageerror',e=>{console.log('error',e.message.slice(0,88));errors.push(e.message)});
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 if(u.origin!=='http://localhost:4498')return route.abort();
 const name=u.pathname.slice(1);
 const file=path.resolve(process.env.ROOT||'.',name);
 if(!file.startsWith(process.cwd()+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();
 return route.fulfill({path:file});
});
page.on('dialog',async d=>{console.log('dialog',d.message().slice(0,65));await d.dismiss()});
await page.addInitScript(()=>{
 if(!localStorage.maomao_novel_author_v1)localStorage.maomao_novel_author_v1=JSON.stringify({works:[{id:'w',title:'交接回归作品',chapters:[{id:'c',title:'章节',body:'甲\n乙'}],notes:[{id:'r1',type:'读者',reader:'R',text:'hello'}],activeChapterId:'c'}],activeId:'w'});
});
await page.goto('http://localhost:4498/novel/workshop.html');
if(!process.env.ONLY)for(const width of [360,375,390,393,412,430,600,768]){
 await page.setViewportSize({width,height:width>500?1024:812});
 for(const tab of ['library','studio','readers','author']){
   await page.tap('.global-nav button[data-target="'+tab+'"]');
   await page.waitForSelector('.page-view.active.page-'+tab);
   await page.waitForTimeout(300);
   const geo=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.querySelector('.page-view.active').scrollWidth]);
   if(geo[0]>width+1||geo[2]>width+1)throw Error(tab+JSON.stringify(geo));
 }
 console.log('PASS',width);
}
const tap=s=>page.locator(s).first().tap(),tab=t=>tap('.global-nav [data-target='+t+']');
const db=()=>page.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_v1));
const ok=()=>tap('.novel-modal-shade.open [data-modal-ok]');
await page.reload();
const work=await page.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_v1).works.find(w=>w.id==='w'));
assert.equal(work.chapters[0].body,'甲\n乙');
await tap('.book-title');await tap('[data-book-rename]');await page.fill('#renameTitle','renamed');await ok();
await page.waitForFunction(()=>JSON.parse(localStorage.maomao_novel_author_v1).works[0].title==='renamed');
console.log('PASS rename');
await tap('.book-desc');await page.fill('.page-studio #scrollArea .text-content','first edit');
await page.waitForTimeout(850);
assert.equal((await db()).works[0].chapters[0].body,'first edit');
await tap('.page-studio .chapter-tag');await tap('[data-add-chapter]');
await page.fill('.page-studio #scrollArea .text-content','second edit');
await page.waitForTimeout(850);
await tap('[data-export-manuscript]');await tap('[data-safe-history]');
assert.equal(await page.locator('[data-version]').count(),1);await ok();
await tab('readers');await tap('.page-readers .header-status .clickable-text');await tap('[data-rread]');
assert.ok((await db()).works[0].notes[0].read);
console.log('PASS reader');
await ok();await tab('author');await tap('#edit-btn');
await page.locator('.page-author .edit-target').first().fill('Author Test');await tap('#edit-btn');
assert.equal(await page.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_profile_v1).name),'Author Test');
console.log('PASS author');
await page.reload();
assert.deepEqual((await db()).works[0].chapters.map(c=>c.body),['first edit','second edit']);
await tap('.book-desc');await tap('[data-export-manuscript]');
const event=page.waitForEvent('download');await tap('[data-safe-export]');
const backup=JSON.parse(fs.readFileSync(await (await event).path(),'utf8'));
assert.equal(backup.state.books[0].chapters.length,2);
await tab('library');await tap('.book-title');await tap('[data-book-delete]');await Promise.all([page.waitForEvent('load'),ok()]);
assert.equal((await db()).works.length,0);assert.equal((await db()).workshopTrash.length,1);
await page.waitForLoadState('load');await page.waitForSelector('#novelBackupInput',{state:'attached'});await page.setInputFiles('#novelBackupInput',{name:'file.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
await Promise.all([page.waitForEvent('load'),ok()]);await page.waitForFunction(()=>JSON.parse(localStorage.maomao_novel_author_v1).works.length===1);
assert.deepEqual((await db()).works[0].chapters.map(c=>c.body),['first edit','second edit']);
console.log('PASS delete, recovery and both chapters');
await page.reload();
const risk=await page.evaluate(()=>{
 const key='maomao_novel_author_v1',raw=localStorage.getItem(key);
 let failed=false;try{NovelWorkshopBridge.planImport({format:'MAO-NOVEL-WORKSHOP-BACKUP',version:1,state:{books:[{id:'bad',title:'bad',chapters:[{}]}]}})}catch{failed=true}
 const current=JSON.parse(raw);current.works[0].chapters[0].body='legacy edited';localStorage.setItem(key,JSON.stringify(current));
 return failed;
});
assert.ok(risk);await page.reload();await tap('.book-desc');await tap('.chapter-tag');
await tap('[data-open-chapter="c"]');assert.match(await page.innerText('.page-studio #scrollArea'),/legacy edited/);
console.log('PASS chapter-specific history, invalid backup and legacy edits');
await tab('library');await tap('#novelDesktopReturn');await page.waitForURL('**/index.html');
assert.deepEqual(errors,[]);
console.log('PASS chapter refresh and no runtime errors');
}finally{await browser.close()}
})()