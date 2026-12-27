import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../shared/js/native-feel.js',import.meta.url),'utf8');
function fixture(){
  const classes=new Set(['nf-boot','nf-hide']), timers=new Map(), events=new Map();
  const listen=(key,fn)=>events.set(key,fn);
  const sandbox={
    window:{addEventListener:listen},document:{addEventListener:listen,documentElement:{
      classList:{add:k=>classes.add(k),remove:(...keys)=>keys.forEach(k=>classes.delete(k))}
    }},
    location:{href:'https://example.test/'},sessionStorage:{removeItem(){}},
    setTimeout(fn,ms){assert.equal(ms,500);timers.set(fn,fn);return fn;},
    clearTimeout(fn){timers.delete(fn);}
  };
  vm.runInNewContext(source.slice(source.indexOf('    var hideTimer'),source.indexOf('    /* SW 更新')),sandbox);
  function click(href,options={}){
    let blocked=false;
    const link={href,getAttribute:()=>href,hasAttribute:()=>false,...options};
    events.get('click')({button:0,target:{closest:s=>s==='a[href]'?link:null},preventDefault(){blocked=true;}});
    return blocked;
  }
  return {classes,timers,events,click};
}
test('root and date pages have no entry, exit, tap pulse or animation cleanup work',()=>{
  assert.doesNotMatch(source,/nf-enter|nfPushIn|nfTabIn|nfPopIn|FADE_MS|navigator\.vibrate|scale\(|animationend|html\.nf-hide/);
  const h=fixture();
  assert.equal(h.classes.size,0);
  assert.equal(h.timers.size,0);
  assert.deepEqual([...h.events.keys()],['pageshow','click']);
});
test('first link proceeds immediately, duplicates locked until cache restore',()=>{
  const h=fixture();
  for(let i=0;i<100;i++){
    assert.equal(h.click('next.html'),false);
    assert.equal(h.click('next.html'),true);
    assert.equal(h.timers.size,1);
    h.events.get('pageshow')({persisted:true});
    assert.equal(h.timers.size,0);
    assert.equal(h.classes.size,0);
  }
});
test('cancelled navigation releases lock and special links keep browser behavior',()=>{
  const h=fixture();
  h.click('next.html');
  for(const release of h.timers.values()) release();
  assert.equal(h.classes.size,0);
  for(const href of ['#anchor','tel:123','mailto:test@example.test']) assert.equal(h.click(href),false);
  assert.equal(h.click('other.html',{target:'_blank'}),false);
  assert.equal(h.timers.size,0);
});
