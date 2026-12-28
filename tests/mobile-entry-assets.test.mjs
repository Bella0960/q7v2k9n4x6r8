import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
const read = name => fs.readFileSync('dist/' + name,'utf8');

test('preload and classic script share an immutable release URL, no duplicate inline body',()=>{
  const release=JSON.parse(read('pwa-release.json')).release;
  for(const [page,name,marker] of [
    ['index.html','desktop-layout','var MAX_PAGES=4'],
    ['settings/settings.html','settings-deck','const iosDeck='],
    ['chat/v21/home.html','conversation-list','const state={page:"home"'],
    ['chat/v21/r21.html','conversation','function chatRowHTML('],
  ]){
    const html=read(page);
    const file='assets/mao-entry-'+name+'.js';
    const url='../'.repeat(page.split('/').length-1)+file+'?mao_rev='+release;
    assert.equal(html.split(url).length,3);
    assert.ok(html.includes('<link rel="preload" as="script" href="'+url+'">'));
    assert.ok(html.includes('<script src="'+url+'"></script>'));
    assert.equal(html.includes(marker),false);
    assert.ok(read(file).includes(marker));
    assert.doesNotThrow(()=>new Function(read(file)));
    if(page==='index.html')assert.ok(read('sw.js').includes('./'+url));
  }
});
