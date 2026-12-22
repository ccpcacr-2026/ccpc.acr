// The Super Admin: one account above the Admin role. Only this account can open Role Access (the role-by-module
// table and custom roles), including changing what the Admin role may see. Checked on the server from the signed
// session, never from what the browser says. Keep in step with SUPER_ADMIN_IDS in _src/app.js and
// app/api/student-admin/route.js.
export const SUPER_ADMIN_IDS = ['12019183'];
export const isSuperAdmin = id => SUPER_ADMIN_IDS.includes(String(id || '').trim());
