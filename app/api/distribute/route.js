import { guarded, rolesOf } from '../../../lib/staff-session.mjs';
// Lesson distribution: term calendars, student groups, subject-to-book links and the lesson plan of each
// class-section's subject. The rules are in lib/distribute-core.mjs, the actions in lib/distribute-api.mjs.
import { NextResponse } from 'next/server';
import { makeApi } from '../../../lib/distribute-db.mjs';

export const dynamic = 'force-dynamic';

const api = makeApi();

async function _POST(request) {
  try {
    const body = await request.json();
    const id = String(body.user_id || '').trim().slice(0, 40);
    const roles = id ? await rolesOf(id) : null;
    if (!roles) return NextResponse.json({ result: 'error', message: 'Please sign in again.' }, { status: 401 });
    const who = { id, roles, isAdmin: roles.includes('Admin'), has: list => roles.some(r => list.includes(r)) };
    const out = await api.run(String(body.action || ''), body.payload || {}, who);
    if (out.error) return NextResponse.json({ result: 'error', message: out.error }, { status: out.status || 200 });
    return NextResponse.json({ result: 'success', ...out });
  } catch (err) {
    console.error('distribute error', err.message);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
