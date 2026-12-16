import { guarded } from '../../../lib/staff-session.mjs';
import { setupGranted } from '../../../lib/setup-access.mjs';
import { NextResponse } from 'next/server';
import * as S from '../../../lib/shop-core.mjs';

// Rewards Shop, school side: set up the catalogue, hand out what students bought, open or close the shop.
// The student side is in ccpc-students (/api/shop). Rules both sides share: lib/shop-core.mjs.
// Tables and functions: migration_rewards.sql. Gyanix is XP earned minus what students spent here.

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const MANAGER_ROLES = ['Admin', 'Study Zone Admin', 'VP', 'Cord', 'Principal'];
const enc = encodeURIComponent;

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function sb(path, { method = 'GET', body, prefer, schema = 'student' } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json',
      'Accept-Profile': schema, 'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('rewards-admin database error', method, path.split('?')[0], res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : [];
}

async function rpc(name, body) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', cache: 'no-store',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', 'Accept-Profile': 'student', 'Content-Profile': 'student' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('rewards-admin rpc error', name, res.status, text);
    throw new HttpError('Database error. Please try again.', 500);
  }
  return text ? JSON.parse(text) : null;
}

async function loadUser(userId) {
  if (!userId) throw new HttpError('Please sign in again.', 401);
  const [rows, profile] = await Promise.all([
    sb(`app_users?user_id=eq.${enc(userId)}&select=user_id,role,email`, { schema: 'teacher_staff' }),
    sb(`users_profile?teacher_id=eq.${enc(userId)}&select=full_name`, { schema: 'teacher_staff' }),
  ]);
  const roles = String(rows[0]?.role || '').split(',').map(r => r.trim()).filter(Boolean);
  if (!rows[0] || (!setupGranted() && !roles.some(r => MANAGER_ROLES.includes(r)))) throw new HttpError('You do not have access to the Rewards Shop.', 403);
  return { id: rows[0].user_id, name: profile[0]?.full_name || rows[0].email || rows[0].user_id };
}

