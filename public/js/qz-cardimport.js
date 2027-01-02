// Many flashcards at once from an Excel file, with pictures given as web links.
// Needs qz-common.js and app.js's ensureXLSX().
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const SHOWN = 300; // rows drawn in the check list; every row is still imported
  const SIDES = ['front', 'back'];
  const NAME = { front: 'Front', back: 'Back' };

  const COLUMNS = ['No', 'Class', 'Subject', 'Version', 'Chapter', 'Topic', 'Pair', 'Front', 'Back', 'Front Arrangement', 'Back Arrangement'];
  const WIDTHS = [8, 8, 12, 15, 14, 14, 8, 36, 36, 18, 18];
  SIDES.forEach(side => [1, 2, 3].forEach(n => {
    COLUMNS.push(`${NAME[side]} Image ${n}`, `${NAME[side]} Description ${n}`);
    WIDTHS.push(40, 24);
  }));

  const plain = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
  const HEADERS = Object.fromEntries(COLUMNS.map(c => [plain(c), plain(c)]));
  Object.assign(HEADERS, { classname: 'class', medium: 'version', question: 'front', answer: 'back', paircode: 'pair', pairid: 'pair', pairno: 'pair', twin: 'pair', linkcode: 'pair' });
  SIDES.forEach(side => [1, 2, 3].forEach(n => { HEADERS[`${side}imagelink${n}`] = `${side}image${n}`; }));

  const LAYOUT_WORDS = {
    '': 'vertical', vertical: 'vertical', v: 'vertical', onebelowanother: 'vertical',
    horizontal: 'horizontal', h: 'horizontal', sidebyside: 'horizontal',
    random: 'random', r: 'random', mixed: 'random',
  };

  // ── The demo file ─────────────────────────────────────────────────────────

  async function demo() {
    await ensureXLSX();
    const X = window.XLSX;
    const picture = name => `${location.origin}/import-demo/${name}.png`;
    const row = cells => COLUMNS.map(c => cells[c] ?? '');
    const examples = [
      row({ No: 'example', Class: 'Nine', Subject: 'Physics', Version: 'English Version', Chapter: 'Motion', Topic: 'Speed', Pair: 'P1', Front: 'What is speed?', Back: 'The distance travelled in unit time.' }),
      row({ No: 'example', Class: 'Nine', Subject: 'Physics', Version: 'Bangla Version', Chapter: 'Motion', Topic: 'Speed', Pair: 'P1', Front: 'দ্রুতি কী?', Back: 'একক সময়ে অতিক্রান্ত দূরত্ব।' }),
      row({
        No: 'example', Class: 'Nine', Subject: 'Mathematics', Version: 'English Version', Chapter: 'Geometry', Topic: 'Shapes', Front: 'Name these shapes.', Back: 'Triangle, square and circle.',
        'Front Arrangement': 'horizontal',
        'Front Image 1': picture('triangle'), 'Front Description 1': 'Shape 1',
        'Front Image 2': picture('square'), 'Front Description 2': 'Shape 2',
        'Front Image 3': picture('circle'), 'Front Description 3': 'Shape 3',
      }),
      row({
        No: 'example', Class: 'Nine', Subject: 'Mathematics', Version: 'English Version', Chapter: 'Geometry', Topic: 'Circle', Front: 'What is the distance across a circle through its centre?', Back: 'The diameter.',
        'Back Image 1': picture('circle'), 'Back Description 1': 'A circle',
      }),
    ];
    const help = [
      ['Column', 'What to write'],
      ['No', 'Any number. Rows marked "example" are skipped, so you can leave them in. To try them, delete the word "example".'],
      ['Class / Subject / Version / Chapter / Topic', 'All five are needed. A blank cell takes the value you choose on the import screen. Class is one class of the school (Nine, Eleven …). Version is "Bangla Version" or "English Version". Spellings are matched to the ones already in use, and unknown ones are pointed out before you import.'],
      ['Pair', 'Optional. Give a Bangla Version card and its English Version twin the same code (P1, P1; P2, P2 …). They are linked, and a student sees the one that matches the version they chose. Each code needs exactly one Bangla and one English row of the same class and subject.'],
      ['Front', 'The question or the word. May be blank if the front has a picture.'],
      ['Back', 'The answer or the meaning. May be blank if the back has a picture.'],
      ['Front Arrangement / Back Arrangement', 'How two or three pictures are placed: horizontal, vertical or random. Blank = vertical.'],
      ['Front Image 1 to 3, Back Image 1 to 3', 'Optional pictures, as web links starting with https://'],
      ['Front Description 1 to 3, Back Description 1 to 3', 'Optional description of the picture beside it.'],
      ['Picture links', 'The link must open the picture itself for anyone. From Google Drive: right-click the picture, Share, "Anyone with the link", Copy link. The portal keeps its own copy of every picture.'],
      ['How many', 'No limit. A big file takes a while (one card at a time), so keep this window open until it says Done. Cards you already have are skipped.'],
    ];
    const book = X.utils.book_new();
    const sheet = X.utils.aoa_to_sheet([COLUMNS, ...examples]);
    sheet['!cols'] = WIDTHS.map(wch => ({ wch }));
    X.utils.book_append_sheet(book, sheet, 'Flashcards');
    const how = X.utils.aoa_to_sheet(help);
    how['!cols'] = [{ wch: 46 }, { wch: 110 }];
    X.utils.book_append_sheet(book, how, 'How to fill');
    X.writeFile(book, 'Flashcard_import_demo.xlsx');
  }

  // ── Reading the file ──────────────────────────────────────────────────────

  async function read(file, defaults) {
    // A JSON file (the reply NotebookLM gave, saved as a file): read the same way as pasted text
    if (/\.json$/i.test(file.name)) return QZ.notebook.cardRows(await file.text(), defaults);
    await ensureXLSX();
    const X = window.XLSX;
    // Read CSV as UTF-8 text so Bangla survives.
    const book = /\.(csv|txt)$/i.test(file.name)
      ? X.read(await file.text(), { type: 'string', raw: true })
      : X.read(await file.arrayBuffer(), { type: 'array' });
    const name = book.SheetNames.find(n => n.trim().toLowerCase() === 'flashcards') || book.SheetNames[0];
    const grid = X.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: false, blankrows: true });
    const headerAt = grid.slice(0, 8).findIndex(r => r.some(h => HEADERS[plain(h)] === 'front'));
    if (headerAt < 0) throw new Error('No "Front" column found. Start from the demo Excel.');
    const column = {};
    grid[headerAt].forEach((h, i) => { const k = HEADERS[plain(h)]; if (k && column[k] === undefined) column[k] = i; });

    const rows = [];
    grid.slice(headerAt + 1).forEach((cells, i) => {
      const get = key => (column[key] === undefined ? '' : String(cells[column[key]] ?? '').trim());
      const filled = ['front', 'back', ...SIDES.flatMap(s => [1, 2, 3].map(n => `${s}image${n}`))].some(get);
      if (!filled || /^example$/i.test(get('no'))) return;
      rows.push({ line: headerAt + i + 2, ...cardRow(get, defaults) });
    });
    return rows;
  }

  // The checks for one card from anywhere: get(name) gives its cells.
  function cardRow(get, defaults) {
    const errors = [];
    const card = { front: get('front'), back: get('back'), version: get('version') || defaults.version || '' };
    QZ.TAG_LEVELS.forEach(level => {
      card[level] = get(level === 'class_name' ? 'class' : level) || defaults[level] || '';
      if (!card[level]) errors.push(`${QZ.TAG_NAMES[level]} is missing`);
    });
    SIDES.forEach(side => {
      const pics = [];
      [1, 2, 3].forEach(n => {
        const url = get(`${side}image${n}`);
        const note = get(`${side}description${n}`);
        if (!url) { if (note) errors.push(`"${NAME[side]} Description ${n}" has no picture`); return; }
        if (!QZ.isPictureLink(url)) errors.push(`"${NAME[side]} Image ${n}" must be a link starting with https://`);
        pics.push({ url, note: note.slice(0, 200), column: `${NAME[side]} Image ${n}` });
      });
      const layout = LAYOUT_WORDS[plain(get(`${side}arrangement`))];
      if (!layout) errors.push(`"${NAME[side]} Arrangement" must be horizontal, vertical or random`);
      card[`${side}_pics`] = pics;
      card[`${side}_layout`] = layout || 'vertical';
      if (!card[side] && !pics.length) errors.push(`The ${side} is empty`);
    });
    if (card.front.length > 600) errors.push('The front is longer than 600 letters');
    if (card.back.length > 1500) errors.push('The back is longer than 1500 letters');
    return { card, errors, pair: get('pair') };
  }

  // Cards sharing a Pair code are linked after they are published.
  // Gives each row .mate (the other row) or, when the code cannot link, a warning.
  function pairRows(rows) {
    const groups = new Map();
    rows.forEach(r => { r.mate = null; });
    rows.filter(r => !r.errors.length && r.pair).forEach(r => {
      if (!groups.has(r.pair)) groups.set(r.pair, []);
      groups.get(r.pair).push(r);
    });
    let ok = 0;
    const bad = [];
    groups.forEach((list, key) => {
      const bn = list.find(r => QZ.versionOf(r.card.version) === 'Bangla Version');
      const en = list.find(r => QZ.versionOf(r.card.version) === 'English Version');
      let why = '';
      if (list.length !== 2 || !bn || !en) why = 'needs exactly one Bangla and one English row';
      else if (QZ.norm(bn.card.class_name) !== QZ.norm(en.card.class_name) || QZ.norm(bn.card.subject) !== QZ.norm(en.card.subject)) why = 'class and subject must be the same';
      if (why) { bad.push({ key, why }); list.forEach(r => (r.warnings = r.warnings || []).push(`Not linked: ${key} ${why}`)); } else { bn.mate = en; en.mate = bn; ok++; }
    });
    // a pair code on a row that has a problem cannot link either
    rows.filter(r => r.pair && r.errors.length).forEach(r => bad.push({ key: r.pair, why: 'one of its rows has a problem' }));
    return { ok, bad };
  }

  // What makes two cards the same. Picture links change when a copy is kept, so
  // saved cards are compared by their words and picture descriptions.
  const keyOf = (tags, card) => JSON.stringify([
    ...QZ.TAG_LEVELS.map(k => tags[k]), card.front || '', card.back || '',
    ...SIDES.map(s => QZ.card.picsOf(card, s).map(p => p.note || '')),
  ]).toLowerCase().replace(/\s+/g, ' ');

  // ── The window ────────────────────────────────────────────────────────────

  async function open({ api, done, source }) {
    const nb = source === 'notebook';
    const suggest = await QZ.loadSuggest().catch(() => ({ tags: [], classes: [] }));
    const mine = await api('cards', { shared: false });
    const have = new Set(mine.items.map(c => keyOf(c, c)));
    const defaults = { class_name: '', subject: '', version: '', chapter: '', topic: '' };
    const made = new Map(); // picture links already read
    let file = null;
    let text = '';
    let rows = [];
    let pairs = { ok: 0, bad: [] };
    let running = false;
    const modal = QZ.modal({
      id: 'studyImportModal',
      title: `Flashcards from ${nb ? 'NotebookLM' : 'Excel'}`,
      size: 'lg',
      html: `
        ${nb ? '' : `<div class="rounded-2xl bg-indigo-50 border border-indigo-100 p-3 mb-3 flex flex-wrap items-center gap-2">
          <span class="text-xs font-bold text-indigo-900 grow">1. Fill the demo Excel, one card per row; pictures go in as web links. 2. Choose the file. 3. Check and import.</span>
          <button type="button" class="qz-btn qz-btn-primary" data-demo>${QZ.icon('download', 'h-3.5 w-3.5')} Demo Excel</button>
        </div>`}
        <p class="qz-label">${nb ? 'Put in the prompt, and used where the reply leaves them out' : 'Used for rows where these cells are blank'}</p>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">${['class_name', 'subject'].map(k => `<div data-default="${k}"></div>`).join('')}${QZ.versionSelect('data-version', defaults.version)}${['chapter', 'topic'].map(k => `<div data-default="${k}"></div>`).join('')}</div>
        ${nb ? '<div data-nb></div>' : `<label class="block rounded-2xl border-2 border-dashed border-slate-300 p-5 text-center cursor-pointer hover:border-indigo-400" data-zone>
          <input type="file" accept=".xlsx,.xls,.csv,.json" class="hidden" data-file>
          <span class="qz-font text-base font-extrabold text-slate-700" data-filename>Choose or drop an .xlsx / .csv / .json file</span>
        </label>`}
        <div class="mt-3" data-preview></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Close</button><button type="button" class="qz-btn qz-btn-go hidden" data-go></button>',
    });
    const $ = sel => modal.el.querySelector(sel);
    const ready = () => rows.filter(r => !r.errors.length && !r.saved);
    const pictures = card => card.front_pics.length + card.back_pics.length;
    const status = r => (r.saved ? '<span class="text-emerald-600">Published</span>' : QZ.importStatus(r));

    const preview = () => {
      const bad = rows.filter(r => r.errors.length);
      const ordered = QZ.importOrder(rows).slice(0, SHOWN);   // problems come first; a long file shows its first rows only
      const hidden = rows.length - ordered.length;
      const unsure = ready().filter(r => r.warnings?.length).length;
      const label = (c, pair) => `${pair ? `↔ ${pair} · ` : ''}${pictures(c) ? `🖼 ${pictures(c)} · ` : ''}${(c.front || 'Picture card').slice(0, 90)}`;
      $('[data-preview]').innerHTML = rows.length ? `
        ${pairs.ok || pairs.bad.length ? `<p class="text-xs font-bold text-emerald-700 mb-2">↔ ${pairs.ok} Bangla / English pair${pairs.ok === 1 ? '' : 's'} will be linked${pairs.bad.length ? `. <span class="text-amber-700">${pairs.bad.length} code${pairs.bad.length === 1 ? '' : 's'} will be saved without a link.</span>` : '.'}</p>` : ''}
        <p class="qz-font font-extrabold text-slate-700 mb-2">${ready().length} ready${bad.length ? `, <span class="text-red-600">${bad.length} not imported</span>` : ''}${unsure ? `, <span class="text-amber-700">${unsure} to check</span>` : ''}</p>
        <table class="w-full text-xs max-md:hidden">
          <thead><tr class="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100"><th class="py-1 pr-2">${nb ? 'No.' : 'Row'}</th><th class="py-1 pr-2">Front</th><th class="py-1 pr-2">Class · Version · Subject › Chapter › Topic</th><th class="py-1">Check</th></tr></thead>
          <tbody>${ordered.map(r => `<tr class="border-b border-slate-50 align-top"><td class="py-1.5 pr-2 qz-num">${r.line}</td><td class="py-1.5 pr-2 font-semibold break-words">${esc(label(r.card, r.pair))}</td><td class="py-1.5 pr-2">${esc(QZ.tagLine(r.card))}</td><td class="py-1.5 font-bold">${status(r)}</td></tr>`).join('')}</tbody>
        </table>
        <ul class="md:hidden space-y-2">${ordered.map(r => `<li class="rounded-xl border ${r.errors.length ? 'border-red-200 bg-red-50' : 'border-slate-200'} p-2 text-xs"><p class="font-bold break-words">${nb ? 'No.' : 'Row'} ${r.line}: ${esc(label(r.card, r.pair))}</p><p class="mt-0.5 text-slate-500 font-semibold break-words">${esc(QZ.tagLine(r.card))}</p><p class="mt-1 font-bold">${status(r)}</p></li>`).join('')}</ul>
        ${hidden > 0 ? `<p class="mt-2 text-xs font-bold text-slate-500">…and ${hidden.toLocaleString('en-US')} more row${hidden === 1 ? '' : 's'} not drawn here. Every row is checked and the ready ones are imported.</p>` : ''}`
        : (file || text.trim() ? `<p class="text-xs font-bold text-red-600">No flashcards found in that ${nb ? 'text. Paste the whole reply, with its { } brackets.' : 'file.'}</p>` : '');
      const n = ready().length;
      const go = $('[data-go]');
      go.classList.toggle('hidden', !n);
      go.textContent = `Publish ${n} card${n === 1 ? '' : 's'}`;
    };

    const parse = async () => {
      if ((!file && !nb) || running) return;
      try {
        rows = nb ? QZ.notebook.cardRows(text, defaults) : await read(file, defaults);
        rows.filter(r => !r.unread).forEach(r => QZ.checkImport(r.card, r, suggest, true));
        const seen = new Set();
        rows.forEach((r, i) => {
          if (r.errors.length) return;
          const same = JSON.stringify([...QZ.TAG_LEVELS.map(k => r.card[k]), r.card.front, r.card.back, r.card.front_pics.map(p => p.url), r.card.back_pics.map(p => p.url)]).toLowerCase();
          if (have.has(keyOf(r.card, r.card))) r.errors.push('Already in your flashcards');
          else if (seen.has(same)) r.errors.push('Repeats a row above');
          seen.add(same);
        });
        pairs = pairRows(rows);
      } catch (err) {
        rows = [];
        pairs = { ok: 0, bad: [] };
        QZ.fail(err);
      }
      if (modal.el.isConnected) preview();
    };
    const choose = f => {
      if (!f || running) return;
      file = f;
      $('[data-filename]').textContent = f.name;
      parse();
    };

    // Copies the pictures of one card, then publishes it.
    async function publish(r) {
      const card = { ...r.card };
      for (const side of SIDES) {
        const pics = [];
        for (const p of r.card[`${side}_pics`]) {
          if (!made.has(p.url)) made.set(p.url, QZ.pictureFromLink(p.url).catch(e => { made.delete(p.url); throw e; }));
          try { pics.push({ url: await made.get(p.url), note: p.note }); } catch (e) { throw new Error(`"${p.column}": ${e.message}`); }
        }
        card[`${side}_pics`] = pics;
      }
      const saved = await api('save_card', card);
      r.savedId = saved.item && saved.item.id;
      // the second card of a pair links the two
      if (r.mate && r.mate.savedId && r.savedId) {
        try { await api('link_cards', { a: r.savedId, b: r.mate.savedId }); } catch (e) { (r.warnings = r.warnings || []).push(`Published, but not linked: ${e.message}`); }
      }
    }

    modal.body.querySelectorAll('[data-default]').forEach(el => {
      const level = el.dataset.default;
      (level === 'subject' ? QZ.subjectSelect : QZ.combo)(el, {
        className: () => defaults.class_name,
        value: defaults[level], placeholder: QZ.TAG_NAMES[level], label: QZ.TAG_NAMES[level],
        options: () => (level === 'class_name' ? QZ.classOptions(suggest) : level === 'subject' ? QZ.subjectOptions(QZ.tagValues(suggest.tags, level, defaults), defaults.class_name) : QZ.tagValues(suggest.tags, level, defaults)),
        onChange: v => { defaults[level] = v; parse(); },
      });
    });
    $('[data-version]').addEventListener('change', e => { defaults.version = e.target.value; parse(); });
    if (nb) {
      QZ.notebook.panel($('[data-nb]'), { kind: 'cards', classes: suggest.classes, defaults: () => defaults, onText: value => { text = value; parse(); } });
    } else {
      $('[data-demo]').addEventListener('click', () => demo().catch(QZ.fail));
      $('[data-file]').addEventListener('change', e => { choose(e.target.files[0]); e.target.value = ''; });
      const zone = $('[data-zone]');
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('qz-drop'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('qz-drop'));
      zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('qz-drop'); choose(e.dataTransfer.files[0]); });
    }
    $('[data-go]').addEventListener('click', async () => {
      if (running) return;
      running = true;
      const go = $('[data-go]');
      go.disabled = true;
      const todo = ready();
      let saved = 0;
      for (let i = 0; i < todo.length && modal.el.isConnected; i++) {
        go.innerHTML = `<span class="qz-spin"></span> Card ${i + 1} of ${todo.length}`;
        try {
          await publish(todo[i]);
          todo[i].saved = true;
          have.add(keyOf(todo[i].card, todo[i].card));
          saved++;
        } catch (err) { todo[i].errors.push(err.message); }
      }
      running = false;
      if (modal.el.isConnected) { go.disabled = false; preview(); }
      const missed = todo.length - saved;
      QZ.toast(`${saved} card${saved === 1 ? '' : 's'} published.${missed ? ` ${missed} not published; see the list.` : ''}`, missed ? 'info' : 'success');
      if (saved) done();
    });
  }

  QZ.cardImport = { open, demo, read, row: cardRow, pairRows };
})();
