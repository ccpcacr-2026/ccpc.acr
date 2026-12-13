// The XP guides at /xp-guide/teachers and /xp-guide/students: public pages whose
// numbers are read from the Study Zone settings each time. They hold no names.
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderGuide } from '../../../lib/xp-guide.mjs';
import { STAR_COLUMNS } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const AUDIENCE = { students: 'student', teachers: 'teacher' };

async function table(path) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'student' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Database error ${res.status}`);
  return res.json();
}

async function settings(audience) {
  const [rules, goals, crowns] = await Promise.all([
    table(`xp_rules?audience=eq.${audience}&select=key,label,xp,daily_cap,active&order=sort.asc,key.asc`),
    table(`badge_goals?audience=eq.${audience}&select=track,${STAR_COLUMNS}`),
    table(`crowns?audience=eq.${audience}&active=eq.true&select=name,stars_needed&order=stars_needed.asc,id.asc`),
  ]);
  return { rules, goals, crowns };
}

export async function GET(request, context) {
  const who = String((await context.params).who).replace(/\.html$/, '');
  if (!Object.hasOwn(AUDIENCE, who)) return new Response('Not found', { status: 404 });
  const html = readFileSync(join(process.cwd(), 'guides', `xp-${who}.html`), 'utf8');
  let now = {};
  try {
    now = await settings(AUDIENCE[who]);
  } catch (e) {
    console.error('xp-guide', e.message);   // the page still opens, as written
  }
  return new Response(renderGuide(html, now), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