const text = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const whole = (v, min, max) => {
  const n = Number(v);
  return v !== '' && v !== null && v !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const when = v => {
  if (v === '' || v === null || v === undefined) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
const posId = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

// What an admin may save for one reward, checked field by field.
function cleanItem(input) {
  const title = text(input.title, 80);
  if (title.length < 2) throw new HttpError('Give the reward a name.');
  const kind = S.KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) throw new HttpError('Choose what kind of reward this is.');
  const fx = S.cleanEffect(kind, input.effect);
  if (fx.error) throw new HttpError(fx.error);
  const price = whole(input.price, 1, 1000000);
  if (price === null) throw new HttpError('The price must be a whole number of Gyanix, 1 or more.');
  let stock = null;
  if (input.stock !== '' && input.stock !== null && input.stock !== undefined) {
    stock = whole(input.stock, 0, 100000);
    if (stock === null) throw new HttpError('Stock must be a whole number, or empty for no limit.');
  }
  let perStudent = null;
  if (input.per_student !== '' && input.per_student !== null && input.per_student !== undefined) {
    perStudent = whole(input.per_student, 1, 1000);
    if (perStudent === null) throw new HttpError('"Each student can get" must be a whole number, or empty for no limit.');
  }
  const period = S.PERIODS.includes(input.per_period) ? input.per_period : 'forever';
  const opens = when(input.opens_at);
  const closes = when(input.closes_at);
  if (opens === undefined || closes === undefined) throw new HttpError('Check the opening and closing dates.');
  if (opens && closes && Date.parse(closes) <= Date.parse(opens)) throw new HttpError('The closing date must be after the opening date.');
  const classes = [...new Set((Array.isArray(input.classes) ? input.classes : []).map(c => text(c, 40)).filter(Boolean))].slice(0, 60);
  return {
    title, description: text(input.description, 300), icon: text(input.icon, 8) || '🎁', kind, effect: fx.effect,
    price, stock, per_student: perStudent, per_period: perStudent ? period : 'forever',
    needs_approval: kind === 'digital' ? input.needs_approval === true : input.needs_approval !== false,
    classes, active: input.active !== false, opens_at: opens, closes_at: closes,
    sort: whole(input.sort, 0, 100000) ?? 100,
  };
}

const ACTIONS = {
  // The catalogue, the settings and what is waiting.
  async get_shop(_p, user) {
    const [items, settings, waiting, sold] = await Promise.all([
      sb('reward_items?select=*&order=sort.asc,id.asc&limit=300'),
      sb('reward_settings?select=shop_open,earn_from,star_gyanix,xp_per_gyanix&limit=1'),
      sb('reward_orders?status=eq.pending&select=id'),
      sb('reward_orders?status=in.(pending,fulfilled)&select=item_id,price&limit=20000'),
    ]);
    const bought = new Map();
    sold.forEach(o => { const b = bought.get(o.item_id) || { n: 0, spent: 0 }; b.n += 1; b.spent += o.price; bought.set(o.item_id, b); });
    return {
      user: { id: user.id, name: user.name },
      currency: S.CURRENCY, frames: Object.keys(S.FRAMES).map(k => ({ key: k, label: S.FRAME_LABEL[k], color: S.FRAMES[k] })),
      settings: { shop_open: settings[0] ? settings[0].shop_open !== false : true, earn_from: settings[0]?.earn_from || null, star_gyanix: S.cleanStarGyanix(settings[0]?.star_gyanix), xp_per_gyanix: S.cleanXpPer(settings[0]?.xp_per_gyanix) },
      waiting: waiting.length,
      items: items.map(it => ({ ...it, sold: (bought.get(it.id) || { n: 0 }).n, spent: (bought.get(it.id) || { spent: 0 }).spent })),
    };
  },

  async save_item(p, user) {
    const fields = cleanItem(p || {});
    const id = p.id === undefined || p.id === null || p.id === '' ? null : posId(p.id);
    if (p.id !== undefined && p.id !== null && p.id !== '' && !id) throw new HttpError('Reward not found.', 404);
    if (id) {
      const [row] = await sb(`reward_items?id=eq.${id}&select=id`);
      if (!row) throw new HttpError('Reward not found.', 404);
      const [saved] = await sb(`reward_items?id=eq.${id}`, { method: 'PATCH', body: { ...fields, updated_at: new Date().toISOString() } });
      return { item: saved };
    }
    const [saved] = await sb('reward_items', { method: 'POST', body: { ...fields, created_by: user.id, created_by_name: user.name } });
    return { item: saved };
  },

  async set_item_active(p) {
    const id = posId(p.id);
    if (!id) throw new HttpError('Reward not found.', 404);
    const [saved] = await sb(`reward_items?id=eq.${id}`, { method: 'PATCH', body: { active: p.active === true, updated_at: new Date().toISOString() } });
    if (!saved) throw new HttpError('Reward not found.', 404);
    return { item: saved };
  },

  // A reward nobody has bought can be removed; otherwise switch it off so the history stays.
  async delete_item(p) {
    const id = posId(p.id);
    if (!id) throw new HttpError('Reward not found.', 404);
    const used = await sb(`reward_orders?item_id=eq.${id}&select=id&limit=1`);
    if (used.length) throw new HttpError('Students have already bought this. Switch it off instead; the history stays.');
    await sb(`reward_items?id=eq.${id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return {};
  },

  async list_orders(p) {
    const status = ['pending', 'fulfilled', 'rejected', 'cancelled'].includes(p.status) ? p.status : '';
    const rows = await sb(`reward_orders?${status ? `status=eq.${status}&` : ''}select=*&order=id.desc&limit=400`);
    const q = text(p.q, 60).toLowerCase();
    const list = q ? rows.filter(o => [o.student_name, o.student_id, o.item_title, o.code, o.class, o.section].join(' ').toLowerCase().includes(q)) : rows;
    const counts = await sb('reward_orders?select=status&limit=50000');
    const by = { pending: 0, fulfilled: 0, rejected: 0, cancelled: 0 };
    counts.forEach(o => { if (by[o.status] !== undefined) by[o.status] += 1; });
    return { counts: by, orders: list, status_label: S.STATUS_LABEL };
  },

  // Give a waiting reward (fulfilled) or turn it down (rejected, and the Gyanix go back).
  async settle_order(p, user) {
    const id = posId(p.order_id);
    if (!id) throw new HttpError('Order not found.', 404);
    const to = p.to === 'fulfilled' || p.to === 'rejected' ? p.to : null;
    if (!to) throw new HttpError('Choose give or reject.');
    const note = text(p.note, 300);
    if (to === 'rejected' && !note) throw new HttpError('Write a short reason so the student knows why.');
    const res = await rpc('shop_settle', { p_order: id, p_to: to, p_by: user.id, p_by_name: user.name, p_note: note, p_student: null });
    if (!res || !res.ok) throw new HttpError((res && res.message) || 'Could not change this order.');
    const [order] = await sb(`reward_orders?id=eq.${id}&select=*`);
    return { order };
  },

  async save_settings(p, user) {
    const earnFrom = when(p.earn_from);
    if (earnFrom === undefined) throw new HttpError('Check the date.');
    // what each of the five badge stars pays; left as it is when not sent
    let rates = null;
    if (p.star_gyanix !== undefined) {
      const list = Array.isArray(p.star_gyanix) ? p.star_gyanix.map(Number) : [];
      if (list.length !== 5 || !list.every(n => Number.isInteger(n) && n >= 0 && n <= 100000)) {
        throw new HttpError('Each star needs a whole number from 0 to 100000.');
      }
      rates = list;
    }
    let per = null;
    if (p.xp_per_gyanix !== undefined) {
      per = Number(p.xp_per_gyanix);
      if (!Number.isInteger(per) || per < 1 || per > 100000) throw new HttpError('XP for one Gyanix must be a whole number from 1 to 100000.');
    }
    await sb('reward_settings?id=eq.true', {
      method: 'PATCH',
      body: { shop_open: p.shop_open !== false, earn_from: earnFrom, ...(rates ? { star_gyanix: rates } : {}), ...(per ? { xp_per_gyanix: per } : {}), updated_by: user.id, updated_at: new Date().toISOString() },
    });
    const [now] = await sb('reward_settings?select=star_gyanix,xp_per_gyanix&limit=1');
    return { settings: { shop_open: p.shop_open !== false, earn_from: earnFrom, star_gyanix: S.cleanStarGyanix(now && now.star_gyanix), xp_per_gyanix: S.cleanXpPer(now && now.xp_per_gyanix) } };
  },
};

async function _POST(request) {
  try {
    const { action, payload = {}, user_id } = await request.json();
    const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
    if (!handler) throw new HttpError('Unknown action.', 404);
    const user = await loadUser(user_id);
    const out = await handler(payload || {}, user);
    return NextResponse.json({ result: 'success', ...out });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ result: 'error', message: err.message }, { status: err.status });
    console.error('rewards-admin error', err);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
