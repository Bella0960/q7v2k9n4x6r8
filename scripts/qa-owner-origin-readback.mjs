import { createHash } from 'node:crypto';
import { setTimeout as sleepWithSignal } from 'node:timers/promises';

const ORIGIN = 'https://preview.mao520.com';
const SOURCE = /^[0-9a-f]{40}$/;
const RELEASE = /^[0-9a-f]{24}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const SW_MARKER = /\bconst BUILD_RELEASE = ["']([0-9a-f]{24})["'];/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const reasons = Object.freeze({
  'temporarily-unavailable': 'The owner QA domain or login assets are temporarily unavailable',
  'auth-or-redirect': 'QA read-only HTTP probe returned an authorization failure or redirect',
  'http-rejected': 'QA read-only HTTP probe returned an unexpected HTTP status',
  'stale-prior-source': 'The owner QA domain still serves the exact pre-upload QA source',
  'unexpected-source': 'The owner QA domain serves a different QA build than the tested git SHA and the pre-upload baseline',
  'mixed-pwa-generation': 'The owner QA domain build receipt, PWA generation and Service Worker do not yet agree',
  'malformed': 'The owner QA domain did not serve a verifiable QA release proof',
  'deadline': 'The owner QA domain could not be verified before the post-upload deadline'
});
const retryableReasons = new Set(['temporarily-unavailable', 'stale-prior-source', 'mixed-pwa-generation']);
export class QaPostUploadReadbackError extends Error {
  constructor(reason) {
    if (!Object.hasOwn(reasons,reason)) throw new TypeError('Invalid QA readback error code');
    super(reasons[reason]);
    this.name = 'QaPostUploadReadbackError';
    this.reason = reason;
    this.retryable = retryableReasons.has(reason);
  }
}
export function assertQaPostUploadStatus(status) {
  if (status === 200) return;
  if (status === 401 || status === 403 || (status >= 300 && status < 400)) {
    throw new QaPostUploadReadbackError('auth-or-redirect');
  }
  if ([404,408,425,429,500,502,503,504,520,521,522,523,524].includes(status)) {
    throw new QaPostUploadReadbackError('temporarily-unavailable');
  }
  throw new QaPostUploadReadbackError('http-rejected');
}

export function createExpectedQaOwnerProof(source, releaseManifest, serviceWorkerBytes) {
  const release = releaseManifest?.release;
  const marker = String(serviceWorkerBytes).match(SW_MARKER)?.[1];
  if (!SOURCE.test(source) || !RELEASE.test(release || '') || marker !== release) {
    throw new Error('Local QA source, PWA generation and Service Worker proof is incomplete; refusing to upload');
  }
  return Object.freeze({ source, release, swSha256: digest(serviceWorkerBytes) });
}

export async function settleQaReadbackProbes(tasks) {
  const results = await Promise.allSettled(tasks);
  const failed = results.filter(result => result.status === 'rejected');
  const terminal = failed.find(result => !result.reason?.retryable);
  if (terminal) throw terminal.reason;
  if (failed.length) throw failed[0].reason;
  return results.map(result => result.value);
}

async function readBoundedBytes(response,maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) throw new QaPostUploadReadbackError('malformed');
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        reader.cancel().catch(()=>{});
        throw new QaPostUploadReadbackError('malformed');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!length) throw new QaPostUploadReadbackError('malformed');
  return Buffer.concat(chunks,length);
}

const proofs = Object.freeze([
  ['receipt','/qa-build-receipt.json','application/json',32768],
  ['pwa','/pwa-release.json','application/json',32768],
  ['sw','/sw.js','application/javascript, text/javascript',524288]
]);
async function retrieve(path, accept, maxBytes, nonce, fetchImpl, signal, timeoutMs) {
  const url = new URL(path,ORIGIN);
  url.searchParams.set('qa_readback',nonce);
  const perRequest = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetchImpl(url.href, {
      method:'GET', cache:'no-store', redirect:'manual', credentials:'omit',
      headers:{accept}, signal:signal ? AbortSignal.any([signal,perRequest]) : perRequest
    });
    if (response.status !== 200) {
      response.body?.cancel().catch(() => {});
      assertQaPostUploadStatus(response.status);
    }
    const mime = response.headers.get('content-type') || '';
    const typeOk = accept === 'application/json'
      ? /^application\/json(?:;|$)/i.test(mime)
      : /^(?:application|text)\/(?:javascript|ecmascript)(?:;|$)/i.test(mime);
    if (!typeOk) {
      response.body?.cancel().catch(() => {});
      throw new QaPostUploadReadbackError('malformed');
    }
    if (Number(response.headers.get('content-length')) > maxBytes) {
      response.body?.cancel().catch(() => {});
      throw new QaPostUploadReadbackError('malformed');
    }
    const bytes = await readBoundedBytes(response,maxBytes);
    if (accept !== 'application/json') return bytes;
    try { return JSON.parse(bytes.toString('utf8')); }
    catch (_) { throw new QaPostUploadReadbackError('malformed'); }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof QaPostUploadReadbackError) throw error;
    if (perRequest.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError' ||
        /fetch failed|terminated|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|UND_ERR_(CONNECT_TIMEOUT|SOCKET|BODY_TIMEOUT)/i.test(
          String(error?.message) + ' ' + String(error?.cause?.code))) {
      throw new QaPostUploadReadbackError('temporarily-unavailable');
    }
    // Never print untrusted response text or an exception from the HTTP stack.
    throw new QaPostUploadReadbackError('malformed');
  }
}

