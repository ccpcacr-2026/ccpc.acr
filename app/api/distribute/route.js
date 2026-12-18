import { guarded, rolesOf } from '../../../lib/staff-session.mjs';
// Lesson distribution: term calendars, student groups, subject-to-book links and the lesson plan of each
// class-section's subject. The rules are in lib/distribute-core.mjs, the actions in lib/distribute-api.mjs.
import { NextResponse } from 'next/server';
import { createApi } from '../../../lib/distribute-api.mjs';

export const dynamic = 'force-dynamic';

async function sb(path, { schema = 'public', method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json', 'Accept-Profile': schema, 'Content-Profile': schema,
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

// Gemini, with the key an Admin saved in AI settings (or the server's own key).
async function askGemini(prompt) {
  let key = process.env.GOOGLE_AI_API_KEY || '';
  try {
    const [row] = await sb('system_settings?key=eq.ai_provider_keys&select=value', { schema: 'teacher_staff' });
    if (row && row.value && row.value['gemini-flash']) key = String(row.value['gemini-flash']).trim();
  } catch { /* use the server key */ }
  if (!key) throw new Error('NO_KEY');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 4096 } }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error && data.error.message) || `AI error ${res.status}`);
  const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  const text = (parts || []).map(p => p.text || '').join('').trim();
  if (!text) throw new Error('The AI gave no answer');
  return text;
}

const api = createApi((path, opt) => sb(path, opt), { askAi: askGemini });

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
