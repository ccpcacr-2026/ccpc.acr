// Watches for new notifications and new staff direct messages and sends them to people's phones.
// Runs inside the portal's server (see instrumentation.js), every 15 seconds. Where it has got to is kept in
// public.push_state, so a restart never repeats an alert and never skips one younger than 30 minutes.
import { sb, pushTo, vapid } from './push.mjs';
import { previewOf } from './chat-files.mjs';

const EVERY_MS = 15000;
const MAX_AGE_MS = 30 * 60 * 1000;
const OVERLAP_MS = 2 * 60 * 1000;   // a row saved a moment late still gets picked up; the sent list stops repeats

let busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    let [st] = (await sb('push_state?id=eq.1&select=notif_cursor,dm_cursor,sent_ids')) || [];
    if (!st) {
      await sb('push_state?on_conflict=id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: { id: 1 } });
      [st] = (await sb('push_state?id=eq.1&select=notif_cursor,dm_cursor,sent_ids')) || [];
    }
    if (!st) return;
    const sent = new Set(Array.isArray(st.sent_ids) ? st.sent_ids : []);
    const floor = new Date(Date.now() - MAX_AGE_MS).toISOString();
    const since = iso => new Date(Math.max(new Date(iso).getTime() - OVERLAP_MS, Date.now() - MAX_AGE_MS)).toISOString();
    const patch = {};

    // 1. the notifications bell (diary, homework, adjustments, club notices, forum, direct messages to students...)
    const notes = await sb(`notifications?created_at=gt.${since(st.notif_cursor)}&created_at=gt.${floor}&order=created_at.asc&limit=300&select=id,user_id,type,title,message,created_at`, { schema: 'teacher_staff' }) || [];
    const fresh = notes.filter(n => !sent.has(n.id));
    if (fresh.length) {
      const users = [...new Set(fresh.map(n => n.user_id))];
      const have = new Set((await sb(`push_subscriptions?user_id=in.(${users.map(u => `"${String(u).replace(/"/g, '')}"`).join(',')})&select=user_id`) || []).map(r => r.user_id));
      for (const n of fresh) {
        sent.add(n.id);
        if (n.type === 'vortibd_sync_failed' || !have.has(n.user_id)) {
          if (n.type === 'push_test') await sb(`notifications?id=eq.${n.id}`, { method: 'DELETE', schema: 'teacher_staff', prefer: 'return=minimal' }).catch(() => {});
          continue;
        }
        try { await pushTo(n.user_id, { title: n.title, body: n.message, type: n.type, tag: n.id }); } catch (e) { console.error('push failed', e && e.message); }
        // The "Send a test" button only needs the phone to ring; it must not stay behind in the bell list.
        if (n.type === 'push_test') await sb(`notifications?id=eq.${n.id}`, { method: 'DELETE', schema: 'teacher_staff', prefer: 'return=minimal' }).catch(() => {});
      }
    }
    if (notes.length) patch.notif_cursor = notes[notes.length - 1].created_at;

    // 2. staff-to-staff direct messages (these have no row in the bell list)
    const dms = await sb(`direct_messages?created_at=gt.${since(st.dm_cursor)}&created_at=gt.${floor}&order=created_at.asc&limit=300&select=id,sender_id,recipient_id,message,attachment,deleted_at,created_at`, { schema: 'teacher_staff' }) || [];
    const freshDm = dms.filter(m => !sent.has(m.id) && !m.deleted_at && !String(m.recipient_id).startsWith('student:'));
    if (freshDm.length) {
      const users = [...new Set(freshDm.map(m => m.recipient_id))];
      const have = new Set((await sb(`push_subscriptions?user_id=in.(${users.map(u => `"${String(u).replace(/"/g, '')}"`).join(',')})&select=user_id`) || []).map(r => r.user_id));
      const names = {};
      for (const m of freshDm) {
        sent.add(m.id);
        if (!have.has(m.recipient_id)) continue;
        const from = String(m.sender_id || '');
        if (!(from in names)) {
          names[from] = from;
          try {
            if (from.startsWith('student:')) {
              const [r] = (await sb(`students_data?student_id=eq.${encodeURIComponent(from.slice(8))}&select=student_name`, { schema: 'student' })) || [];
              if (r && r.student_name) names[from] = r.student_name;
            } else {
              const [r] = (await sb(`users_profile?teacher_id=eq.${encodeURIComponent(from)}&select=full_name`, { schema: 'teacher_staff' })) || [];
              if (r && r.full_name) names[from] = r.full_name;
            }
          } catch { /* the id is shown instead */ }
        }
        try { await pushTo(m.recipient_id, { title: `New message from ${names[from]}`, body: previewOf(m), type: 'direct_message', tag: m.id }); } catch (e) { console.error('push failed', e && e.message); }
      }
    }
    if (dms.length) patch.dm_cursor = dms[dms.length - 1].created_at;

    if (fresh.length || freshDm.length || Object.keys(patch).length) {
      patch.sent_ids = [...sent].slice(-300);
      await sb('push_state?id=eq.1', { method: 'PATCH', prefer: 'return=minimal', body: patch });
    }
  } catch (e) {
    console.error('push dispatcher:', e && e.message);
  } finally {
    busy = false;
  }
}

export function startPushDispatcher() {
  if (globalThis.__ccpcPushStarted) return;
  globalThis.__ccpcPushStarted = true;
  // The push keys are made here at start-up, so the student portal can always read the public one.
  setTimeout(() => { vapid().catch(e => console.error('push keys:', e && e.message)); tick(); setInterval(tick, EVERY_MS); }, 20000);
}
