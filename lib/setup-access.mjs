// Per-person access to each screen of School/College Setup.
//
// An Admin can give one person, on one setup screen: 'view' (look), 'edit' (look and change) or
// 'none' (nothing, whatever their role says). No entry means their role decides, as before.
// Stored in teacher_staff.system_settings, key 'setup_access': { itemId: { userId: level } }.
//
// The rules below say which API actions belong to which screen. guarded() in staff-session.mjs and
// the exec route ask decide() before the route's own permission check runs:
//   'grant'  -> the route's role check is skipped for this one request (setupGranted() is true)
//   { deny } -> refused here
//   null     -> no opinion, the route decides as it always did
import { AsyncLocalStorage } from 'node:async_hooks';

const words = s => s.trim().split(/\s+/);
const rule = (read, write) => ({ read: words(read || ' ').filter(Boolean), write: words(write || ' ').filter(Boolean) });

const SETUP_VIEW = 'get_tabs get_profile_sections get_student_data_headers get_editable_fields get_permanent_tabs_config get_login_password_columns get_house_values get_house_colors';
const EXAM_VIEW = `get_class_patterns get_class_pattern_setup get_class_pattern_usage get_exam_terms get_subjects get_subject_pattern_map
  get_subject_class_matrix get_subject_teachers get_subject_reference get_subject_components_setup
  get_exam_patterns get_exam_component_types get_exams get_exam_usage get_exam_calendar_events get_grade_scales`;
const PAY_VIEW = 'get_fields get_grades get_pay_steps get_all_grade_fields';
const TRANSPORT_VIEW = {
  'student-admin': 'get_transport_routes get_transport_vehicles get_pickup_points get_route_pickup_points get_vehicle_assignments get_transport_fee_master get_bus_stoppages',
  'payroll-admin': 'get_bus_fare_entries get_bus_stoppages_for_payroll',
};
const transport = (route, write) => ({
  'student-admin': rule(TRANSPORT_VIEW['student-admin'], route === 'student-admin' ? write : ''),
  'payroll-admin': rule(TRANSPORT_VIEW['payroll-admin'], route === 'payroll-admin' ? write : ''),
});
const XP_VIEW = 'get_rules get_goals get_setup';
const AI_VIEW = 'me stats';
// A save of portal settings belongs to a screen only if it touches nothing but that screen's keys.
const settingsKeys = keys => ({ exec: { read: [], write: ['updateSystemSettings'], keys } });

