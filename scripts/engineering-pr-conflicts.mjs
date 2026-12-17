#!/usr/bin/env node
// Read-only scan of this branch's changed paths against open MAOMAO PRs.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const API='https://api.github.com';
const SHA=/^[0-9a-f]{40}$/;
const DIFF_PATHS=['diff','--name-only','-z','--no-renames','--no-ext-diff'];
const HOTSPOTS=new Map([
 ['package.json','build-config'],['package-lock.json','build-config'],['vite.config.js','build-config'],
 ['vite.config.mjs','build-config'],['wrangler.jsonc','worker-config'],['wrangler.qa.jsonc','worker-config'],
 ['AGENTS.md','engineering-governance'],['docs/engineering/RELEASE_POLICY.md','engineering-governance'],
 ['docs/engineering/DEVELOPMENT_GOVERNANCE.md','engineering-governance'],
 ['docs/engineering/REMEDIATION_BACKLOG.md','engineering-governance'],
 ['docs/engineering/EXECUTION_LOG.md','engineering-governance'],
 ['scripts/qa-direct-release.mjs','qa-release-core'],['scripts/qa-release-plan.mjs','qa-release-core'],
 ['scripts/qa-snapshot-policy.mjs','qa-release-core'],['scripts/qa-postupload-readiness.mjs','qa-release-core']
]);
const NON_MODULE=new Set(['shared','worker','scripts','docs','tests','.github','assets','android','perf','previews','design']);
const clean=(v,n=160)=>String(v??'').replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);

