// Stream the regular TAP output without storing test titles or assertion values.
// IDs are SHA256(repository-relative path) prefixes. Timings never grant a pass.
import {tap} from 'node:test/reporters';
import {createHash} from 'node:crypto';
import {relative,resolve,sep} from 'node:path';

export default async function* timings(events) {
  const files=[],cases=[];
  async function* observe(){
    for await(const event of events) {
      yield event;
      if(event.type!=='test:complete')continue;
      const d=event.data,ms=Math.round(d.details?.duration_ms);
      if(!d.file||!Number.isSafeInteger(ms)||ms<0)continue;
      const path=relative(process.cwd(),d.file).split(sep).join('/');
      if(path.startsWith('../'))continue;
      const id=createHash('sha256').update(path).digest('hex').slice(0,16);
      const file=d.line===1 && resolve(d.name)===resolve(d.file);
      (file?files:cases).push({id,line:d.line||0,ms});
    }
  }
  yield* tap(observe());
  for(const [kind,rows,max] of [['FILE',files,files.length],['CASE',cases,30]]){
    for(const r of rows.sort((a,b)=>b.ms-a.ms).slice(0,max))
      yield '# QA_TIME:'+kind+':'+r.id+':'+r.line+':'+r.ms+'\n';
  }
}
