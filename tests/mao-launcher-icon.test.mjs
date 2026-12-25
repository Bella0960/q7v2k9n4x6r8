import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
const root=new URL('../assets/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,root));
function rgb(name){
 const png=bytes(name);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 let w,h,parts=[];for(let off=8;off+12<=png.length;){const n=png.readUInt32BE(off),t=png.toString('ascii',off+4,off+8),b=png.subarray(off+8,off+8+n);off+=12+n;if(t==='IHDR'){w=b.readUInt32BE(0);h=b.readUInt32BE(4);assert.equal(b[8],8);assert.equal(b[9],2,'opaque RGB');assert.equal(b[12],0);}if(t==='IDAT')parts.push(b);if(t==='IEND')break;}
 const raw=inflateSync(Buffer.concat(parts)),stride=w*3,out=Buffer.alloc(stride*h);assert.equal(raw.length,(stride+1)*h);
 function paeth(a,b,c){const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c;}
 for(let y=0;y<h;y++){const filter=raw[y*(stride+1)];assert.ok(filter<=4);for(let x=0;x<stride;x++){const i=y*stride+x,a=x>=3?out[i-3]:0,b=y?out[i-stride]:0,c=y&&x>=3?out[i-stride-3]:0;out[i]=(raw[y*(stride+1)+1+x]+[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][filter])&255;}}
 return {w,h,out,pixel:(x,y)=>out.subarray((y*w+x)*3,(y*w+x)*3+3)};
}
test('launcher keeps exact approved cat artwork, no secondary rounded tile or edge shadow',()=>{
 const source=rgb('mao-cat-512.png'),full=rgb('mao-launcher-cat-512.png'),mask=rgb('mao-launcher-cat-maskable-512.png'),small=rgb('mao-launcher-cat-192.png');
 assert.deepEqual([full.w,full.h,mask.w,mask.h,small.w,small.h],[512,512,512,512,192,192]);
 assert.deepEqual(full.out,mask.out);
 for(let y=70;y<418;y++)assert.deepEqual(full.out.subarray((y*512+94)*3,(y*512+420)*3),source.out.subarray((y*512+94)*3,(y*512+420)*3));
 const paper=Buffer.from([252,251,251]);
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const px=full.pixel(x,y);if(x<32||y<32||x>=480||y>=480)assert.ok(px.equals(paper),'edge must be uniformly filled');
  // All visually distinctive dark or pink details lie inside maskable safe circle.
  const r=Math.hypot(x+.5-256,y+.5-256);if(r>204.8)assert.ok(Math.max(...px.map((v,i)=>Math.abs(v-paper[i])))<=4,'outside safe circle should contain only the flat paper tone');
 }
 for(let i=0;i<192;i++)for(const [x,y] of [[i,0],[i,191],[0,i],[191,i]])assert.deepEqual(small.pixel(x,y),paper);
 const svg=bytes('mao-launcher-cat.svg').toString('utf8');assert.match(svg,/viewBox="0 0 512 512"/);assert.match(svg,/<rect width="512" height="512" fill="#fcfbfb"/);const embedded=svg.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/)[1];assert.deepEqual(Buffer.from(embedded,'base64'),bytes('mao-cat-512.png'),'original artwork must not be regenerated or traced inaccurately');
});
