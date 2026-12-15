import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const storage=readFileSync(new URL('../shared/js/wallpaper-store.js',import.meta.url),'utf8');
const source=html.slice(html.indexOf('    function prepareHomeWidgetImage('),html.indexOf('    // ===== 通用可编辑组件'));
function fixture({useObjectURL=true,failCanvas=false,failDecode=false,white=false}={}){
  const counts={created:0,revoked:0,read:0,cleared:0,draws:[],formats:[],fills:0};
  const canvases=[];
  class Image{
    constructor(){this.naturalWidth=4000;this.naturalHeight=3000}
    set src(value){if(failDecode)this.onerror();else this.onload();}
    removeAttribute(){counts.cleared++;}
  }
  class FileReader{
    readAsDataURL(){counts.read++;this.result='data:image/png;base64,AA';this.onload();}
  }
  const window={URL:useObjectURL?{createObjectURL(){counts.created++;return 'blob:fixture'},revokeObjectURL(){counts.revoked++}}:{}};
  const document={createElement(){
    const canvas={width:0,height:0,getContext(){return failCanvas?null:{
      fillRect(){counts.fills++},drawImage(_img,_x,_y,w,h){counts.draws.push([w,h])},
      getImageData(){return {data:white?[255,255,255,255]:[0,0,0,255]}}
    }},toDataURL(type,q){counts.formats.push([type,q]);return 'data:'+type+';base64,AA'}};
    canvases.push(canvas);return canvas;
  }};
  const ctx={window,document,Image,FileReader};
  const prepare=runInNewContext('(function(){'+source+'\nreturn prepareHomeWidgetImage;})()',ctx);
  runInNewContext(storage,ctx);
  return {prepare,counts,canvases,window};
}
test('object URL avoids original Base64 allocation and releases bitmap after compression',async()=>{
  const f=fixture();const result=await f.prepare({},1000,'image/webp',.82,false);
  assert.equal(result,'data:image/webp;base64,AA');
  assert.equal(f.counts.created,1);assert.equal(f.counts.revoked,1);assert.equal(f.counts.read,0);
  assert.equal(JSON.stringify(f.counts.draws),JSON.stringify([[1000,750]]));
  assert.equal(f.canvases[0].width,0);assert.equal(f.canvases[0].height,0);
  assert.equal(f.counts.cleared,1);
});
test('older browser fallback and JPEG white background preserve existing widget quality',async()=>{
  const f=fixture({useObjectURL:false});await f.prepare({},900,'image/jpeg',.7,true);
  assert.equal(f.counts.read,1);assert.equal(f.counts.fills,1);
  assert.equal(JSON.stringify(f.counts.formats),JSON.stringify([['image/jpeg',.7]]));
  assert.equal(f.canvases[0].width,0);
});
test('decode and canvas failures release resources and reject',async()=>{
  for(const flags of [{failDecode:true},{failCanvas:true}]){
    const f=fixture(flags);await assert.rejects(f.prepare({},600,'image/jpeg',.8,false));
    assert.equal(f.counts.created,1);assert.equal(f.counts.revoked,1);assert.equal(f.counts.cleared,1);
    for(const canvas of f.canvases)assert.equal(canvas.width,0);
  }
});
test('wallpaper contrast retains dark/light results and clears temporary image and canvas',async()=>{
  for(const white of [false,true]){
    const f=fixture({white});assert.equal(await f.window.MAOMAOContrast.detect('data:image/png;base64,AA'),white?'light':'dark');
    assert.equal(f.canvases[0].width,0);assert.equal(f.counts.cleared,1);
  }
});
test('all three desktop upload paths preserve compression parameters and reject stale decode before write',()=>{
  assert.match(html,/prepareHomeWidgetImage\(file, 1000, 'image\/webp', 0\.82, false\)/);
  assert.match(html,/prepareHomeWidgetImage\(picked, 600, 'image\/jpeg', 0\.8, false\)/);
  assert.match(html,/prepareHomeWidgetImage\(fi\.files\[0\], 900, 'image\/jpeg', 0\.7, true\)/);
  assert.match(html,/if \(revision !== currentRevision\) return null;/);
  assert.match(html,/if \(version !== uploadVersion\) return;/);
  assert.match(html,/if \(activeUpload !== uploadRevision\) return;/);
});
