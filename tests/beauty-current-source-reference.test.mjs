import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {buildBeautySourceReference} from '../scripts/beauty-source-reference.mjs';
test('reference uses current R34/R21 static style and current linked local stylesheet, not runtime HTML',()=>{
 const s=buildBeautySourceReference(new URL('..',import.meta.url).pathname);
 assert.match(s,/chat\/v21\/home\.html/);assert.match(s,/chat\/v21\/r21\.html/);assert.match(s,/\.conversation/);assert.match(s,/#p-chat \.msg-body/);assert.match(s,/shared\/css\/chat-ui-grayscale\.css/);
 assert.doesNotMatch(s,/<script\b|<meta[^>]+mao-account|chat\/chat\/chat-detail\.html/);
});
test('inactive styles and script lookalikes never become reference; unknown external source fails closed',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'beauty-source-'));
 try{fs.mkdirSync(path.join(dir,'chat/v21'),{recursive:true});fs.mkdirSync(path.join(dir,'shared/css'),{recursive:true});fs.writeFileSync(path.join(dir,'shared/css/chat-ui-grayscale.css'),'.shared{}');
  fs.writeFileSync(path.join(dir,'chat/v21/home.html'),`<!-- <style>.hidden{}</style> --><script>const fake='<style>.private{}</style>';</script><style>.real{}</style><link rel="stylesheet" href="../../shared/css/chat-ui-grayscale.css">`);
  fs.writeFileSync(path.join(dir,'chat/v21/r21.html'),'<style>#p-chat .msg-body{}</style>');
  const s=buildBeautySourceReference(dir);assert.match(s,/\.real\{\}/);assert.match(s,/\.shared\{\}/);assert.doesNotMatch(s,/\.hidden\{|\.private\{/);
  fs.appendFileSync(path.join(dir,'chat/v21/r21.html'),'<link rel="stylesheet" href="https://outside.invalid/css">');assert.throws(()=>buildBeautySourceReference(dir),/Unreviewed/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