export function normalizeRepoPath(value){
 if(typeof value!=='string')return null;
 if(!value||value.startsWith('/')||value.includes('\0'))return null;
 const parts=value.split('/');
 return parts.some(part=>!part||part==='.'||part==='..')?null:value;
}
export function hotspotKey(p){
 if(p.startsWith('shared/'))return 'shared';
 if(p.startsWith('worker/'))return 'worker';
 if(p.startsWith('.github/workflows/'))return 'github-workflows';
 if(p.startsWith('docs/engineering/'))return 'engineering-governance';
 return HOTSPOTS.get(p)||null;
}
export function moduleScope(p){
 const a=p.split('/');
 if(a.length<2||NON_MODULE.has(a[0]))return null;
 return ['chat','worldbook','settings','novel'].includes(a[0])?a.slice(0,2).join('/'):a[0];
}
function pathSet(files=[]){
 const out=new Set();
 for(const f of files)for(const raw of(typeof f==='string'?[f]:[f?.filename,f?.previous_filename])){
  const p=normalizeRepoPath(raw);if(p)out.add(p);
 }
 return out;
}
function uniquePairs(items){
 const m=new Map();
 for(const x of items)m.set([x.scope,x.currentPath,x.otherPath].join('\u0000'),x);
 return [...m.values()].sort((a,b)=>[a.scope,a.currentPath,a.otherPath].join('|').localeCompare([b.scope,b.currentPath,b.otherPath].join('|'))).slice(0,40);
}
export function buildConflictReport({repository='Bella0960/q7v2k9n4x6r8',currentBranch='',currentSha='',currentPaths=[],pullRequests=[],ignorePullRequestNumbers=[]}={}){
 const ignored=new Set(ignorePullRequestNumbers.filter(Number.isSafeInteger));
 const own=pathSet(currentPaths),findings=[];
 for(const pr of pullRequests){
  if(ignored.has(pr?.number))continue;
  if(pr?.state&&pr.state!=='open')continue;
  const branch=pr?.head?.ref??pr?.branch;
  const headRepository=pr?.head?.repo?.full_name??pr?.headRepository;
  const sha=pr?.head?.sha??pr?.headSha;
  const sameRepository=headRepository?.toLowerCase()===repository.toLowerCase();
  if(sameRepository&&((currentBranch&&branch===currentBranch)||(currentSha&&sha===currentSha)))continue;
  const other=pathSet(pr?.files||pr?.changedFiles||[]),exact=[...own].filter(p=>other.has(p)).sort(),shared=[],modules=[];
  for(const a of own)for(const b of other){
   if(a===b)continue;
   const ha=hotspotKey(a),hb=hotspotKey(b);
   if(ha&&ha===hb)shared.push({scope:ha,currentPath:a,otherPath:b});
   else{const ma=moduleScope(a),mb=moduleScope(b);if(ma&&ma===mb)modules.push({scope:ma,currentPath:a,otherPath:b});}
  }
  const sh=uniquePairs(shared),mo=uniquePairs(modules);
  if(!exact.length&&!sh.length&&!mo.length)continue;
  findings.push({number:Number.isSafeInteger(pr?.number)?pr.number:null,title:clean(pr?.title),branch:clean(branch,120),
   url:typeof pr?.html_url==='string'&&pr.html_url.startsWith('https://github.com/')?pr.html_url:null,
   severity:exact.length?'file-overlap':sh.length?'shared-hotspot':'module-overlap',
   exactPaths:exact,sharedHotspots:sh,moduleOverlaps:mo});
 }
 const rank={'file-overlap':0,'shared-hotspot':1,'module-overlap':2};
 findings.sort((a,b)=>rank[a.severity]-rank[b.severity]||(a.number??999999)-(b.number??999999));
 return {repository,currentBranch:clean(currentBranch,120),currentSha:/^[0-9a-f]{40}$/.test(currentSha)?currentSha:null,
  changedPathCount:own.size,scanPerformed:own.size>0,
  openPullRequestCount:own.size?pullRequests.filter(p=>!p?.state||p.state==='open').length:null,
  exactOverlapCount:findings.reduce((n,x)=>n+x.exactPaths.length,0),
  sharedHotspotCount:findings.reduce((n,x)=>n+x.sharedHotspots.length,0),
  moduleOverlapCount:findings.reduce((n,x)=>n+x.moduleOverlaps.length,0),findings};
}
function runGit(args,{input,timeout=60000,env=process.env}={}){
 return execFileSync('git',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],
  env,timeout,maxBuffer:16*1024*1024});
}
function git(...args){return runGit(args);}
function splitPaths(output){return output.split('\0').filter(Boolean);}
function nextLink(header){return String(header||'').match(/<([^>]+)>;\s*rel="next"/)?.[1]||null;}
async function getJson(url){
 const headers={accept:'application/vnd.github+json','x-github-api-version':'2022-11-28','user-agent':'maomao-engineering-conflict-audit'};
 const token=process.env.GITHUB_TOKEN||process.env.GH_TOKEN;if(token)headers.authorization='Bearer '+token;
 const delays=[700,1400];
 for(let attempt=0;attempt<=delays.length;attempt++){
  try{
   const r=await fetch(url,{headers,signal:AbortSignal.timeout(45000)});
   if((r.status===403||r.status===429)&&r.headers.get('x-ratelimit-remaining')==='0'){
    const advice=token?'Wait for the GitHub rate limit to reset.':'Set GH_TOKEN or GITHUB_TOKEN for a full scan.';
    const limited=new Error('GitHub API rate limit reached. '+advice);
    limited.noRetry=true;
    throw limited;
   }
   if(!r.ok){
    if(r.status>=500&&attempt<delays.length){
     await new Promise(resolve=>setTimeout(resolve,delays[attempt]));
     continue;
    }
    const failed=new Error('GitHub API request failed ('+r.status+')');
    failed.noRetry=true;
    throw failed;
   }
   return {data:await r.json(),next:nextLink(r.headers.get('link'))};
  }catch(error){
   if(error?.noRetry||attempt>=delays.length)throw error;
   const retryable=error?.name==='TimeoutError'||error?.name==='AbortError'||error instanceof TypeError;
   if(!retryable)throw error;
   await new Promise(resolve=>setTimeout(resolve,delays[attempt]));
  }
 }
}
async function openPrs(repo){
 // Smaller pages keep each API response under the timeout on slow links; the
 // pagination contract stays the same and existing callers receive one list.
 const endpoint=API+'/repos/'+repo+'/pulls?state=open&per_page=50';
 const pullRequests=[];
 const seen=new Set();
 let url=endpoint;
 let page=1;
 while(url){
  const response=await getJson(url);
  if(!Array.isArray(response.data))throw new Error('GitHub API returned an invalid PR list');
  for(const pr of response.data){
   if(!Number.isSafeInteger(pr?.number)||seen.has(pr.number)||pr.state!=='open'||
     !SHA.test(pr.base?.sha??'')||!SHA.test(pr.head?.sha??'')){
    throw new Error('GitHub returned inconsistent open PR metadata');
   }
   seen.add(pr.number);
   pullRequests.push(pr);
  }
  if(!response.next)break;
  const next=new URL(response.next);
  if(next.origin!==API||next.searchParams.get('page')!==String(++page)){
   throw new Error('GitHub returned an unexpected PR pagination link');
  }
  url=endpoint+'&page='+page;
 }
 return pullRequests;
}

