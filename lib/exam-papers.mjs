// Who may open a question set sent to the Exam Committee. The same rule as the Exam Committee page
// (_isExamCommittee in app/api/exec/route.js): Cord, VP, Admin, a role given the module, or a person added to it.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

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

// ── Optional password ──
const scrypt = promisify(crypto.scrypt);
const clean = v => String(v ?? '').normalize('NFC').trim();

/** '' when the password may be used, otherwise what is wrong with it. */
export const passwordProblem = v => (clean(v).length < 4 ? 'Use at least 4 characters for the password.' : clean(v).length > 100 ? 'That password is too long.' : '');
export async function lockWith(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64url')}.${(await scrypt(clean(password), salt, 32)).toString('base64url')}`;
}
export async function unlocks(password, stored) {
  const [salt, hash] = String(stored || '').split('.').map(x => Buffer.from(x, 'base64url'));
  if (!salt?.length || hash?.length !== 32) return false;
  return crypto.timingSafeEqual(await scrypt(clean(password), salt, 32), hash);
}

// Five wrong tries on one paper, then that person waits ten minutes.
const TRIES = 5, WAIT = 10 * 60e3, wrong = new Map();
const recent = (k, now) => (wrong.get(k) || []).filter(t => now - t < WAIT);
export const mayTry = (paperId, userId, now = Date.now()) => recent(`${paperId}:${userId}`, now).length < TRIES;
export function wrongTry(paperId, userId, now = Date.now()) {
  if (wrong.size > 5000) wrong.clear();
  const k = `${paperId}:${userId}`, list = [...recent(k, now), now];
  wrong.set(k, list);
  return Math.max(0, TRIES - list.length);
}
export const rightTry = (paperId, userId) => wrong.delete(`${paperId}:${userId}`);
