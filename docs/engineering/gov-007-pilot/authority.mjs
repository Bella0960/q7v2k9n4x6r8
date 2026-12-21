import { createHash, randomUUID } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { backup, DatabaseSync } from 'node:sqlite';

const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const digest = value => createHash('sha256').update(value).digest('hex');
const deny = (status, reason) => ({ status, reason });
const pathKey = value => value.normalize('NFC').toLowerCase();
const validPath = value => typeof value === 'string' && value.length <= 512 &&
  !/[\x00-\x20\x7f\\:*?]/.test(value) &&
  value.split('/').every(part => part && part !== '.' && part !== '..');
const pathsValid = paths => Array.isArray(paths) && paths.length > 0 && paths.length <= 256 &&
  paths.every(validPath) && new Set(paths.map(pathKey)).size === paths.length;
const overlaps = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
const branchName = value => typeof value === 'string' &&
  /^gov-007\/pilot-work\/[a-f0-9-]{36}$/.test(value);
const shortText = value => typeof value === 'string' && value.trim() && value.length <= 500;
const submissionOf = ({ pr, base, head, paths }) => ({ pr, base, head, paths: [...paths].sort() });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const active = task => !['unclaimed', 'done'].includes(task.status);
const working = task => ['claimed', 'in_progress', 'blocked'].includes(task.status);

export function validateImport(plan) {
  if (plan?.schema !== 1 || !id(plan.baseline) || !Array.isArray(plan.tasks) ||
      !plan.tasks.length || plan.tasks.length > 1000) throw Error('Invalid task plan');
  const tasks = new Map();
  for (const row of plan.tasks) {
    if (!id(row?.id) || tasks.has(row.id) || !pathsValid(row.paths) ||
        !Array.isArray(row.depends_on) || new Set(row.depends_on).size !== row.depends_on.length ||
        !['P0', 'P1', 'P2'].includes(row.priority) || !id(row.package)) throw Error('Invalid task');
    const { id: taskId, paths, depends_on, priority, package: taskPackage } = row;
    tasks.set(taskId, { id: taskId, paths, depends_on, priority, package: taskPackage,
      generation: 0, status: 'unclaimed' });
  }
  const visiting = new Set(), visited = new Set();
  function visit(taskId) {
    if (visited.has(taskId)) return;
    if (!tasks.has(taskId) || visiting.has(taskId)) throw Error('Invalid dependency graph');
    visiting.add(taskId);
    for (const dep of tasks.get(taskId).depends_on) visit(dep);
    visiting.delete(taskId);
    visited.add(taskId);
  }
  for (const taskId of tasks.keys()) visit(taskId);
  return { baseline: plan.baseline, revision: 0, tasks: [...tasks.values()] };
}

