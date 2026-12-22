import { NextResponse } from 'next/server';
import { guarded, sessionFrom } from '../../../lib/staff-session.mjs';
import { sb, vapid } from '../../../lib/push.mjs';

// Phone alerts for staff: this phone says yes or no, and can ask for a test alert.
// The sender itself is lib/push-dispatcher.mjs. A "test" simply adds a notification to this person's own
// bell list, which the sender then pushes like any other one.
export const dynamic = 'force-dynamic';

const enc = encodeURIComponent;
const fail = (message, status = 400) => NextResponse.json({ result: 'error', message }, { status });

async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return fail('Bad request.'); }
  const who = await sessionFrom(req);
  if (!who) return fail('Please sign in again.', 401);
  const action = String(body.action || '');
  try {
    if (action === 'key') return NextResponse.json({ result: 'success', publicKey: (await vapid()).publicKey });
    if (action === 'status') {
      const rows = await sb(`push_subscriptions?user_id=eq.${enc(who.id)}&select=endpoint`);
      return NextResponse.json({ result: 'success', phones: (rows || []).length, endpoints: (rows || []).map(r => r.endpoint) });
    }
    if (action === 'subscribe') {
      const s = body.subscription || {};
      const keys = s.keys || {};
      if (!/^https:\/\//.test(String(s.endpoint || '')) || !keys.p256dh || !keys.auth) return fail('This phone sent an incomplete pass.');
      await sb('push_subscriptions?on_conflict=endpoint', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { endpoint: String(s.endpoint).slice(0, 1000), user_id: who.id, p256dh: String(keys.p256dh).slice(0, 200), auth: String(keys.auth).slice(0, 100), user_agent: String(req.headers.get('user-agent') || '').slice(0, 200), fail_count: 0 },
      });
      return NextResponse.json({ result: 'success' });
    }
    if (action === 'unsubscribe') {
      const endpoint = String(body.endpoint || '');
      if (endpoint) await sb(`push_subscriptions?endpoint=eq.${enc(endpoint)}&user_id=eq.${enc(who.id)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return NextResponse.json({ result: 'success' });
    }
    if (action === 'test') {
      await sb('notifications', { method: 'POST', schema: 'teacher_staff', prefer: 'return=minimal', body: [{ user_id: who.id, type: 'push_test', title: 'Phone alerts are on', message: 'This is a test alert from the CCPC portal.', data: {}, is_read: false, created_at: new Date().toISOString() }] });
      return NextResponse.json({ result: 'success' });
    }
    return fail('Unknown action.');
  } catch (e) {
    console.error('push api', action, e && e.message);
    return fail('Something went wrong. Please try again.', 500);
  }
}

export const POST = guarded(_POST);
