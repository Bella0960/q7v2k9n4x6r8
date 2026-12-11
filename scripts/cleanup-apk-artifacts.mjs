import { pathToFileURL } from 'node:url';

const APK_NAME = 'MAOMAO-Android-APK';
const CONFIRMATION = 'DELETE MAOMAO-Android-APK';
const PAGE_SIZE = 100;
const MAX_PAGES = 1000;
const DAY_MS = 86_400_000;
const positiveId = value => Number.isSafeInteger(value) && value > 0;

function integerOption(value, label, minimum, maximum) {
  if (!/^(?:0|[1-9]\d*)$/.test(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new Error('Invalid ' + label);
  }
  return Number(value);
}

function validateArtifact(artifact) {
  const created = Date.parse(artifact?.created_at);
  const run = artifact?.workflow_run;
  if (!positiveId(artifact?.id) || typeof artifact.name !== 'string' || !artifact.name ||
      !Number.isSafeInteger(artifact.size_in_bytes) || artifact.size_in_bytes < 0 ||
      typeof artifact.created_at !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(artifact.created_at) ||
      !Number.isFinite(created) || new Date(created).toISOString().slice(0, 19) !== artifact.created_at.slice(0, 19) ||
      (run != null && !positiveId(run.id))) {
    throw new Error('Invalid artifact record');
  }
  return { id: artifact.id, name: artifact.name, created, createdAt: artifact.created_at,
    size: artifact.size_in_bytes, runId: run?.id ?? null };
}

export async function cleanupArtifacts({
  repository, token, dryRun = 'true', minimumAgeDays = '30', keepNewest = '5',
  confirmation = '', request = fetch, now = Date.now(), log = console.log
}) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository ?? '') ||
      repository.endsWith('/.') || repository.endsWith('/..') || !token ||
      !Number.isFinite(now)) throw new Error('Invalid cleanup configuration');
  if (dryRun !== 'true' && dryRun !== 'false') throw new Error('Invalid dry-run option');
  const age = integerOption(minimumAgeDays, 'minimum retention age', 1, 3650);
  const retain = integerOption(keepNewest, 'newest retention count', 0, 100000);
  if (dryRun === 'false' && confirmation !== CONFIRMATION) throw new Error('Exact deletion confirmation required');
  const endpoint = 'https://api.github.com/repos/' + repository + '/actions/artifacts';
  const headers = {
    authorization: 'Bearer ' + token,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28'
  };
  async function call(url, method) {
    let response;
    try {
      response = await request(url, { method, headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
    } catch {
      throw new Error(method + ' artifact API request failed');
    }
    if (!response.ok) throw new Error(method + ' artifact API returned HTTP ' + response.status);
    return response;
  }

  const records = new Map();
  let total;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await call(endpoint + '?per_page=' + PAGE_SIZE + '&page=' + page, 'GET');
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Invalid artifact API JSON on page ' + page);
    }
    if (!Number.isSafeInteger(payload?.total_count) || payload.total_count < 0 ||
        payload.total_count > MAX_PAGES * PAGE_SIZE || !Array.isArray(payload.artifacts)) {
      throw new Error('Invalid artifact page ' + page);
    }
    total ??= payload.total_count;
    if (total !== payload.total_count || payload.artifacts.length !== Math.min(PAGE_SIZE, total - records.size)) {
      throw new Error('Incomplete or changing artifact inventory on page ' + page);
    }
    for (const raw of payload.artifacts) {
      const artifact = validateArtifact(raw);
      if (records.has(artifact.id)) throw new Error('Duplicate artifact across pages');
      records.set(artifact.id, artifact);
    }
    if (records.size === total) {
      if (/rel\s*=\s*"?next\b/i.test(response.headers.get('link') ?? '')) {
        throw new Error('Unexpected next page after complete artifact inventory');
      }
      break;
    }
  }
  if (records.size !== total) throw new Error('Artifact pagination limit exceeded');

  const candidates = [...records.values()].filter(record => record.name === APK_NAME)
    .sort((a, b) => b.created - a.created || b.id - a.id)
    .slice(retain)
    .filter(record => record.created <= now - age * DAY_MS);
  log((dryRun === 'true' ? 'Dry run' : 'Confirmed cleanup') + ': ' +
    candidates.length + ' candidate(s) from ' + total + ' validated artifact(s)');
  for (const { id, createdAt, size, runId } of candidates) {
    log(JSON.stringify({ id, createdAt, sizeInBytes: size, runId }));
  }
  if (dryRun === 'false') {
    for (const { id } of candidates) {
      await call(endpoint + '/' + id, 'DELETE');
      log('Deleted artifact ID ' + id);
    }
  }
  return candidates.map(({ id }) => id);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await cleanupArtifacts({
      repository: process.env.REPOSITORY,
      token: process.env.GH_TOKEN,
      dryRun: process.env.DRY_RUN,
      minimumAgeDays: process.env.MINIMUM_AGE_DAYS,
      keepNewest: process.env.KEEP_NEWEST,
      confirmation: process.env.CONFIRMATION
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
