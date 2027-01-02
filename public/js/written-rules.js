// Written questions: creative (CQ, সৃজনশীল) and short-answer (SQ, সংক্ষিপ্ত). The board's patterns, the checks and
// the Excel columns. One file for both sides: the page loads it as a script, app/api/written-bank imports it.
//
// Patterns: NCTB, "এসএসসি পরীক্ষার প্রশ্নের ধারা ও মানবণ্টন" (from SSC 2026) for Nine-Ten; the HSC numbers come from
// published mark distributions and are marked official:false. The school can change any of them on the page
// (saved in teacher_staff.system_settings, key "written_patterns").
(function () {
  'use strict';
  const LEVELS = [
    { id: 'knowledge', bn: 'জ্ঞানমূলক', en: 'Knowledge' },
    { id: 'comprehension', bn: 'অনুধাবনমূলক', en: 'Comprehension' },
    { id: 'application', bn: 'প্রয়োগমূলক', en: 'Application' },
    { id: 'higher', bn: 'উচ্চতর দক্ষতামূলক', en: 'Higher ability' },
  ];
  const LETTERS = { bn: ['ক', 'খ', 'গ', 'ঘ', 'ঙ'], en: ['a', 'b', 'c', 'd', 'e'] };
  // How the 10 marks of one creative question are split.
  const FORMATS = [
    { id: '1234', label: 'ক 1 · খ 2 · গ 3 · ঘ 4', parts: [['knowledge', 1], ['comprehension', 2], ['application', 3], ['higher', 4]] },
    { id: '244', label: 'ক 2 · খ 4 · গ 4 (maths type)', parts: [['comprehension', 2], ['application', 4], ['higher', 4]] },
    { id: '37', label: 'ক 3 · খ 7 (descriptive type)', parts: [['comprehension', 3], ['higher', 7]] },
  ];

  // Inside an equation, x/y is drawn as x over y with a line: $x/y$, $(a+b)/2$, $x^2/3$. \text{km/h} and everything
  // outside the $ signs stay as typed.
  const TERM = String.raw`(?:\\[A-Za-z]+(?:\{[^{}]*\})*|[A-Za-z0-9.\u09E6-\u09EF]*\([^()]*\)|\{[^{}]*\}|[A-Za-z0-9.\u0980-\u09FF]+)(?:[\^_](?:\{[^{}]*\}|[A-Za-z0-9]))*`;
  const OVER = new RegExp(`(${TERM})\\s*/\\s*(${TERM})`, 'g');
  const bare = t => t.replace(/^\(([^()]*)\)$/, '$1').replace(/^\{([^{}]*)\}$/, '$1');
  const stackTex = tex => tex.split(/(\\(?:text|mathrm)\{[^{}]*\})/).map((t, i) => (i % 2 ? t : t.replace(OVER, (m, a, b) => `\\frac{${bare(a)}}{${bare(b)}}`))).join('');
  const stackFractions = text => String(text ?? '').replace(/\$(?![\s$])([^$\n]*?[^\s$\\])\$(?!\d)|\$\$([\s\S]+?)\$\$/g, (m, a, b) => (a === undefined ? '$$' + stackTex(b) + '$$' : '$' + stackTex(a) + '$'));

  const sec = (name, set, min = 0) => ({ name, set, min });
  const cq = (set, answer, sections = []) => ({ set, answer, marks: 10, sections });
  const sq = (set, answer) => ({ set, answer, marks: 2 });
  const PATTERNS = [
    { id: 'ssc-bangla1', stage: 'SSC', name: 'Bangla 1st Paper', match: ['bangla', 'bangla1'], format: '1234', cq: cq(8, 5, [sec('গদ্য', 4, 2), sec('কবিতা', 4, 2)]), sq: null, note: 'The supplementary book’s descriptive part (20 marks) is not included.' },
    { id: 'ssc-math', stage: 'SSC', name: 'Mathematics', match: ['math'], format: '244', cq: cq(8, 5, [sec('বীজগণিত', 2, 1), sec('জ্যামিতি', 2, 1), sec('ত্রিকোণমিতি ও পরিমিতি', 2, 1), sec('পরিসংখ্যান', 2, 1)]), sq: sq(15, 10) },
    { id: 'ssc-highermath', stage: 'SSC', name: 'Higher Mathematics', match: ['highermath'], format: '244', cq: cq(7, 4, [sec('বীজগণিত', 3, 1), sec('জ্যামিতি ও ভেক্টর', 2, 1), sec('ত্রিকোণমিতি ও সম্ভাবনা', 2, 1)]), sq: sq(7, 5) },
    { id: 'ssc-practical', stage: 'SSC', name: 'Physics, Chemistry, Biology, Agriculture, Home Science', match: ['physics', 'chemistry', 'biology', 'agriculture', 'homescience'], format: '1234', cq: cq(7, 4), sq: sq(7, 5) },
    { id: 'ssc-accounting', stage: 'SSC', name: 'Accounting', match: ['accounting'], format: '244', cq: cq(7, 4), sq: sq(7, 5), note: 'The 20-mark financial statement question is not included.' },
    { id: 'ssc-finance', stage: 'SSC', name: 'Finance and Banking', match: ['finance'], format: '1234', cq: cq(8, 5, [sec('ফিন্যান্স', 5, 2), sec('ব্যাংকিং', 3, 2)]), sq: sq(15, 10) },
    { id: 'ssc-ict', stage: 'SSC', name: 'ICT', match: ['ict'], format: '1234', cq: null, sq: sq(8, 5) },
    { id: 'ssc-general', stage: 'SSC', name: 'Science, BGS, History, Civics, Economics, Geography, Business, Religion', match: ['*'], format: '1234', cq: cq(8, 5), sq: sq(15, 10) },
    { id: 'hsc-practical', stage: 'HSC', name: 'Subjects with practical', match: ['physics', 'chemistry', 'biology', 'highermath', 'ict', 'agriculture', 'homescience', 'statistics', 'geography', 'psychology'], format: '1234', cq: cq(8, 5), sq: null },
    { id: 'hsc-general', stage: 'HSC', name: 'Subjects without practical', match: ['*'], format: '1234', cq: cq(11, 7), sq: null },
  ].map(p => ({ note: '', ...p, official: p.stage === 'SSC' }));
  const NO_CQ = ['english', 'bangla2'];

  const norm = v => String(v ?? '').trim().replace(/\s+/g, ' ');
  const low = v => norm(v).toLowerCase();
  const ascii = v => String(v ?? '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
  const bnNum = v => String(v).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
  const hasBangla = v => /[\u0980-\u09FF]/.test(String(v || ''));

  function subjectKey(subject) {
    const s = low(ascii(subject)).replace(/[.\-_()]/g, ' ').replace(/\s+/g, ' ').trim();
    const has = re => re.test(s);
    if (has(/higher math|\bh ?math|উচ্চতর গণিত/)) return 'highermath';
    if (has(/math|গণিত/)) return 'math';
    if (has(/english|ইংরেজি/)) return 'english';
    if (has(/bangladesh|বাংলাদেশ/)) return 'bgs';
    if (has(/bangla|bengali|বাংলা/)) return has(/2nd|second|\b2\b|ii|২য়|দ্বিতীয়|grammar|ব্যাকরণ/) ? 'bangla2' : 'bangla1';
    if (has(/physical|শারীরিক/)) return 'physical';
    if (has(/physics|পদার্থ/)) return 'physics';
    if (has(/chemistry|রসায়ন|রসায়ন/)) return 'chemistry';
    if (has(/biology|জীব/)) return 'biology';
    if (has(/\bict\b|information|তথ্য/)) return 'ict';
    if (has(/accounting|হিসাব/)) return 'accounting';
    if (has(/finance|ফিন্যান্স|ফিনান্স/)) return 'finance';
    if (has(/agricultur|কৃষি/)) return 'agriculture';
    if (has(/home science|গার্হস্থ্য/)) return 'homescience';
    if (has(/statistic|পরিসংখ্যান/)) return 'statistics';
    if (has(/geograph|ভূগোল/)) return 'geography';
    if (has(/psycholog|মনোবিজ্ঞান/)) return 'psychology';
    return s;
  }
  const isHsc = c => /eleven|twelve|\b1[12]\b|\bxii?\b|hsc|একাদশ|দ্বাদশ/.test(low(ascii(c)));
  const isSsc = c => /nine|ten|\b(9|10)\b|\b(ix|x)\b|ssc|নবম|দশম/.test(low(ascii(c)));

  // The school's own numbers over the board's. Anything malformed keeps the board's value.
  const whole = (v, min, max, fallback) => { const n = Math.round(Number(v)); return v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max ? n : fallback; };
  function cleanPattern(raw, base) {
    const out = { ...base };
    if (raw && typeof raw === 'object') {
      if (raw.cq === null) out.cq = null;
      else if (raw.cq) {
        const b = base.cq || cq(8, 5);
        const sections = (Array.isArray(raw.cq.sections) ? raw.cq.sections : []).slice(0, 8)
          .map(s => sec(norm(s?.name).slice(0, 80), whole(s?.set, 0, 30, 0), whole(s?.min, 0, 30, 0))).filter(s => s.name);
        out.cq = { set: whole(raw.cq.set, 1, 30, b.set), answer: whole(raw.cq.answer, 1, 30, b.answer), marks: whole(raw.cq.marks, 1, 100, b.marks), sections };
        out.cq.answer = Math.min(out.cq.answer, out.cq.set);
      }
      if (raw.sq === null) out.sq = null;
      else if (raw.sq) {
        const b = base.sq || sq(15, 10);
        out.sq = { set: whole(raw.sq.set, 1, 60, b.set), answer: whole(raw.sq.answer, 1, 60, b.answer), marks: whole(raw.sq.marks, 1, 20, b.marks) };
        out.sq.answer = Math.min(out.sq.answer, out.sq.set);
      }
      if (FORMATS.some(f => f.id === raw.format)) out.format = raw.format;
    }
    return out;
  }
  function patternFor(className, subject, saved) {
    const key = subjectKey(subject);
    const stage = isHsc(className) ? 'HSC' : 'SSC';
    const list = PATTERNS.filter(p => p.stage === stage);
    const base = list.find(p => p.match.includes(key)) || list.find(p => p.match.includes('*'));
    const own = saved && saved[base.id];
    const p = own ? { ...cleanPattern(own, base), changed: true } : { ...base, changed: false };
    if (['math', 'highermath', 'accounting'].includes(key)) p.format = '244';
    // English and Bangla 2nd Paper have no creative question, and no board pattern here.
    const none = NO_CQ.includes(key);
    return { ...p, no_cq: none, official: base.official && isSsc(className) && !none, borrowed: stage === 'SSC' && !isSsc(className) };
  }

  const blankPart = (level, marks) => ({ text: '', image: null, level: level || '', marks: marks || 0, answer: '' });
  const partsFor = formatId => (FORMATS.find(f => f.id === formatId) || FORMATS[0]).parts.map(([l, m]) => blankPart(l, m));
  const totalMarks = q => Math.round((q.parts || []).reduce((n, p) => n + (Number(p.marks) || 0), 0) * 100) / 100;

  const cut = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, n);
  // `image(url)` decides which picture addresses are allowed (the server passes its own bucket check).
  function cleanWritten(raw, image) {
    const pic = image || (u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null));
    const kind = raw?.kind === 'sq' ? 'sq' : 'cq';
    const given = (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, kind === 'sq' ? 1 : 5);
    const parts = given.map(p => ({
      text: cut(p?.text, 3000), image: pic(p?.image) || null,
      level: LEVELS.some(l => l.id === p?.level) ? p.level : '',
      marks: Math.min(100, Math.max(0, Number(ascii(p?.marks)) || 0)), answer: cut(p?.answer, 6000),
    }));
    const q = {
      kind, class_name: norm(raw?.class_name).replace(/^class\s+/i, '').slice(0, 200), subject: norm(raw?.subject).slice(0, 200),
      version: raw?.version === 'Bangla Version' || raw?.version === 'English Version' ? raw.version : null,
      chapter: norm(raw?.chapter).slice(0, 200), topic: norm(raw?.topic).slice(0, 200), section: norm(raw?.section).slice(0, 80),
      stem: kind === 'cq' ? cut(raw?.stem, 8000) : '', image: kind === 'cq' ? pic(raw?.image) || null : null, parts,
      source: norm(raw?.source).slice(0, 120), difficulty: ['easy', 'medium', 'hard'].includes(raw?.difficulty) ? raw.difficulty : '',
    };
    q.marks = totalMarks(q);
    return q;
  }
  // What stops a question from being saved, or ''.
  function problem(q) {
    for (const [k, n] of [['class_name', 'class'], ['subject', 'subject'], ['chapter', 'chapter']]) if (!q[k]) return `Choose the ${n}.`;
    if (q.kind === 'sq') {
      if (!q.parts[0] || (!q.parts[0].text && !q.parts[0].image)) return 'Write the question.';
    } else {
      if (!q.stem && !q.image) return 'Write the stem (উদ্দীপক) or add its picture.';
      if (q.parts.length < 2) return 'A creative question needs at least two parts.';
      const empty = q.parts.findIndex(p => !p.text && !p.image);
      if (empty >= 0) return `Write part ${LETTERS.bn[empty]} (${LETTERS.en[empty]}), or remove it.`;
    }
    if (q.parts.some(p => !(p.marks > 0))) return 'Every part needs its marks.';
    return '';
  }

  // Ticks and warnings for a paper, against the pattern: [{ok, text}]
  function checkPaper(items, pattern) {
    const out = [], say = (ok, text) => out.push({ ok, text });
    const c = items.filter(q => q.kind === 'cq'), s = items.filter(q => q.kind === 'sq');
    const count = (have, want, name) => say(have === want, have === want ? `${have} ${name} questions` : have < want ? `${have} of ${want} ${name} questions: ${want - have} more needed` : `${have} ${name} questions: ${have - want} more than the pattern’s ${want}`);
    if (pattern.cq) {
      count(c.length, pattern.cq.set, 'creative');
      pattern.cq.sections.forEach(x => {
        const n = c.filter(q => low(q.section) === low(x.name)).length;
        say(n === x.set, `${x.name}: ${n} of ${x.set}`);
      });
      const loose = pattern.cq.sections.length ? c.filter(q => !pattern.cq.sections.some(x => low(x.name) === low(q.section))).length : 0;
      if (loose) say(false, `${loose} creative question${loose > 1 ? 's have' : ' has'} no section (বিভাগ) of this pattern`);
      const odd = c.filter(q => totalMarks(q) !== pattern.cq.marks).length;
      if (odd) say(false, `${odd} creative question${odd > 1 ? 's do' : ' does'} not add up to ${pattern.cq.marks} marks`);
    } else if (c.length) say(false, 'This pattern has no creative questions');
    if (pattern.sq) {
      count(s.length, pattern.sq.set, 'short-answer');
      const odd = s.filter(q => totalMarks(q) !== pattern.sq.marks).length;
      if (odd) say(false, `${odd} short question${odd > 1 ? 's are' : ' is'} not worth ${pattern.sq.marks} marks`);
    } else if (s.length) say(false, 'This pattern has no short-answer questions');
    return out;
  }
  const paperMarks = p => (p.cq ? p.cq.answer * p.cq.marks : 0) + (p.sq ? p.sq.answer * p.sq.marks : 0);
  // "যেকোনো ৫টি প্রশ্নের উত্তর দাও" with the minimum from each section.
  function instruction(block, kind, lang) {
    if (!block) return '';
    const mins = (block.sections || []).filter(s => s.min > 0);
    const same = mins.length > 1 && mins.length === block.sections.length && mins.every(s => s.min === mins[0].min);
    if (lang === 'en') {
      const all = block.answer >= block.set ? 'Answer all the questions.' : `Answer any ${block.answer} questions.`;
      return all + (same ? ` At least ${mins[0].min} from each section.` : mins.length ? ` At least ${mins.map(s => `${s.min} from ${s.name}`).join(', ')}.` : '');
    }
    const all = block.answer >= block.set ? 'সকল প্রশ্নের উত্তর দাও।' : `যেকোনো ${bnNum(block.answer)}টি প্রশ্নের উত্তর দাও।`;
    return all + (same ? ` প্রতি বিভাগ থেকে কমপক্ষে ${bnNum(mins[0].min)}টি।` : mins.length ? ` ${mins.map(s => `${s.name} থেকে কমপক্ষে ${bnNum(s.min)}টি`).join(', ')}।` : '');
  }
  // Paper order: the pattern's sections first, questions inside keep the teacher's order.
  function arrange(items, pattern) {
    const c = items.filter(q => q.kind === 'cq'), s = items.filter(q => q.kind === 'sq'), blocks = [];
    const names = (pattern.cq?.sections || []).map(x => x.name);
    names.forEach(n => { const list = c.filter(q => low(q.section) === low(n)); if (list.length) blocks.push({ name: n, items: list }); });
    const rest = c.filter(q => !names.some(n => low(n) === low(q.section)));
    if (rest.length) blocks.push({ name: '', items: rest });
    return { cq: blocks, sq: s };
  }

  // ── Bangla Version / English Version pairs ─────────────────────────────────
  const VERSIONS = ['Bangla Version', 'English Version'];
  // Why two questions cannot be one question in two languages, or ''.
  function pairProblem(a, b) {
    if (a.kind !== b.kind) return 'one is creative and the other is short';
    if (!VERSIONS.includes(a.version) || !VERSIONS.includes(b.version) || a.version === b.version) return 'needs one Bangla Version and one English Version row';
    if (low(a.class_name) !== low(b.class_name) || low(a.subject) !== low(b.subject)) return 'class and subject must be the same';
    if (a.parts.length !== b.parts.length) return 'the two have a different number of parts';
    if (a.parts.some((p, i) => Number(p.marks) !== Number(b.parts[i].marks))) return 'the marks of the parts are different';
    return '';
  }
  // Questions that carry the same Pair code (q.pair). pairs: [bangla, english]; bad: codes that stay unpaired, with the reason.
  function findPairs(list) {
    const groups = new Map(), pairs = [], bad = [];
    list.forEach(q => { const code = low(q.pair); if (!code) return; const k = `${q.kind}|${code}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(q); });
    groups.forEach(g => {
      const why = g.length === 2 ? pairProblem(g[0], g[1]) : 'needs one Bangla Version and one English Version row';
      if (why) bad.push({ code: norm(g[0].pair), kind: g[0].kind, why }); else pairs.push(g[0].version === VERSIONS[0] ? g : [g[1], g[0]]);
    });
    return { pairs, bad };
  }
  // A question with its twin, Bangla first; one without a twin stands alone.
  const bothOf = q => (q.twin ? (q.version === VERSIONS[1] ? [q.twin, q] : [q, q.twin]) : [q]);
  // The questions of a paper as they stand in one version. The section stays, so the paper keeps its order.
  const inVersion = (items, version) => items.map(q => (q.twin && q.version !== version ? { ...q.twin, section: q.section } : q));

  // ── Excel ────────────────────────────────────────────────────────────────
  const TAGS = ['Class', 'Subject', 'Version', 'Pair', 'Chapter', 'Topic'];
  const CQ_COLUMNS = [...TAGS, 'Section', 'Stem', ...['A', 'B', 'C', 'D'].flatMap(l => [`${l} Question`, `${l} Marks`, `${l} Answer`]), 'Source', 'Difficulty', 'Stem Image'];
  const SQ_COLUMNS = [...TAGS, 'Section', 'Question', 'Marks', 'Answer', 'Source', 'Difficulty', 'Question Image'];
  const head = v => low(v).replace(/ক/g, 'a').replace(/খ/g, 'b').replace(/গ/g, 'c').replace(/ঘ/g, 'd').replace(/[^a-z]/g, '');
  const versionWord = v => { const t = low(v); return /^(bangla|bengali|bn|bv|বাংলা)/.test(t) ? 'Bangla Version' : /^(english|en|ev|ইংরেজি)/.test(t) ? 'English Version' : null; };
  // One sheet (array of rows, headings first) -> {kind, rows:[{line, question, problem}]}, or null for another kind of sheet.
  function readSheet(aoa) {
    const top = (aoa || []).findIndex(r => (r || []).some(c => head(c) === 'class') && (r || []).some(c => head(c) === 'subject'));
    if (top < 0) return null;
    const at = {};
    aoa[top].forEach((c, i) => { const h = head(c); if (h && !(h in at)) at[h] = i; });
    const kind = 'stem' in at || 'aquestion' in at ? 'cq' : 'question' in at ? 'sq' : '';
    if (!kind) return null;
    const rows = [];
    aoa.slice(top + 1).forEach((r, i) => {
      const cell = k => (k in at && r ? String(r[at[k]] ?? '').trim() : '');
      if (!(r || []).some(c => String(c ?? '').trim())) return;
      const raw = {
        kind, class_name: cell('class'), subject: cell('subject'), version: versionWord(cell('version')), chapter: cell('chapter'), topic: cell('topic'),
        section: cell('section'), source: cell('source'), difficulty: low(cell('difficulty')), stem: cell('stem'), image: cell('stemimage'),
      };
      if (kind === 'sq') raw.parts = [{ text: cell('question'), marks: cell('marks') || 2, answer: cell('answer'), image: cell('questionimage') }];
      else {
        const given = ['a', 'b', 'c', 'd'].map(l => ({ text: cell(`${l}question`), marks: cell(`${l}marks`), answer: cell(`${l}answer`) }));
        while (given.length && !given[given.length - 1].text) given.pop();
        const usual = FORMATS.find(f => f.parts.length === given.length);
        raw.parts = given.map((p, n) => ({ ...p, marks: p.marks || (usual ? usual.parts[n][1] : 0), level: usual ? usual.parts[n][0] : '' }));
      }
      const question = cleanWritten(raw);
      question.pair = norm(cell('pair')).slice(0, 40);
      rows.push({ line: top + 2 + i, question, problem: problem(question) });
    });
    return { kind, rows };
  }
  const toRow = q => {
    const tags = [q.class_name, q.subject, q.version || '', q.pair || '', q.chapter, q.topic, q.section];
    if (q.kind === 'sq') { const p = q.parts[0] || blankPart(); return [...tags, p.text, p.marks, p.answer, q.source, q.difficulty, p.image || '']; }
    return [...tags, q.stem, ...[0, 1, 2, 3].flatMap(i => (q.parts[i] ? [q.parts[i].text, q.parts[i].marks, q.parts[i].answer] : ['', '', ''])), q.source, q.difficulty, q.image || ''];
  };

  globalThis.WRITTEN = {
    LEVELS, LETTERS, FORMATS, PATTERNS, CQ_COLUMNS, SQ_COLUMNS, subjectKey, patternFor, cleanPattern, blankPart, partsFor, totalMarks,
    cleanWritten, problem, checkPaper, paperMarks, instruction, arrange, pairProblem, findPairs, bothOf, inVersion, readSheet, toRow, bnNum, hasBangla, stackFractions,
  };
})();