export function openAuthority({ filename, identities, seed, leaseMs = 900_000, clock = Date.now }) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 100 || !Array.isArray(identities) ||
      !identities.length || new Set(identities.map(row => row.id)).size !== identities.length ||
      new Set(identities.map(row => row.hash)).size !== identities.length ||
      identities.some(row => !id(row.id) || !/^[a-f0-9]{64}$/.test(row.hash) ||
        !['window', 'coordinator', 'gov006', 'acceptor'].includes(row.role))) throw Error('Invalid authority configuration');
  const credentials = new Map(identities.map(row => [row.hash, { id: row.id, role: row.role }]));
  const actors = new Map(identities.map(row => [row.id, row.role]));
  const initial = seed && validateImport(seed);
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS authority_v1 (id INTEGER PRIMARY KEY CHECK (id=1), state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts_v1 (
      actor TEXT NOT NULL, request TEXT NOT NULL, fingerprint TEXT NOT NULL, response TEXT NOT NULL,
      PRIMARY KEY(actor, request));
    CREATE TABLE IF NOT EXISTS revoked_v2 (actor TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS events_v1 (revision INTEGER PRIMARY KEY, event TEXT NOT NULL);`);
  if (initial) db.prepare('INSERT OR IGNORE INTO authority_v1 VALUES (1, ?)').run(JSON.stringify(initial));
  const read = db.prepare('SELECT state FROM authority_v1 WHERE id=1');
  if (!read.get()) { db.close(); throw Error('Missing initial task plan'); }
  const save = db.prepare('UPDATE authority_v1 SET state=? WHERE id=1');
  const replay = db.prepare('SELECT fingerprint,response FROM receipts_v1 WHERE actor=? AND request=?');
  const receipt = db.prepare('INSERT INTO receipts_v1 VALUES (?, ?, ?, ?)');
  const event = db.prepare('INSERT INTO events_v1 VALUES (?, ?)');
  const events = db.prepare('SELECT event FROM events_v1 WHERE revision>? ORDER BY revision LIMIT 250');

  const revoked = db.prepare('SELECT actor FROM revoked_v2 WHERE actor=?');
  const revoke = db.prepare('INSERT OR IGNORE INTO revoked_v2 VALUES (?)');
  db.exec('CREATE TABLE IF NOT EXISTS authority_epoch (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO authority_epoch VALUES (1, ?)').run(randomUUID());
  const epoch = db.prepare('SELECT value FROM authority_epoch WHERE id=1');

  function append(state, task, action, actor, now, details) {
    state.revision++;
    event.run(state.revision, JSON.stringify({ revision: state.revision, task_id: task.id,
      action, actor, at: now, status: task.status, generation: task.generation, details }));
  }

  function expire(state, now) {
    for (const task of state.tasks) {
      // A submitted head retains its lock until the coordinator closes or reopens review.
      if (!active(task) || task.status === 'review' || task.expires_at > now) continue;
      release(task);
      append(state, task, 'expire', null, now);
    }
  }

  function release(task) {
    for (const field of ['owner', 'branch', 'expires_at', 'handoff_to', 'handoff_offer', 'intent', 'submission'])
      delete task[field];
    task.status = 'unclaimed';
  }

  const dependsReady = (state, task) =>
    task.depends_on.every(dep => state.tasks.find(other => other.id === dep).status === 'done');
  const conflict = (state, task, paths) => state.tasks.some(other => other.id !== task.id &&
    active(other) && other.paths.some(path => paths.some(candidate => overlaps(pathKey(path), pathKey(candidate)))));

  function assign(task, actor, now) {
    task.owner = actor;
    task.generation++;
    task.branch = 'gov-007/pilot-work/' + randomUUID();
    task.status = 'claimed';
    task.expires_at = now + leaseMs;
    for (const field of ['handoff_to', 'handoff_offer', 'intent']) delete task[field];
  }

  function proof(body, task) {
    return sha(body.base) && sha(body.head) && Number.isSafeInteger(body.pr) && body.pr > 0 &&
      body.branch === task.branch && pathsValid(body.paths) &&
      body.paths.every(path => task.paths.includes(path));
  }

  function change(state, actor, body, now, verifiedCheckpoint) {
    const action = body.action;
    if (action === 'revoke_window') {
      if (actor.role !== 'coordinator') return deny(403, 'COORDINATOR_REQUIRED');
      if (actors.get(body.target) !== 'window') return deny(400, 'WINDOW_UNKNOWN');
      const updated = revoke.run(body.target).changes;
      if (updated) {
        for (const task of state.tasks) {
          if (active(task) && task.owner === body.target) {
            release(task);
            append(state, task, 'revoke_claim', actor.id, now);
          }
        }
        append(state, { id: null }, action, actor.id, now, { target: body.target });
      }
      return { status: 200, revision: state.revision };
    }
    if (action === 'acceptance' && actor.role !== 'acceptor') return deny(403, 'ACCEPTOR_REQUIRED');
    if (['register', 'ready'].includes(action) && actor.role !== 'gov006')
      return deny(403, 'GOV006_REQUIRED');
    if (['expand', 'reopen'].includes(action) && actor.role !== 'coordinator')
      return deny(403, 'COORDINATOR_REQUIRED');
    if (['claim', 'claim_next', 'start', 'progress', 'block', 'resume', 'renew', 'offer', 'accept', 'preedit', 'submit_intent'].includes(action) &&
        actor.role !== 'window') return deny(403, 'WINDOW_REQUIRED');
    const eligible = task => task.status === 'unclaimed' &&
      dependsReady(state, task) && !conflict(state, task, task.paths);
    const task = action === 'claim_next' ? state.tasks.filter(eligible)
      .sort((a, b) => a.priority.localeCompare(b.priority) || a.id.localeCompare(b.id))[0] :
      state.tasks.find(item => item.id === body.task_id);
    if (!task) return deny(404, action === 'claim_next' ? 'NO_ELIGIBLE_TASK' : 'TASK_UNKNOWN');

    let details;
    if (action === 'claim' || action === 'claim_next') {
      if (task.status !== 'unclaimed') return deny(409, 'TASK_OCCUPIED');
      if (!dependsReady(state, task)) return deny(409, 'DEPENDENCY_INCOMPLETE');
      if (conflict(state, task, task.paths)) return deny(409, 'PATH_OCCUPIED');
      assign(task, actor.id, now);
    } else {
      if (!active(task) || task.generation !== body.generation || task.branch !== body.branch) return deny(409, 'STALE_CLAIM');
      if (action === 'accept') {
        if (task.status !== 'handoff_pending' || task.handoff_to !== actor.id)
          return deny(403, 'HANDOFF_NOT_AUTHORIZED');
        if (!task.handoff_offer || task.handoff_offer.checkpoint_sha !== body.checkpoint_sha)
          return deny(409, 'CHECKPOINT_MISMATCH');
        details = task.handoff_offer;
        task.handoff = details;
        assign(task, actor.id, now);
      } else if (action === 'expand') {
        if (!working(task) || !pathsValid(body.paths) || !task.paths.every(path => body.paths.includes(path)))
          return deny(400, 'SCOPE_INVALID');
        if (conflict(state, task, body.paths)) return deny(409, 'PATH_OCCUPIED');
        task.paths = body.paths;
        delete task.intent;
        task.generation++;
        task.branch = 'gov-007/pilot-work/' + randomUUID();
      } else if (action === 'reopen') {
        if (task.status !== 'review') return deny(409, 'REVIEW_REQUIRED');
        delete task.submission;
        assign(task, task.owner, now);
      } else if (['register', 'ready', 'acceptance'].includes(action)) {
        if (!proof(body, task)) return deny(409, 'PR_SCOPE_MISMATCH');
        const submission = submissionOf(body);
        if (!same(task.intent, submission)) return deny(409, 'SUBMISSION_INTENT_REQUIRED');
        if (action === 'register') {
          if (task.status === 'review' && JSON.stringify(task.submission) === JSON.stringify(submission))
            return { status: 200, revision: state.revision, task };
          if (task.status !== 'in_progress') return deny(409, 'IN_PROGRESS_REQUIRED');
          task.status = 'review';
          task.submission = submission;
          delete task.expires_at;
        } else {
          if (task.status !== 'review' || JSON.stringify(task.submission) !== JSON.stringify(submission))
            return deny(409, 'REVIEW_HEAD_MISMATCH');
          if (action === 'ready') return { status: 200, generation: task.generation };
          if (!id(body.acceptance_id)) return deny(400, 'ACCEPTANCE_REQUIRED');
          task.acceptance = { id: body.acceptance_id, head: submission.head, at: now };
          task.status = 'done';
        }
      } else {
        if (task.owner !== actor.id) return deny(403, 'NOT_OWNER');
        if (action === 'preedit') {
          if (!['claimed', 'in_progress'].includes(task.status) || task.branch !== body.branch ||
              !pathsValid(body.paths) || !body.paths.every(path => task.paths.includes(path)))
            return deny(409, 'EDIT_SCOPE_MISMATCH');
          return { status: 200, generation: task.generation, expires_at: task.expires_at };
        }
        if (action === 'start' && task.status === 'claimed') task.status = 'in_progress';
        else if (action === 'block' && ['claimed', 'in_progress'].includes(task.status)) task.status = 'blocked';
        else if (action === 'resume' && task.status === 'blocked') task.status = 'in_progress';
        else if (action === 'submit_intent' && task.status === 'in_progress') {
          if (!proof(body, task)) return deny(409, 'PR_SCOPE_MISMATCH');
          task.intent = submissionOf(body);
        } else if (action === 'offer' && working(task)) {
          if (actors.get(body.to) !== 'window' || body.to === actor.id || revoked.get(body.to))
            return deny(400, 'INVALID_RECIPIENT');
          if (!sha(body.checkpoint_sha) || !shortText(body.remaining) || !Array.isArray(body.evidence) ||
              !body.evidence.length || body.evidence.length > 10 || !body.evidence.every(shortText))
            return deny(400, 'INVALID_CHECKPOINT');
          if (verifiedCheckpoint !== body.checkpoint_sha) return deny(409, 'CHECKPOINT_UNVERIFIED');
          details = { checkpoint_sha: body.checkpoint_sha, source_branch: task.branch,
            source_generation: task.generation, offered_by: actor.id, recipient: body.to,
            remaining: body.remaining, evidence: body.evidence };
          task.status = 'handoff_pending';
          task.handoff_to = body.to;
          task.handoff_offer = details;
          task.expires_at = now + leaseMs;
          delete task.intent;
        } else if (action === 'progress' && working(task) && typeof body.note === 'string' &&
                   body.note.trim() && body.note.length <= 500) task.note = body.note;
        else if (action !== 'renew' || !working(task)) return deny(409, 'TRANSITION_DENIED');
        if (working(task)) task.expires_at = now + leaseMs;
      }
    }
    append(state, task, action, actor.id, now, details);
    return { status: 200, revision: state.revision, task };
  }

  function dispatch(token, body, verifiedCheckpoint) {
    const actor = typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) &&
      credentials.get(digest(token));
    if (!actor) return deny(401, 'AUTH_REQUIRED');
    if (!body || typeof body !== 'object' || Array.isArray(body)) return deny(400, 'REQUEST_INVALID');
    const query = ['read', 'events', 'probe'].includes(body.action);
    const readOnly = query || ['ready', 'preedit'].includes(body.action);
    if ((!readOnly && !id(body.request_id)) ||
        (!query && !['claim_next', 'revoke_window'].includes(body.action) && !id(body.task_id)) ||
        (body.action === 'probe' && !id(body.nonce)) ||
        (body.action === 'events' && (!Number.isSafeInteger(body.after) || body.after < 0)))
      return deny(400, 'REQUEST_INVALID');
    // Canonicalize top-level fields. Nested objects are outside the v1 request contract.
    const fingerprint = digest(JSON.stringify(Object.entries(body).sort(([a], [b]) => a.localeCompare(b))));
    db.exec('BEGIN IMMEDIATE');
    try {
      if (revoked.get(actor.id)) {
        db.exec('COMMIT');
        return deny(401, 'AUTH_REVOKED');
      }
      if (Object.hasOwn(body, 'expected_epoch') && body.expected_epoch !== epoch.get().value) {
        db.exec('COMMIT');
        return deny(409, 'STALE_EPOCH');
      }
      const state = JSON.parse(read.get().state);
      const revision = state.revision;
      const now = clock();
      expire(state, now);
      const previous = !readOnly && replay.get(actor.id, body.request_id);
      let response;
      if (previous) {
        const historical = JSON.parse(previous.response);
        const old = historical.task;
        const current = old && state.tasks.find(task => task.id === old.id);
        if (previous.fingerprint !== fingerprint) response = deny(409, 'REQUEST_ID_REUSED');
        else if (old?.branch && (current.branch !== old.branch || current.generation !== old.generation))
          response = deny(409, 'STALE_RECEIPT');
        else response = { ...historical, replayed: true };
      }
      else if (body.action === 'probe') response = { status: 200, nonce: body.nonce,
        actor: actor.id, role: actor.role, epoch: epoch.get().value, revision: state.revision };
      else if (body.action === 'read') response = { status: 200, epoch: epoch.get().value, ...state };
      else if (body.action === 'events') response = { status: 200, epoch: epoch.get().value, revision: state.revision,
        events: events.all(body.after).map(row => JSON.parse(row.event)) };
      else {
        response = change(state, actor, body, now, verifiedCheckpoint);
        const inboxClaim = body.action === 'claim' && Object.hasOwn(body, 'expected_epoch');
        if (!readOnly && (response.status === 200 || (inboxClaim && response.status < 500)))
          receipt.run(actor.id, body.request_id, fingerprint, JSON.stringify(response));
      }
      if (state.revision !== revision) save.run(JSON.stringify(state));
      db.exec('COMMIT');
      return response;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function canVerifyCheckpoint(token, branch, head) {
    const actor = typeof token === 'string' && credentials.get(digest(token));
    return actor?.role === 'window' && !revoked.get(actor.id) && branchName(branch) && sha(head);
  }

  return { dispatch, canVerifyCheckpoint, close: () => db.close() };
}

// Restore only into a new file. Deauthorize all in-flight work before making it available.
export async function backupAuthority(source, destination, { restore = false } = {}) {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('Invalid source database');
    if (!db.prepare('SELECT id FROM authority_v1 WHERE id=1').get()) throw Error('Missing authority state');
    closeSync(openSync(destination, 'wx', 0o600));
    await backup(db, destination);
  } finally { db.close(); }
  const copy = new DatabaseSync(destination);
  try {
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('Invalid backup');
    if (!restore) return;
    copy.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
    try {
      const state = JSON.parse(copy.prepare('SELECT state FROM authority_v1 WHERE id=1').get().state);
      const append = copy.prepare('INSERT INTO events_v1 VALUES (?, ?)');
      for (const task of state.tasks.filter(active)) {
        for (const field of ['owner', 'branch', 'expires_at', 'handoff_to', 'handoff_offer', 'intent', 'submission'])
          delete task[field];
        task.generation++;
        task.status = 'unclaimed';
        append.run(++state.revision, JSON.stringify({ revision: state.revision, task_id: task.id,
          action: 'restore_invalidate', status: task.status, generation: task.generation, at: Date.now() }));
      }
      copy.prepare('UPDATE authority_v1 SET state=? WHERE id=1').run(JSON.stringify(state));
      copy.prepare('UPDATE authority_epoch SET value=? WHERE id=1').run(randomUUID());
      copy.exec('COMMIT');
    } catch (error) {
      copy.exec('ROLLBACK');
      throw error;
    }
  } finally { copy.close(); }
}
