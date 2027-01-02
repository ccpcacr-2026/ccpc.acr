// The database and Gemini connections for lesson distribution, shared by /api/distribute and by the
// routine publisher (which re-flows plans after a new routine goes live).
import { createApi } from './distribute-api.mjs';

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
export async function askGemini(prompt) {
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




export const makeApi = () => createApi((path, opt) => sb(path, opt), { askAi: askGemini });