export const ITEMS = {
  committees: { exec: rule('', 'createCommittee deleteCommittee archiveCommittee unarchiveCommittee updateCommittee') },
  parameters: settingsKeys(['committee_threshold', 'committee_weights']),
  'routine-settings': settingsKeys(['routine_section_config']),
  appearance: settingsKeys(['theme_gradient']),

  'profile-fields': { 'student-admin': rule(SETUP_VIEW, 'save_editable_fields') },
  'house-colors': { 'student-admin': rule(SETUP_VIEW, 'save_house_colors') },
  'student-login': { 'student-admin': rule(SETUP_VIEW, 'set_login_password_columns admin_reset_pin') },
  'custom-forms': { 'student-admin': rule(SETUP_VIEW, 'save_tab delete_tab set_permanent_tabs_config promote_tab_to_profile unpromote_tab_from_profile') },
  'new-form': { 'student-admin': rule('get_tabs get_student_data_headers', 'save_tab') },
  'class-teachers': {
    'student-admin': rule('get_class_teacher_assignments get_staff_directory get_class_sections get_scope_column_values'),
    exec: rule('previewClassTeacherSync', 'applyClassTeacherSync pullStaffSheet'),
  },

  'exam-subjects': { 'student-admin': rule(EXAM_VIEW, `save_subject delete_subject save_subject_pattern_map toggle_subject_component save_subject_part
    save_class_scope save_exam_part copy_class_subjects set_subject_part_active apply_part_to_all set_part_weights
    save_exam_component_type rename_exam_component_type delete_exam_component_type save_subject_component delete_subject_component
    sync_subject_reference save_class_pattern save_class_pattern_map delete_class_pattern`) },
  'marks-teachers': { 'student-admin': rule(EXAM_VIEW, 'save_subject_teacher sync_routine_teachers save_routine_teacher_map save_routine_subject_map') },
  'terms-exams': { 'student-admin': rule(EXAM_VIEW, `save_exam_term archive_exam_term save_exam_pattern duplicate_exam_pattern delete_exam_pattern
    save_exam save_exams_bulk update_exam_group save_exam_open_parts lock_exam archive_exam duplicate_exam delete_exam`) },
  'grade-scale': { 'student-admin': rule(EXAM_VIEW, 'save_grade_scale delete_grade_scale') },

  'attendance-devices': { 'student-admin': rule(
    'get_attendance_devices get_device_health_list get_p10_device_health_list get_device_command_log get_class_sections get_absent_fee_setting get_today_attendance_overview',
    'save_attendance_device delete_attendance_device save_device_class_assignment save_device_config send_device_command set_devices_session') },

  'fee-heads': {
    'student-admin': rule('get_fee_types', 'save_fee_type delete_fee_type sync_fee_types_from_ledgers'),
    'accounts-admin': rule('get_ledgers get_account_groups'),
  },
  'fee-chart': { 'student-admin': rule('get_fee_types get_fee_chart fee_scope_options fee_search_students get_fee_remission preview_fee_remission_split',
    'save_fee_chart_cell bulk_save_fee_chart save_fee_remission delete_fee_remission') },
  'late-fees': null,

  'payroll-fields': { 'payroll-admin': rule(PAY_VIEW + ' list_payroll_tables get_global_tables get_field_conditions get_field_role_defaults get_staff_categories',
    'save_field delete_field set_table_global save_field_logic_tree clear_field_logic_tree toggle_field_applicable_role toggle_field_applicable_category save_field_condition_rule delete_field_condition_rule save_field_role_default') },
  'payroll-grades': { 'payroll-admin': rule(PAY_VIEW + ' get_grade_setup get_grade_step_matrix get_higher_grade_suggestions get_prior_upgrade_worklist get_pay_projection',
    'save_grade delete_grade save_grade_field toggle_grade_conditional_field save_pay_step delete_pay_step save_grade_step_value save_grade_mpo_rates') },
  'payroll-sections': { 'payroll-admin': rule(PAY_VIEW + ' get_sections get_bonus_payments get_leave_deductions get_leave_requests_for_period',
    'save_section delete_section save_bonus_payment delete_bonus_payment add_bulk_bonus save_leave_deduction delete_leave_deduction') },
  'payroll-people': { adminByDefault: true, 'payroll-admin': rule(PAY_VIEW + ` get_people_setup get_person_dates get_grade_history get_payroll_groups get_grade_step_matrix
    get_person_field_overrides get_person_field_values get_field_values get_field_conditions get_field_role_defaults get_global_tables get_staff_categories`,
    `save_person_setup set_person_active save_person_grade_step update_person_designation bulk_add_people create_payroll_person
    add_grade_history_row update_grade_history_row delete_grade_history save_person_field_override set_joining_date`) },
  'payroll-tax': { 'payroll-admin': rule(PAY_VIEW + ' get_income_tax_settings get_income_tax_profiles get_income_tax_preview',
    'save_income_tax_settings save_income_tax_profile delete_income_tax_profile') },

  'transport-routes': transport('student-admin', 'save_transport_route save_transport_vehicle save_pickup_point assign_route_pickup_point assign_vehicle_to_route save_transport_fee_master'),
  'transport-gps': transport('student-admin', 'save_bus_registry save_place_registry save_transport_vehicle'),
  'transport-stops': transport('student-admin', 'save_bus_stoppage delete_bus_stoppage'),
  'transport-staff': transport('payroll-admin', 'save_bus_fare_entry delete_bus_fare_entry'),

  'inventory-settings': { 'inventory-admin': rule('settings_list', 'settings_save settings_delete settings_import_preview settings_import_confirm') },

  'study-points': { xp: rule(XP_VIEW, 'save_rules') },
  'study-badges': { xp: rule(XP_VIEW + ' find_students', 'save_badge award_badge remove_award save_goals') },
  'study-crowns': { xp: rule(XP_VIEW, 'save_crown') },
  'study-reviewers': { xp: rule(XP_VIEW + ' find_students', 'set_reviewer') },
  'rewards-settings': { 'rewards-admin': rule('get_shop list_orders', 'save_settings') },

  'ai-menus': { 'help-admin': rule(AI_VIEW + ' menus_get person_search', 'menus_save') },
  'ai-limits': { 'help-admin': rule(AI_VIEW + ' settings_get', 'settings_save') },
  'ai-topics': { 'help-admin': rule(AI_VIEW + ' kb_list', 'kb_save kb_delete') },

  // Never given to a person from here: they hold keys, or have their own access system.
  'db-backups': null,
  'ai-settings': null,
  'admission-settings': null,
  'admission-templates': null,
  'admission-committee': null,
  'admission-printing': null,
  'admission-photos': null,
};

