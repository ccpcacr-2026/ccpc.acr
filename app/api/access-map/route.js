import { guarded } from '../../../lib/staff-session.mjs';
// "Who has access" (Administration > People & access). Read-only: collects the role lists and grants
// that decide module access, plus staff names and roles. Admin only. Never selects the password column.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const enc = encodeURIComponent;
async function sb(path, schema = 'teacher_staff') {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    cache: 'no-store',
    headers: {
      apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
      'Accept-Profile': schema,
    },
  });
  if (!res.ok) throw new Error(`Database error ${res.status} for ${path.split('?')[0]}`);
  return res.json();
}

// Same defaults as ADMIN_TAB_DEFAULTS in app/api/student-admin/route.js (used for a tab nobody has saved yet).
const TAB_DEFAULTS = {
  fees: ['Admin', 'Student Portal Admin'],
  fees_setup: ['Admin', 'Accounts Admin'],
  attendance: ['Admin', 'Student Portal Admin', 'VP', 'Cord'],
  exams: ['Admin', 'Student Portal Admin'],
  transport: ['Admin', 'Student Portal Admin'],
  setup: ['Admin', 'Student Portal Admin'],
  add_custom_form: ['Admin', 'Student Portal Admin'],
  group_forms: ['Admin', 'Student Portal Admin'],
  data: ['Admin', 'Student Portal Admin'],
  students: ['Admin', 'Student Portal Admin'],
  access: ['Admin', 'Student Portal Admin'],
  history: ['Admin', 'Student Portal Admin'],
  photo: ['Admin', 'Student Portal Admin'],
  notices: ['Admin', 'Student Portal Admin'],
  import: ['Admin', 'Student Portal Admin'],
  omr_results: ['Admin', 'Student Portal Admin'],
};

async function _POST(request) {
  try {
    const { action, user_id } = await request.json();
    if (action !== 'get_access_map') return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
    const id = String(user_id || '').trim().slice(0, 40);
    if (!id) return NextResponse.json({ result: 'error', message: 'Please sign in.' }, { status: 401 });
    const [me] = await sb(`app_users?user_id=eq.${enc(id)}&select=role`);
    const myRoles = String((me && me.role) || '').split(',').map(r => r.trim());
    if (!myRoles.includes('Admin')) return NextResponse.json({ result: 'error', message: 'Admin access required.' }, { status: 403 });

    const failed = [];
    const opt = (label, p) => p.catch(() => { failed.push(label); return []; });
    const [accounts, profiles, settings, committee, circulars, clubTeachers, clubs, classGrants, fieldGrants, tabClass, patterns, subjects, teach] = await Promise.all([
      sb('app_users?select=user_id,role&limit=5000'),
      sb('users_profile?select=teacher_id,full_name,shortname,designation&limit=5000'),
      sb('system_settings?key=in.(module_visibility,user_module_permissions,admin_tab_visibility,admin_tab_user_grants)&select=key,value'),
      opt('admission committees', sb('circular_committee_members?select=user_id,circular_id&limit=5000', 'admission')),
      opt('admission committees', sb('exam_circulars?select=id,name&limit=5000', 'admission')),
      opt('club teachers', sb('club_teachers?select=user_id,club_id&limit=5000')),
      opt('club teachers', sb('clubs?select=id,name&limit=1000')),
      opt('class-wise student data', sb('class_access_grants?select=user_id,class,section,can_edit&limit=10000', 'student')),
      opt('field-wise student data', sb('field_access_grants?select=user_id,category_name,can_edit&limit=10000', 'student')),
      opt('tab-wise student data', sb('tab_class_access?select=user_id,tab_name,class,section&limit=10000', 'student')),
      opt('subject teachers', sb('class_patterns?select=id,name', 'exam')),
      opt('subject teachers', sb('subjects?select=id,name', 'exam')),
      opt('subject teachers', sb('subject_teachers?select=pattern_id,subject_id,teacher_id&limit=10000', 'exam')),
    ]);

    const prof = new Map(profiles.map(p => [String(p.teacher_id), p]));
    const users = accounts.map(a => {
      const p = prof.get(String(a.user_id)) || {};
      return {
        id: String(a.user_id),
        name: p.full_name || String(a.user_id),
        short: p.shortname || '',
        designation: p.designation || '',
        roles: String(a.role || '').split(',').map(r => r.trim()).filter(Boolean),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const set = {};
    settings.forEach(s => { set[s.key] = s.value || {}; });
    const tabRoles = {};
    Object.keys(TAB_DEFAULTS).forEach(t => { tabRoles[t] = (set.admin_tab_visibility || {})[t] || TAB_DEFAULTS[t]; });

    const circName = new Map(circulars.map(c => [c.id, c.name]));
    const clubName = new Map(clubs.map(c => [c.id, c.name]));
    const pName = new Map(patterns.map(p => [p.id, p.name]));
    const sName = new Map(subjects.map(s => [s.id, s.name]));
    const group = (rows, key, label) => {
      const out = {};
      rows.forEach(r => {
        const u = String(r[key] || '');
        const l = label(r);
        if (!u || !l) return;
        (out[u] = out[u] || []);
        if (!out[u].includes(l)) out[u].push(l);
      });
      return out;
    };
    const place = r => [r.class, r.section].filter(Boolean).join(' ');

    return NextResponse.json({
      result: 'success',
      users,
      module_visibility: set.module_visibility || {},
      user_module_permissions: set.user_module_permissions || {},
      tab_roles: tabRoles,
      tab_grants: set.admin_tab_user_grants || {},
      committee: group(committee, 'user_id', r => circName.get(r.circular_id) || 'a circular'),
      clubs: group(clubTeachers, 'user_id', r => clubName.get(r.club_id) || 'a club'),
      subjects: group(teach, 'teacher_id', r => (pName.get(r.pattern_id) && sName.get(r.subject_id) ? `${sName.get(r.subject_id)} (${pName.get(r.pattern_id)})` : '')),
      data_view: {
        ...group([...classGrants.map(r => ({ u: r.user_id, l: place(r) })), ...fieldGrants.map(r => ({ u: r.user_id, l: r.category_name })), ...tabClass.map(r => ({ u: r.user_id, l: `${r.tab_name}: ${place(r)}` }))], 'u', r => r.l),
      },
      data_edit: group([...classGrants.filter(r => r.can_edit).map(r => ({ u: r.user_id, l: place(r) })), ...fieldGrants.filter(r => r.can_edit).map(r => ({ u: r.user_id, l: r.category_name }))], 'u', r => r.l),
      failed: [...new Set(failed)],
    });
  } catch (err) {
    console.error('[api/access-map]', err);
    return NextResponse.json({ result: 'error', message: 'Could not load access data. Try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
