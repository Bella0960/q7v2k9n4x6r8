const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
const browser=await chromium.launch();
try{
const page=await browser.newPage({serviceWorkers:'block',hasTouch:true,isMobile:true});
page.setDefaultTimeout(2800);
const errors=[];
page.on('pageerror',e=>errors.push(e.message.slice(0,80)));
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 if(u.origin!=='http://localhost:4498')return route.abort();
 const name=u.pathname.slice(1);
 const file=path.resolve(name==='novel/workshop.html'||name.endsWith('novel-workshop-legacy-adapter.js')?'tests/novel-candidate':'.',name);
 if(!file.startsWith(process.cwd()+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();
 return route.fulfill({path:file});
});
await page.addInitScript(()=>{
 if(!localStorage.maomao_novel_author_v1)localStorage.maomao_novel_author_v1=JSON.stringify({works:[{id:'w',title:'交接回归作品',chapters:[{id:'c',title:'章节',body:'甲\n乙'}],notes:[],activeChapterId:'c'}],activeId:'w'});
});
await page.goto('http://localhost:4498/novel/workshop.html');
for(const width of [360,375,390,393,412,430,600,768]){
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
await page.reload();
const work=await page.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_v1).works.find(w=>w.id==='w'));
assert.equal(work.chapters[0].body,'甲\n乙');
assert.deepEqual(errors,[]);
console.log('PASS chapter refresh and no runtime errors');
}finally{await browser.close()}
})()