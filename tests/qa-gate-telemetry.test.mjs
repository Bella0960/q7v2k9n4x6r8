import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
const source=readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
const a=source.indexOf('function gateTelemetry('),b=source.indexOf('function assertQaCandidate(',a);
assert.ok(a>=0&&b>a);
const envStart=source.indexOf('export function sanitizedChildEnv('),envEnd=source.indexOf('// Optional numeric progress',envStart);assert.ok(envStart>=0&&envEnd>envStart);const helpers=source.slice(envStart,envEnd).replace('export function','function')+source.slice(a,b);
const childCode=`const {writeSync}=require('node:fs');const {spawnSync}=require('node:child_process');${helpers}\nconst nested=\"console.log('QA_GATE_PROGRESS:1:1:fail:123');if(process.env.SEALED_QA_GATE_FD)process.exit(4);try{require('node:fs').writeSync(3,'QA_GATE_PROGRESS:1:1:fail:55\\\\n');process.exit(5)}catch{}\";\ngateTelemetry(1,1,'start',0);run(process.execPath,['-e',nested]);if(run(process.execPath,['-p','42'],true)!=='42')process.exit(8);gateTelemetry(1,1,'pass',11);`;
test('QA gate telemetry only reaches dedicated FD; real run preserves output/exit and strips child flag',async()=>{
 const child=spawn(process.execPath,['-e',childCode],{env:{...process.env,SEALED_QA_GATE_FD:'3'},stdio:['ignore','pipe','pipe','pipe']});
 const pipe=[],stdout=[];child.stdio[3].on('data',c=>pipe.push(c));child.stdout.on('data',c=>stdout.push(c));child.stderr.on('data',c=>stdout.push(c));
 const status=await new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject)});assert.equal(status,0,Buffer.concat(stdout).toString());assert.match(Buffer.concat(stdout).toString(),/fail:123/);assert.equal(Buffer.concat(pipe).toString(),'QA_GATE_PROGRESS:1:1:start:0\nQA_GATE_PROGRESS:1:1:pass:11\n');
});
test('gate reports observe every selected gate without changing original fail-closed decisions',()=>{
 // The shared gate loop observes every selected gate; without a formal
 // plan each gate still runs its original command, and only gate 49 with
 // a trusted plan runs the sharded proof instead.
 assert.match(source,/async function runGateSequence\(selected, \{ plan = null, collectGates = false, standard = false \} = \{\}\)/);
 assert.match(source,/for \(const entry of selected\)\s*\{\s*const \[command, args\] = entry;\s*gateNumber\+\+;\s*const gateStart = performance\.now\(\);\s*gateTelemetry\(gateNumber, selected\.length, 'start', 0\);\s*try \{\s*if \(plan && gateNumber === 49 && isGate49Entry\(entry\)\) \{\s*await runLocalGate49\(\{ plan \}\);\s*\} else \{\s*run\(command, args\);\s*\}/);
 assert.match(source,/gateTelemetry\(gateNumber, selected\.length, 'pass',[^;]+;\s*gates\.push\(\{ number: gateNumber, total: selected\.length, status: 'pass' \}\);\s*\} catch \(error\) \{\s*gateTelemetry\(gateNumber, selected\.length, 'fail',[^;]+;\s*if \(!collectGates\) throw error;/);
 assert.match(source,/await runGateSequence\(selected, \{\s*collectGates, standard: releasePlan\.mode === 'standard'\s*\}\);/);
});
