// Questions and flashcards made in NotebookLM: the prompt to copy there, and
// reading the JSON it replies with. Items then go through the same checks as
// Excel rows. Needs qz-common.js, qz-export.js and qz-cardimport.js.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const LETTERS = 'ABCDEF';
  const SIDES = ['front', 'back'];

  // ── Reading the reply ─────────────────────────────────────────────────────

  // Commands that start like a JSON escape (\times, \frac, \neq …). Left alone
  // they would turn into a tab or a new line instead of a sign.
  const LOOKS_LIKE_ESCAPE = /^(times|theta|tau|text|therefore|to|triangle|frac|forall|beta|because|bar|binom|rho|right|rightarrow|neq|ne|nu|nabla|not)(?![a-zA-Z])/;

  // Mends what usually breaks NotebookLM's JSON: stray backslashes, real line
  // breaks inside a value, and a comma before a closing bracket.
  function mend(raw) {
    let out = '';
    let inString = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (!inString) {
        if (ch === ',' && /^\s*[}\]]/.test(raw.slice(i + 1, i + 40))) continue;
        if (ch === '"') inString = true;
        out += ch;
        continue;
      }
      if (ch === '"') { inString = false; out += ch; continue; }
      if (ch === '\\') {
        const next = raw[i + 1];
        if (next && '"\\/bfnrtu'.includes(next) && !LOOKS_LIKE_ESCAPE.test(raw.slice(i + 1, i + 14))) { out += ch + next; i++; continue; }
        out += '\\\\';
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) { out += { 10: '\\n', 13: '\\r', 9: '\\t' }[code] || ' '; continue; }
      out += ch;
    }
    return out;
  }

  // A value whose opening quote was dropped: "front": পানি।",
  const addQuotes = raw => raw.replace(/("[a-zA-Z_]+"\s*:\s*)([^\s"\[{\-\d][^"\n]*?)("\s*[,}\]])/g, (m, key, value, end) =>
    (/^(true|false|null)\b/.test(value) ? m : `${key}"${value}${end}`));

  const has = (o, ...keys) => keys.some(k => o[k] !== undefined && o[k] !== null);
  const DIRECT = {
    questions: o => has(o, 'question', 'Question') || (has(o, 'options', 'choices') && has(o, 'correct', 'answer', 'correct_answer')),
    cards: o => has(o, 'front', 'Front', 'back', 'Back', 'front_images', 'back_images'),
  };
  // Both languages in one item: shared values on the outside, then an "en" and a
  // "bn" block with the words of each (the same way the lesson plan prompt works).
  const isBlock = v => v && typeof v === 'object' && !Array.isArray(v);
  const BOTH = [['en', 'English Version'], ['bn', 'Bangla Version']];
  const IS_ITEM = {
    questions: o => DIRECT.questions(o) || BOTH.some(([k]) => isBlock(o[k]) && DIRECT.questions(o[k])),
    cards: o => DIRECT.cards(o) || BOTH.some(([k]) => isBlock(o[k]) && DIRECT.cards(o[k])),
  };
  // One item per language. Anything in a block replaces the shared value.
  function split(item, kind) {
    const v = item.value;
    if (!v || DIRECT[kind](v) || !BOTH.some(([k]) => isBlock(v[k]))) return [item];
    const shared = { ...v };
    BOTH.forEach(([k]) => delete shared[k]);
    return BOTH.filter(([k]) => isBlock(v[k]) && DIRECT[kind](v[k]))
      // both halves carry one pair code, so the bank links them as a pair
      .map(([k, version]) => ({ start: item.start, value: { pair: `nb${item.start}`, ...shared, ...v[k], version: v[k].version || version } }));
  }
  const ITEM_KEY = { questions: /"question"\s*:/gi, cards: /"front"\s*:/gi };

  // Every item object in the text, however it is wrapped: a plain array, a code
  // block, words around it, several replies one after another, or a reply that
  // stopped half way.
  function scan(text, kind) {
    const items = [];
    const broken = [];
    const open = [];
    let inString = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inString) { if (ch === '\\') i++; else if (ch === '"') inString = false; continue; }
      if (ch === '{') open.push(i);
      else if (!open.length) continue;
      else if (ch === '"') inString = true;
      else if (ch === '}') {
        const start = open.pop();
        const block = text.slice(start, i + 1);
        let value = null;
        try { value = JSON.parse(mend(block)); } catch (_) {
          const own = (block.match(ITEM_KEY[kind]) || []).length === 1;
          if (own && !broken.some(b => b.start > start && b.end < i)) broken.push({ start, end: i, block });
        }
        if (value && IS_ITEM[kind](value)) items.push({ start, end: i, value });
      }
    }
    return { items: items.filter(a => !items.some(b => b !== a && b.start < a.start && b.end > a.end)), broken };
  }

  function readItems(text, kind) {
    let found = scan(text, kind);
    if (found.broken.length || !found.items.length) {
      const again = scan(addQuotes(text), kind);
      if (again.items.length > found.items.length) found = again;
    }
    return [
      ...found.items.flatMap(x => split({ start: x.start, value: x.value }, kind)),
      ...found.broken.map(x => ({ start: x.start, broken: x.block })),
    ].sort((a, b) => a.start - b.start);
  }

  // ── Tidying the words ─────────────────────────────────────────────────────

  const SIGNS = {
    times: '×', div: '÷', pm: '±', mp: '∓', cdot: '·', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥',
    approx: '≈', equiv: '≡', propto: '∝', infty: '∞', degree: '°', circ: '°', angle: '∠', perp: '⊥', parallel: '∥',
    triangle: '△', sum: '∑', int: '∫', partial: '∂', nabla: '∇', rightarrow: '→', to: '→', Rightarrow: '⇒',
    leftarrow: '←', leftrightarrow: '↔', rightleftharpoons: '⇌', therefore: '∴', because: '∵', in: '∈', notin: '∉',
    subset: '⊂', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃',
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', nu: 'ν',
    pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', psi: 'ψ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ',
    Omega: 'Ω', Phi: 'Φ', Theta: 'Θ', Lambda: 'Λ',
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc', log: 'log', ln: 'ln', lim: 'lim',
  };
  const UP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', n: 'ⁿ', '(': '⁽', ')': '⁾' };
  const DOWN = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '(': '₍', ')': '₎' };
  const raise = (text, map, mark) => ([...text].every(c => c in map) ? [...text].map(c => map[c]).join('') : `${mark}${text.length > 1 ? `(${text})` : text}`);
  const group = t => (/[\s+\-−=]/.test(t.trim()) ? `(${t})` : t);
  const IS_MATHS = new RegExp(`\\\\(frac|sqrt|text|mathrm|vec|overline|left|right|${Object.keys(SIGNS).join('|')})(?![a-zA-Z])|\\\\[()\\[\\]]|\\$[^$\\n]*[\\\\^_{}][^$\\n]*\\$`);

  // NotebookLM often writes maths as LaTeX, which the quiz screen cannot draw.
  function plainMaths(s) {
    if (!IS_MATHS.test(s)) return s;
    let t = s.replace(/\$\$?([^$\n]+?)\$\$?/g, '$1').replace(/\\[()[\]]/g, '').replace(/\\(left|right)(?![a-zA-Z])/g, '');
    for (let i = 0; i < 3; i++) {
      t = t.replace(/\\(?:text|mathrm|mathbf|vec|overline)\{([^{}]*)\}/g, '$1')
        .replace(/\^\{?\\circ\}?/g, '°')
        .replace(/\^\{([^{}]*)\}/g, (m, g) => raise(g, UP, '^'))
        .replace(/_\{([^{}]*)\}/g, (m, g) => raise(g, DOWN, '_'))
        .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (m, a, b) => `${group(a)}/${group(b)}`)
        .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, (m, n, x) => `${raise(n, UP, '^')}√${x.length > 1 ? `(${x})` : x}`)
        .replace(/\\sqrt\{([^{}]*)\}/g, (m, x) => `√${x.length > 1 ? `(${x})` : x}`);
    }
    return t.replace(/\^([0-9n+\-])/g, (m, c) => UP[c])
      .replace(/_([0-9])/g, (m, c) => DOWN[c])
      .replace(/\\([a-zA-Z]+)/g, (m, name) => (name in SIGNS ? SIGNS[name] : m))
      .replace(/\\([%{}$&#_])/g, '$1')
      .replace(/\\[,;:!]/g, ' ')
      .replace(/ {2,}/g, ' ');
  }

  // Words only (never links): citation marks out, maths made readable.
  function words(value) {
    if (value === undefined || value === null) return '';
    if (Array.isArray(value)) return value.map(words).filter(Boolean).join(', ');
    const text = String(value)
      .replace(/\s*\[(?:cite|source)[^\]]*\]/gi, '')
      .replace(/([.?!।])\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '$1');
    return plainMaths(text).trim();
  }

  // A link may arrive as "https://…" or as [name](https://…).
  function link(value) {
    // (a string has its own .link method, so only look inside real objects)
    const v = String((value && typeof value === 'object' ? value.link ?? value.url : value) ?? '').trim();
    const inside = v.match(/\((https?:\/\/[^\s)]+)\)\s*$/) || v.match(/^<(https?:\/\/[^\s>]+)>$/);
    if (inside) return inside[1];
    return /^(none|null|n\/a|-)?$/i.test(v) ? '' : v;
  }

  const first = (o, ...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
  const list = v => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
  const tagsOf = o => ({
    class_name: words(first(o, 'class', 'class_name', 'Class')).replace(/^(class|grade)\s*[:\-]?\s*/i, ''),
    subject: words(first(o, 'subject', 'Subject')),
    version: words(first(o, 'version', 'Version', 'medium')),
    chapter: words(first(o, 'chapter', 'Chapter')),
    topic: words(first(o, 'topic', 'Topic')),
  });
  const unreadable = block => `Could not be read. It begins: ${block.replace(/\s+/g, ' ').slice(0, 70)}`;

  // ── Questions ─────────────────────────────────────────────────────────────

  function questionCells(o) {
    const raw = first(o, 'options', 'choices');
    const entries = Array.isArray(raw) ? raw.map((v, i) => ({ key: LETTERS[i], v }))
      : raw && typeof raw === 'object' ? Object.entries(raw).map(([key, v]) => ({ key: key.toUpperCase(), v })) : [];
    const pictures = first(o, 'option_images', 'option_image') || [];
    let texts = entries.map(e => words(typeof e.v === 'object' ? first(e.v || {}, 'text', 'option') : e.v));
    // "A. Newton", "B. Joule" …: the letters are already shown by the portal.
    if (texts.length > 1 && texts.every((t, i) => new RegExp(`^\\(?${LETTERS[i]}[.)]\\s+`, 'i').test(t))) texts = texts.map(t => t.replace(/^\(?[A-F][.)]\s+/i, ''));

    const cells = {
      ...tagsOf(o),
      type: words(first(o, 'type', 'Type')),
      pair: words(first(o, 'pair', 'pair_code', 'pair_id', 'twin')),
      text: words(first(o, 'question', 'Question', 'text')),
      img: link(first(o, 'image', 'image_link', 'question_image', 'picture')),
      marks: words(first(o, 'marks', 'mark')),
      explanation: words(first(o, 'explanation', 'Explanation')),
      time: words(first(o, 'time_sec', 'time')),
      video: link(first(o, 'video', 'video_link')),
    };
    entries.slice(0, 6).forEach((e, i) => {
      cells['o' + i] = texts[i];
      cells['oi' + i] = link((typeof e.v === 'object' && e.v ? first(e.v, 'image', 'image_link', 'picture') : null)
        ?? (Array.isArray(pictures) ? pictures[i] : pictures[e.key]));
    });

    const norm = t => QZ.norm(t || '');
    const letterOf = answer => {
      if (typeof answer === 'boolean') return String(answer);
      const a = words(answer);
      const marked = a.match(/^(?:option\s+)?\(?([A-F])\)?(?:[.:)]|$)/i);
      if (marked) return marked[1].toUpperCase();
      const at = texts.findIndex(t => t && norm(t) === norm(a));
      return at >= 0 ? LETTERS[at] : a;
    };
    cells.correct = list(first(o, 'correct', 'answer', 'correct_answer', 'correct_option')).map(letterOf).filter(Boolean).join(',');
    if (/^(true|false)$/i.test(cells.correct) && !entries.length) cells.type = cells.type || 'true/false';
    return { cells, extra: entries.length > 6 };
  }

  function questionRows(text, defaults) {
    const seen = new Set();
    return readItems(text, 'questions').map((item, i) => {
      const line = i + 1;
      if (item.broken) {
        return { line, unread: true, errors: [unreadable(item.broken)], question: { text: '(not read)', options: [], correct: [] } };
      }
      const { cells, extra } = questionCells(item.value);
      const row = { line, ...QZ.parseQuestionRow(key => String(cells[key] ?? '').trim(), defaults || {}) };
      if (extra) row.errors.push('More than six options');
      const same = JSON.stringify([row.question.text, row.question.image, row.question.options.map(x => [x.text, x.image])]).toLowerCase();
      if (!row.errors.length && seen.has(same)) row.errors.push('Repeats one above');
      seen.add(same);
      return row;
    });
  }

  // ── Flashcards ────────────────────────────────────────────────────────────

  function cardCells(o) {
    const tags = tagsOf(o);
    const cells = { class: tags.class_name, subject: tags.subject, version: tags.version, chapter: tags.chapter, topic: tags.topic, pair: words(first(o, 'pair', 'pair_code', 'pair_id', 'twin')) };
    const extra = [];
    SIDES.forEach(side => {
      const Side = side[0].toUpperCase() + side.slice(1);
      cells[side] = words(first(o, side, Side));
      cells[`${side}arrangement`] = words(first(o, `${side}_arrangement`, `${side}_layout`));
      const given = list(first(o, `${side}_images`, `${side}_pictures`, `${side}_image`))
        .map(p => ({ url: link(p), note: words(typeof p === 'object' && p ? first(p, 'description', 'note', 'caption') : '') }))
        .filter(p => p.url);
      if (given.length > 3) extra.push(`Only three pictures fit on the ${side}`);
      given.slice(0, 3).forEach((p, i) => {
        cells[`${side}image${i + 1}`] = p.url;
        cells[`${side}description${i + 1}`] = p.note;
      });
    });
    return { cells, extra };
  }

  function cardRows(text, defaults) {
    return readItems(text, 'cards').map((item, i) => {
      const line = i + 1;
      if (item.broken) {
        return { line, unread: true, errors: [unreadable(item.broken)], card: { front: '(not read)', back: '', front_pics: [], back_pics: [] } };
      }
      const { cells, extra } = cardCells(item.value);
      const row = { line, ...QZ.cardImport.row(key => String(cells[key] ?? '').trim(), defaults || {}) };
      row.errors.push(...extra);
      return row;
    });
  }

  // ── The prompt ────────────────────────────────────────────────────────────

  function promptFor(kind, { defaults = {}, count = 20, links = '', classes = [], both = false } = {}) {
    const cards = kind === 'cards';
    const levels = ['class_name', 'subject', 'version', 'chapter', 'topic'];
    // Both languages: only the class and the subject are fixed; each language takes its own chapter and topic from the book.
    const fixed = both ? ['class_name', 'subject'] : levels;
    const known = fixed.filter(k => defaults[k]).map(k => `${k === 'class_name' ? 'class' : k}: "${defaults[k]}"`);
    // Subject not chosen in the window: the model may only pick an NCTB subject name, spelled exactly.
    const subjectList = !defaults.subject && QZ.nctbSubjects ? QZ.nctbSubjects(defaults.class_name) : null;
    const example = {
      class: defaults.class_name || 'Nine', subject: defaults.subject || (subjectList ? ['Physics', 'Science', 'Bangla'].find(s => subjectList.includes(s)) || subjectList[0] : 'Physics'), version: defaults.version || 'English Version',
      chapter: defaults.chapter || 'Motion', topic: defaults.topic || 'Speed',
    };
    const head = Object.entries(example).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`).join(', ');
    const pictures = String(links).split('\n').map(l => l.trim()).filter(Boolean);
    const pair = (shared, block) => `[
  {"class": ${JSON.stringify(example.class)}, "subject": ${JSON.stringify(example.subject)},
   ${shared ? `${shared}\n   ` : ''}"en": {"version": "English Version", "chapter": "chapter in English", "topic": "topic in English", ${block('English')}},
   "bn": {"version": "Bangla Version", "chapter": "অধ্যায় বাংলায়", "topic": "বিষয় বাংলায়", ${block('Bangla')}}}
]`;
    const bothShape = cards
      ? pair('', language => `"front": "the question or term in ${language}", "back": "the answer or meaning in ${language}",
    "front_images": [{"link": "", "description": "in ${language}"}], "front_arrangement": "vertical",
    "back_images": [], "back_arrangement": "vertical"`)
      : pair('"type": "single", "correct": "B", "marks": 1, "image": "", "option_images": ["", "", "", ""],',
        language => `"question": "the question in ${language}", "options": ["first", "second", "third", "fourth"], "explanation": "one sentence in ${language} saying why"`);
    const shape = both ? bothShape : cards ? `[
  {${head}, "pair": "",
   "front": "the question or term", "back": "the answer or meaning",
   "front_images": [{"link": "", "description": ""}], "front_arrangement": "vertical",
   "back_images": [], "back_arrangement": "vertical"}
]` : `[
  {${head}, "pair": "",
   "type": "single", "question": "the question", "image": "",
   "options": ["first", "second", "third", "fourth"], "option_images": ["", "", "", ""],
   "correct": "B", "explanation": "one sentence saying why", "marks": 1}
]`;
    return [
      `Make ${count} ${cards ? 'flashcards' : 'multiple choice questions'} from the sources in this notebook, for school students.`,
      known.length ? `Use these values exactly: ${known.join(', ')}.` : '',
      both ? 'Every item carries the class and subject once, then an "en" block (English Version) and a "bn" block (Bangla Version), each with its own chapter and topic.'
        : 'Every item must carry class, subject, version, chapter and topic.',
      subjectList ? `"subject" must be copied exactly, letter for letter, from this list: ${subjectList.map(s => `"${s}"`).join(', ')}. Pick the one the source belongs to. Never shorten, translate, add to or change a subject name; if none fits, use the closest one.` : '',
      fixed.filter(k => !defaults[k] && !(k === 'subject' && subjectList)).length ? `Take ${known.length || subjectList ? 'the other values' : 'them'} from the source, spelled as the book spells them.` : '',
      both || defaults.version ? '' : '"version" is "Bangla Version" or "English Version", matching the language of the book.',
      !defaults.class_name && classes.length ? `"class" is one of: ${classes.join(', ')}. One class only, never "Nine-Ten".` : '',
      '',
      'RULES',
      '- Use only what the sources say. Do not invent facts, numbers or examples.',
      both ? `- Make both languages from the source yourself: write the "en" block in English and the "bn" block in Bangla. They say the same thing; do not translate word for word.${cards ? '' : ' Keep the options in the same order in both, so one letter is correct in both.'}`
        : '- Write in the language of the source (Bangla source: write in Bangla). Keep the field names in English.',
      both ? '' : '- "pair" is blank, unless the same item is written in both languages: then give the Bangla item and the English item the same code (P1 and P1, then P2 and P2 …). Each code is used exactly twice.',
      cards ? '- One idea on each card. Keep the front short and the back under 60 words.'
        : '- Four options with one correct answer. "type" may instead be "multiple" (more than one correct, "correct": "A,C") or "true/false" (options ["True", "False"]).',
      cards ? '' : '- "correct" is the letter of the right option: A, B, C or D. Spread the right answers across the letters.',
      '- Write maths and science with ordinary characters (×, ÷, √, ², ₂, °). Do not use LaTeX.',
      '- No citation numbers or footnotes anywhere.',
      pictures.length
        ? `- Pictures: use only the links listed at the end, copied exactly, and only where that picture belongs.${cards ? ' At most 3 on each side; "front_arrangement" and "back_arrangement" are horizontal, vertical or random.' : ''}`
        : `- Pictures: I have no picture links. ${cards ? 'Write "front_images": [] and "back_images": [].' : 'Leave "image" and "option_images" empty.'}`,
      both && pictures.length && cards ? '- Put the same picture links in both blocks; only the descriptions change with the language.' : '',
      '- Never make up a web link.',
      '',
      'REPLY with one JSON array inside one code block, and nothing else:',
      shape,
      '',
      'If it is too long for one reply, close the array properly and then write: Continue',
      ...(pictures.length ? ['', 'PICTURE LINKS', ...pictures.map(l => `- ${l}`)] : []),
    ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n');
  }

  // ── The two steps inside an import window ─────────────────────────────────

  // Fills `host` with the prompt and paste boxes. onText runs when the pasted
  // reply changes; defaults() gives the class, subject … chosen in the window.
  function panel(host, { kind, classes, defaults, onText }) {
    const what = kind === 'cards' ? 'flashcards' : 'questions';
    host.innerHTML = `
      <div class="rounded-2xl border border-slate-200 p-3 mb-3">
        <p class="qz-label">1. Get the prompt for NotebookLM</p>
        <div class="grid grid-cols-1 md:grid-cols-4 gap-2 mb-2">
          <label class="block"><span class="qz-label">How many ${what}</span><input type="number" min="1" max="100" value="20" class="qz-input" data-nb-count></label>
          <label class="block md:col-span-3"><span class="qz-label">Language</span>
            <select class="qz-input" data-nb-lang><option value="both">Bangla and English together</option><option value="one">One language, as in the book</option></select></label>
          <label class="block md:col-span-4"><span class="qz-label">Your picture links, one per line (optional)</span><textarea rows="2" class="qz-input" data-nb-links placeholder="https://… ray diagram of a mirror"></textarea></label>
        </div>
        <button type="button" class="qz-btn qz-btn-primary" data-nb-copy>${QZ.icon('copy', 'h-3.5 w-3.5')} Copy prompt</button>
        <p class="text-[11px] font-semibold text-slate-500 mt-2">NotebookLM cannot find pictures on the internet. It uses only the links you list here. With both languages, each ${kind === 'cards' ? 'card' : 'question'} is saved twice, once in each language, and the Version chosen in this window is not used.</p>
        <textarea rows="8" readonly class="qz-input mt-2 hidden" style="font-family:monospace;font-size:11px" data-nb-prompt></textarea>
      </div>
      <p class="qz-label">2. Paste NotebookLM's reply</p>
      <textarea rows="6" class="qz-input" style="font-family:monospace;font-size:11px" data-nb-reply placeholder='[{"${kind === 'cards' ? 'front' : 'question'}": "…"}]' spellcheck="false"></textarea>
      <label class="inline-flex items-center gap-1 text-[11px] font-black text-indigo-600 cursor-pointer mt-1">${QZ.icon('file-up', 'h-3.5 w-3.5')} or open a .json / .txt file<input type="file" accept=".json,.txt" class="hidden" data-nb-file></label>`;
    const $ = sel => host.querySelector(sel);
    let timer = null;
    $('[data-nb-copy]').addEventListener('click', async () => {
      const prompt = promptFor(kind, {
        defaults: defaults(), links: $('[data-nb-links]').value, classes, both: $('[data-nb-lang]').value === 'both',
        count: Math.min(100, Math.max(1, Math.round(Number($('[data-nb-count]').value)) || 20)),
      });
      const box = $('[data-nb-prompt]');
      box.value = prompt;
      box.classList.remove('hidden');
      try {
        await navigator.clipboard.writeText(prompt);
        QZ.toast('Prompt copied. Paste it into NotebookLM.');
      } catch (_) {
        box.select();
        QZ.toast('Copy the selected text, then paste it into NotebookLM.', 'info');
      }
    });
    $('[data-nb-reply]').addEventListener('input', e => {
      clearTimeout(timer);
      timer = setTimeout(() => onText(e.target.value), 400);
    });
    $('[data-nb-file]').addEventListener('change', async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      $('[data-nb-reply]').value = await file.text();
      onText($('[data-nb-reply]').value);
    });
    QZ.icons();
  }

  QZ.notebook = { panel, promptFor, questionRows, cardRows };
})();
