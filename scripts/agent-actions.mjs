// Lists every action the staff portal's own API can do, from its source, for the Gemini agent (lib/agent-actions.mjs).
// next.config runs it before each build, so a new action is known to the agent without anyone listing it here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'lib', 'agent-actions.json');
const MAX = 3200;

export const AREAS = {
  exec: 'staff, profiles, committees, routine, adjustments, attendance, diary, clubs, calendar, forum, lesson plans, ID cards, exam routine, HR, settings, role access',
  'student-admin': 'students, classes, subjects, exams, marks, results, fees, transport, tabs, notices, devices, promotion',
  'payroll-admin': 'salary, grades, payroll runs, bonus, income tax',
  'accounts-admin': 'ledgers, vouchers, bills, cheques',
  'inventory-admin': 'stock, products, distribution of goods',
  'admission-admin': 'admission applications, payments, form settings',
  'admission-candidates': 'admission circulars, candidates, rooms, seat plan',
  'quiz-admin': 'quizzes and the MCQ question bank',
  'written-bank': 'creative (CQ) and short-answer question bank, board patterns, question papers sent to the exam committee',
  'study-admin': 'study zone materials, cards, paths',
  'challenge-admin': 'quiz challenges and duels',
  'rewards-admin': 'rewards shop',
  'announcements-admin': 'announcements on the attendance devices',
  'canteen-admin': 'canteen counters',
  'help-admin': 'Gyany help answers, links and rules',
  'house-events': 'events, competitions, participants, results, house points',
  coordinator: 'class coordinators',
  'daily-value': 'value of the day',
  distribute: 'lesson distribution and term plans',
  'setup-access': 'who may open a setup screen',
  syllabus: 'syllabus books and chapters',
  xp: 'XP points, rules and goals',
  'db-backup': 'database backups',
};
const SOURCE = { distribute: ['lib/distribute-api.mjs', 'lib/distribute-syllabus.mjs'] };
const FLAT = new Set(['house-events', 'coordinator', 'daily-value', 'setup-access']);   // fields beside "action", not inside "payload"

const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const clean = s => s.replace(/https?:\/\/[^\s'"`]+/g, 'URL').replace(/['"][A-Za-z0-9_-]{32,}['"]/g, "'…'").replace(/\n\s*\n/g, '\n').trim();

// The part of a file that holds the actions, when they are methods of one object.
function methods(src, name) {
  const at = src.search(new RegExp(`^(export )?const ${name} = \\{`, 'm'));
  if (at < 0) return null;
  const end = src.indexOf('\n};', at);
  return src.slice(at, end < 0 ? undefined : end);
}
// Every match starts one action; it runs to the next one. The comment lines just above belong to it.
function pieces(text, re) {
  const lines = text.split('\n'), starts = [];
  lines.forEach((l, i) => { const names = [...l.matchAll(re)].map(m => m.slice(1).find(Boolean)); if (names.length) starts.push([i, names]); });
  return starts.flatMap(([i, names], k) => {
    let from = i;
    while (from > 0 && /^\s*\/\//.test(lines[from - 1])) from--;
    let to = k + 1 < starts.length ? starts[k + 1][0] : lines.length;
    while (to > i + 1 && /^\s*(\/\/.*)?$/.test(lines[to - 1])) to--;
    return names.map(name => ({ name, about: lines.slice(from, i).map(l => l.replace(/^\s*\/\/\s?/, '')).join(' '), code: lines.slice(i, to).join('\n') }));
  });
}
// Short actions hand over to a helper: show the helper too, or the fields would be missing.
function withHelpers(src, code) {
  let out = code;
  for (const m of code.matchAll(/\b(_?[a-zA-Z]\w+)\(/g)) {
    if (out.length > MAX) break;
    const at = src.search(new RegExp(`^(async )?function ${m[1]}\\(|^const ${m[1]} = `, 'm'));
    if (at < 0 || /^(sb|_sb|supabaseRequest|json|ok|fail|bad|enc)/.test(m[1])) continue;
    const end = src.slice(at).search(/\n(\}|\};)\n/);
    const body = src.slice(at, at + (end < 0 ? 800 : end + 2));
    if (!out.includes(body)) out += '\n' + body;
  }
  return out;
}

export function collect() {
  const all = [];
  for (const area of Object.keys(AREAS)) {
    const src = (SOURCE[area] || [`app/api/${area}/route.js`]).map(read).join('\n');
    const object = methods(src, area === 'exec' ? 'handlers' : 'ACTIONS') || methods(src, 'actions') || methods(src, 'api');
    const found = area === 'distribute' ? pieces(src, /^  A\.(\w+) = /g) : object
      ? pieces(object, /^  (?:async )?([a-zA-Z]\w*)\(|^  ([a-zA-Z]\w*): (?:async|\()/g)
      : pieces(src, /\baction === '(\w+)'|^\s{4}(?:  )?case '(\w+)'/g);
    const caller = area === 'exec' ? Object.fromEntries([...src.slice(src.indexOf('const CALLER_ARG = {'), src.indexOf('\n};', src.indexOf('const CALLER_ARG = {'))).matchAll(/(\w+): (\d)/g)].map(m => [m[1], Number(m[2])])) : {};
    if (area === 'coordinator') found.push({ name: 'setup', about: 'The coordinators now, with the staff and classes to choose from.', code: 'No fields.' });
    const seen = new Set();
    for (const p of found) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      const code = clean(withHelpers(src, p.code));
      all.push({ area, name: p.name, about: clean(p.about).slice(0, 260), code: code.length > MAX ? code.slice(0, MAX) + '\n…' : code, ...(FLAT.has(area) ? { flat: true } : {}), ...(p.name in caller ? { caller: caller[p.name] } : {}) });
    }
  }
  return all;
}

export function writeActions() {
  const text = JSON.stringify({ areas: AREAS, actions: collect() });
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== text) fs.writeFileSync(OUT, text);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeActions();
