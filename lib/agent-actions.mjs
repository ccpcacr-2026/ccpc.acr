// Everything else a Super Admin can do in the portal, for the Gemini agent: it searches the list of the portal's
// own actions (scripts/agent-actions.mjs), reads how one works, then looks or proposes a change. Each goes through
// the normal API as the signed-in person. Changes wait for Confirm like every other tool.

// Done by hand only: signing in, passwords, PINs, keys, other people's private chats, wiping or restoring the database.
const BY_HAND = /password|login|otp|passkey|credential|gateway|providerkey|provider_key|reset_pin|judge_code|upload_?url|upload_start|uploadphoto|upload_image|ingest|^ping$|restorebackup|deletebackup|user_chat|getconversation|dminbox|messagingoverview|messagethread|updatelastactive|^(saveAppUser|saveAppUserFull|bulkCreateUsersFromProfiles|saveCounter|save_attendance_device)$/i;
// Fields nobody may set through the agent, in any action.
const SECRET_FIELD = /pass(word|key|wd)?$|^pass_|secret|api_?key|provider_key|token|\botp\b|(^|_)pin$|credential|payment_gateway|gemini_agent_users/i;
const READS = /^(get|list|search|find|lookup|preview|report|count|export|download)(?=[A-Z_]|$)|(_|^)(list|summary|history|options|view|preview|get|search|stats|progress|overview)$|^(me|home|board|detail|places|paths|materials|cards|diary|plans|distribution|plan_open|setup|mine|today|total|leaderboard|winners|status|student_groups|student_board|pending_count|hrTemplate|hrListCirculars|hrGetCircular|hrFileUrls|hrListApplications|admin_list_judges|admin_get_judge_scores|fee_scope_options|fee_search_students|suggestHandlersForCase|bootstrap|my_classes|students_find|suggest_lessons|plan_context|day|print_plan|partners)$/;
// Looks only if it is named like a look and does not start with a verb that changes something.
const CHANGES = /^(add|apply|approve|archive|assign|bind|bulk|cancel|clear|close|create|delete|edit|grant|import|link|lock|mark|move|pin|post|publish|record|refer|release|remove|rename|reset|restore|revert|review|run|save|send|set|settle|submit|sync|toggle|triage|undo|unlink|unlock|update|upload|use)(?=[A-Z_]|$)/;
const isLook = a => READS.test(a.name) && !CHANGES.test(a.name) && !(a.area === 'house-events' && a.name === 'status');
const SERIOUS = /delete|remove|clear|disband|reset|revert|undo|role|access|grant|permission|pay|fee|sms|promotion|lock|archive|rename|settings|cleanup|bulk/i;
const MONEY = new Set(['payroll-admin', 'accounts-admin']);
const JUNK = new Set(['eq', 'neq', 'contains', 'in_sheet', 'not_in_sheet', 'constructor']);

const words = s => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
// The same wish in other words: "create exam" must find save_exam.
const SAME = [['create', 'add', 'save', 'new', 'make'], ['change', 'update', 'edit', 'set', 'save'], ['delete', 'remove'], ['show', 'get', 'list', 'see'], ['publish', 'release'], ['staff', 'teacher', 'user']];
const stem = w => w.replace(/(ies)$/, 'y').replace(/s$/, '');
export const title = name => { const t = words(name).join(' ').replace(/^hr /, 'HR: '); return t.charAt(0).toUpperCase() + t.slice(1); };

export function actionList(raw) {
  const all = raw.filter(a => !JUNK.has(a.name) && !BY_HAND.test(a.name)).map(a => ({ ...a, reads: isLook(a), serious: !isLook(a) && (MONEY.has(a.area) || SERIOUS.test(a.name)) }));
  const byKey = new Map(all.map(a => [`${a.area}/${a.name}`, a]));
  const hand = new Set(raw.filter(a => BY_HAND.test(a.name)).map(a => `${a.area}/${a.name}`));
  return {
    all,
    get(area, name) {
      const a = byKey.get(`${area}/${name}`);
      if (!a) throw new Error(hand.has(`${area}/${name}`) ? 'That one is only done by hand on its own screen (passwords, keys, private chats, files and database restores).' : 'There is no such action. Use find_actions.');
      return a;
    },
    search(query, areas) {
      const want = [...new Set(words(query).map(stem))];
      return all.map(a => {
        const name = words(a.name).map(stem), about = words(a.about).map(stem), area = words(`${a.area} ${areas[a.area] || ''}`).map(stem);
        const score = want.reduce((n, w) => {
          const like = SAME.filter(g => g.includes(w)).flat();
          return n + (name.includes(w) ? 5 : like.some(x => name.includes(x)) ? 4 : w.length > 3 && name.some(x => x.startsWith(w)) ? 3 : 0) + (about.includes(w) ? 1.5 : 0) + (area.includes(w) ? 1 : 0);
        }, 0);
        return { a, score: score ? score - name.length * 0.3 : 0 };
      }).filter(x => x.score > 1).sort((x, y) => y.score - x.score).slice(0, 30)
        .map(({ a }) => ({ area: a.area, action: a.name, kind: a.reads ? 'look' : 'change', ...(a.about ? { about: a.about.slice(0, 120) } : {}) }));
    },
  };
}

