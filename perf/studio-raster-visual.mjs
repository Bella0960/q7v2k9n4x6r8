import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const base=await startPwaBuiltServer({root:process.env.BASE_DIST}),opt=await startPwaBuiltServer({root:'dist'});
try{
 for(const [engine,device] of [[webkit,'iPhone 13'],[chromium,'Pixel 7']]){
  const b=await engine.launch();
  try{
   for(const width of [360,390,430,600]){
    const shots=[],states=[];
    for(const server of [base,opt]){
     const p=await b.newPage({...devices[device],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
     try{
      await p.goto(server.origin+'/theme-studio/workbench.html',{waitUntil:'load'});
      await p.locator('.atlas-base').evaluate(e=>e.decode());
      await p.evaluate(async()=>{await document.fonts.ready;});
      states.push(await p.locator('.atlas-base').evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {box:[r.x,r.y,r.width,r.height].map(x=>Math.round(x*10)/10),position:s.objectPosition,fit:s.objectFit,mask:s.maskImage||s.webkitMaskImage,blend:s.mixBlendMode,name:s.animationName,duration:s.animationDuration,delay:s.animationDelay,filter:s.filter};}));
      // Preserve animations in the product; compare their settled final frame.
      await p.evaluate(()=>document.getAnimations().forEach(a=>{try{a.finish()}catch{}}));
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      shots.push((await p.screenshot({fullPage:true,animations:'disabled'})).toString('base64'));
     }finally{await p.close();}
    }
    const [old,next]=states;
    assert.notEqual(old.filter,'none');assert.equal(next.filter,'none');
    // animation can be in flight at the first sample; compare geometry after finish through the screenshot and all stable CSS parameters.
    for(const k of ['position','fit','mask','blend','name','duration','delay']) assert.equal(next[k],old[k],k);
    const p=await b.newPage();
    try{
     const diff=await p.evaluate(async([a,b])=>{const read=async x=>{let im=new Image();im.src='data:image/png;base64,'+x;await im.decode();let c=document.createElement('canvas');c.width=im.width;c.height=im.height;let ctx=c.getContext('2d');ctx.drawImage(im,0,0);return {w:c.width,h:c.height,data:ctx.getImageData(0,0,c.width,c.height).data}};let x=await read(a),y=await read(b);if(x.w!==y.w||x.h!==y.h)return {sizeMismatch:true};let total=0,over=0,max=0;for(let i=0;i<x.data.length;i+=4){let px=0;for(let k=0;k<3;k++){let v=Math.abs(x.data[i+k]-y.data[i+k]);total+=v;px=Math.max(px,v);max=Math.max(max,v);}if(px>8)over++;}return {width:x.w,height:x.h,mean:total/(x.w*x.h*3),over8:over/(x.w*x.h),max};},shots);
     console.log('STUDIO_VISUAL',engine.name(),width,JSON.stringify(diff));
     assert.ok(!diff.sizeMismatch&&diff.mean<=0.5&&diff.over8<=0.005,JSON.stringify(diff));
    }finally{await p.close();}
   }
  }finally{await b.close();}
 }
}finally{await base.close();await opt.close();}