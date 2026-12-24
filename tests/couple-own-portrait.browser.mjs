// Verified own portrait via the existing [ EDIT ]; no real photos or account.
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

function syntheticPng(width,height) {
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b;};
  const chunk=(type,data)=>{
    const joined=Buffer.concat([Buffer.from(type),data]);
    let crc=0xffffffff;
    for(const byte of joined){crc^=byte;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    return Buffer.concat([u32(data.length),joined,u32(crc^0xffffffff)]);
  };
  const rgb=Buffer.alloc((1+3*width)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=y*(1+3*width)+1+3*x;
    rgb[p]=x%41?210:35;rgb[p+1]=y%57?140:45;rgb[p+2]=120;
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',Buffer.concat([u32(width),u32(height),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(rgb)),chunk('IEND',Buffer.alloc(0))]);
}
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.BUILT_ROOT||'dist'});
const browser=await (apple?webkit:chromium).launch(apple?{}:{executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
try {
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route(/^https?:\/\//,r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  const p=await ctx.newPage();
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{
    const suffix=new URL(location.href).searchParams.get('fixture-identity')||'A';
    window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'MAO-PORTRAITUSER'+suffix.padStart(3,'0')};
  });
  const a=p.locator('.p-aki .portrait'), b=p.locator('.p-una .portrait');
  const open=async()=>{
    const edit=p.getByRole('button',{name:/EDIT/}).first();
    await edit.waitFor();
    const bounds=await edit.boundingBox();
    assert.ok(bounds.x>await p.evaluate(()=>innerWidth*.55),'existing EDIT is in the upper right');
    await edit.evaluate(b=>b.click());
    await p.getByRole('button',{name:/上传我的照片/}).waitFor();
  };
  await p.goto(server.origin+'/couple/couple.html');
  await open();
  const upload=p.getByRole('button',{name:/上传我的照片/});
  const input=p.locator('input[accept="image/jpeg,image/png,image/webp"]:not(#couplePartnerPortraitPicker)');
  const read=locator=>locator.evaluate(e=>e.style.backgroundImage);
  const other=await read(b);
  const image=syntheticPng(900,1200);
  await input.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:image});
  await p.waitForFunction(()=>document.querySelector('.p-aki .portrait').style.backgroundImage.includes('data:image/jpeg'));
  const picture=await read(a);
  const dimensions=await a.evaluate(async e=>{
    const src=e.style.backgroundImage.match(/data:image\/jpeg[^"')]+/)[0];
    const img=new Image();
    await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=src;});
    return [img.naturalWidth,img.naturalHeight,src.length];
  });
  assert.ok(Math.max(...dimensions.slice(0,2))<=768&&Math.min(...dimensions.slice(0,2))>200, String(dimensions));
  assert.ok(dimensions[2] < 560000);
  assert.equal(await read(b),other,'never change the other portrait');
  await input.setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not a photo')});
  await p.waitForFunction(()=>!document.querySelector('button[aria-label^="上传我的照片"]')?.disabled);
  assert.equal(await read(a),picture,'bad image leaves previous photo intact');
  await p.reload();
  await p.waitForFunction(()=>document.querySelector('.p-aki .portrait').style.backgroundImage.includes('data:image/jpeg'));
  assert.equal(await read(a),picture,'keep current account photo after reload');
  await p.goto(server.origin+'/couple/couple.html?fixture-identity=B');
  await open();
  assert.ok(!(await read(a)).includes('data:image/jpeg'),'another account does not receive the own photo');
  await ctx.close();
  console.log('PASS',process.env.ENGINE||'chromium','right-upper EDIT, valid local high-res portrait, bad-image/reload/account isolation, untouched opposite side');
} finally {await browser.close();await server.close();}
