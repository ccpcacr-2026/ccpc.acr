// The Principal's read-only view.
//
// A Principal who holds no working role (Teacher, Cord, VP, Class Teacher, Admin ...) has no routine, lesson
// plans, quizzes or study material of their own. They look at everyone's, and change nothing. Any account that
// also holds a working role keeps that role's normal rights, so this never takes anything away from them.
//
// The browser mirrors this rule in _src/app.js (_isOverseer) to hide buttons; the server routes below are what
// actually refuse the writes.

export const WORKING_ROLES = ['Admin', 'Teacher', 'Cord', 'VP', 'Class Teacher', 'Study Zone Admin', 'School Cord', 'College Cord', 'Honours Cord', 'Class Cord'];

export function isOverseer(roles) {
  const list = Array.isArray(roles) ? roles : [];
  return list.includes('Principal') && !list.some(r => WORKING_ROLES.includes(r));
}

export const READ_ONLY_MESSAGE = 'The Principal view is read-only.';
