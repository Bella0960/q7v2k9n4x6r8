import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../shared/js/native-feel.js',import.meta.url),'utf8');
function fixture(){
  const start=source.indexOf('    var activeEnterCleanup = null;');
  const end=source.indexOf('\n    showPage();',start);
  assert.ok(start>=0 && end>start);
  const classes=new Set(),listeners=new Set(),timers=new Map(),events=new Map();
  let next=0;
  const root={
    classList:{add:(...names)=>names.forEach(x=>classes.add(x)),remove:(...names)=>names.forEach(x=>classes.delete(x))},
    addEventListener(name,fn){assert.equal(name,'animationend');listeners.add(fn);},
    removeEventListener(name,fn){assert.equal(name,'animationend');listeners.delete(fn);}
  };
  const sandbox=vm.createContext({
    document:{documentElement:root},
    window:{addEventListener:(name,fn)=>events.set(name,fn)},
    setTimeout(fn,ms){assert.equal(ms,600);timers.set(++next,fn);return next;},
    clearTimeout(id){timers.delete(id);}
  });
  vm.runInContext(source.slice(start,end),sandbox);
  return {classes,listeners,timers,play:mode=>sandbox.playEnter(mode),
    emit(target=root){for(const fn of [...listeners])fn({target});},
    timeout(){for(const [id,fn] of [...timers]){timers.delete(id);fn();}},
    hide(){events.get('pagehide')();}};
}
function assertReleased(h){
  assert.equal(h.listeners.size,0);
  assert.equal(h.timers.size,0);
  assert.equal(h.classes.size,0);
}
test('enter animation ignores child events and releases on root completion',()=>{
  const h=fixture();h.play('push');h.emit({});
  assert.equal(h.listeners.size,1);
  assert.ok(h.classes.has('nf-enter-push'));
  h.emit();assertReleased(h);
});
test('reduced-motion timeout releases animation resources',()=>{
  const h=fixture();h.play('tab');h.timeout();assertReleased(h);
});
test('superseding transition removes prior class, timer and listener',()=>{
  const h=fixture();h.play('push');h.play('pop');
  assert.equal(h.listeners.size,1);assert.equal(h.timers.size,1);
  assert.ok(!h.classes.has('nf-enter-push'));assert.ok(h.classes.has('nf-enter-pop'));
  h.emit();assertReleased(h);
});
test('pagehide cancels an in-progress transition',()=>{
  const h=fixture();h.play('push');h.hide();assertReleased(h);
});
test('100 restored enter transitions retain no listeners or timers',()=>{
  const h=fixture();
  for(let i=0;i<100;i++){h.play('pop');h.emit();assertReleased(h);}
});