// ── what Gemini does not see, it can still move ─────────────────────────────
// Private values become "[hidden 3]" and long texts are cut. When Gemini uses one in an answer or a change, the real
// value is put back here on the server. A vault lives for one question only.
export const CUT_LIST = 'more not shown: search more narrowly';
export function vault() {
  const kept = [];
  const back = s => s.replace(/\[hidden (\d+)\]/g, (m, n) => {
    if (!(n in kept)) throw new Error('A hidden value is no longer available. Look it up again first.');
    return typeof kept[n] === 'object' ? JSON.stringify(kept[n]) : String(kept[n]);
  });
  return {
    hide: v => { kept.push(v); return `[hidden ${kept.length - 1}]`; },
    cut: (v, n) => { kept.push(v); return `${v.slice(0, n)}… [cut ${kept.length - 1}]`; },
    show: s => s.replace(/\[hidden (\d+)\]/g, (m, n) => (n in kept ? (typeof kept[n] === 'object' ? JSON.stringify(kept[n]) : String(kept[n])) : '(look it up again)')),
    restore(v) {
      if (Array.isArray(v)) return v.map(x => this.restore(x));
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.restore(x)]));
      if (typeof v !== 'string') return v;
      const whole = /^\[hidden (\d+)\]$/.exec(v);
      if (whole && whole[1] in kept) return kept[whole[1]];
      const cut = /… \[cut (\d+)\]$/.exec(v);
      if (cut) {
        const full = kept[cut[1]];
        if (typeof full !== 'string' || !full.startsWith(v.slice(0, cut.index))) throw new Error('A long text was only partly read, so it cannot be saved back. Change it on its own screen.');
        return full;
      }
      if (v.includes(CUT_LIST) || v.includes('(never shown)')) throw new Error('Part of this was not shown, so saving it would lose data. Change it on its own screen.');
      return back(v);
    },
  };
}
export const isSecretField = k => SECRET_FIELD.test(k);

// ── input ───────────────────────────────────────────────────────────────────
export function inputOf(action, json, me) {
  let v;
  try { v = typeof json === 'string' ? JSON.parse(json || (action.area === 'exec' ? '[]' : '{}')) : json ?? {}; } catch { throw new Error('input_json is not valid JSON.'); }
  const check = x => {
    if (Array.isArray(x)) return x.forEach(check);
    if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) {
      if (isSecretField(k)) throw new Error(`"${k}" can only be set by hand on its own screen.`);
      check(y);
    }
  };
  check(v);
  if (action.area === 'exec') {
    if (!Array.isArray(v)) throw new Error('This action takes a JSON array: its arguments in order.');
    if (action.caller !== undefined) { while (v.length < action.caller) v.push(null); v[action.caller] = me; }   // always as oneself
    return v;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('This action takes a JSON object.');
  if ('action' in v) throw new Error('Leave "action" out of input_json.');
  return v;
}

// Every value that will be sent, one row each, for the person to read before Confirm.
export function rowsOf(action, input, me, max = 80) {
  const rows = [], plain = v => v === null || typeof v !== 'object';
  const walk = (label, v) => {
    if (v === undefined) return;
    if (plain(v)) rows.push([label || 'value', v === null || v === '' ? '(empty)' : String(v)]);
    else if (Array.isArray(v) && v.every(plain)) rows.push([label || 'values', v.length ? v.map(x => (x === null ? '(empty)' : x)).join(', ') : '(none)']);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(`${label} ${i + 1}`.trim(), x));
    else { const e = Object.entries(v); if (e.length) e.forEach(([k, x]) => walk(`${label} ${k.replace(/_/g, ' ')}`.trim(), x)); else rows.push([label || 'value', '(empty)']); }
  };
  if (action.area === 'exec') {
    const names = (/\(\[([^\]]*)\]\)/.exec(action.code) || [])[1]?.match(/^[\w, ]*$/) ? /\(\[([^\]]*)\]\)/.exec(action.code)[1].split(',').map(s => title(s)) : [];
    input.forEach((v, i) => { if (i !== action.caller || v !== me) walk(plain(v) || Array.isArray(v) ? names[i] || `value ${i + 1}` : '', v); });
  } else walk('', input);
  return rows.length > max ? [...rows.slice(0, max), ['and more', `${rows.length - max} more values are not listed here`]] : rows;
}
