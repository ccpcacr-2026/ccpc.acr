// Question Bank & Quizzes: Excel template / import / export, and the editable
// Word (.docx) export. Needs qz-common.js and app.js's ensureXLSX().
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const LETTERS = 'ABCDEF';

  const COLUMNS = ['No', 'Class', 'Subject', 'Version', 'Chapter', 'Topic', 'Pair', 'Type', 'Question',
    'Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Option F',
    'Correct', 'Marks', 'Explanation', 'Keep Option Order', 'Time (sec)', 'Video Link', 'Video Seconds',
    'Question Image', 'Option A Image', 'Option B Image', 'Option C Image', 'Option D Image', 'Option E Image', 'Option F Image'];
  const WIDTHS = [6, 10, 14, 15, 18, 18, 10, 11, 50, 16, 16, 16, 16, 12, 12, 9, 7, 30, 10, 9, 44, 10, 44, 30, 30, 30, 30, 16, 16].map(wch => ({ wch }));
  // Pictures that are really there, so the demo file can be tried as it is.
  const demoPicture = name => `${location.origin}/import-demo/${name}.png`;

  // The Pair code sits right after Topic so it is on screen when the file opens.
  const pairUp = row => { const r = row.slice(); while (r.length < 29) r.push(''); const code = r.pop(); r.splice(6, 0, code); return r; };

  // A link that keeps a YouTube clip's start and stop times.
  const mediaLink = m => (m ? `${m.url}${m.type === 'youtube' && m.start ? `&start=${m.start}` : ''}${m.type === 'youtube' && m.end ? `&end=${m.end}` : ''}` : '');

  // ── Excel ─────────────────────────────────────────────────────────────────

  QZ.downloadTemplate = async function () {
    await ensureXLSX();
    const X = window.XLSX;
    const examples = [
      // The same question in both languages: one row each, the same code in "Pair".
      ['example', 'Nine', 'Mathematics', 'English Version', 'Geometry', 'Triangles', 'single', 'How many sides does a triangle have?', '2', '3', '4', '5', '', '', 'B', 1, '', '', '', '', '', '', '', '', '', '', '', '', 'P1'],
      ['example', 'Nine', 'Mathematics', 'Bangla Version', 'জ্যামিতি', 'ত্রিভুজ', 'single', 'ত্রিভুজের বাহু কয়টি?', '২টি', '৩টি', '৪টি', '৫টি', '', '', 'খ', 1, '', '', '', '', '', '', '', '', '', '', '', '', 'P1'],
      ['example', 'Nine', 'Physics', 'English Version', 'Motion', 'Speed and velocity', 'single', 'Which quantity has both magnitude and direction?', 'Speed', 'Velocity', 'Distance', 'Time', '', '', 'B', 1, 'Velocity is a vector.', '', '', '', ''],
      ['example', 'Nine', 'Mathematics', 'English Version', 'Numbers', 'Primes', 'multiple', 'Which of these are prime numbers?', '2', '4', '7', '9', '', '', 'A,C', 2, '', '', 45, '', ''],
      ['example', 'Nine', 'Physics', 'English Version', 'Light', 'The Sun', 'true/false', 'The Sun rises in the east.', '', '', '', '', '', '', 'A', 1, '', '', '', '', ''],
      ['example', 'Nine', 'Geography', 'Bangla Version', 'বাংলাদেশ', 'রাজধানী', '', 'বাংলাদেশের রাজধানী কোনটি?', 'ঢাকা', 'চট্টগ্রাম', 'খুলনা', 'সিলেট', '', '', 'ক', 1, '', '', '', '', ''],
      ['example', 'Nine', 'Mathematics', 'English Version', 'Geometry', 'Shapes', '', 'Which shape is in the picture?', 'Triangle', 'Square', 'Circle', '', '', '', 'A', 1, 'A triangle has three sides.', '', '', '', '', demoPicture('triangle')],
      ['example', 'Nine', 'Mathematics', 'English Version', 'Geometry', 'Shapes', '', 'Which picture is a circle?', '', '', '', '', '', '', 'B', 1, '', '', '', '', '', '', demoPicture('square'), demoPicture('circle'), demoPicture('triangle')],
    ];
    const help = [
      ['Column', 'What to write'],
      ['No', 'Any number. Rows marked "example" here are skipped, so you can leave the examples in. To try them, delete the word "example".'],
      ['Class / Subject / Version / Chapter / Topic', 'All five are needed. A blank cell takes the value you choose on the import screen. Class is one class of the school (Nine, Eleven …). Version is "Bangla Version" or "English Version". Spellings are matched to the ones already in use, and unknown ones are pointed out before you import.'],
      ['Pair', 'Optional. To give one question in both languages, write the same code (P1, P2 …) on its Bangla row and its English row. They are filed together as a pair, and a quiz that uses one gives each student their own language. The two rows need the same Class and Subject, the same number of options and the same correct answer position (if B is right in English, B must be right in Bangla). Leave blank for a question with no translation.'],
      ['Type', 'single, multiple or true/false. Blank = worked out from "Correct".'],
      ['Question', 'The question text. It may be left blank if the question has a picture.'],
      ['Option A … Option F', 'Two to six options. For true/false you can leave them blank.'],
      ['Correct', 'The letter(s) of the right option(s): B, or A,C. Numbers 1–6 and ক–চ also work. For true/false: A = True, B = False.'],
      ['Marks', 'Blank = 1'],
      ['Explanation', 'Optional. Shown to students together with the answers.'],
      ['Keep Option Order', 'yes = never shuffle this question\'s options (for "All of the above" and similar).'],
      ['Time (sec)', 'Optional time for this question in a per-question-timer quiz (5–600).'],
      ['Video Link', 'Optional video or animation shown with the question: a YouTube, Vimeo or Google Drive link, or a direct https link to an MP4, WebM or GIF.'],
      ['Video Seconds', 'Optional time to watch it (added to the question time). Blank = 60, or the clip length when the link has start and end.'],
      ['Question Image', 'Optional picture for the question, as a web link starting with https://'],
      ['Option A Image … Option F Image', 'Optional picture for each option, as a web link. An option may be a picture only.'],
      ['Picture links', 'The link must open the picture itself for anyone. From Google Drive: right-click the picture, Share, "Anyone with the link", Copy link. The portal keeps its own copy of every picture.'],
    ];
    const wb = X.utils.book_new();
    const sheet = X.utils.aoa_to_sheet([COLUMNS, ...examples.map(pairUp)]);
    sheet['!cols'] = WIDTHS;
    X.utils.book_append_sheet(wb, sheet, 'Questions');
    const how = X.utils.aoa_to_sheet(help);
    how['!cols'] = [{ wch: 34 }, { wch: 110 }];
    X.utils.book_append_sheet(wb, how, 'How to fill');
    X.writeFile(wb, 'Question_import_demo.xlsx');
  };

  // One version of a list: a question with a twin (q.alt) gives its wording in that version.
  const inVersion = (questions, version) => questions.map(q => (q.alt && QZ.versionOf(q.version) !== version ? { ...q, ...q.alt, chapter: q.alt.chapter || q.chapter, topic: q.alt.topic || q.topic, alt: null } : q));

  QZ.exportQuestionsExcel = async function (list, name) {
    // a pair goes out as its two rows with one Pair code, so the file can be imported again
    const questions = list.flatMap((q, i) => (q.alt ? inVersion([q], 'Bangla Version').concat(inVersion([q], 'English Version')).map(x => ({ ...x, pair_code: `P${i + 1}` })) : [q]));
    await ensureXLSX();
    const X = window.XLSX;
    const rows = questions.map((q, i) => {
      const options = q.options || [];
      const cell = o => (o ? o.text || '' : '');
      const correct = (q.correct || []).map(id => options.findIndex(o => o.id === id)).filter(n => n >= 0).sort().map(n => LETTERS[n]).join(',');
      return [i + 1, q.class_name, q.subject, q.version || '', q.chapter, q.topic,
        QZ.isTrueFalse(q) ? 'true/false' : q.type === 'multi' ? 'multiple' : 'single',
        q.text || '',
        ...[0, 1, 2, 3, 4, 5].map(n => cell(options[n])),
        correct, Number(q.marks), q.explanation || '', q.fixed_order ? 'yes' : '', q.time_sec || '',
        mediaLink(q.media), (q.media && q.media.watch_sec) || '',
        q.image || '', ...[0, 1, 2, 3, 4, 5].map(n => (options[n] && options[n].image) || ''),
        q.pair_code || (q.twin_id ? `P${Math.min(q.id, q.twin_id)}` : '')];
    }).map(pairUp);
    const wb = X.utils.book_new();
    const sheet = X.utils.aoa_to_sheet([COLUMNS, ...rows]);
    sheet['!cols'] = WIDTHS;
    X.utils.book_append_sheet(wb, sheet, 'Questions');
    X.writeFile(wb, `${QZ.safeName(name || 'Questions')}.xlsx`);
  };

  const HEADERS = {
    no: 'no', class: 'class_name', classname: 'class_name', subject: 'subject', version: 'version', medium: 'version', chapter: 'chapter', topic: 'topic',
    type: 'type', question: 'text', questiontext: 'text',
    optiona: 'o0', optionb: 'o1', optionc: 'o2', optiond: 'o3', optione: 'o4', optionf: 'o5',
    correct: 'correct', correctanswer: 'correct', correctoption: 'correct', answer: 'correct',
    marks: 'marks', mark: 'marks', explanation: 'explanation', keepoptionorder: 'keep', keeporder: 'keep',
    timesec: 'time', time: 'time', timeinsec: 'time', timeseconds: 'time',
    videolink: 'video', video: 'video', videourl: 'video', videoseconds: 'watch', watchseconds: 'watch',
    pair: 'pair', paircode: 'pair', pairid: 'pair', pairno: 'pair', twin: 'pair', linkcode: 'pair',
    questionimage: 'img', questionimagelink: 'img', image: 'img', imagelink: 'img', picture: 'img', picturelink: 'img',
  };
  'abcdef'.split('').forEach((l, i) => {
    ['image', 'imagelink', 'picture'].forEach(word => { HEADERS[`option${l}${word}`] = `oi${i}`; });
  });
  const BN_LETTERS = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, 'ঙ': 4, 'চ': 5 };
  const asciiDigits = v => String(v).replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));

  const typeWord = value => {
    const v = QZ.norm(value).replace(/[\s_-]/g, '');
    if (!v) return '';
    if (['single', 'mcq', 'one', 'singleanswer', 's'].includes(v)) return 'single';
    if (['multiple', 'multi', 'many', 'multipleanswer', 'multiplecorrect', 'm'].includes(v)) return 'multi';
    if (['true/false', 'truefalse', 'tf', 'সত্য/মিথ্যা', 'সত্যমিথ্যা'].includes(v)) return 'tf';
    return null;
  };

  // "B", "A,C", "2", "ক", or the option's own text → option positions.
  function correctPositions(value, options, type) {
    const word = QZ.norm(value);
    if (type === 'tf') {
      if (['true', 't', 'yes', 'সত্য'].includes(word)) return [0];
      if (['false', 'f', 'no', 'মিথ্যা'].includes(word)) return [1];
    }
    const position = token => {
      const t = asciiDigits(token.replace(/[().]/g, '').trim());
      if (/^[a-f]$/i.test(t)) return t.toLowerCase().charCodeAt(0) - 97;
      if (/^[1-6]$/.test(t)) return Number(t) - 1;
      return t in BN_LETTERS ? BN_LETTERS[t] : null;
    };
    let tokens = value.split(/[,;&+\/\s]+|\band\b/i).filter(Boolean);
    if (tokens.length === 1 && /^[a-f]{2,6}$/i.test(tokens[0])) tokens = tokens[0].split('');
    const found = tokens.map(position);
    if (found.length && found.every(p => p !== null)) return [...new Set(found)];
    const byText = options.findIndex(o => o && QZ.norm(o) === word);
    return byText >= 0 ? [byText] : null;
  }

  function parseRow(get, defaults) {
    const text = get('text');
    let options = [0, 1, 2, 3, 4, 5].map(i => get('o' + i));
    const rawCorrect = get('correct');
    const errors = [];
    const tags = {};
    QZ.TAG_LEVELS.forEach(level => {
      tags[level] = get(level) || defaults[level] || '';
      if (!tags[level]) errors.push(`${QZ.TAG_NAMES[level]} is missing`);
    });
    let type = typeWord(get('type'));
    if (type === null) { errors.push(`Unknown type "${get('type')}"`); type = ''; }
    if (type === 'tf' && options.every(o => !o) && [0, 1, 2, 3, 4, 5].every(i => !get('oi' + i))) options = [...(QZ.hasBangla(text) ? ['সত্য', 'মিথ্যা'] : ['True', 'False']), '', '', '', ''];

    const links = [0, 1, 2, 3, 4, 5].map(i => get('oi' + i));
    [['Question Image', get('img')], ...links.map((link, i) => [`Option ${LETTERS[i]} Image`, link])].forEach(([name, link]) => {
      if (link && !QZ.isPictureLink(link)) errors.push(`"${name}" must be a link starting with https://`);
    });
    const filled = options.map((t, at) => ({ t, at })).filter(x => x.t || links[x.at]);
    const built = filled.map((x, n) => ({ id: QZ.OPTION_IDS[n], text: x.t, image: links[x.at] || null }));
    let correct = [];
    if (!rawCorrect) {
      errors.push('"Correct" is empty');
    } else {
      const positions = correctPositions(rawCorrect, options, type);
      if (!positions) errors.push(`"Correct" value "${rawCorrect}" is not an option letter`);
      else positions.forEach(p => {
        const n = filled.findIndex(x => x.at === p);
        if (n < 0) errors.push(`"Correct" says ${LETTERS[p]} but Option ${LETTERS[p]} is empty`);
        else correct.push(built[n].id);
      });
    }
    const isTf = type === 'tf';
    if (!type) type = correct.length > 1 ? 'multi' : 'single';
    else if (type === 'tf') type = 'single';

    const marks = get('marks') ? Number(asciiDigits(get('marks'))) : 1;
    const time = get('time') ? Math.round(Number(asciiDigits(get('time')))) : null;
    if (time !== null && !(time >= 5 && time <= 600)) errors.push('Time must be 5–600 seconds');

    let media = null;
    if (get('video')) {
      const found = QZ.parseMedia(get('video'));
      if (!found) errors.push('"Video Link" is not a link that can be played');
      else {
        media = QZ.newMedia(found);
        if (get('watch')) media.watch_sec = Math.min(600, Math.max(0, Math.round(Number(asciiDigits(get('watch'))) || 0)));
      }
    }

    const question = {
      ...tags, pair: get('pair'), version: get('version') || defaults.version || '', type, text, image: get('img') || null, media, options: built, correct, marks, explanation: get('explanation'),
      fixed_order: isTf || /^(y|yes|true|1|হ্যাঁ)$/i.test(get('keep')), time_sec: time,
    };
    if (!errors.length) {
      const problem = QZ.problem(question);
      if (problem) errors.push(problem);
    }
    return { question, errors };
  }

  // ── Checking what an import says ──────────────────────────────────────────

  const loose = v => String(v ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const CLASS_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const BN_CLASSES = ['প্রথম', 'দ্বিতীয়', 'তৃতীয়', 'চতুর্থ', 'পঞ্চম', 'ষষ্ঠ', 'সপ্তম', 'অষ্টম', 'নবম', 'দশম', 'একাদশ', 'দ্বাদশ'].map(v => v.normalize('NFC'));
  // "Class 9", "9th", "নবম শ্রেণি" and "Nine" are the same class.
  const classKey = v => {
    const t = asciiDigits(String(v ?? '')).normalize('NFC').trim().toLowerCase()
      .replace(/^(class|grade)\b\s*[:\-]?\s*/, '').replace(/\s*(শ্রেণি|শ্রেণী)$/, '').trim();
    const n = t.match(/^(\d{1,2})(st|nd|rd|th)?$/);
    if (n && CLASS_WORDS[n[1] - 1]) return CLASS_WORDS[n[1] - 1];
    const b = BN_CLASSES.indexOf(t);
    return b >= 0 ? CLASS_WORDS[b] : loose(t);
  };

  // Slips needed to turn one word into the other; two swapped letters are one.
  function distance(a, b) {
    let before = null;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
      }
      before = row;
      row = next;
    }
    return row[b.length];
  }
  // A likely misspelling of something known. "Chapter 3" is not a slip for "Chapter 4".
  function nearest(value, known) {
    const v = loose(value);
    const digits = s => asciiDigits(s).replace(/\D/g, '');
    let best = null, at = Math.max(1, Math.floor(v.length * 0.25)) + 1;
    known.forEach(k => {
      const other = loose(k);
      if (digits(other) !== digits(v) || Math.abs(other.length - v.length) >= at) return;
      const d = distance(v, other);
      if (d < at) { best = k; at = d; }
    });
    return best;
  }
  const unique = list => [...new Set(list.map(v => String(v ?? '').trim()).filter(Boolean))];

  // Checks class, subject, version, chapter and topic of one imported row against
  // what the school already uses. row.errors stop the row; row.warnings only say
  // "look at this". Matching values take the known spelling.
  QZ.checkImport = function (item, row, school, cards) {
    row.warnings = [];
    const { classes = [], tags = [], syllabus = [] } = school || {};
    const typed = String(item.version ?? '').trim();
    const version = QZ.versionOf(typed);
    if (!typed) row.errors.push('Version is missing');
    else if (!version) row.errors.push(`Version "${typed}" should be Bangla Version or English Version`);
    else item.version = version;

    if (item.class_name) {
      // a card is shown to the students of its class, so it must be a real one
      const known = [...classes, ...(cards ? [] : tags.map(t => t.class_name))];
      const hit = known.find(c => classKey(c) === classKey(item.class_name));
      if (hit) item.class_name = hit;
      else if (classes.length) row.errors.push(`Class "${item.class_name}" is not a class here. Use one class, such as Nine or Eleven`);
    }

    const spell = (key, label, known, sayNew) => {
      const value = item[key];
      if (!value || !known.length) return;
      const same = known.find(k => loose(k) === loose(value));
      if (same) { item[key] = same; return; }
      const near = nearest(value, known);
      if (near) row.warnings.push(`${label} "${value}": did you mean "${near}"?`);
      else if (sayNew) row.warnings.push(`New ${label.toLowerCase()} "${value}"`);
    };
    // the subject must be on the school's list ("Math" is read as Mathematics)
    const S = window.CCPC_SUBJECTS, listed = S.names('study');
    if (item.subject && listed.length) {
      const hit = S.find(item.subject);
      if (hit) item.subject = hit;
      else { const near = nearest(item.subject, listed); row.errors.push(`Subject "${item.subject}" is not on the subject list${near ? `; did you mean "${near}"?` : ''}`); }
    }
    const mine = syllabus.filter(r => classKey(r.class_name) === classKey(item.class_name) && loose(r.subject) === loose(item.subject)
      && (!r.version || !version || r.version === version));
    spell('chapter', 'Chapter', unique(mine.map(r => r.chapter)), true);
    spell('topic', 'Topic', unique(mine.filter(r => loose(r.chapter) === loose(item.chapter)).map(r => r.topic)), false);

    if (version && !/bangla|english|arabic|বাংলা|ইংরেজি|আরবি/i.test(item.subject || '')) {
      const words = cards ? `${item.front} ${item.back}` : [item.text, ...(item.options || []).map(o => o.text)].join(' ');
      const bangla = (words.match(/[\u0980-\u09FF]/g) || []).length;
      const latin = (words.match(/[a-z]/gi) || []).length;
      if (version === 'Bangla Version' && !bangla && latin > 20) row.warnings.push('Marked Bangla Version but written in English');
      if (version === 'English Version' && bangla > latin) row.warnings.push('Marked English Version but written in Bangla');
    }
  };

  QZ.tagLine = item => [[item.class_name, String(item.version || '').replace(/ Version$/, ''), item.subject].filter(Boolean).join(' · '), item.chapter, item.topic].filter(Boolean).join(' › ');
  QZ.importStatus = row => (row.errors.length ? `<span class="text-red-600">${esc(row.errors.join('; '))}</span>`
    : `<span class="text-emerald-600">Ready</span>${row.warnings?.length ? `<span class="block text-amber-700">Check: ${esc(row.warnings.join('; '))}</span>` : ''}`);
  // Problems first, then rows worth a second look.
  QZ.importOrder = rows => {
    const rank = r => (r.errors.length ? 0 : r.warnings?.length ? 1 : 2);
    return [...rows].sort((a, b) => rank(a) - rank(b) || a.line - b.line);
  };

  // The same checks for one question from anywhere: get(name) gives its cells.
  QZ.parseQuestionRow = parseRow;

  QZ.parseQuestionFile = async function (file, defaults) {
    await ensureXLSX();
    const X = window.XLSX;
    // Read CSV as UTF-8 text so Bangla survives, and keep every cell as typed.
    const book = /\.(csv|txt)$/i.test(file.name)
      ? X.read(await file.text(), { type: 'string', raw: true })
      : X.read(await file.arrayBuffer(), { type: 'array' });
    const name = book.SheetNames.find(n => n.trim().toLowerCase() === 'questions') || book.SheetNames[0];
    const grid = X.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: false, blankrows: true });
    const keyOf = h => HEADERS[String(h).toLowerCase().replace(/[^a-z0-9]/g, '')];
    const headerAt = grid.slice(0, 8).findIndex(row => row.some(h => keyOf(h) === 'text'));
    if (headerAt < 0) throw new Error('No "Question" column found. Start from the template.');
    const column = {};
    grid[headerAt].forEach((h, i) => { const k = keyOf(h); if (k && column[k] === undefined) column[k] = i; });

    const rows = [];
    grid.slice(headerAt + 1).forEach((cells, i) => {
      const get = key => (column[key] === undefined ? '' : String(cells[column[key]] ?? '').trim());
      if (/^example$/i.test(get('no'))) return;
      if (!get('text') && !get('img') && [0, 1, 2, 3, 4, 5].every(n => !get('o' + n) && !get('oi' + n)) && !get('correct')) return;
      rows.push({ line: headerAt + i + 2, ...parseRow(get, defaults || {}) });
    });
    return rows;
  };

  // Swaps the picture links of a parsed question for our own copies. `made`
  // remembers the links already read, so a picture used twice is read once.
  QZ.withPictures = async function (question, made) {
    const own = async (link, column) => {
      if (!link) return null;
      if (!made.has(link)) made.set(link, QZ.pictureFromLink(link).catch(e => { made.delete(link); throw e; }));
      try { return await made.get(link); } catch (e) { throw new Error(`"${column}": ${e.message}`); }
    };
    const options = [];
    for (let i = 0; i < question.options.length; i++) {
      options.push({ ...question.options[i], image: await own(question.options[i].image, `Option ${LETTERS[i]} Image`) });
    }
    return { ...question, image: await own(question.image, 'Question Image'), options };
  };

  // ── Word ──────────────────────────────────────────────────────────────────

  const DOCX_SRC = 'https://cdn.jsdelivr.net/npm/docx@9.5.1/dist/index.iife.js';
  const TEXT_WIDTH = 9638; // A4 minus 2 cm margins, in twentieths of a point

  async function pictureBlob(url) {
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (res.ok) return await res.blob();
    } catch (_) { /* fall through to the server copy */ }
    const data = await QZ.api('image_data', { url });
    const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
    return new Blob([bytes], { type: data.mime });
  }

  // An uploaded GIF goes into the paper as a picture; videos can only be linked.
  const ownAnimation = m => !!m && m.type === 'animation' && m.url.includes('/storage/v1/object/public/quiz-media/');

  async function loadPictures(questions) {
    const urls = new Set();
    questions.forEach(q => {
      if (q.image) urls.add(q.image);
      if (ownAnimation(q.media)) urls.add(q.media.url);
      (q.options || []).forEach(o => { if (o.image) urls.add(o.image); });
    });
    const out = new Map();
    let missing = 0;
    for (const url of urls) {
      try {
        const blob = await pictureBlob(url);
        const bitmap = await createImageBitmap(blob);
        let type = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp' }[blob.type];
        let data = blob;
        if (!type) { // Word cannot show WebP: redraw as JPEG
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext('2d').drawImage(bitmap, 0, 0);
          data = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
          type = 'jpg';
        }
        out.set(url, { type, data: new Uint8Array(await data.arrayBuffer()), width: bitmap.width, height: bitmap.height });
      } catch (e) {
        console.error('picture', url, e);
        missing++;
      }
    }
    return { pictures: out, missing };
  }

  function buildWord(d, questions, pictures, o) {
    const labels = QZ.LABELS[o.labels] || QZ.LABELS.ABCD;
    const FONT = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Calibri', cs: 'Nirmala UI' };
    const run = (text, extra) => new d.TextRun({ text, font: FONT, ...(extra || {}) });
    // Keeps the teacher's line breaks.
    const runs = (text, extra) => String(text || '').split('\n').map((line, i) => new d.TextRun({ text: line, font: FONT, break: i ? 1 : 0, ...(extra || {}) }));
    const para = (children, extra) => new d.Paragraph({ children, ...(extra || {}) });
    const picture = (url, maxW, maxH) => {
      const p = url && pictures.get(url);
      if (!p) return null;
      const scale = Math.min(1, maxW / p.width, maxH / p.height);
      return new d.ImageRun({ type: p.type, data: p.data, transformation: { width: Math.round(p.width * scale), height: Math.round(p.height * scale) } });
    };
    const none = { style: d.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
    const thin = { style: d.BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
    const boxed = { top: thin, bottom: thin, left: thin, right: thin };

    const children = [];
    const centre = (text, size, extra) => para([run(text, { bold: true, size, ...(extra || {}) })], { alignment: d.AlignmentType.CENTER, spacing: { after: 60 } });
    if (o.header) {
      if (o.institution) children.push(centre(o.institution, 28));
      children.push(centre(o.title, 26));
      if (o.subtitle) children.push(para([run(o.subtitle, { size: 21, color: '475569' })], { alignment: d.AlignmentType.CENTER }));
      const total = Math.round(questions.reduce((s, q) => s + (Number(q.marks) || 0), 0) * 100) / 100;
      children.push(para(
        [run(o.time ? `Time: ${o.time}` : '', { bold: true }), run(`\tTotal marks: ${total}`, { bold: true })],
        { tabStops: [{ type: d.TabStopType.RIGHT, position: TEXT_WIDTH }], spacing: { before: 120, after: 200 }, border: { bottom: { style: d.BorderStyle.SINGLE, size: 8, color: '0F172A', space: 6 } } }));
    } else {
      children.push(centre(o.title, 26));
    }

    // Group by chapter/topic keeps the teacher's order inside each group.
    let list = questions;
    if (o.group) {
      const order = [];
      const groups = new Map();
      questions.forEach(q => {
        const key = `${q.chapter} — ${q.topic}`;
        if (!groups.has(key)) { groups.set(key, []); order.push(key); }
        groups.get(key).push(q);
      });
      list = order.flatMap(key => groups.get(key));
    }

    let heading = null;
    list.forEach(q => {
      const name = `${q.chapter} — ${q.topic}`;
      if (o.group && name !== heading) {
        heading = name;
        children.push(para([run(name, { bold: true, size: 24, color: '1E3A8A' })], { spacing: { before: 200, after: 100 }, keepNext: true, heading: d.HeadingLevel.HEADING_2 }));
      }
      const first = runs(q.text);
      if (o.marks) first.push(run(`\t[${Number(q.marks)}]`, { color: '475569' }));
      children.push(para(first, { numbering: { reference: 'questions', level: 0 }, tabStops: [{ type: d.TabStopType.RIGHT, position: TEXT_WIDTH }], spacing: { before: 140, after: 60 }, keepNext: true }));
      const main = picture(q.image, 430, 280);
      if (main) children.push(para([main], { indent: { left: 567 }, spacing: { after: 80 }, keepNext: true }));
      if (q.media) {
        const moving = ownAnimation(q.media) && picture(q.media.url, 430, 280);
        if (moving) children.push(para([moving], { indent: { left: 567 }, spacing: { after: 80 }, keepNext: true }));
        else {
          const link = mediaLink(q.media);
          children.push(para(
            [run(`${QZ.mediaName(q.media)}: `, { bold: true, color: '475569' }), new d.ExternalHyperlink({ link, children: [run(link, { color: '1D4ED8', underline: {} })] })],
            { indent: { left: 567 }, spacing: { after: 80 }, keepNext: true }));
        }
      }

      const options = q.options || [];
      const short = options.every(x => !x.image && String(x.text || '').length <= 38 && !String(x.text || '').includes('\n'));
      const correct = x => o.key === 'inline' && (q.correct || []).includes(x.id);
      const optionRuns = (x, i) => [run(`${labels[i]})  `, { bold: true }), ...runs(x.text, correct(x) ? { bold: true, color: '15803D', underline: {} } : {})];
      if (short) {
        const half = (TEXT_WIDTH - 567) / 2;
        const rows = [];
        for (let i = 0; i < options.length; i += 2) {
          rows.push(new d.TableRow({
            cantSplit: true,
            children: [i, i + 1].map(n => new d.TableCell({
              width: { size: Math.floor(half), type: d.WidthType.DXA },
              borders: noBorders,
              margins: { top: 30, bottom: 30, left: 0, right: 100 },
              children: [para(options[n] ? optionRuns(options[n], n) : [])],
            })),
          }));
        }
        children.push(new d.Table({ rows, borders: noBorders, indent: { size: 567, type: d.WidthType.DXA }, width: { size: TEXT_WIDTH - 567, type: d.WidthType.DXA }, columnWidths: [Math.floor(half), Math.floor(half)] }));
      } else {
        options.forEach((x, i) => {
          const img = picture(x.image, 260, 180);
          const parts = optionRuns(x, i);
          if (img) { if (x.text) parts.push(new d.TextRun({ break: 1 })); parts.push(img); }
          children.push(para(parts, { indent: { left: 964, hanging: 397 }, spacing: { after: 50 }, keepNext: i < options.length - 1 }));
        });
      }
      if (o.key === 'inline') {
        const letters = options.map((x, i) => ((q.correct || []).includes(x.id) ? labels[i] : null)).filter(Boolean).join(', ');
        children.push(para([run(`Answer: ${letters}`, { bold: true, color: '15803D' })], { indent: { left: 567 }, spacing: { before: 50 } }));
        if (q.explanation) children.push(para(runs(q.explanation, { italics: true, color: '475569' }), { indent: { left: 567 } }));
      }
    });

    if (o.key === 'separate') {
      children.push(para([run('Answer key', { bold: true, size: 28 })], { pageBreakBefore: true, alignment: d.AlignmentType.CENTER, spacing: { after: 160 } }));
      const widths = [900, 1500, 900, TEXT_WIDTH - 3300];
      const row = (cells, head) => new d.TableRow({
        tableHeader: !!head,
        cantSplit: true,
        children: cells.map((text, i) => new d.TableCell({
          width: { size: widths[i], type: d.WidthType.DXA },
          borders: boxed,
          shading: head ? { fill: 'E2E8F0', type: d.ShadingType.CLEAR, color: 'auto' } : undefined,
          margins: { top: 40, bottom: 40, left: 100, right: 100 },
          children: [para(runs(text, head ? { bold: true } : {}))],
        })),
      });
      children.push(new d.Table({
        width: { size: TEXT_WIDTH, type: d.WidthType.DXA },
        columnWidths: widths,
        rows: [row(['No.', 'Answer', 'Marks', 'Explanation'], true), ...list.map((q, n) => row([
          String(n + 1),
          (q.options || []).map((x, i) => ((q.correct || []).includes(x.id) ? labels[i] : null)).filter(Boolean).join(', '),
          String(Number(q.marks)),
          q.explanation || '',
        ]))],
      }));
    }

    return new d.Document({
      creator: 'CCPC Faculty Portal',
      title: o.title,
      styles: { default: { document: { run: { font: FONT, size: 22 } } } },
      numbering: {
        config: [{
          reference: 'questions',
          levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', alignment: d.AlignmentType.START, style: { paragraph: { indent: { left: 567, hanging: 567 } } } }],
        }],
      },
      sections: [{
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        footers: {
          default: new d.Footer({
            children: [para([new d.TextRun({ children: ['Page ', d.PageNumber.CURRENT, ' of ', d.PageNumber.TOTAL_PAGES], size: 18, color: '64748B' })], { alignment: d.AlignmentType.CENTER })],
          }),
        },
        children,
      }],
    });
  }

  QZ.loadPictures = loadPictures;
  QZ.makeWordBlob = async function (questions, options) {
    await QZ.loadScript(DOCX_SRC, () => window.docx);
    const { pictures, missing } = await loadPictures(questions);
    const blob = await window.docx.Packer.toBlob(buildWord(window.docx, questions, pictures, options));
    return { blob, missing };
  };

  const common = (questions, key) => {
    const values = [...new Set(questions.map(q => String(q[key] || '').trim()).filter(Boolean))];
    return values.length === 1 ? values[0] : '';
  };

  QZ.openWordExport = function (questions, defaults) {
    if (!questions.length) { QZ.toast('Select some questions first.', 'info'); return; }
    const d = defaults || {};
    const parts = ['class_name', 'subject', 'chapter'].map(k => common(questions, k)).filter(Boolean);
    const title = d.title || parts.join(' · ') || 'Questions';
    const banglaCount = questions.filter(q => QZ.hasBangla(q.text)).length;
    const groups = new Set(questions.map(q => `${q.chapter}|${q.topic}`)).size;
    const subtitleOf = list => [['class_name', 'Class'], ['subject', 'Subject'], ['chapter', 'Chapter'], ['topic', 'Topic']].map(([k, name]) => common(list, k) && `${name}: ${common(list, k)}`).filter(Boolean).join('   ');
    const subtitle = subtitleOf(questions);
    const pairs = questions.filter(q => q.alt).length;
    const radio = (value, label, checked) => `<label class="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer"><input type="radio" name="qzWordKey" value="${value}" ${checked ? 'checked' : ''} class="accent-indigo-600">${label}</label>`;

    const modal = QZ.modal({
      id: 'qzWordModal',
      title: `Export ${questions.length} question${questions.length > 1 ? 's' : ''} to Word`,
      html: `
        <div class="space-y-3">
          <div><label class="qz-label" for="qzWordTitle">Title</label><input id="qzWordTitle" class="qz-input" value="${esc(title)}"></div>
          <div><label class="qz-label" for="qzWordInst">Institution line</label><input id="qzWordInst" class="qz-input" value="${esc(QZ.INSTITUTION)}"></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="qz-label" for="qzWordTime">Time (optional)</label><input id="qzWordTime" class="qz-input" placeholder="30 minutes" value="${esc(d.time || '')}"></div>
            ${pairs ? `<div><label class="qz-label" for="qzWordVersion">Version</label><select id="qzWordVersion" class="qz-input"><option value="both">Both, two files</option><option>Bangla Version</option><option>English Version</option></select></div>` : ''}
            <div ${pairs ? 'hidden' : ''}><label class="qz-label" for="qzWordLabels">Option letters</label><select id="qzWordLabels" class="qz-input"><option>ABCD</option><option ${d.labels === 'কখগঘ' || (!d.labels && banglaCount > questions.length / 2) ? 'selected' : ''}>কখগঘ</option></select></div>
          </div>
          <div class="flex flex-col gap-2 py-1">
            ${QZ.switchHtml('id="qzWordHeader"', true, 'Header with institution, class, chapter and total marks')}
            ${QZ.switchHtml('id="qzWordMarks"', true, 'Show marks beside each question')}
            ${QZ.switchHtml('id="qzWordGroup"', groups > 1, 'Group under chapter and topic headings')}
          </div>
          <div><span class="qz-label">Answer key</span><div class="flex flex-col gap-1.5">
            ${radio('none', 'No answers (question paper only)')}
            ${radio('separate', 'Answer key on a separate page', true)}
            ${radio('inline', 'Answers and explanations under each question')}
          </div></div>
          <p class="text-[11px] font-semibold text-slate-400">The file is a normal Word document: you can edit text, move or resize pictures, and print it.</p>
        </div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" id="qzWordGo">Download Word file</button>',
    });
    modal.el.querySelector('#qzWordGo').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const value = id => modal.el.querySelector(id).value.trim();
      const on = id => modal.el.querySelector(id).checked;
      const options = {
        title: value('#qzWordTitle') || title,
        institution: value('#qzWordInst'),
        subtitle,
        time: value('#qzWordTime'),
        labels: value('#qzWordLabels'),
        header: on('#qzWordHeader'),
        marks: on('#qzWordMarks'),
        group: on('#qzWordGroup'),
        key: modal.el.querySelector('input[name="qzWordKey"]:checked').value,
      };
      try {
        const pick = pairs ? value('#qzWordVersion') : '', versions = pick === 'both' ? ['Bangla Version', 'English Version'] : [pick];
        let missing = 0;
        for (const v of versions) {
          const list = v ? inVersion(questions, v) : questions;
          const r = await QZ.makeWordBlob(list, v ? { ...options, labels: v === 'Bangla Version' ? 'কখগঘ' : 'ABCD', subtitle: subtitleOf(list) } : options);
          missing += r.missing || 0;
          QZ.download(r.blob, `Questions_${QZ.safeName([options.title, v].filter(Boolean).join(' '))}_${QZ.today()}.docx`);
          if (versions.length > 1) await new Promise(ok => setTimeout(ok, 600)); // browsers drop a second download that comes at once
        }
        modal.close();
        QZ.toast(missing ? `Word file ready, but ${missing} picture(s) could not be read.` : versions.length > 1 ? 'Two Word files downloaded, one for each version.' : 'Word file downloaded.', missing ? 'info' : 'success');
      } catch (err) {
        QZ.fail(err);
      }
    }));
  };
})();
