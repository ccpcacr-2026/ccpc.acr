import { sessionFrom } from '../../../lib/staff-session.mjs';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  let staff = null;
  try { staff = await sessionFrom(request); } catch { /* treated as signed out */ }
  return Response.json({
    waServerUrl:      process.env.WA_SERVER_URL      || '',
    waApiKey:         (staff && process.env.WA_API_KEY) || '',
    supabaseUrl:      process.env.SUPABASE_URL       || '',
    supabaseAnonKey:  process.env.SUPABASE_ANON_KEY  || ''
  });
}
