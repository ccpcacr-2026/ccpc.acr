import { guarded } from '../../../lib/staff-session.mjs';
import { NextResponse } from 'next/server';
import crypto from 'node:crypto';

// AI agent panel (owner only). The browser panel creates jobs here; a worker running on the
// owner's PC polls this route over HTTPS, runs Claude Code on its own copy of the code, and reports back.
// The PC opens no port: it only calls out. Tables: migration_ai_agent.sql (public.ai_*).
// Who may use it: public.ai_settings key "allowed_users" (user ids), changed with SQL only.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const enc = encodeURIComponent;
const SESSION_HOURS = 8;
const WORKER_ONLINE_SECONDS = 90;
const MODES = ['ask', 'change'];
const MODELS = ['haiku', 'sonnet', 'opus'];
const DEFAULT_MODEL = { ask: 'haiku', change: 'sonnet' };
const REPOS = ['teachers', 'students'];
// Antigravity, the second engine on the same PC. The worker turns these names into agy's own.
const AGY_MODELS = ['hydrogen', 'neon', 'carbon'];
const AGY_DEFAULT = { ask: 'hydrogen', change: 'neon' };

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function sb(path, { method = 'GET', body, prefer, schema } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json',
      ...(schema ? { 'Accept-Profile': schema, 'Content-Profile': schema } : {}),
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('ai-agent database error', method, path.split('?')[0], res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : [];
}

const setting = async key => (await sb(`ai_settings?key=eq.${enc(key)}&select=value`))[0]?.value ?? null;
const saveSetting = (key, value) =>
  sb('ai_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key, value, updated_at: new Date().toISOString() } });
const logEvent = (job_id, actor, kind, detail) =>
  sb('ai_job_events', { method: 'POST', prefer: 'return=minimal', body: { job_id: job_id || null, actor, kind, detail: detail ? String(detail).slice(0, 500) : null } }).catch(() => {});

// ── sessions: a signed token that only this server can make ─────────────────
const SECRET = () => crypto.createHash('sha256').update('ai-agent-session-v1:' + SB_KEY).digest();
const b64 = b => Buffer.from(b).toString('base64url');
function makeToken(userId) {
  const body = b64(JSON.stringify({ u: userId, exp: Date.now() + SESSION_HOURS * 3600e3 }));
  return `${body}.${crypto.createHmac('sha256', SECRET()).update(body).digest('base64url')}`;
}
function readToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', SECRET()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch (_) { return null; }
}

async function allowedUsers() {
  const v = await setting('allowed_users');
  return Array.isArray(v) ? v.map(String) : [];
}

async function requireUser(token) {
  const p = readToken(token);
  if (!p) throw new HttpError('Please sign in to the AI panel again.', 401);
  if (!(await allowedUsers()).includes(String(p.u))) throw new HttpError('This account may not use the AI panel.', 403);
  return String(p.u);
}

// Re-ask for the password before anything that changes the live site.
async function checkPassword(userId, password) {
  const key = 'pw|' + userId;
  throttle(key);
  const [row] = await sb(`app_users?user_id=eq.${enc(userId)}&select=password`, { schema: 'teacher_staff' });
  if (!row || String(row.password).trim() !== String(password ?? '').trim()) {
    fails.set(key, [...(fails.get(key) || []), Date.now()]);
    await logEvent(null, userId, 'password_check_failed', null);
    throw new HttpError('Wrong password.', 401);
  }
  fails.delete(key);
}

// Too many wrong passwords: wait. Kept in memory, so it also resets when the server restarts.
const fails = new Map();
function throttle(key) {
  const now = Date.now();
  const list = (fails.get(key) || []).filter(t => now - t < 15 * 60e3);
  fails.set(key, list);
  if (list.length >= 5) throw new HttpError('Too many wrong passwords. Wait 15 minutes and try again.', 429);
}

// ── the worker on the owner's PC ────────────────────────────────────────────
async function requireWorker(request) {
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const stored = await setting('worker_token_hash');
  if (!given || typeof stored !== 'string') throw new HttpError('Not allowed.', 401);
  const have = crypto.createHash('sha256').update(given).digest('hex');
  const a = Buffer.from(have), b = Buffer.from(stored);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError('Not allowed.', 401);
}

const clip = (v, n) => String(v ?? '').slice(0, n);
const jobFields = 'id,created_at,requester,engine,mode,model,prompt,attachment_names,repos,status,progress,result,error,branch,changes,checks,commit_sha,started_at,finished_at,approved_at,deployed_at,cancel_requested';
const CONTEXT_MAX = 4000;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain'];
function filesOf(v) {
  const files = (Array.isArray(v) ? v : []).slice(0, 4).map(f => ({ name: clip(f?.name, 80), type: String(f?.type || ''), data: String(f?.data || '') }));
  if (files.some(f => !FILE_TYPES.includes(f.type) || !/^[A-Za-z0-9+/]+=*$/.test(f.data))) throw new HttpError('Only photos, PDF and text files can be attached.');
  if (files.reduce((n, f) => n + f.data.length, 0) > 8e6) throw new HttpError('Those files are too big.');
  return files;
}

async function workerState() {
  const hb = await setting('worker_heartbeat');
  const age = hb && hb.at ? (Date.now() - Date.parse(hb.at)) / 1000 : null;
  return { online: age !== null && age < WORKER_ONLINE_SECONDS, last_seen: hb && hb.at || null };
}

// ── what the panel can do ───────────────────────────────────────────────────
const PANEL = {
  async status(p, user) {
    const [worker, jobs] = await Promise.all([
      workerState(),
      sb(`ai_jobs?requester=eq.${enc(user)}&order=id.desc&limit=20&select=${jobFields}`),
    ]);
    return { worker, modes: MODES, models: MODELS, default_model: DEFAULT_MODEL, agy_models: AGY_MODELS, agy_default: AGY_DEFAULT, jobs };
  },

  async create_job(p, user) {
    const prompt = clip(p.prompt, 4000).trim();
    if (prompt.length < 3) throw new HttpError('Write what you want the AI to do.');
    const mode = MODES.includes(p.mode) ? p.mode : null;
    if (!mode) throw new HttpError('That mode is not available yet.');
    const repos = [...new Set((Array.isArray(p.repos) ? p.repos : ['teachers']).filter(r => REPOS.includes(r)))];
    if (!repos.length) throw new HttpError('Choose teachers, students, or both.');

    // Claude and Antigravity work side by side; each does one request at a time.
    const engine = p.engine === 'agy' ? 'agy' : 'claude';
    const active = await sb(`ai_jobs?requester=eq.${enc(user)}&engine=eq.${engine}&status=in.(queued,running)&select=id&limit=1`);
    if (active.length) throw new HttpError(`${engine === 'agy' ? 'Antigravity' : 'Claude'} is still working on a request. Wait for it, cancel it, or ask ${engine === 'agy' ? 'Claude' : 'Antigravity'} instead.`);
    const limit = Number((await setting('daily_limit'))?.jobs) || 10;
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const today = await sb(`ai_jobs?requester=eq.${enc(user)}&created_at=gte.${enc(since)}&select=id`);
    if (today.length >= limit) throw new HttpError(`Daily limit of ${limit} requests reached. Try again tomorrow.`, 429);

    const context = clip(p.context, CONTEXT_MAX).trim() || null;
    const files = filesOf(p.files);
    const model = (engine === 'agy' ? AGY_MODELS : MODELS).includes(p.model) ? p.model : (engine === 'agy' ? AGY_DEFAULT : DEFAULT_MODEL)[mode];
    const [job] = await sb('ai_jobs', { method: 'POST', body: { requester: user, engine, mode, model, prompt, repos, context, ...(files.length ? { attachments: files, attachment_names: files.map(f => f.name) } : {}) } });
    await logEvent(job.id, user, 'created', `${mode} · ${engine} ${model} · ${repos.join('+')}`);
    return { job, worker: await workerState() };
  },

  async get_job(p, user) {
    const [job] = await sb(`ai_jobs?id=eq.${Number(p.id) || 0}&requester=eq.${enc(user)}&select=${jobFields},diff`);
    if (!job) throw new HttpError('Request not found.', 404);
    return { job, worker: await workerState() };
  },

  // Approving and undoing change the live site, so they ask for the password again.
  async approve(p, user) {
    await checkPassword(user, p.password);
    const id = Number(p.id) || 0;
    const [job] = await sb(`ai_jobs?id=eq.${id}&requester=eq.${enc(user)}&select=id,mode,status,checks,branch`);
    if (!job) throw new HttpError('Request not found.', 404);
    if (job.mode !== 'change' || job.status !== 'ready') throw new HttpError('This request is not waiting for approval.');
    if (!job.checks || job.checks.ok !== true) throw new HttpError('The checks did not pass, so it cannot be approved.');
    const won = await sb(`ai_jobs?id=eq.${id}&status=eq.ready`, { method: 'PATCH', body: { status: 'approved', approved_at: new Date().toISOString(), progress: 'Waiting for your PC to publish…' } });
    if (!won.length) throw new HttpError('This request changed. Reload and look again.');
    await logEvent(id, user, 'approved', null);
    return {};
  },

  async reject(p, user) {
    const id = Number(p.id) || 0;
    const won = await sb(`ai_jobs?id=eq.${id}&requester=eq.${enc(user)}&mode=eq.change&status=eq.ready`, { method: 'PATCH', body: { status: 'rejected', finished_at: new Date().toISOString() } });
    if (!won.length) throw new HttpError('This request is not waiting for approval.');
    await logEvent(id, user, 'rejected', null);
    return {};
  },

  async undo(p, user) {
    await checkPassword(user, p.password);
    const id = Number(p.id) || 0;
    const won = await sb(`ai_jobs?id=eq.${id}&requester=eq.${enc(user)}&status=eq.deployed&commit_sha=not.is.null`, { method: 'PATCH', body: { status: 'revert_requested', progress: 'Waiting for your PC to undo it…' } });
    if (!won.length) throw new HttpError('Only a deployed change can be undone.');
    await logEvent(id, user, 'undo_requested', null);
    return {};
  },

  async cancel_job(p, user) {
    const id = Number(p.id) || 0;
    const [job] = await sb(`ai_jobs?id=eq.${id}&requester=eq.${enc(user)}&select=id,status`);
    if (!job) throw new HttpError('Request not found.', 404);
    if (job.status === 'queued') {
      await sb(`ai_jobs?id=eq.${id}&status=eq.queued`, { method: 'PATCH', body: { status: 'cancelled', finished_at: new Date().toISOString(), attachments: null } });
    } else if (job.status === 'running') {
      await sb(`ai_jobs?id=eq.${id}`, { method: 'PATCH', body: { cancel_requested: true } });
    } else {
      throw new HttpError('That request has already finished.');
    }
    await logEvent(id, user, 'cancelled', null);
    return {};
  },
};

// ── what the worker can do ──────────────────────────────────────────────────
const WORKER = {
  // Heartbeat, then hand out the oldest queued request (if any).
  async poll(p) {
    await saveSetting('worker_heartbeat', { at: new Date().toISOString(), host: clip(p.host, 60), version: clip(p.version, 20) });
    if (p.hold) return { job: null }; // the PC is short of memory: stay online but take nothing
    const stamp = new Date().toISOString();
    const lane = ['claude', 'agy'].includes(p.lane) ? `&engine=eq.${p.lane}` : '';   // a worker with two lanes asks for each engine's work separately
    // 1. publishing an approved change, 2. undoing one, 3. a new request. Each claim only succeeds while the row still has the old status.
    const [appr] = await sb(`ai_jobs?status=eq.approved${lane}&order=id.asc&limit=1&select=id`);
    if (appr) {
      const won = await sb(`ai_jobs?id=eq.${appr.id}&status=eq.approved`, { method: 'PATCH', body: { status: 'deploying', progress: 'Publishing…' } });
      if (won.length) { await logEvent(appr.id, 'worker', 'deploying', null); return { job: { id: won[0].id, action: 'deploy', engine: won[0].engine, repos: won[0].repos, branch: won[0].branch, prompt: won[0].prompt } }; }
    }
    const [rev] = await sb(`ai_jobs?status=eq.revert_requested${lane}&order=id.asc&limit=1&select=id`);
    if (rev) {
      const won = await sb(`ai_jobs?id=eq.${rev.id}&status=eq.revert_requested`, { method: 'PATCH', body: { status: 'reverting', progress: 'Undoing…' } });
      if (won.length) { await logEvent(rev.id, 'worker', 'reverting', null); return { job: { id: won[0].id, action: 'revert', engine: won[0].engine, repos: won[0].repos, commit_sha: won[0].commit_sha, prompt: won[0].prompt } }; }
    }
    const [next] = await sb(`ai_jobs?status=eq.queued${lane}&order=id.asc&limit=1&select=id`);
    if (!next) return { job: null };
    const won = await sb(`ai_jobs?id=eq.${next.id}&status=eq.queued`, { method: 'PATCH', body: { status: 'running', started_at: stamp, progress: 'Starting…' } });
    if (!won.length) return { job: null };
    await logEvent(next.id, 'worker', 'claimed', clip(p.host, 60));
    const attachments = won[0].attachments || [];
    // an older worker would run the request without looking at the files
    if (attachments.length && !p.files) {
      await sb(`ai_jobs?id=eq.${next.id}`, { method: 'PATCH', body: { status: 'failed', finished_at: stamp, progress: null, attachments: null, error: 'The worker on your PC is an older one and cannot read files. Close it, start it again, then send this once more.' } });
      return { job: null };
    }
    if (won[0].engine === 'agy' && !p.agy) {
      await sb(`ai_jobs?id=eq.${next.id}`, { method: 'PATCH', body: { status: 'failed', finished_at: stamp, progress: null, attachments: null, error: 'The worker on your PC cannot use Antigravity yet. Close it, start it again, then send this once more.' } });
      return { job: null };
    }
    return { job: { id: won[0].id, action: 'run', engine: won[0].engine, mode: won[0].mode, model: won[0].model, prompt: won[0].prompt, repos: won[0].repos, context: won[0].context || '', attachments } };
  },

  // What both engines are doing and have done lately, so each can be told about the other.
  async board() {
    const rows = await sb('ai_jobs?status=in.(queued,running,ready,approved,deploying,deployed,revert_requested,reverting,reverted)&order=id.desc&limit=14&select=id,engine,mode,status,prompt,result,changes,repos,created_at');
    return { jobs: rows.map(j => ({ ...j, prompt: clip(j.prompt, 300), result: clip(j.result, 500) })) };
  },

  async update(p) {
    const id = Number(p.id) || 0;
    const [job] = await sb(`ai_jobs?id=eq.${id}&select=id,status,cancel_requested`);
    if (!job) throw new HttpError('Request not found.', 404);
    if (p.progress && ['running', 'deploying', 'reverting'].includes(job.status)) await sb(`ai_jobs?id=eq.${id}`, { method: 'PATCH', body: { progress: clip(p.progress, 300) } });
    return { cancel: !!job.cancel_requested };
  },

  async finish(p) {
    const id = Number(p.id) || 0;
    const [job] = await sb(`ai_jobs?id=eq.${id}&select=id,status,cancel_requested`);
    if (!job) throw new HttpError('Request not found.', 404);
    const now = new Date().toISOString();
    let status, extra = {};
    if (p.kind === 'deploy') {
      status = p.ok ? 'deployed' : 'failed';
      if (p.ok) extra = { deployed_at: now, commit_sha: clip(p.commit_sha, 200) };
    } else if (p.kind === 'revert') {
      status = p.ok ? 'reverted' : 'deployed';          // a failed undo leaves it deployed so it can be tried again
    } else {
      status = job.cancel_requested ? 'cancelled' : (p.ok ? 'ready' : 'failed');
      extra = {
        branch: p.branch ? clip(p.branch, 120) : null,
        changes: p.changes || null, checks: p.checks || null,
        diff: p.diff ? clip(p.diff, 90000) : null,
        commit_sha: p.commit_sha ? clip(p.commit_sha, 200) : null,
      };
    }
    await sb(`ai_jobs?id=eq.${id}`, {
      method: 'PATCH',
      body: {
        status, finished_at: now, progress: null, attachments: null,
        ...(p.kind === 'deploy' || p.kind === 'revert' ? {} : { result: p.result ? clip(p.result, 60000) : null }),  // the change summary stays after publishing
        error: p.error ? clip(p.error, 2000) : null,
        ...extra,
      },
    });
    await logEvent(id, 'worker', status, p.error);
    return {};
  },
};

async function _POST(request) {
  try {
    const body = await request.json();
    const { action, payload = {} } = body;

    if (action === 'login') {
      const userId = clip(payload.user_id, 40).trim();
      const key = userId + '|' + (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
      throttle(key);
      const allowed = await allowedUsers();
      const [row] = userId && allowed.includes(userId)
        ? await sb(`app_users?user_id=eq.${enc(userId)}&select=user_id,password,role`, { schema: 'teacher_staff' }) : [];
      const roles = String(row?.role || '').split(',').map(r => r.trim());
      const good = !!row && roles.includes('Admin') && String(row.password).trim() === String(payload.password ?? '').trim();
      if (!good) {
        fails.set(key, [...(fails.get(key) || []), Date.now()]);
        await logEvent(null, userId || '?', 'login_failed', null);
        // same message whether the account is unknown, not allowed, or the password is wrong
        throw new HttpError('Wrong id or password, or this account may not use the AI panel.', 401);
      }
      fails.delete(key);
      await logEvent(null, userId, 'login', null);
      return NextResponse.json({ result: 'success', token: makeToken(userId), hours: SESSION_HOURS });
    }

    // Should this browser show the floating chat button? Same rule as sign-in, without the password.
    if (action === 'eligible') {
      const userId = clip(payload.user_id, 40).trim();
      const allowed = userId ? (await allowedUsers()).includes(userId) : false;
      const [row] = allowed ? await sb(`app_users?user_id=eq.${enc(userId)}&select=role`, { schema: 'teacher_staff' }) : [];
      const isAdmin = String(row?.role || '').split(',').map(r => r.trim()).includes('Admin');
      return NextResponse.json({ result: 'success', eligible: !!(allowed && isAdmin) });
    }

    if (Object.prototype.hasOwnProperty.call(WORKER, action)) {
      await requireWorker(request);
      return NextResponse.json({ result: 'success', ...(await WORKER[action](payload || {})) });
    }

    const handler = Object.prototype.hasOwnProperty.call(PANEL, action) ? PANEL[action] : null;
    if (!handler) throw new HttpError('Unknown action.', 404);
    const user = await requireUser(body.token);
    return NextResponse.json({ result: 'success', ...(await handler(payload || {}, user)) });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ result: 'error', message: err.message }, { status: err.status });
    console.error('ai-agent error', err);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST, { exempt: b => !!b && Object.prototype.hasOwnProperty.call(WORKER, b.action) });
