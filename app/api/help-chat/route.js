import { guarded } from '../../../lib/staff-session.mjs';
// Gyany, the help chat, for signed-in staff. The person is checked against the staff list; the chat itself
// (saved answers, help topics, Claude Haiku, limits) is in lib/help-engine.mjs, shared with the student portal.
// It never sees code, page structure or records: only the typed question and the saved help topics.
import { NextResponse } from 'next/server';
import * as E from '../../../lib/help-engine.mjs';

export const dynamic = 'force-dynamic';

const enc = encodeURIComponent;
const known = new Map();   // user id -> { at, role, roles }

async function whoIs(userId) {
  const id = String(userId || '').trim().slice(0, 40);
  if (!id) return null;
  const hit = known.get(id);
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.role === null ? null : { asker: 't:' + id, role_label: hit.role, roles: hit.roles, portal: 'teachers' };
  const [row] = await E.sb(`app_users?user_id=eq.${enc(id)}&select=role`, { schema: 'teacher_staff' });
  const roles = row ? String(row.role || '').split(',').map(r => r.trim()).filter(Boolean) : [];
  const role = row ? (roles[0] || 'Staff') : null;
  known.set(id, { at: Date.now(), role, roles });
  return role === null ? null : { asker: 't:' + id, role_label: role, roles, portal: 'teachers' };
}

async function _POST(request) {
  try {
    const body = await request.json();
    const who = await whoIs(body.user_id);
    if (!who) return NextResponse.json({ result: 'error', message: 'Please sign in to use the help chat.' }, { status: 401 });
    const p = body.payload || {};
    const session = String(body.session || '').slice(0, 40);
    switch (body.action) {
      case 'ask':     return NextResponse.json({ result: 'success', ...(await E.ask(who, { question: p.question, faq_id: p.faq_id, prev_faq_id: p.prev_faq_id, screen: p.screen, lacking: p.lacking, session })) });
      case 'suggest': return NextResponse.json({ result: 'success', items: await E.suggest({ portal: who.portal, q: p.q, blocked: await E.blockedFor(who, p.lacking) }) });
      case 'feedback': return NextResponse.json({ result: 'success', ...(await E.feedback(who, { log_id: p.log_id, choices: p.choices })) });
      case 'rate':    return NextResponse.json({ result: 'success', ...(await E.rate(who, { log_id: p.log_id, value: p.value })) });
      case 'history': return NextResponse.json({ result: 'success', items: await E.history(who) });
      case 'clear':   return NextResponse.json({ result: 'success', ...(await E.clearHistory(who)) });
      case 'intro_check': return NextResponse.json({ result: 'success', ...(await E.introCheck(who)) });
      case 'intro_done':  return NextResponse.json({ result: 'success', ...(await E.introDone(who)) });
      default:        return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 404 });
    }
  } catch (err) {
    console.error('help-chat error', err.message);
    return NextResponse.json({ result: 'error', message: 'Gyany could not answer just now. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
