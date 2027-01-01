import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createServer} from 'vite';

test('legacy chat routes preserve encoded IDs and anchors without loading a second runtime', async () => {
  const server = await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true}});
  try {
    for (const [file, destination] of [['chat','home'],['chat-detail','r21']]) {
      const path = 'chat/chat/'+file+'.html';
      const html = await server.transformIndexHtml('/'+path, await readFile(path,'utf8'));
      // Vite adds its development client. Production must have no external assets.
      const scripts = [...html.matchAll(/<script[^>]*>([^<]*)<\/script>/g)].filter(m=>m[1].trim());
      assert.equal(scripts.length,1);
      assert.doesNotMatch(html, /(?:src|href)="(?!\/@vite\/client|\.\.\/v21\/)/);
      for (const search of ['', '?id=a%2Bb%20%26%23&hl=19&id=2']) {
        const calls=[];
        runInNewContext(scripts[0][1], {location:{search,hash:'#msg',replace:url=>calls.push(url)}});
        assert.deepEqual(calls,['../v21/'+destination+'.html'+search+'#msg']);
      }
    }
  } finally { await server.close(); }
});
