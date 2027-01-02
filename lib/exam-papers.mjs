// Who may open a question set sent to the Exam Committee. The same rule as the Exam Committee page
// (_isExamCommittee in app/api/exec/route.js): Cord, VP, Admin, a role given the module, or a person added to it.
const LEVELS = ['view', 'act', 'edit_own', 'edit', 'delete'];

/** user: {id, roles}; settings: {user_module_permissions, role_permissions} from system_settings. */
export function onCommittee(user, settings = {}) {
  const roles = user.roles || [];
  if (roles.some(r => ['Cord', 'VP', 'Admin'].includes(r))) return true;
  if (roles.some(r => LEVELS.includes(settings.role_permissions?.[r]?.exam_committee))) return true;
  return settings.user_module_permissions?.[user.id]?.exam_committee?.view === true;
}

/** The sender always; the committee and a view-only Principal until it is taken back. */
export function mayOpen(paper, user, committee) {
  if (!paper) return false;
  if (String(paper.created_by) === String(user.id)) return true;
  return !paper.withdrawn && (!!user.readOnly || committee);
}