function withGitPaths(repo,pullRequests){
 const shas=[...new Set(pullRequests.flatMap(pr=>[pr.base.sha,pr.head.sha]))];
 if(!shas.length)return pullRequests;
 // Keep the checkout and its refs intact. Fetch only when the listed commits are absent.
 const objects=runGit(['cat-file','--batch-check=%(objecttype)'],
  {input:shas.join('\n')+'\n',env:{...process.env,GIT_NO_LAZY_FETCH:'1'}});
 if(objects.trimEnd().split('\n').some(type=>type!=='commit')){
  try{
   runGit(['fetch','--quiet','--no-tags','--no-write-fetch-head','--filter=blob:none',
    '--stdin','https://github.com/'+repo+'.git'],{input:shas.join('\n')+'\n',timeout:120000});
  }catch{
   throw new Error('Cannot fetch the exact GitHub PR commits');
  }
 }
 return pullRequests.map(pr=>{
  try{
   const files=splitPaths(git(...DIFF_PATHS,pr.base.sha+'...'+pr.head.sha,'--'));
   return {...pr,files};
  }catch{
   throw new Error('Cannot compare the pinned Git commits for PR #'+pr.number);
  }
 });
}


function isAncestorCommit(ancestor,descendant){
 const result=spawnSync('git',['merge-base','--is-ancestor',ancestor,descendant],{
  cwd:process.cwd(),encoding:'utf8',timeout:30000,maxBuffer:1024*1024
 });
 if(result.status===0&&!result.error)return true;
 if(result.status===1&&!result.error)return false;
 throw new Error('Cannot verify Git ancestry between '+ancestor+' and '+descendant+'.');
}
function isPlainJsonObject(value){return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);}
function jsonEqual(a,b){
 if(Object.is(a,b))return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>jsonEqual(v,b[i]));
 if(isPlainJsonObject(a)||isPlainJsonObject(b)){
  if(!isPlainJsonObject(a)||!isPlainJsonObject(b))return false;
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((key,i)=>key===bk[i]&&jsonEqual(a[key],b[key]));
 }
 return false;
}
function jsonChangedLeafPaths(before,after,prefix=[],out=[]){
 if(isPlainJsonObject(before)||isPlainJsonObject(after)){
  const a=isPlainJsonObject(before)?before:{},b=isPlainJsonObject(after)?after:{};
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  for(const key of keys){
   const aHas=Object.prototype.hasOwnProperty.call(a,key),bHas=Object.prototype.hasOwnProperty.call(b,key);
   const av=aHas?a[key]:undefined,bv=bHas?b[key]:undefined,next=[...prefix,key];
   if(isPlainJsonObject(av)||isPlainJsonObject(bv))jsonChangedLeafPaths(av,bv,next,out);
   else if(!jsonEqual(av,bv))out.push(next);
  }
  return out;
 }
 if(prefix.length&&!jsonEqual(before,after))out.push(prefix);
 return out;
}
function jsonValueAt(value,path){
 let current=value;
 for(const key of path){
  if(!isPlainJsonObject(current)||!Object.prototype.hasOwnProperty.call(current,key))return undefined;
  current=current[key];
 }
 return current;
}
function readJsonAtCommit(sha,path){
 try{return JSON.parse(git('show',sha+':'+path));}
 catch{throw new Error('Cannot parse '+path+' at '+sha+' for semantic content audit.');}
}
function checkPackageJsonDelta(candidate,mergeBase,pr){
 const before=readJsonAtCommit(mergeBase,'package.json');
 const theirs=readJsonAtCommit(pr.head.sha,'package.json');
 const ours=readJsonAtCommit(candidate,'package.json');
 const changed=jsonChangedLeafPaths(before,theirs);
 const conflictingJsonKeys=changed.filter(path=>{
  const baseValue=jsonValueAt(before,path),prValue=jsonValueAt(theirs,path),candidateValue=jsonValueAt(ours,path);
  return !jsonEqual(candidateValue,baseValue)&&!jsonEqual(candidateValue,prValue);
 }).map(path=>path.join('.'));
 return {path:'package.json',conflict:conflictingJsonKeys.length>0,
  status:conflictingJsonKeys.length?'json-key-conflict':'semantic-json-clean',conflictingJsonKeys};
}
function findSupersedingIntegratedPr(pr,pullRequests,candidate,paths){
 const marker=new RegExp('(?:联合交付|联合整合|包含|承接|supersed(?:es|ed)?|includes?|absorbs?)[^\\n]{0,160}#'+pr.number+'\\b','i');
 for(const other of pullRequests){
  if(other.number===pr.number||!marker.test(String(other.body||'')))continue;
  if(!isAncestorCommit(other.head.sha,candidate))continue;
  let identical=true;
  for(const path of paths){
   try{
    const original=git('rev-parse',pr.head.sha+':'+path).trim();
    const delivery=git('rev-parse',other.head.sha+':'+path).trim();
    if(!SHA.test(original)||original!==delivery){identical=false;break;}
   }catch{identical=false;break;}
  }
  if(identical)return other;
 }
 return null;
}
function checkPrPathDelta(candidate,baseline,mergeBase,pr,path,index){
 if(path==='package.json')return checkPackageJsonDelta(candidate,mergeBase,pr);
 const patch=git('--literal-pathspecs','diff','--binary','--full-index','--no-renames','--no-ext-diff',mergeBase,pr.head.sha,'--',path);
 if(!patch)return {path,conflict:false,status:'empty-delta'};
 const tempRoot=mkdtempSync(join(tmpdir(),'maomao-pr-content-conflict-'+index+'-'));
 const patchPath=join(tempRoot,'pr.patch'),baselineIndexPath=join(tempRoot,'baseline.index'),worktreePath=join(tempRoot,'worktree');
 writeFileSync(patchPath,patch,{flag:'wx'});
 let worktreeAdded=false;
 try{
  const baselineEnv={...process.env,GIT_INDEX_FILE:baselineIndexPath};
  const baselineRead=spawnSync('git',['read-tree',baseline],{cwd:process.cwd(),env:baselineEnv,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  if(baselineRead.status!==0||baselineRead.error)throw new Error('Cannot initialize the candidate baseline index for PR #'+pr.number+'.');
  const reverseBaseline=spawnSync('git',['apply','--cached','--reverse','--check',patchPath],{cwd:process.cwd(),env:baselineEnv,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024});
  if(reverseBaseline.status===0&&!reverseBaseline.error)return {path,conflict:false,status:'already-present-in-base'};
  if(reverseBaseline.error||reverseBaseline.status!==1)throw new Error('Cannot verify PR #'+pr.number+' path '+path+' against the candidate baseline.');
  git('worktree','add','--detach',worktreePath,candidate);worktreeAdded=true;
  const reverse=spawnSync('git',['apply','--reverse','--check',patchPath],{cwd:worktreePath,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024});
  if(reverse.status===0&&!reverse.error)return {path,conflict:false,status:'already-present'};
  if(reverse.error||reverse.status!==1)throw new Error('Cannot verify PR #'+pr.number+' path '+path+' against the candidate head.');
  const applied=spawnSync('git',['apply','--3way','--index',patchPath],{cwd:worktreePath,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024});
  const unmerged=spawnSync('git',['diff','--name-only','--diff-filter=U','-z'],{cwd:worktreePath,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  const unmergedPaths=unmerged.status===0?unmerged.stdout.split('\0').filter(Boolean):[];
  const hasConflict=applied.status!==0||Boolean(applied.error)||unmerged.status!==0||unmergedPaths.length>0;
  return {path,conflict:hasConflict,status:hasConflict?'content-conflict':'three-way-clean'};
 }finally{
  if(worktreeAdded)spawnSync('git',['worktree','remove','--force',worktreePath],{cwd:process.cwd(),encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  rmSync(worktreePath,{recursive:true,force:true});rmSync(tempRoot,{recursive:true,force:true});
  spawnSync('git',['worktree','prune'],{cwd:process.cwd(),encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
 }
}
function checkPrDeltaAgainstCandidate(candidate,baseline,pr,paths,index,pullRequests){
 if(isAncestorCommit(pr.head.sha,candidate))return {conflict:false,status:'integrated-ancestor',paths:[],details:[]};
 const superseder=findSupersedingIntegratedPr(pr,pullRequests,candidate,paths);
 if(superseder)return {conflict:false,status:'superseded-by-integrated-pr',paths:[],details:[],supersededBy:{number:superseder.number,headSha:superseder.head.sha}};
 const mergeBase=git('merge-base',pr.base.sha,pr.head.sha).trim();
 if(!SHA.test(mergeBase))throw new Error('PR #'+pr.number+' merge base did not resolve to a full SHA.');
 const details=paths.map((path,pathIndex)=>checkPrPathDelta(candidate,baseline,mergeBase,pr,path,index*100+pathIndex));
 const conflicts=details.filter(item=>item.conflict),statuses=new Set(details.map(item=>item.status));
 let status='three-way-clean';
 if(conflicts.length)status='content-conflict';
 else if(statuses.size===1)status=[...statuses][0];
 else if(statuses.has('semantic-json-clean'))status='mixed-compatible';
 return {conflict:conflicts.length>0,status,paths:conflicts.map(item=>item.path),details};
}

function changedPaths(base,head){
 let committed;
 try{committed=git(...DIFF_PATHS,base+'...'+head);}
 catch{
  if(base!=='origin/main')throw new Error('Base reference unavailable');
  try{
   git('fetch','--quiet','--no-tags','origin','main');
   committed=git(...DIFF_PATHS,base+'...'+head);
  }catch{throw new Error('Cannot compare with origin/main');}
 }
 const outputs=[committed,git(...DIFF_PATHS),git(...DIFF_PATHS,'--cached'),
  git('ls-files','-z','--others','--exclude-standard')];
 return [...new Set(outputs.flatMap(splitPaths))].sort();
}
function normalizeContentConflictPullRequestNumbers(value) {
 if(value===undefined)return null;
 if(!Array.isArray(value)||value.some(number=>!Number.isSafeInteger(number)||number<1)||
  new Set(value).size!==value.length){
  throw new Error('Candidate content-conflict PR scope must contain unique positive PR numbers.');
 }
 return new Set(value);
}
export async function runConflictAudit({
 repo=process.env.GITHUB_REPOSITORY||'Bella0960/q7v2k9n4x6r8',
 base='origin/main',
 head='HEAD',
 ignorePullRequestNumbers=[],
 checkContentConflicts=false,
 deployedPullRequests=new Map(),
 contentConflictPullRequestNumbers
}={}){
 if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))throw new Error('Repository must use owner/name form');
 const requestedContentScope=normalizeContentConflictPullRequestNumbers(contentConflictPullRequestNumbers);
 const branch=git('branch','--show-current').trim(),sha=git('rev-parse',head).trim();
 if(!SHA.test(sha))throw new Error('Current Git SHA invalid');
 const mine=changedPaths(base,head);
 if(!mine.length){
  const empty=buildConflictReport({repository:repo,currentBranch:branch,currentSha:sha,currentPaths:mine,ignorePullRequestNumbers});
  return {...empty,contentConflictChecksPerformed:Boolean(checkContentConflicts),contentConflictCount:0,
   ...(checkContentConflicts?{
    contentConflictScope:requestedContentScope?'explicit-pr-set':'all-overlapping-open-prs',
    contentConflictPullRequestNumbers:requestedContentScope?[...requestedContentScope].sort((a,b)=>a-b):[],
    contentConflictCheckedPullRequestNumbers:[],
    contentConflictSkippedPullRequestNumbers:[]
   }:{})};
 }
 if(git('rev-parse','--is-shallow-repository').trim()==='true'){
  throw new Error('A complete Git history is required. Fetch the full history and retry.');
 }
 const pullRequests=withGitPaths(repo,await openPrs(repo));
 const report=buildConflictReport({repository:repo,currentBranch:branch,currentSha:sha,currentPaths:mine,pullRequests,ignorePullRequestNumbers});
 if(!checkContentConflicts)return {...report,contentConflictChecksPerformed:false,contentConflictCount:null};
 const byNumber=new Map(pullRequests.map(pr=>[pr.number,pr]));
 for(const [number, verified] of deployedPullRequests){
  const current=byNumber.get(number);
  if(!current||current.head.sha!==verified.head.sha||current.base.sha!==verified.base.sha||
     current.body!==verified.body||current.draft!==verified.draft){
   throw new Error('Deployed PR #'+number+' changed during conflict audit; rerun the scan.');
  }
 }
 const hardBlockScope=requestedContentScope??new Set(
  report.findings.filter(finding=>finding.exactPaths.length&&Number.isSafeInteger(finding.number))
   .map(finding=>finding.number)
 );
 if(requestedContentScope){
  const missing=[...requestedContentScope].filter(number=>!byNumber.has(number));
  if(missing.length){
   throw new Error('Candidate conflict audit scope contains PRs not present in the complete open PR inventory: '+
    missing.map(number=>'#'+number).join(', ')+'. Refusing an incomplete audit.');
  }
 }
 let index=0;
 for(const finding of report.findings){
  const hardBlockEligible=hardBlockScope.has(finding.number);
  finding.candidateConflictDisposition=hardBlockEligible?'hard-block-eligible':'advisory-only';
  if(!finding.exactPaths.length){
   if(hardBlockEligible)finding.candidateConflictDisposition='registered-no-exact-file-overlap';
   continue;
  }
  if(!hardBlockEligible){
   finding.contentMergeStatus='advisory-not-checked';
   finding.contentConflictChecked=false;
   continue;
  }
  const pr=byNumber.get(finding.number);
  if(!pr)throw new Error('Cannot resolve the exact open PR for content-conflict audit.');
  // Only paths changed by both sides can conflict with this candidate. Applying
  // unrelated files from an older PR can falsely conflict with QA baseline drift.
  const result=checkPrDeltaAgainstCandidate(sha,base,pr,finding.exactPaths,index++,pullRequests);
  finding.contentMergeStatus=result.status;
  finding.contentConflict=result.conflict;
  finding.contentConflictChecked=true;
  finding.contentConflictPaths=result.paths;
  finding.contentConflictDetails=result.details||[];
  finding.contentSupersededBy=result.supersededBy||null;
  finding.candidateConflictDisposition=result.conflict?'blocking-content-conflict':
   result.status==='already-present-in-base'?'already-integrated-in-baseline':
   result.status==='integrated-ancestor'?'integrated-pr-ancestor':
   result.status==='superseded-by-integrated-pr'?'superseded-by-integrated-delivery':
   result.status==='semantic-json-clean'?'compatible-semantic-json-merge':
   result.status==='mixed-compatible'?'compatible-mixed-content':'compatible-overlap';
 }
 const contentConflicts=report.findings.filter(finding=>finding.contentConflict===true);
 const checkedPullRequestNumbers=report.findings
  .filter(finding=>finding.exactPaths.length&&hardBlockScope.has(finding.number))
  .map(finding=>finding.number).filter(Number.isSafeInteger);
 const skippedPullRequestNumbers=report.findings
  .filter(finding=>finding.exactPaths.length&&!hardBlockScope.has(finding.number))
  .map(finding=>finding.number).filter(Number.isSafeInteger);
 return {...report,contentConflictChecksPerformed:true,contentConflictCount:contentConflicts.length,
  contentConflictScope:requestedContentScope?'explicit-pr-set':'all-overlapping-open-prs',
  contentConflictPullRequestNumbers:[...hardBlockScope].filter(Number.isSafeInteger).sort((a,b)=>a-b),
  contentConflictCheckedPullRequestNumbers:[...new Set(checkedPullRequestNumbers)].sort((a,b)=>a-b),
  contentConflictSkippedPullRequestNumbers:[...new Set(skippedPullRequestNumbers)].sort((a,b)=>a-b),
  contentConflicts:contentConflicts.map(finding=>({number:finding.number,branch:finding.branch,
   paths:finding.contentConflictPaths,details:finding.contentConflictDetails||[]})),
  contentConflictResolutions:report.findings.filter(finding=>finding.contentConflictChecked&&finding.contentConflict!==true)
   .map(finding=>({number:finding.number,branch:finding.branch,status:finding.contentMergeStatus,
    supersededBy:finding.contentSupersededBy||null,details:finding.contentConflictDetails||[]}))};
}
function render(r){
 const displayPath=path=>/[\u0000-\u001f\u007f-\u009f]/.test(path)
  ?JSON.stringify(path).replace(/[\u007f-\u009f]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))
  :path;
 const lines=['MAOMAO engineering ownership scan','Repository: '+r.repository,'Branch: '+(r.currentBranch||'(detached)'),
 'Changed paths: '+r.changedPathCount,'Open PRs scanned: '+(r.openPullRequestCount??'not scanned'),
 'Exact file overlaps: '+r.exactOverlapCount,'Shared hotspots: '+r.sharedHotspotCount,'Same-module overlaps: '+r.moduleOverlapCount,''];
 if(!r.scanPerformed){lines.push('No branch or working-tree changes; no ownership conclusion was made.');return lines.join('\n');}
 if(!r.findings.length)lines.push('No overlapping open PR paths were found.');
 for(const f of r.findings){
  lines.push((f.number?'#'+f.number:'Open PR')+' · '+f.severity+' · '+(f.branch||'unknown branch'));
  if(f.title)lines.push('  '+f.title);
  for(const p of f.exactPaths)lines.push('  BLOCK: '+displayPath(p));
  for(const p of f.sharedHotspots)lines.push('  SHARED '+p.scope+': '+displayPath(p.currentPath)+' ↔ '+displayPath(p.otherPath));
  for(const p of f.moduleOverlaps)lines.push('  REVIEW '+p.scope+': '+displayPath(p.currentPath)+' ↔ '+displayPath(p.otherPath));
  if(f.url)lines.push('  '+f.url);
 }
 lines.push('','Advisory only: file overlap is not a complete semantic conflict prediction or integration authorization.');
 return lines.join('\n');
}
async function main(){
 try{
  const argv=process.argv.slice(2),json=argv.includes('--json');
  if(argv.includes('--help')){console.log('Usage: npm run eng:conflicts -- [--json]');return;}
  if(argv.some(x=>x!=='--json'))throw new Error('Only --json and --help are supported');
  const r=await runConflictAudit();console.log(json?JSON.stringify(r,null,2):render(r));if(r.exactOverlapCount)process.exitCode=2;
 }catch(e){console.error('Ownership scan incomplete; do not treat this branch as conflict-free.');console.error(clean(e?.message)||'Unknown scan error');process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
