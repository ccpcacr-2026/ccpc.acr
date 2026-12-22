// Phone alerts (web push). Keys and subscriptions live in public.push_state / public.push_subscriptions
// (migration_push.sql). The sender (lib/push-dispatcher.mjs) watches the notifications bell list and the
// staff direct messages and pushes each new one to the phones that agreed to receive them.
import webpush from 'web-push';   // loaded by Node itself, not bundled (serverExternalPackages in next.config.js)

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const STAFF_URL = (process.env.STAFF_PORTAL_URL || 'https://ccpc.getinstigen.com').replace(/\/$/, '');

export async function sb(path, { method = 'GET', body, schema, prefer } = {}) {
  const headers = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };
  if (schema) headers[method === 'GET' ? 'Accept-Profile' : 'Content-Profile'] = schema;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new Error((json && (json.message || json.error)) || `Database error ${res.status}`);
  return json;
}

let keys = null;
// The server's own push keys: made once, kept in the database so every restart and both portals use the same pair.
export async function vapid() {
  if (keys) return keys;
  let [row] = (await sb('push_state?id=eq.1&select=vapid_public,vapid_private')) || [];
  if (!row || !row.vapid_public || !row.vapid_private) {
    const fresh = webpush.generateVAPIDKeys();
    await sb('push_state?on_conflict=id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: { id: 1, vapid_public: fresh.publicKey, vapid_private: fresh.privateKey } });
    const [now] = (await sb('push_state?id=eq.1&select=vapid_public,vapid_private')) || [];
    if (now && !now.vapid_public) {
      await sb('push_state?id=eq.1&vapid_public=is.null', { method: 'PATCH', prefer: 'return=minimal', body: { vapid_public: fresh.publicKey, vapid_private: fresh.privateKey } });
    }
    [row] = (await sb('push_state?id=eq.1&select=vapid_public,vapid_private')) || [];
  }
  if (!row || !row.vapid_public) throw new Error('Push keys are not available.');
  keys = { publicKey: row.vapid_public, privateKey: row.vapid_private };
  return keys;
}

const clip = (v, n) => { const s = String(v == null ? '' : v); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Where a tap on the alert should land, by whose phone it is.
export function landing(userId, type) {
  if (String(userId).startsWith('student:')) return '/';
  if (type === 'direct_message') return '/#messages';
  return '/#notifications';
}

// Send one alert to every phone this person registered. Dead phones (the browser says gone) are removed.
export async function pushTo(userId, { title, body, type, tag }) {
  const subs = await sb(`push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=endpoint,p256dh,auth,fail_count`);
  if (!subs || !subs.length) return 0;
  const k = await vapid();
  const options = { TTL: 24 * 3600, urgency: 'normal', vapidDetails: { subject: STAFF_URL, publicKey: k.publicKey, privateKey: k.privateKey } };
  const payload = JSON.stringify({ title: clip(title || 'CCPC', 80), body: clip(body, 160), url: landing(userId, type), tag: tag || undefined });
  let sent = 0;
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, options);
      sent++;
      await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'PATCH', prefer: 'return=minimal', body: { last_sent_at: new Date().toISOString(), fail_count: 0 } }).catch(() => {});
    } catch (e) {
      const code = e && e.statusCode;
      if (code === 404 || code === 410) {
        await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
      } else {
        const fails = (s.fail_count || 0) + 1;
        if (fails >= 20) await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
        else await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'PATCH', prefer: 'return=minimal', body: { fail_count: fails } }).catch(() => {});
      }
    }
  }));
  return sent;
}