export async function verifyOwnerQaSnapshot(expected, priorSource, {
  fetchImpl = fetch, signal, nonce, timeoutMs = 9000
} = {}) {
  if (!SOURCE.test(expected?.source || '') || !SOURCE.test(priorSource || '') ||
      !RELEASE.test(expected?.release || '') || !DIGEST.test(expected?.swSha256 || '') ||
      !/^[0-9a-z-]{1,70}$/.test(nonce || '')) {
    throw new Error('Invalid local QA owner proof inputs');
  }
  // Always re-check all three in the same round. Settle all results so a
  // simultaneous authorization problem cannot be hidden by a transient error.
  const results = await Promise.allSettled(proofs.map(([,path,accept,maxBytes]) =>
    retrieve(path,accept,maxBytes,nonce,fetchImpl,signal,timeoutMs)));
  const failed = results.filter(result => result.status === 'rejected');
  const terminal = failed.find(result => !result.reason?.retryable);
  if (terminal) throw terminal.reason;
  const [receipt, pwa, sw] = results.map(result => result.value);
  const liveSource = receipt?.sourceCommit;
  if (results[0].status === 'fulfilled' && !SOURCE.test(liveSource || '')) throw new QaPostUploadReadbackError('malformed');
  if (liveSource && liveSource !== expected.source) {
    throw new QaPostUploadReadbackError(liveSource === priorSource ? 'stale-prior-source' : 'unexpected-source');
  }
  if (failed.length) throw failed[0].reason;
  const marker = sw.toString('utf8').match(SW_MARKER)?.[1];
  if (!RELEASE.test(pwa?.release || '') || !marker) throw new QaPostUploadReadbackError('malformed');
  if (pwa.release !== expected.release || marker !== expected.release ||
      digest(sw) !== expected.swSha256) throw new QaPostUploadReadbackError('mixed-pwa-generation');
  return Object.freeze({ source:expected.source, release:expected.release });
}


// Used only by the explicitly adaptive QA-only uploader. Legacy callers keep
// their original readiness helper, scheduling and result contracts unchanged.
const delays = Object.freeze([0,1250,2500,4000,6000,8000,9000]);
function withAbort(signal,run) {
  if(!signal)return run();
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve().then(run).then(resolve,reject)
      .finally(()=>signal.removeEventListener('abort',abort));
  });
}
export async function pollQaPostUpload(check,{
  signal,
  sleep=ms=>sleepWithSignal(ms,undefined,{signal}),
  // Unit fixtures can run the same state machine at different intervals;
  // the production caller relies on the fixed delay series above.
  backoff=delays
}={}) {
  if(typeof check!=='function'||typeof sleep!=='function'||!Array.isArray(backoff)||
    backoff.length<1||backoff.length>10||backoff[0]!==0||
    !backoff.every(ms=>Number.isSafeInteger(ms)&&ms>=0&&ms<=10000)) {
    throw new TypeError('Invalid bounded QA readiness policy');
  }
  for(let i=0;i<backoff.length;i++){
    if(i)await withAbort(signal,()=>sleep(backoff[i]));
    try{
      await withAbort(signal,()=>check(i+1));
      if(signal?.aborted)throw signal.reason;
      return Object.freeze({attempts:i+1});
    }catch(error){
      if(signal?.aborted)throw signal.reason;
      if(!(error instanceof QaPostUploadReadbackError)||!error.retryable||i===backoff.length-1)throw error;
    }
  }
  throw new QaPostUploadReadbackError('deadline');
}