// A committee's chairman may edit it whatever their setup level is, so a refusal is left to the exec route.
const SOFT = new Set(['exec:updateCommittee']);

export const LEVELS = ['view', 'edit', 'none'];
export const grantable = id => Object.prototype.hasOwnProperty.call(ITEMS, id) && !!ITEMS[id];

const index = new Map(); // "route:action" -> { read: [itemId], write: [itemId] }
for (const [id, item] of Object.entries(ITEMS)) {
  if (!item) continue;
  for (const [route, r] of Object.entries(item)) {
    if (route === 'adminByDefault') continue;
    for (const kind of ['read', 'write']) for (const action of r[kind]) {
      const k = route + ':' + action;
      if (!index.has(k)) index.set(k, { read: [], write: [] });
      index.get(k)[kind].push(id);
    }
  }
}

// One copy per server process: each route is bundled separately and would otherwise get its own.
const shared = (globalThis.__ccpcSetupAccess ||= { als: new AsyncLocalStorage(), cache: null });

export const setupGranted = () => !!shared.als.getStore();
export const runGranted = fn => shared.als.run(true, fn);

const headers = schemaHeader => ({ apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, ...schemaHeader });

export async function loadGrants(fresh = false) {
  const hit = shared.cache;
  if (!fresh && hit && Date.now() - hit.at < 10e3) return hit.value;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/system_settings?key=eq.setup_access&select=value`, {
    cache: 'no-store', headers: headers({ 'Accept-Profile': 'teacher_staff' }),
  });
  if (!res.ok) throw new Error(`setup access lookup failed: ${res.status}`);
  const rows = await res.json();
  const value = (Array.isArray(rows) && rows[0] && rows[0].value) || {};
  shared.cache = { at: Date.now(), value };
  return value;
}

export async function saveGrant(itemId, userId, level) {
  const all = structuredClone(await loadGrants(true));
  const people = all[itemId] || {};
  if (LEVELS.includes(level)) people[userId] = level; else delete people[userId];
  if (Object.keys(people).length) all[itemId] = people; else delete all[itemId];
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/system_settings?on_conflict=key`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json', 'Content-Profile': 'teacher_staff', Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ key: 'setup_access', value: all }),
  });
  if (!res.ok) throw new Error(`setup access save failed: ${res.status}`);
  shared.cache = { at: Date.now(), value: all };
  return all;
}

const levelIn = (grants, id, userId) => {
  const l = (grants[id] || {})[userId];
  return LEVELS.includes(l) ? l : null;
};

/** { itemId: level } for one person: only the screens where something was set for them. */
export function levelsOf(grants, userId) {
  const out = {};
  for (const id of Object.keys(ITEMS)) { const l = grantable(id) && levelIn(grants, id, userId); if (l) out[id] = l; }
  return out;
}

export const VIEW_ONLY = 'You can look at this setup screen but not change it. Ask an Admin for edit access.';
export const NO_ACCESS = 'You do not have access to this setup screen. Ask an Admin.';

export async function decide(session, route, action, args) {
  if (!session || session.isAdmin || typeof action !== 'string') return null;
  const key = route + ':' + action;
  const owners = index.get(key);
  if (!owners) return null;

  const fits = id => {
    const only = ITEMS[id][route].keys;
    if (!only) return true;
    const sent = Object.keys((Array.isArray(args) && args[0]) || {});
    return sent.length > 0 && sent.every(k => only.includes(k));
  };
  const writes = owners.write.filter(fits);
  if (!writes.length && !owners.read.length) return null;

  const grants = await loadGrants();
  const level = id => levelIn(grants, id, session.id) || (ITEMS[id].adminByDefault ? 'default' : null);

  if (writes.length) {
    const levels = writes.map(level);
    if (levels.includes('edit')) return 'grant';
    if (levels.includes(null) || SOFT.has(key)) return null;
    return { deny: levels.includes('view') ? VIEW_ONLY : NO_ACCESS };
  }
  return owners.read.some(id => ['view', 'edit'].includes(level(id))) ? 'grant' : null;
}
