// Marks sheet for the admission panel. Every value typed into a scan option's
// fields becomes a column; chosen identification columns (custom ones too) and
// total, join and rank columns sit beside them. The preview is an editable
// sheet: a mark typed there is saved to the candidate. Exports to Excel, CSV and
// PDF (the browser's print window) follow what the preview shows.
//
// The page that loads this file hands over a "bridge" (see open() below) with
// the data and the few actions it needs, so nothing here reads app.js internals.
(function () {
  'use strict';

  // ── Small helpers ─────────────────────────────────────────────────────────

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => 'c' + Math.random().toString(36).slice(2, 8);
  const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';
  const asciiDigits = v => String(v ?? '').replace(/[০-৯]/g, d => String(BANGLA_DIGITS.indexOf(d)));

  // A number typed in English or Bangla digits, or NaN.
  function toNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    const t = asciiDigits(v).trim().replace(/,/g, '');
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : NaN;
  }
  const round = (n, d) => {
    const k = d === null || d === undefined || d === '' ? 6 : Math.max(0, Math.min(6, Number(d)));
    return Math.round((n + Number.EPSILON) * 10 ** k) / 10 ** k;
  };
  const show = v => (typeof v === 'number' ? String(v) : String(v ?? ''));
  const same = (a, b) => Math.abs(a - b) < 1e-9;

  // ── Text formatting: font, size, bold, italic, underline, colour ──────────
  // A style is {font, size (pt), bold, italic, underline, color: '#rrggbb'}; anything
  // missing is inherited. Every style is re-checked where it is used, so a layout
  // shared between admins can never carry anything but these six settings.
  const FONTS = [
    ['', 'Default'],
    ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Cambria', 'Cambria'], ['Times New Roman', 'Times New Roman'], ['Georgia', 'Georgia'],
    ['Verdana', 'Verdana'], ['Tahoma', 'Tahoma'], ['Trebuchet MS', 'Trebuchet MS'], ['Segoe UI', 'Segoe UI'], ['Courier New', 'Courier New'],
    ['Nirmala UI', 'Nirmala UI (Bangla)'], ['Vrinda', 'Vrinda (Bangla)'], ['Kalpurush', 'Kalpurush (Bangla)'], ['SolaimanLipi', 'SolaimanLipi (Bangla)'],
    ['Nikosh', 'Nikosh (Bangla)'], ['Siyam Rupali', 'Siyam Rupali (Bangla)'],
    ['Noto Sans Bengali', 'Noto Sans Bengali (online)'], ['Noto Serif Bengali', 'Noto Serif Bengali (online)'],
    ['Hind Siliguri', 'Hind Siliguri (online)'], ['Anek Bangla', 'Anek Bangla (online)'],
  ];
  const FONT_SET = new Set(FONTS.map(f => f[0]).filter(Boolean));
  const WEB_FONTS = {
    'Noto Sans Bengali': 'Noto+Sans+Bengali:wght@400;700', 'Noto Serif Bengali': 'Noto+Serif+Bengali:wght@400;700',
    'Hind Siliguri': 'Hind+Siliguri:wght@400;700', 'Anek Bangla': 'Anek+Bangla:wght@400;700',
  };
  const SERIF = new Set(['Cambria', 'Times New Roman', 'Georgia', 'Noto Serif Bengali']);
  const fontStack = name => `'${name}', ${name === 'Courier New' ? 'monospace' : SERIF.has(name) ? 'serif' : 'sans-serif'}`;
  const webFontUrl = name => WEB_FONTS[name] ? `https://fonts.googleapis.com/css2?family=${WEB_FONTS[name]}&display=swap` : '';
  function normStyle(st) {
    const out = {};
    if (!st || typeof st !== 'object') return out;
    if (FONT_SET.has(st.font)) out.font = st.font;
    const sz = Number(st.size);
    if (st.size !== '' && st.size !== null && Number.isFinite(sz) && sz >= 6 && sz <= 72) out.size = Math.round(sz * 2) / 2;
    if (st.bold === true) out.bold = true;
    if (st.italic === true) out.italic = true;
    if (st.underline === true) out.underline = true;
    if (typeof st.color === 'string' && /^#[0-9a-f]{6}$/i.test(st.color)) out.color = st.color.toLowerCase();
    return out;
  }
  const hasStyle = st => Object.keys(normStyle(st)).length > 0;
  const mergeStyle = (...list) => Object.assign({}, ...list.map(normStyle));
  const cssOf = st => {
    const s = normStyle(st);
    return [s.font ? `font-family:${fontStack(s.font)}` : '', s.size ? `font-size:${s.size}pt` : '', s.bold ? 'font-weight:700' : '', s.italic ? 'font-style:italic' : '',
      s.underline ? 'text-decoration:underline' : '', s.color ? `color:${s.color}` : ''].filter(Boolean).join(';');
  };
  const styleAttr = st => { const css = cssOf(st); return css ? ` style="${esc(css)}"` : ''; };
  // Pieces of a combined cell, each with its own look.
  const runsHtml = runs => runs.map(r => {
    const css = cssOf(r.style);
    const t = esc(r.text).replace(/\n/g, '<br>');
    return css ? `<span style="${esc(css)}">${t}</span>` : t;
  }).join('');
  const escXml = v => String(v ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const loadedFonts = new Set();
  function loadWebFonts(names) {
    names.forEach(n => {
      const url = webFontUrl(n);
      if (!url || loadedFonts.has(n)) return;
      loadedFonts.add(n);
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      document.head.appendChild(link);
    });
  }
  function loadScriptOnce(src, test) {
    if (test()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = src;
      sc.onload = resolve;
      sc.onerror = () => reject(new Error('Could not load a helper. Check your connection and try again.'));
      document.head.appendChild(sc);
    });
  }

  const KIND_LABEL = { id: 'Identification', value: 'Marks', total: 'Total', rank: 'Rank' };
  const kindLabel = c => (c.kind === 'total' && c.total && c.total.mode === 'concat' ? 'Combined' : KIND_LABEL[c.kind]);
  const LINE_KINDS = [['header', 'Header'], ['subheader', 'Sub header'], ['text', 'Text']];
  const OPS = [
    ['contains', 'contains'], ['eq', 'is'], ['ne', 'is not'], ['gt', '>'], ['ge', '≥'], ['lt', '<'], ['le', '≤'],
    ['empty', 'is empty'], ['filled', 'is not empty'],
  ];

  // ── The layout (what the user sets up) ────────────────────────────────────

  function blankLayout() {
    return {
      v: 1, title: 'Marks sheet', opts: [], cols: [], sort: [], filters: [], search: '', scope: 'all', quick: {}, style: {},
      lines: [], serial: true, orient: 'landscape', paper: 'A4', pageSize: 50,
    };
  }

  // Keeps a saved layout usable when options, fields or columns were changed
  // since it was saved.
  function mend(cfg, env) {
    const out = { ...blankLayout(), ...(cfg || {}) };
    out.cols = (Array.isArray(out.cols) ? out.cols : []).filter(c => {
      if (!c || !c.id || !c.kind) return false;
      if (c.kind === 'value') {
        const opt = env.options.find(o => o.key === c.opt);
        const fieldDef = opt && opt.fields.find(f => f.key === c.field);
        if (!fieldDef) return false;
        c.type = fieldDef.input_type === 'number' ? 'number' : 'text';
        c.max = Number.isFinite(fieldDef.max_marks) ? fieldDef.max_marks : null;
        return true;
      }
      if (c.kind === 'id') return env.idColumns.some(x => x.key === c.key);
      return c.kind === 'total' || c.kind === 'rank';
    });
    out.cols.forEach(c => {
      const st = normStyle(c.style);
      if (Object.keys(st).length) c.style = st; else delete c.style;
      if (c.hide) c.hide = true; else delete c.hide;
      const w = Math.round(Number(c.width)); if (Number.isFinite(w) && w >= 30) c.width = Math.min(800, w); else delete c.width;
      if (c.kind === 'total' && c.total && Array.isArray(c.total.items)) {
        c.total.items.forEach(it => { const is = normStyle(it.style); if (Object.keys(is).length) it.style = is; else delete it.style; });
      }
    });
    { const sw = Math.round(Number(out.serialW)); if (Number.isFinite(sw) && sw >= 24) out.serialW = Math.min(300, sw); else delete out.serialW; }
    out.style = normStyle(out.style);
    out.opts = (Array.isArray(out.opts) ? out.opts : []).filter(k => env.options.some(o => o.key === k));
    out.lines = (Array.isArray(out.lines) ? out.lines : []).filter(l => l && LINE_KINDS.some(([k]) => k === l.kind))
      .map(l => { const o = { id: l.id || uid(), kind: l.kind, text: String(l.text ?? ''), align: l.align || 'center', repeat: !!l.repeat }; const st = normStyle(l.style); if (Object.keys(st).length) o.style = st; return o; });
    const ids = new Set(out.cols.map(c => c.id));
    out.sort = (Array.isArray(out.sort) ? out.sort : []).filter(s => s && ids.has(s.col)).slice(0, 3);
    out.filters = (Array.isArray(out.filters) ? out.filters : []).filter(f => f && ids.has(f.col));
    out.quick = cleanQuick(out.quick);
    return out;
  }

  // The quick filters (the same pills, ranges and boxes as the Applications panel):
  // {dimKey: [values]} for pills, {key: 'text'} for ranges / min / max / contains.
  function cleanQuick(q) {
    const out = {};
    if (!q || typeof q !== 'object') return out;
    Object.keys(q).slice(0, 200).forEach(k => {
      const v = q[k];
      if (Array.isArray(v)) { const list = [...new Set(v.map(String))].slice(0, 500); if (list.length) out[k] = list; }
      else if (v !== undefined && v !== null && String(v) !== '') out[k] = String(v).slice(0, 200);
    });
    return out;
  }
  const quickCount = q => Object.keys(q || {}).reduce((n, k) => n + (Array.isArray(q[k]) ? q[k].length : (q[k] ? 1 : 0)), 0);

  function starterLayout(env) {
    const cfg = blankLayout();
    // The option with the most fields is the marks sheet people mean (a 3-subject
    // marks option beats a one-field Viva or Remarks option); ties keep the order.
    const score = o => o.fields.filter(f => f.input_type === 'number').length * 100 + o.fields.length;
    const first = env.options.reduce((best, o) => (!best || score(o) > score(best) ? o : best), null);
    if (!first) return cfg;
    cfg.opts = [first.key];
    cfg.title = first.label || cfg.title;
    ['tracking_id', 'name'].forEach(key => {
      const col = env.idColumns.find(x => x.key === key);
      if (col) cfg.cols.push({ id: uid(), kind: 'id', key, label: col.label });
    });
    first.fields.forEach(f => cfg.cols.push(valueCol(first, f)));
    const numbers = cfg.cols.filter(c => c.kind === 'value' && c.type === 'number');
    if (numbers.length > 1) {
      cfg.cols.push({ id: uid(), kind: 'total', label: 'Total', total: { mode: 'sum', sum: numbers.map(c => c.id), items: [], sep: ' ', decimals: null, skipBlank: true } });
    }
    return mend(cfg, env);
  }

  function valueCol(opt, f) {
    return {
      id: uid(), kind: 'value', opt: opt.key, field: f.key, label: f.label || f.key,
      type: f.input_type === 'number' ? 'number' : 'text', max: Number.isFinite(f.max_marks) ? f.max_marks : null,
    };
  }

  // ── The sheet ─────────────────────────────────────────────────────────────

  function createSheet(host, bridge, env) {
    const S = {
      cfg: starterLayout(env), rows: [], base: [], view: [], page: 0, panel: '', saving: 0, layouts: env.layouts || [], layoutId: '', openId: '',
      memoCols: new Map(), mobile: false, errors: new Map(), fmt: '',
    };
    const $ = sel => host.querySelector(sel);
    const colById = id => S.cfg.cols.find(c => c.id === id);
    const idVal = (row, key) => {
      if (!(key in row.memo)) {
        let reader = S.memoCols.get(key);
        if (!reader) { reader = bridge.reader(key); S.memoCols.set(key, reader); }
        let v = '';
        try { v = reader(row.app); } catch (_) { v = ''; }
        row.memo[key] = String(v ?? '').trim();
      }
      return row.memo[key];
    };

    // Rows are built once from the candidates; computed values are cached on them.
    function buildRows() {
      S.rows = env.apps().map(app => ({ id: app.id, app, memo: {}, calc: {}, runs: {}, rank: {}, hay: null }));
      S.byId = new Map(S.rows.map(r => [String(r.id), r]));
      S.memoCols = new Map();
    }
    const dropCalc = row => { row.calc = {}; row.runs = {}; row.hay = null; };
    const visCols = () => S.cfg.cols.filter(c => !c.hide);
    // Column widths (pixels). Nothing set = automatic; once any column has a width the
    // grid uses a fixed layout and the others get a sensible default.
    const DEFAULT_W = c => (c.kind === 'value' ? 90 : c.kind === 'id' ? 150 : 110);
    const anyWidth = () => visCols().some(c => c.width);
    const widthOf = c => c.width || DEFAULT_W(c);
    // The serial-number column (Sl no.) has its own width, 42 px unless set.
    const rnW = () => S.cfg.serialW || 42;
    const rnStyle = () => (S.cfg.serialW ? ` style="width:${S.cfg.serialW}px;min-width:${S.cfg.serialW}px;max-width:${S.cfg.serialW}px"` : '');
    // The pieces of a combined cell when any piece has its own look, else null.
    const runsOf = (row, col) => { if (col.kind !== 'total') return null; cell(row, col); return row.runs[col.id] || null; };

    // ── Cell values ──

    function cell(row, col) {
      if (col.kind === 'id') return idVal(row, col.key);
      if (col.kind === 'value') {
        const v = ((row.app.scan_values || {})[col.opt] || {})[col.field];
        return v === undefined || v === null ? '' : String(v);
      }
      if (col.kind === 'rank') return row.rank[col.id] ?? '';
      if (col.id in row.calc) return row.calc[col.id];
      row.calc[col.id] = ''; // a total that points at itself ends here
      row.calc[col.id] = evalTotal(row, col);
      return row.calc[col.id];
    }

    // A total: the sum of chosen columns, a text joined from columns, custom
    // text and line breaks, or the joined text with the sum placed inside it.
    // "\\n" is a new line and the word none is no separator at all.
    const sepText = v => (String(v).trim().toLowerCase() === 'none' ? '' : String(v).replace(/\\n/g, '\n'));
    function evalTotal(row, col) {
      const t = col.total || {};
      const mode = t.mode || 'sum';
      let sum = '';
      if (mode !== 'concat') {
        let s = 0, n = 0;
        (t.sum || []).forEach(id => {
          const c = colById(id);
          if (!c || c.kind === 'rank' || c.id === col.id) return;
          const v = toNum(cell(row, c));
          if (!Number.isNaN(v)) { s += v; n++; }
        });
        sum = n ? round(s, t.decimals) : '';
      }
      if (mode === 'sum') return sum;
      const parts = [];
      row.runs[col.id] = null;
      (t.items || []).forEach(it => {
        if (it.kind === 'break') { parts.push({ v: '\n', brk: true }); return; }
        let v = '';
        if (it.kind === 'text') v = String(it.text ?? '');
        else if (it.kind === 'sum') v = sum === '' ? '' : show(sum);
        else {
          const c = colById(it.col);
          if (!c || c.id === col.id) return;
          v = show(cell(row, c));
        }
        if (it.kind !== 'text' && !v.trim() && t.skipBlank !== false) return;
        parts.push({ v, style: it.style, sep: sepText(it.sep !== undefined && it.sep !== null && it.sep !== '' ? it.sep : (t.sep ?? ' ')) });
      });
      let out = '', rich = false;
      const runs = [];
      parts.forEach((p, i) => {
        out += p.v;
        if (p.v !== '') runs.push({ text: p.v, style: p.style });
        if (hasStyle(p.style)) rich = true;
        const next = parts[i + 1];
        if (next && !p.brk && !next.brk) { out += p.sep; if (p.sep) runs.push({ text: p.sep }); }
      });
      if (rich) row.runs[col.id] = runs;
      return out;
    }

    // ── Filter, rank, search, sort ──

    const hasValue = row => S.cfg.cols.some(c => c.kind === 'value' && cell(row, c) !== '');
    const missesValue = row => S.cfg.cols.some(c => c.kind === 'value' && cell(row, c) === '');

    function passes(row, f) {
      const col = colById(f.col);
      if (!col) return true;
      const raw = String(cell(row, col) ?? '');
      const want = String(f.val ?? '').trim();
      if (f.op === 'empty') return raw.trim() === '';
      if (f.op === 'filled') return raw.trim() !== '';
      if (want === '') return true;
      if (f.op === 'contains') return raw.toLowerCase().includes(want.toLowerCase());
      const a = toNum(raw), b = toNum(want);
      const numeric = !Number.isNaN(a) && !Number.isNaN(b);
      const order = numeric ? (same(a, b) ? 0 : a < b ? -1 : 1) : raw.toLowerCase().localeCompare(want.toLowerCase(), undefined, { numeric: true });
      switch (f.op) {
        case 'eq': return order === 0;
        case 'ne': return order !== 0;
        case 'gt': return raw.trim() !== '' && order > 0;
        case 'ge': return raw.trim() !== '' && order >= 0;
        case 'lt': return raw.trim() !== '' && order < 0;
        case 'le': return raw.trim() !== '' && order <= 0;
        default: return true;
      }
    }

    function computeRanks(rows) {
      S.rows.forEach(r => { r.rank = {}; });
      S.cfg.cols.filter(c => c.kind === 'rank').forEach(rc => {
        const r = rc.rank || {};
        const by = colById(r.by);
        if (!by) return;
        const within = r.within ? colById(r.within) : null;
        const groups = new Map();
        rows.forEach(row => {
          const n = toNum(cell(row, by));
          if (Number.isNaN(n)) return;
          const key = within ? cell(row, within) : '';
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push({ row, n });
        });
        const high = r.dir !== 'asc';
        groups.forEach(list => {
          list.sort((x, y) => (high ? y.n - x.n : x.n - y.n));
          let place = 0, dense = 0, last = null;
          list.forEach((item, i) => {
            if (last === null || !same(item.n, last)) { place = i + 1; dense += 1; last = item.n; }
            item.row.rank[rc.id] = r.ties === 'dense' ? dense : r.ties === 'order' ? i + 1 : place;
          });
        });
      });
    }

    function haystack(row) {
      if (row.hay === null) {
        const parts = [];
        S.cfg.cols.forEach(c => { if (c.kind !== 'rank') parts.push(show(cell(row, c))); });
        row.hay = parts.join('\u0001').toLowerCase();
      }
      return row.hay;
    }

    function compare(a, b, sorts) {
      for (const s of sorts) {
        const col = colById(s.col);
        if (!col) continue;
        const x = cell(a, col), y = cell(b, col);
        const ex = String(x ?? '').trim() === '', ey = String(y ?? '').trim() === '';
        if (ex || ey) { if (ex && ey) continue; return ex ? 1 : -1; } // blanks always last
        const nx = toNum(x), ny = toNum(y);
        let d = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
        if (d === 0) continue;
        return s.dir === 'desc' ? -d : d;
      }
      return 0;
    }

    function recompute() {
      const cfg = S.cfg;
      const rankIds = new Set(cfg.cols.filter(c => c.kind === 'rank').map(c => c.id));
      const baseFilters = cfg.filters.filter(f => !rankIds.has(f.col));
      const rankFilters = cfg.filters.filter(f => rankIds.has(f.col));
      const quickPass = env.quickFilter && quickCount(cfg.quick) ? env.quickFilter(cfg.quick) : null;
      S.base = S.rows.filter(row => (!quickPass || quickPass(row.app))
        && (cfg.scope === 'with' ? hasValue(row) : cfg.scope === 'missing' ? missesValue(row) : true)
        && baseFilters.every(f => passes(row, f)));
      computeRanks(S.base);
      // Every word must appear somewhere in the row; "words in quotes" must appear together in one cell.
      const words = [...cfg.search.toLowerCase().matchAll(/"([^"]+)"|(\S+)/g)].map(m => (m[1] || m[2]).trim()).filter(Boolean);
      let view = S.base.filter(row => rankFilters.every(f => passes(row, f)) && (!words.length || words.every(w => haystack(row).includes(w))));
      const sorts = cfg.sort.filter(s => colById(s.col));
      if (sorts.length) view = view.slice().sort((a, b) => compare(a, b, sorts));
      S.view = view;
      const pages = Math.max(1, Math.ceil(view.length / pageSize()));
      if (S.page >= pages) S.page = pages - 1;
      if (S.page < 0) S.page = 0;
    }
    const pageSize = () => (S.cfg.pageSize > 0 ? S.cfg.pageSize : 1e9);

    // After an edit the totals and ranks move but the rows stay where they are.
    function refreshDerived() {
      computeRanks(S.base);
      patchCalcCells();
    }

    // ── Saving a mark ──

    // Cells are saved one row at a time and in order, so two quick edits to the
    // same candidate never overwrite each other on the server.
    let queue = Promise.resolve();
    function save(changes) {
      // changes: [{ row, col, value }]
      const bad = [];
      const groups = new Map();
      changes.forEach(ch => {
        let v = String(ch.value ?? '').trim();
        const col = ch.col;
        if (col.type === 'number' && v !== '') {
          const n = toNum(v);
          if (Number.isNaN(n)) { bad.push({ ...ch, message: 'Type a number.' }); return; }
          if (n < 0 || (col.max !== null && n > col.max)) { bad.push({ ...ch, message: `Must be between 0 and ${col.max ?? '…'}.` }); return; }
          v = String(n);
        }
        if (cell(ch.row, col) === v) return;
        const key = ch.row.id + '|' + col.opt;
        if (!groups.has(key)) groups.set(key, { row: ch.row, opt: col.opt, set: {}, clear: [], cols: [] });
        const g = groups.get(key);
        if (v === '') g.clear.push(col.field); else g.set[col.field] = v;
        g.cols.push(col);
      });
      bad.forEach(b => markCell(b.row.id, b.col.id, 'err', b.message));
      if (!groups.size) return Promise.resolve(bad.length === 0);
      const jobs = [...groups.values()];
      jobs.forEach(g => g.cols.forEach(c => markCell(g.row.id, c.id, 'saving')));
      S.saving += jobs.length;
      setStatus();
      const run = async () => {
        for (const g of jobs) {
          try {
            await bridge.save({ id: g.row.id, option: g.opt, set: g.set, clear: g.clear });
            const sv = { ...(g.row.app.scan_values || {}) };
            const next = { ...(sv[g.opt] || {}), ...g.set };
            g.clear.forEach(k => { delete next[k]; });
            if (Object.keys(next).length) sv[g.opt] = next; else delete sv[g.opt];
            g.row.app.scan_values = sv;
            dropCalc(g.row);
            g.cols.forEach(c => markCell(g.row.id, c.id, 'ok'));
          } catch (e) {
            g.cols.forEach(c => { setInput(g.row.id, c.id, cell(g.row, c)); markCell(g.row.id, c.id, 'err', e.message || 'Could not save'); });
          }
          S.saving -= 1;
        }
        refreshDerived();
        setStatus();
      };
      const done = queue.then(run);
      queue = done.catch(() => {});
      return done.then(() => bad.length === 0);
    }

    function setInput(rowId, colId, value) {
      const el = host.querySelector(`input[data-r="${rowId}"][data-c="${colId}"]`);
      if (el) el.value = value;
    }
    function markCell(rowId, colId, state, message) {
      const el = host.querySelector(`input[data-r="${rowId}"][data-c="${colId}"]`);
      if (!el) return;
      el.classList.remove('saving', 'err', 'ok');
      el.classList.add(state);
      el.title = message || '';
      if (state === 'ok') setTimeout(() => el.classList.remove('ok'), 900);
      if (state === 'err') bridge.toast(message || 'Could not save', 'error');
    }
    function setStatus() {
      const el = $('[data-status]');
      if (el) el.textContent = S.saving ? `Saving ${S.saving}…` : '';
    }

    // ── Page lines, export model ──

    // The filters that are on, as [{label, text}] ("Class" → "Six, Seven"), for the
    // {filters} and {filter:Class} words in a page line.
    function filterItems() {
      const q = S.cfg.quick || {}, info = env.dims ? env.dims() : null;
      const items = [];
      const dimLabel = k => { const d = info && info.dims.find(x => x.key === k); return d ? d.label : k; };
      const valLabel = (k, v) => { const d = info && info.dims.find(x => x.key === k); const x = d && d.values.find(y => y.v === v); return x ? x.label : v; };
      Object.keys(q).forEach(k => { if (Array.isArray(q[k])) items.push({ label: dimLabel(k), text: q[k].map(v => valLabel(k, v)).join(', ') }); });
      const range = (label, from, to) => { if (from || to) items.push({ label, text: from && to ? `${from} to ${to}` : from ? `from ${from}` : `up to ${to}` }); };
      range('Scanned', q.scanFrom, q.scanTo);
      ((info && info.scans) || []).forEach(x => range(x.label + ' scanned', q[x.key + ':from'], q[x.key + ':to']));
      ((info && info.forms) || []).forEach(f => {
        if (f.number) range(f.label, q[f.key + ':min'], q[f.key + ':max']);
        else if (q[f.key + ':contains']) items.push({ label: f.label, text: 'contains ' + q[f.key + ':contains'] });
      });
      S.cfg.filters.forEach(f => {
        const col = colById(f.col);
        if (!col) return;
        const op = (OPS.find(o => o[0] === f.op) || [, f.op])[1];
        items.push({ label: col.label, text: f.op === 'empty' || f.op === 'filled' ? op : `${op} ${f.val ?? ''}`.trim() });
      });
      if (S.cfg.scope === 'with') items.push({ label: 'Rows', text: 'only candidates with marks' });
      if (S.cfg.scope === 'missing') items.push({ label: 'Rows', text: 'only candidates missing a mark' });
      return items;
    }

    const tokens = text => String(text ?? '')
      .replace(/\{filters\}/gi, () => filterItems().map(i => `${i.label}: ${i.text}`).join(' · '))
      .replace(/\{filter:([^}]+)\}/gi, (_, name) => filterItems().filter(i => i.label.toLowerCase() === name.trim().toLowerCase()).map(i => i.text).join(', '))
      .replace(/\{circular\}/gi, bridge.circularName() || '')
      .replace(/\{date\}/gi, new Date().toLocaleDateString('en-GB'))
      .replace(/\{rows\}/gi, String(S.view.length))
      .replace(/\{title\}/gi, S.cfg.title || '');

    // Lines that are not repeated sit once above the table; repeated lines are
    // the top of every page, followed by the column headings.
    function lineSets() {
      const lines = S.cfg.lines.filter(l => String(l.text).trim() !== '').map(l => ({ ...l, text: tokens(l.text) }));
      return { once: lines.filter(l => !l.repeat), repeat: lines.filter(l => l.repeat) };
    }

    function model() {
      const cols = visCols();
      const rows = S.view.map((row, i) => ({
        serial: i + 1,
        cells: cols.map(c => {
          const v = cell(row, c);
          const numeric = (c.kind === 'value' && c.type === 'number') || (c.kind === 'total' && typeof v === 'number') || c.kind === 'rank';
          const n = numeric ? toNum(v) : NaN;
          return { text: show(v), num: numeric && !Number.isNaN(n) && String(v).trim() !== '' ? n : null, runs: runsOf(row, c) };
        }),
      }));
      return { cols, rows, ...lineSets(), serial: S.cfg.serial, serialW: S.cfg.serialW || 0, title: S.cfg.title, style: normStyle(S.cfg.style) };
    }

    // Every font in use, so the online ones can be loaded for the preview and the PDF.
    function usedFonts() {
      const set = new Set();
      const add = st => { const f = normStyle(st).font; if (f) set.add(f); };
      add(S.cfg.style);
      S.cfg.cols.forEach(c => { add(c.style); if (c.total) (c.total.items || []).forEach(it => add(it.style)); });
      S.cfg.lines.forEach(l => add(l.style));
      return set;
    }

    // ── Exports ──

    const fileStem = () => (String(S.cfg.title || 'marks_sheet').trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'marks_sheet') + '_' + new Date().toISOString().slice(0, 10);

    function download(name, type, data) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }

    function exportCsv() {
      const m = model();
      if (!m.rows.length) { bridge.toast('No rows to export', 'error'); return; }
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const out = [];
      [...m.once, ...m.repeat].forEach(l => out.push(q(l.text)));
      if (out.length) out.push('');
      out.push([...(m.serial ? ['SL'] : []), ...m.cols.map(c => c.label)].map(q).join(','));
      m.rows.forEach(r => out.push([...(m.serial ? [r.serial] : []), ...r.cells.map(c => (c.num !== null ? c.num : c.text))].map(q).join(',')));
      download(fileStem() + '.csv', 'text/csv;charset=utf-8', '﻿' + out.join('\r\n'));
    }

    const xlFont = st => {
      const t = normStyle(st), f = {};
      if (t.font) f.name = t.font;
      if (t.size) f.sz = t.size;
      if (t.bold) f.bold = true;
      if (t.italic) f.italic = true;
      if (t.underline) f.underline = true;
      if (t.color) f.color = { rgb: t.color.slice(1).toUpperCase() };
      return f;
    };
    const JSZIP_URL = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
    const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    // The pieces of a combined cell, written the way Excel keeps rich text. A run
    // that has no properties would fall back to Calibri 11, so each carries its full look.
    const runsXml = (runs, base) => runs.map(r => {
      const t = mergeStyle(base, r.style);
      const pr = `<rFont val="${escXml(t.font || 'Calibri')}"/>${t.bold ? '<b/>' : ''}${t.italic ? '<i/>' : ''}${t.underline ? '<u/>' : ''}<sz val="${t.size || 11}"/>${t.color ? `<color rgb="FF${t.color.slice(1).toUpperCase()}"/>` : ''}`;
      return `<r><rPr>${pr}</rPr><t xml:space="preserve">${escXml(r.text)}</t></r>`;
    }).join('');

    async function exportExcel() {
      const m = model();
      if (!m.rows.length) { bridge.toast('No rows to export', 'error'); return; }
      try { await bridge.ensureXlsx(); } catch (e) { bridge.toast(e.message || 'Could not load the Excel writer', 'error'); return; }
      let zipOk = false;
      if (m.rows.some(r => r.cells.some(c => c.runs))) {
        try { await loadScriptOnce(JSZIP_URL, () => window.JSZip); zipOk = true; }
        catch (e) { bridge.toast('The look of the pieces inside combined cells could not be added to the Excel file. The text is there.', 'error'); }
      }
      const X = window.XLSX;
      const width = m.cols.length + (m.serial ? 1 : 0);
      const aoa = [], plain = [], sizes = [], merges = [], styles = new Map(), rich = [];
      const thin = { style: 'thin', color: { rgb: '94A3B8' } };
      const box = { top: thin, bottom: thin, left: thin, right: thin };
      const put = (r, c, st) => styles.set(r + ':' + c, st);
      const push = (values, texts, size) => { aoa.push(values); plain.push(texts || values); sizes.push(size || 11); };
      const addLine = l => {
        const r = aoa.length;
        const kindSize = l.kind === 'header' ? 16 : l.kind === 'subheader' ? 12 : 10;
        const look = mergeStyle({ font: m.style.font, size: kindSize, bold: l.kind !== 'text' }, l.style);
        push([l.text, ...Array(width - 1).fill('')], null, look.size || kindSize);
        if (width > 1) merges.push({ s: { r, c: 0 }, e: { r, c: width - 1 } });
        put(r, 0, { font: xlFont(look), alignment: { horizontal: l.align || 'center', vertical: 'center', wrapText: true } });
        return r;
      };
      m.once.forEach(addLine);
      const repeatFrom = aoa.length;
      m.repeat.forEach(addLine);
      const headRow = aoa.length;
      push([...(m.serial ? ['SL'] : []), ...m.cols.map(c => c.label)], null, m.style.size || 11);
      for (let c = 0; c < width; c++) put(headRow, c, { font: { ...xlFont({ font: m.style.font, size: m.style.size }), bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E293B' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: box });
      const first = aoa.length;
      const colLook = m.cols.map(c => mergeStyle(m.style, c.style));
      const colSize = m.cols.map((c, i) => Math.max(colLook[i].size || 11, ...((c.total && c.total.items) || []).map(it => normStyle(it.style).size || 0)));
      m.rows.forEach((r, i) => {
        const row = aoa.length;
        const values = [], texts = [];
        if (m.serial) { values.push(r.serial); texts.push(r.serial); }
        r.cells.forEach((cellData, k) => {
          const text = cellData.num !== null ? cellData.num : cellData.text;
          texts.push(text);
          if (cellData.runs && zipOk) { values.push(`__RICH_${rich.length}__`); rich.push({ runs: cellData.runs, base: colLook[k] }); }
          else values.push(text);
        });
        let rowSize = 11;
        r.cells.forEach((cellData, k) => { rowSize = Math.max(rowSize, colSize[k]); });
        push(values, texts, rowSize);
        values.forEach((v, c) => {
          const k = c - (m.serial ? 1 : 0);
          const numeric = typeof texts[c] === 'number';
          const col = k >= 0 ? m.cols[k] : null;
          const font = xlFont(k >= 0 ? colLook[k] : { font: m.style.font, size: m.style.size });
          if (col && col.kind === 'total' && col.total && col.total.mode !== 'concat' && !font.bold) font.bold = true;
          put(row, c, { border: box, alignment: { vertical: 'top', wrapText: true, horizontal: numeric || (m.serial && c === 0) ? 'center' : 'left' }, fill: i % 2 ? { fgColor: { rgb: 'F8FAFC' } } : undefined, font: Object.keys(font).length ? font : undefined });
        });
      });
      const ws = X.utils.aoa_to_sheet(aoa);
      styles.forEach((st, key) => {
        const [r, c] = key.split(':').map(Number);
        const ref = X.utils.encode_cell({ r, c });
        if (!ws[ref]) ws[ref] = { t: 's', v: '' };
        ws[ref].s = st;
      });
      ws['!merges'] = merges;
      ws['!cols'] = Array.from({ length: width }, (_, c) => {
        let w = 6;
        for (let r = headRow; r < Math.min(plain.length, headRow + 400); r++) {
          const v = String(plain[r][c] ?? '');
          w = Math.max(w, ...v.split('\n').map(part => part.length + 2));
        }
        const k = c - (m.serial ? 1 : 0);
        if (k < 0 && m.serialW) return { wch: Math.max(3, Math.round(m.serialW / 7)) };
        if (k >= 0 && m.cols[k] && m.cols[k].width) return { wch: Math.max(4, Math.round(m.cols[k].width / 7)) };   // a width set on the column wins (about 7 px per character)
        return { wch: Math.min(60, Math.round(w * (k >= 0 ? colSize[k] : 11) / 11)) };
      });
      ws['!rows'] = plain.map((row, r) => ({ hpt: r >= first ? Math.max(1, ...row.map(v => String(v ?? '').split('\n').length)) * Math.max(15, sizes[r] * 1.35) : r === headRow ? 22 : Math.max(20, sizes[r] * 1.5) }));
      ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: headRow, c: 0 }, e: { r: aoa.length - 1, c: width - 1 } }) };
      const book = X.utils.book_new();
      const sheetName = (String(S.cfg.title || 'Marks').replace(/[\/\\?*\[\]:]/g, ' ').trim().slice(0, 31)) || 'Marks';
      X.utils.book_append_sheet(book, ws, sheetName);
      // The lines marked "repeat" and the column headings print at the top of every page.
      book.Workbook = { Names: [{ Name: '_xlnm.Print_Titles', Ref: `'${sheetName.replace(/'/g, "''")}'!$${repeatFrom + 1}:$${headRow + 1}`, Sheet: 0 }] };
      if (!rich.length) { X.writeFile(book, fileStem() + '.xlsx'); return; }
      try {
        const out = X.write(book, { bookType: 'xlsx', type: 'array', bookSST: true });
        const zip = await window.JSZip.loadAsync(out);
        let sst = await zip.file('xl/sharedStrings.xml').async('string');
        sst = sst.replace(/<si><t[^>]*>__RICH_(\d+)__<\/t><\/si>/g, (all, n) => (rich[Number(n)] ? `<si>${runsXml(rich[Number(n)].runs, rich[Number(n)].base)}</si>` : all));
        zip.file('xl/sharedStrings.xml', sst);
        const blob = await zip.generateAsync({ type: 'blob', mimeType: XLSX_MIME });
        download(fileStem() + '.xlsx', XLSX_MIME, blob);
      } catch (e) {
        bridge.toast('Could not add the look of the combined cells (' + ((e && e.message) || 'error') + '). Exporting plain text.', 'error');
        const plainBook = X.utils.book_new();
        aoa.forEach((row, r) => row.forEach((v, c) => { if (typeof v === 'string' && /^__RICH_\d+__$/.test(v)) { const ref = X.utils.encode_cell({ r, c }); ws[ref].v = String(plain[r][c] ?? ''); } }));
        X.utils.book_append_sheet(plainBook, ws, sheetName);
        plainBook.Workbook = book.Workbook;
        X.writeFile(plainBook, fileStem() + '.xlsx');
      }
    }

    function printPdf() {
      const m = model();
      if (!m.rows.length) { bridge.toast('No rows to print', 'error'); return; }
      const line = l => `<div class="ln ${l.kind}" style="text-align:${esc(l.align || 'center')};${esc(cssOf(l.style))}">${esc(l.text).replace(/\n/g, '<br>')}</div>`;
      const width = m.cols.length + (m.serial ? 1 : 0);
      const numericCol = m.cols.map(c => c.kind === 'rank' || (c.kind === 'total' && c.total && c.total.mode !== 'concat') || (c.kind === 'value' && c.type === 'number'));
      const fonts = [...usedFonts()];
      const links = fonts.filter(webFontUrl).map(f => `<link rel="stylesheet" href="${webFontUrl(f)}">`).join('');
      const body = `${links}
        <div class="first">${m.once.map(line).join('')}</div>
        <table>
          <thead>
            ${m.repeat.map(l => `<tr class="rep"><td colspan="${width}">${line(l)}</td></tr>`).join('')}
            <tr class="cols">${m.serial ? `<th class="c"${m.serialW ? ` style="width:${m.serialW}px"` : ''}>SL</th>` : ''}${m.cols.map(c => `<th${c.width ? ` style="width:${c.width}px"` : ''}>${esc(c.label)}</th>`).join('')}</tr>
          </thead>
          <tbody>${m.rows.map(r => `<tr>${m.serial ? `<td class="c">${r.serial}</td>` : ''}${r.cells.map((c, i) => `<td class="${numericCol[i] ? 'c' : ''}"${styleAttr(m.cols[i].style)}>${c.runs ? runsHtml(c.runs) : esc(c.text).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>`;
      const css = `@page { size: ${S.cfg.paper || 'A4'} ${S.cfg.orient === 'portrait' ? 'portrait' : 'landscape'}; margin: 10mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 8pt; color: #64748b; } }
        body { font-size: 9.5pt; ${cssOf(m.style)} }
        table { width: 100%; border-collapse: collapse; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td { border: 1px solid #94a3b8; padding: 3px 6px; vertical-align: top; text-align: left; }
        td.c, th.c { text-align: center; }
        th { background: #1e293b; color: #fff; font-size: .9em; }
        tr.rep td { border: 0; padding: 0; }
        .ln { padding: 1px 0; white-space: normal; }
        .ln.header { font-size: 15pt; font-weight: 800; }
        .ln.subheader { font-size: 11.5pt; font-weight: 700; }
        .ln.text { font-size: 9.5pt; }
        .first { margin-bottom: 4px; }`;
      bridge.print(m.title || 'Marks sheet', body, css, { fonts });
    }

    // ── Drawing ───────────────────────────────────────────────────────────

    const kindClass = c => 'ms-k-' + c.kind;
    const rankIds = () => new Set(S.cfg.cols.filter(c => c.kind === 'rank').map(c => c.id));

    function colHeading(c) {
      const sort = S.cfg.sort.find(s => s.col === c.id);
      return `<th class="${kindClass(c)}" data-sortcol="${c.id}" title="Click to sort · drag the right edge to resize">${esc(c.label)}${sort ? `<span class="ms-sortmark">${sort.dir === 'desc' ? '▼' : '▲'}</span>` : ''}${c.kind === 'value' && c.max !== null ? `<small>/${esc(c.max)}</small>` : ''}<span class="ms-rz" data-rz="${c.id}" title="Drag to resize"></span></th>`;
    }

    function inputFor(row, c, extra) {
      const v = cell(row, c);
      return `<input class="ms-in" data-r="${row.id}" data-c="${c.id}" value="${esc(v)}" ${c.type === 'number' ? (window.matchMedia('(pointer: coarse)').matches || S.mobile ? 'type="number" inputmode="decimal" step="any"' : 'inputmode="decimal"') : ''} autocomplete="off" spellcheck="false"${styleAttr(c.style)} ${extra || ''}>`;
    }
    const calcText = v => esc(show(v)).replace(/\n/g, '<br>');
    // What a total / combined / rank cell shows: the pieces with their own look, or the text.
    const cellHtml = (row, c) => { const runs = runsOf(row, c); return runs ? runsHtml(runs) : calcText(cell(row, c)); };

    function linesHtml() {
      const { once, repeat } = lineSets();
      const one = l => `<div class="ms-ln ${l.kind}" style="text-align:${esc(l.align || 'center')};${esc(cssOf(l.style))}">${calcText(l.text)}${l.repeat ? '<span class="ms-rep" title="Repeats on every page">↻</span>' : ''}</div>`;
      const all = [...once, ...repeat];
      return all.length ? `<div class="ms-lines"${styleAttr(S.cfg.style)}>${all.map(one).join('')}</div>` : '';
    }

    function gridHtml() {
      const cols = visCols();
      const start = S.page * pageSize();
      const slice = S.view.slice(start, start + pageSize());
      if (!cols.length) return '<p class="ms-empty">Open <b>Columns</b> and choose what to show.</p>';
      if (S.mobile) {
        return `<div class="ms-cards"${styleAttr(S.cfg.style)}>${slice.map((row, i) => {
          const ids = cols.filter(c => c.kind === 'id').map(c => `<div class="ms-cid"><span>${esc(c.label)}</span><em class="ms-cidv"${styleAttr(c.style)}>${esc(idVal(row, c.key) || '—')}</em></div>`).join('');
          const vals = cols.filter(c => c.kind === 'value').map(c => `<label class="ms-cv"><span>${esc(c.label)}${c.max !== null ? ` <small>/${esc(c.max)}</small>` : ''}</span>${inputFor(row, c)}</label>`).join('');
          const calcs = cols.filter(c => c.kind === 'total' || c.kind === 'rank').map(c => `<div class="ms-cc"><span>${esc(c.label)}</span><b data-calc="${row.id}:${c.id}"${styleAttr(c.style)}>${cellHtml(row, c)}</b></div>`).join('');
          return `<div class="ms-card"><div class="ms-card-head"><b>${start + i + 1}</b><div>${ids}</div>${env.history ? `<button type="button" class="ms-hbtn" data-hist="${row.id}">History</button>` : ''}</div>${vals ? `<div class="ms-cvals">${vals}</div>` : ''}${calcs ? `<div class="ms-ccalcs">${calcs}</div>` : ''}</div>`;
        }).join('') || '<p class="ms-empty">No rows match.</p>'}</div>`;
      }
      const fixed = anyWidth();
      const colgroup = fixed ? `<colgroup><col style="width:${rnW()}px">${cols.map(c => `<col style="width:${widthOf(c)}px">`).join('')}</colgroup>` : '';
      const tableW = fixed ? ` style="table-layout:fixed;min-width:0;width:${rnW() + cols.reduce((n, c) => n + widthOf(c), 0)}px"` : '';
      return `<div class="ms-wrap"${styleAttr(S.cfg.style)}><table class="ms-grid${fixed ? ' ms-fx' : ''}"${tableW}>${colgroup}<thead><tr><th class="ms-corner"${rnStyle()} title="Serial number · drag the right edge to resize">SL<span class="ms-rz" data-rz="__sl" title="Drag to resize"></span></th>${cols.map(colHeading).join('')}</tr></thead>
        <tbody>${slice.map((row, i) => `<tr data-row="${row.id}"><th class="ms-rn"${rnStyle()}${env.history ? ` data-hist="${row.id}" title="Who entered what, and when"` : ''}>${start + i + 1}</th>${cols.map(c => {
          if (c.kind === 'value') return `<td class="ms-e ${c.type === 'number' ? 'num' : ''}">${inputFor(row, c)}</td>`;
          if (c.kind === 'id') return `<td class="${kindClass(c)}"${styleAttr(c.style)}>${esc(idVal(row, c.key))}</td>`;
          return `<td class="${kindClass(c)} ${c.kind === 'rank' || typeof cell(row, c) === 'number' ? 'num' : ''}" data-calc="${row.id}:${c.id}"${styleAttr(c.style)}>${cellHtml(row, c)}</td>`;
        }).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}" class="ms-empty">No rows match.</td></tr>`}</tbody></table></div>`;
    }

    function pagerHtml() {
      const total = S.view.length;
      const pages = Math.max(1, Math.ceil(total / pageSize()));
      const from = total ? S.page * pageSize() + 1 : 0;
      const to = Math.min(total, (S.page + 1) * pageSize());
      return `<div class="ms-pager"><span>${total ? `${from}–${to} of ${total}` : '0 rows'}${S.base.length !== S.rows.length ? ` <em>(${S.rows.length} candidates)</em>` : ''}</span>
        <span class="ms-pg"><button type="button" data-act="prev" ${S.page <= 0 ? 'disabled' : ''}>‹ Prev</button><b>${S.page + 1} / ${pages}</b><button type="button" data-act="next" ${S.page >= pages - 1 ? 'disabled' : ''}>Next ›</button></span>
        <label>Rows per page <select data-pagesize>${[25, 50, 100, 200, 0].map(n => `<option value="${n}" ${S.cfg.pageSize === n ? 'selected' : ''}>${n || 'All'}</option>`).join('')}</select></label></div>`;
    }

    // Replaces only the grid and the pager (typing in the toolbar keeps its focus).
    function drawGrid() {
      const g = $('[data-grid]');
      loadWebFonts([...usedFonts()]);
      const restore = keepScroll();
      if (g) g.innerHTML = linesHtml() + gridHtml();
      host.querySelectorAll('[data-pagers], [data-pagers2]').forEach(p => { p.innerHTML = pagerHtml(); });
      const c = $('[data-count]');
      if (c) c.textContent = `${S.view.length} of ${S.rows.length}`;
      const f = $('[data-filtercount]');
      if (f) { const n = S.cfg.filters.length + (S.cfg.scope !== 'all' ? 1 : 0) + quickCount(S.cfg.quick); f.textContent = n ? String(n) : ''; f.classList.toggle('on', !!n); }
      host.querySelectorAll('[data-sortbtn]').forEach(b => b.classList.toggle('on', S.cfg.sort.length > 0));
      restore();
    }

    function patchCalcCells() {
      host.querySelectorAll('[data-calc]').forEach(el => {
        const [rowId, colId] = el.dataset.calc.split(':');
        const row = S.byId.get(rowId);
        const col = colById(colId);
        if (!row || !col) return;
        el.innerHTML = cellHtml(row, col);
      });
    }

    // ── The panels above the sheet ──

    const optionList = () => env.options.map(o => `<label class="ms-chk"><input type="checkbox" data-opt="${esc(o.key)}" ${S.cfg.opts.includes(o.key) ? 'checked' : ''}> ${esc(o.label)} <small>(${o.fields.length} field${o.fields.length === 1 ? '' : 's'})</small></label>`).join('') || '<p class="ms-hint">No scan option with fields (marks) exists in this circular yet.</p>';

    // The identification choices, in the groups the page gives them.
    function idOptions(used) {
      const groups = [];
      env.idColumns.filter(x => !used.has(x.key)).forEach(x => {
        const name = x.group || '';
        let g = groups.find(y => y.name === name);
        if (!g) { g = { name, items: [] }; groups.push(g); }
        g.items.push(x);
      });
      const opt = x => `<option value="${esc(x.key)}">${esc(x.label)}</option>`;
      return groups.map(g => (g.name ? `<optgroup label="${esc(g.name)}">${g.items.map(opt).join('')}</optgroup>` : g.items.map(opt).join(''))).join('');
    }

    // ── Looks: font, size, bold, italic, underline, colour ──
    function styleHolder(target) {
      const [kind, a, b] = String(target || '').split(':');
      if (kind === 'sheet') return S.cfg;
      if (kind === 'col') return colById(a);
      if (kind === 'line') return S.cfg.lines[parseInt(a, 10)];
      if (kind === 'item') { const c = colById(a); return c && c.total && c.total.items[parseInt(b, 10)]; }
      return null;
    }
    function styleEditor(target, { basic = false } = {}) {
      const h = styleHolder(target);
      if (!h) return '';
      const st = normStyle(h.style);
      const tog = (prop, label, title) => `<button type="button" class="ms-tg ${st[prop] ? 'on' : ''}" data-sttoggle="${prop}" aria-pressed="${!!st[prop]}" title="${title}">${label}</button>`;
      return `<div class="ms-fmt" data-fmt="${esc(target)}">
        <select data-stfont aria-label="Font">${FONTS.map(([v, w]) => `<option value="${esc(v)}" ${(st.font || '') === v ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>
        <input type="number" data-stsize min="6" max="72" step="0.5" value="${st.size ?? ''}" placeholder="Size (pt)" aria-label="Size in points">
        ${basic ? '' : `${tog('bold', '<b>B</b>', 'Bold')}${tog('italic', '<i>I</i>', 'Italic')}${tog('underline', '<u>U</u>', 'Underline')}
        <input type="color" data-stcolor value="${st.color || '#000000'}" aria-label="Colour" title="Colour">${st.color ? '<button type="button" data-stnocolor>No colour</button>' : ''}`}
        <button type="button" data-streset>Reset</button></div>`;
    }
    function setStyle(target, prop, value) {
      const h = styleHolder(target);
      if (!h) return;
      const st = { ...(h.style || {}) };
      if (value === '' || value === false || value === null || value === undefined) delete st[prop]; else st[prop] = value;
      const clean = normStyle(st);
      if (Object.keys(clean).length) h.style = clean; else delete h.style;
      changed({ panel: true });
    }
    function addCombined() {
      const ids = S.cfg.cols.filter(c => c.kind === 'id').slice(0, 2);
      const items = [];
      ids.forEach((c, i) => { if (i) items.push({ kind: 'break' }); items.push({ kind: 'col', col: c.id }); });
      const col = { id: uid(), kind: 'total', label: 'Combined', total: { mode: 'concat', sum: [], items, sep: ' ', decimals: null, skipBlank: true } };
      S.cfg.cols.push(col);
      S.editing = col.id;
      S.panel = 'columns';
      changed({ panel: true });
    }

    function columnsPanel() {
      const cols = S.cfg.cols;
      const used = new Set(cols.filter(c => c.kind === 'id').map(c => c.key));
      const haveValue = new Set(cols.filter(c => c.kind === 'value').map(c => c.opt + '|' + c.field));
      const missing = env.options.filter(o => S.cfg.opts.includes(o.key)).flatMap(o => o.fields.filter(f => !haveValue.has(o.key + '|' + f.key)).map(f => ({ o, f })));
      const row = (c, i) => `<div class="ms-crow ${kindClass(c)}" data-col="${c.id}">
          <span class="ms-badge">${kindLabel(c)}${c.hide ? ' · hidden' : ''}</span>
          <input data-label="${c.id}" value="${esc(c.label)}" aria-label="Column name">
          <span class="ms-mv"><button type="button" data-colmove="${i}:-1" ${i === 0 ? 'disabled' : ''} title="Move left">↑</button><button type="button" data-colmove="${i}:1" ${i === cols.length - 1 ? 'disabled' : ''} title="Move right">↓</button>
          ${c.kind === 'total' || c.kind === 'rank' ? `<button type="button" data-coledit="${c.id}" class="${S.editing === c.id ? 'on' : ''}">Set up</button>` : ''}
          ${S.mobile ? '' : `<input type="number" class="ms-w" data-colw="${c.id}" min="30" max="800" step="5" value="${c.width || ''}" placeholder="auto" title="Column width in pixels. Empty = automatic. You can also drag the right edge of the column heading." aria-label="Column width in pixels">`}
          <button type="button" data-colfmt="${c.id}" class="${S.fmt === 'col:' + c.id ? 'on' : ''}" title="Font, size, bold, italic, underline and colour for this column">Format</button>
          <button type="button" data-colhide="${c.id}" class="${c.hide ? 'on' : ''}" title="Hide from the sheet and the exports; the column can still be used inside a combined column, sort, filter and search">${c.hide ? 'Show' : 'Hide'}</button>
          <button type="button" data-colremove="${c.id}" title="Remove" class="x">×</button></span>
          ${S.fmt === 'col:' + c.id ? `<div class="ms-edit">${styleEditor('col:' + c.id)}</div>` : ''}
          ${S.editing === c.id ? (c.kind === 'total' ? totalEditor(c) : rankEditor(c)) : ''}
        </div>`;
      return `<div class="ms-panel">
        ${env.options.length > 1 ? '' : `<p class="ms-h">Marks come from</p><div class="ms-chks">${optionList()}</div>`}
        <p class="ms-h">Columns, left to right</p>
        ${S.mobile ? '' : `<div class="ms-crow"><span class="ms-badge">Serial</span><span class="ms-slname">Sl no. column</span><span class="ms-mv"><input type="number" class="ms-w" data-slw min="24" max="300" step="2" value="${S.cfg.serialW || ''}" placeholder="auto" title="Width of the Sl no. column in pixels. Empty = 42. You can also drag the right edge of the SL heading." aria-label="Sl no. column width in pixels"></span></div>`}
        <div class="ms-clist">${cols.map(row).join('') || '<p class="ms-hint">No columns yet.</p>'}</div>
        ${cols.length && !S.mobile ? `<p class="ms-hint">Width: type pixels in the box on each column, including Sl no. (empty = automatic) or drag the right edge of a column heading in the sheet. <button type="button" data-colwreset ${cols.some(x => x.width) || S.cfg.serialW ? '' : 'disabled'}>Reset all widths</button></p>` : ''}
        <div class="ms-adds">
          <select data-addid><option value="">+ Identification column…</option>${idOptions(used)}</select>
          ${missing.length ? `<select data-addvalue><option value="">+ Marks column…</option>${missing.map(({ o, f }, k) => `<option value="${k}">${esc(f.label || f.key)}${S.cfg.opts.length > 1 ? ' · ' + esc(o.label) : ''}</option>`).join('')}</select>` : ''}
          <button type="button" data-addtotal>+ Total column</button>
          <button type="button" data-addcombined title="Put several columns and your own text in one column, with separators, line breaks and a look for each part">+ Combined column</button>
          <label class="ms-chk"><input type="checkbox" data-serial ${S.cfg.serial ? 'checked' : ''}> Serial number column in the exports</label>
        </div></div>`;
    }

    const colChoices = (selected, { allowRank = false, none = '' } = {}) => `${none ? `<option value="">${esc(none)}</option>` : ''}${S.cfg.cols.filter(c => allowRank || c.kind !== 'rank').map(c => `<option value="${c.id}" ${selected === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}`;

    function totalEditor(col) {
      const t = col.total = col.total || { mode: 'sum', sum: [], items: [], sep: ' ', decimals: null, skipBlank: true };
      const addable = S.cfg.cols.filter(c => c.id !== col.id && c.kind !== 'rank');
      const itemRow = (it, i) => `<div class="ms-item" data-item="${i}">
          <span class="ms-chip ${it.kind}">${it.kind === 'col' ? 'Column' : it.kind === 'text' ? 'Text' : it.kind === 'sum' ? 'Sum' : 'Line break'}</span>
          ${it.kind === 'col' ? `<select data-itemcol="${i}">${colChoices(it.col)}</select>` : ''}
          ${it.kind === 'text' ? `<input data-itemtext="${i}" value="${esc(it.text)}" placeholder="Words to show">` : ''}
          ${it.kind === 'sum' ? '<span class="ms-hint">the total of the added columns</span>' : ''}
          ${it.kind !== 'break' ? `<input class="ms-sep" data-itemsep="${i}" value="${esc(it.sep ?? '')}" placeholder="after: ${esc(String(t.sep ?? ' ').replace(/\n/g, '↵'))}" title="Separator after this item (blank = the default separator; \\n = new line; none = nothing)">` : ''}
          <span class="ms-mv">${it.kind !== 'break' ? `<button type="button" data-itemfmt="${i}" class="${S.fmt === 'item:' + col.id + ':' + i ? 'on' : ''}" title="Font, size, bold, italic, underline and colour for this part">Format</button>` : ''}<button type="button" data-itemmove="${i}:-1" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" data-itemmove="${i}:1" ${i === t.items.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-itemremove="${i}" class="x">×</button></span>
          ${S.fmt === 'item:' + col.id + ':' + i ? `<div class="ms-edit">${styleEditor('item:' + col.id + ':' + i)}</div>` : ''}</div>`;
      return `<div class="ms-edit">
        <div class="ms-modes" role="radiogroup" aria-label="How this column is made">
          ${[['sum', 'Sum'], ['concat', 'Join text'], ['both', 'Sum + join']].map(([v, w]) => `<label><input type="radio" name="mode-${col.id}" data-mode="${v}" ${t.mode === v ? 'checked' : ''}><span>${w}</span></label>`).join('')}
        </div>
        ${t.mode !== 'concat' ? `<p class="ms-h">Add together</p><div class="ms-chks">${addable.map(c => `<label class="ms-chk"><input type="checkbox" data-sumcol="${c.id}" ${(t.sum || []).includes(c.id) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('') || '<span class="ms-hint">No columns to add.</span>'}</div>` : ''}
        ${t.mode !== 'sum' ? `<p class="ms-h">Join, in this order <span class="ms-hint">(each part can have its own font, size, bold, italic, underline and colour)</span></p><div class="ms-items">${t.items.map(itemRow).join('') || '<p class="ms-hint">Add columns, text or line breaks below.</p>'}</div>
          <div class="ms-adds"><button type="button" data-additem="col">+ Column</button><button type="button" data-additem="text">+ Text</button><button type="button" data-additem="break">+ Line break</button>${t.mode === 'both' ? '<button type="button" data-additem="sum">+ Sum</button>' : ''}
            <label class="ms-inl">Separator <input class="ms-sep" data-sep value="${esc(String(t.sep ?? ' ').replace(/\n/g, '\\n'))}" placeholder="space" title="Between the parts. Blank = a space; \\n = a new line; none = nothing"></label>
            <label class="ms-chk"><input type="checkbox" data-skipblank ${t.skipBlank !== false ? 'checked' : ''}> Skip empty marks</label></div>` : ''}
        ${t.mode !== 'concat' ? `<label class="ms-inl">Decimals <select data-decimals><option value="">As typed</option>${[0, 1, 2, 3].map(n => `<option value="${n}" ${String(t.decimals) === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      </div>`;
    }

    function rankEditor(col) {
      const r = col.rank = col.rank || { by: '', dir: 'desc', ties: 'same', within: '' };
      const idCols = S.cfg.cols.filter(c => c.kind === 'id');
      return `<div class="ms-edit">
        <label class="ms-inl">Rank by <select data-rankby>${colChoices(r.by, { none: 'Choose a column' })}</select></label>
        <label class="ms-inl">Order <select data-rankdir><option value="desc" ${r.dir !== 'asc' ? 'selected' : ''}>Highest first</option><option value="asc" ${r.dir === 'asc' ? 'selected' : ''}>Lowest first</option></select></label>
        <label class="ms-inl">Equal marks <select data-rankties><option value="same" ${r.ties === 'same' || !r.ties ? 'selected' : ''}>Same rank, then skip (1, 2, 2, 4)</option><option value="dense" ${r.ties === 'dense' ? 'selected' : ''}>Same rank, no skip (1, 2, 2, 3)</option><option value="order" ${r.ties === 'order' ? 'selected' : ''}>Different ranks, in sheet order</option></select></label>
        <label class="ms-inl">Rank within each <select data-rankwithin><option value="">None (everyone together)</option>${idCols.map(c => `<option value="${c.id}" ${r.within === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
        <p class="ms-hint">Ranks are counted among the rows that pass the filters below. A search does not change them.</p></div>`;
    }

    function sortPanel() {
      const sorts = S.cfg.sort;
      const row = (s, i) => `<div class="ms-srow"><span>${i ? 'Then by' : 'Sort by'}</span><select data-sortcolsel="${i}">${colChoices(s.col, { allowRank: true })}</select>
        <select data-sortdir="${i}"><option value="asc" ${s.dir !== 'desc' ? 'selected' : ''}>Smallest / A–Z first</option><option value="desc" ${s.dir === 'desc' ? 'selected' : ''}>Largest / Z–A first</option></select><button type="button" data-sortremove="${i}" class="x">×</button></div>`;
      return `<div class="ms-panel">${sorts.map(row).join('') || '<p class="ms-hint">No sorting. Click a column heading, or add a sort here.</p>'}
        <div class="ms-adds">${sorts.length < 3 ? '<button type="button" data-sortadd>+ Sort level</button>' : ''}${sorts.length ? '<button type="button" data-sortclear>Clear sorting</button>' : ''}<button type="button" data-resort title="Put the rows in order again after editing marks">Re-sort now</button></div></div>`;
    }

    function distinctFor(col) {
      const seen = new Set();
      for (const row of S.rows) {
        const v = String(cell(row, col) ?? '');
        if (v && v.length < 60) seen.add(v);
        if (seen.size >= 200) break;
      }
      return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }

    // The Applications panel's filters, for the same candidates: pills for class,
    // category, version, status, source and every scan option; "scanned between"
    // dates; and min / max (or contains) for every marks field.
    function quickSection() {
      const info = env.dims ? env.dims() : null;
      if (!info) return '';
      const q = S.cfg.quick || {};
      const pill = (k, v, label) => `<button type="button" data-qdim="${esc(k)}" data-qval="${esc(v)}" class="ms-pill ${(q[k] || []).includes(v) ? 'on' : ''}">${esc(label)}</button>`;
      const dates = (label, from, to) => `<div class="ms-qd"><p class="ms-h">${esc(label)}</p><div class="ms-qrow">
          <input type="date" data-qin="${esc(from)}" value="${esc(q[from] || '')}" aria-label="${esc(label)} from"><span>to</span>
          <input type="date" data-qin="${esc(to)}" value="${esc(q[to] || '')}" aria-label="${esc(label)} to"></div></div>`;
      const dimsHtml = info.dims.map(d => `<div class="ms-qd"><p class="ms-h">${esc(d.label)}</p><div class="ms-pills">${d.values.map(x => pill(d.key, x.v, x.label)).join('')}</div></div>`).join('');
      const formsHtml = info.forms.map(f => `<div class="ms-qd"><p class="ms-h">${esc(f.label)}</p><div class="ms-qrow">${f.number
        ? `<input type="number" data-qin="${esc(f.key)}:min" value="${esc(q[f.key + ':min'] || '')}" placeholder="Min" aria-label="${esc(f.label)} minimum"><span>–</span><input type="number" data-qin="${esc(f.key)}:max" value="${esc(q[f.key + ':max'] || '')}" placeholder="Max" aria-label="${esc(f.label)} maximum">`
        : `<input type="text" data-qin="${esc(f.key)}:contains" value="${esc(q[f.key + ':contains'] || '')}" placeholder="Contains…" aria-label="${esc(f.label)} contains">`}</div></div>`).join('');
      return `<p class="ms-h">Quick filters <span class="ms-hint">(same as the Applications panel)</span></p>
        <div class="ms-quick">${dimsHtml}${dates('Scanned between (any option)', 'scanFrom', 'scanTo')}${info.scans.map(x => dates(x.label + ' — scanned between', x.key + ':from', x.key + ':to')).join('')}${formsHtml}</div>
        ${quickCount(q) ? '<div class="ms-adds"><button type="button" data-qclear>Clear quick filters</button></div>' : ''}`;
    }

    function filterPanel() {
      const f = S.cfg.filters;
      const row = (x, i) => {
        const col = colById(x.col);
        const list = col && col.kind === 'id' ? distinctFor(col) : [];
        const noValue = x.op === 'empty' || x.op === 'filled';
        return `<div class="ms-frow"><select data-fcol="${i}">${colChoices(x.col, { allowRank: true })}</select>
          <select data-fop="${i}">${OPS.map(([v, w]) => `<option value="${v}" ${x.op === v ? 'selected' : ''}>${w}</option>`).join('')}</select>
          ${noValue ? '' : `<input data-fval="${i}" value="${esc(x.val ?? '')}" list="ms-dl-${i}" placeholder="value">${list.length ? `<datalist id="ms-dl-${i}">${list.map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}`}
          <button type="button" data-fremove="${i}" class="x">×</button></div>`;
      };
      return `<div class="ms-panel">${quickSection()}<p class="ms-h">More filters</p><label class="ms-inl">Rows <select data-scope><option value="all" ${S.cfg.scope === 'all' ? 'selected' : ''}>All candidates</option><option value="with" ${S.cfg.scope === 'with' ? 'selected' : ''}>Only those with some marks</option><option value="missing" ${S.cfg.scope === 'missing' ? 'selected' : ''}>Only those missing a mark</option></select></label>
        ${f.map(row).join('')}
        <div class="ms-adds"><button type="button" data-fadd>+ Filter</button>${f.length ? '<button type="button" data-fclear>Clear filters</button>' : ''}</div></div>`;
    }

    function linesPanel() {
      const L = S.cfg.lines;
      const row = (l, i) => `<div class="ms-lrow" data-line="${i}">
        <select data-lkind="${i}">${LINE_KINDS.map(([v, w]) => `<option value="${v}" ${l.kind === v ? 'selected' : ''}>${w}</option>`).join('')}</select>
        <input data-ltext="${i}" value="${esc(l.text)}" placeholder="${l.kind === 'header' ? 'e.g. {circular}' : l.kind === 'subheader' ? 'e.g. Marks sheet · {date}' : 'Any line of text'}">
        <select data-lalign="${i}"><option value="left" ${l.align === 'left' ? 'selected' : ''}>Left</option><option value="center" ${l.align === 'center' ? 'selected' : ''}>Centre</option><option value="right" ${l.align === 'right' ? 'selected' : ''}>Right</option></select>
        <label class="ms-chk"><input type="checkbox" data-lrepeat="${i}" ${l.repeat ? 'checked' : ''}> Repeat on every page</label>
        <button type="button" data-linefmt="${i}" class="${S.fmt === 'line:' + i ? 'on' : ''}" title="Font, size, bold, italic, underline and colour for this line">Format</button>
        <span class="ms-mv"><button type="button" data-lmove="${i}:-1" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" data-lmove="${i}:1" ${i === L.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-lremove="${i}" class="x">×</button></span>
        ${S.fmt === 'line:' + i ? `<div class="ms-edit">${styleEditor('line:' + i)}</div>` : ''}</div>`;
      return `<div class="ms-panel"><label class="ms-inl">Sheet name <input data-title value="${esc(S.cfg.title)}"></label>
        ${L.map(row).join('') || '<p class="ms-hint">Add a header, a sub header or a line of text above the table.</p>'}
        <div class="ms-adds"><button type="button" data-ladd="header">+ Header</button><button type="button" data-ladd="subheader">+ Sub header</button><button type="button" data-ladd="text">+ Text</button><button type="button" data-ladd="filters" title="Adds a line that prints the filters that are on">+ Selected filters</button>
          <label class="ms-inl">Paper <select data-paper>${['A4', 'A3', 'Legal', 'Letter'].map(p => `<option ${S.cfg.paper === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
          <label class="ms-inl"><select data-orient><option value="landscape" ${S.cfg.orient !== 'portrait' ? 'selected' : ''}>Landscape</option><option value="portrait" ${S.cfg.orient === 'portrait' ? 'selected' : ''}>Portrait</option></select></label></div>
        <p class="ms-h">Sheet font</p><div class="ms-edit">${styleEditor('sheet', { basic: true })}</div>
        <p class="ms-hint">The sheet font and size are used in the preview, the PDF and the Excel file. A computer can only show fonts that are installed on it; the fonts marked "online" are loaded for the preview and the PDF while you are connected, but Excel needs them installed too.</p>
        <p class="ms-hint">Repeated lines are printed at the top of every page of the PDF and Excel sheet. Lines that are not repeated appear once, above them, on the first page. You can write {circular}, {date}, {rows} and {title} in a line. {filters} prints the filters that are on (Class: Six · Status: Pending), and {filter:Class} prints just the chosen values of one filter, so a sheet filtered to one class can carry its name in the header.</p></div>`;
    }

    // The layout picker sits at the very top of the sheet (above the search and tabs):
    // choosing a layout opens it straight away, and the last layout opened is loaded
    // again the next time the sheet is opened.
    function layoutBarHtml() {
      const open = S.layouts.find(l => l.id === S.openId);
      return `<span class="ms-h">Layout</span>
        <select data-layouts aria-label="Saved layouts"><option value="">${S.layouts.length ? 'No layout (working copy)' : 'No saved layouts yet'}</option>${S.layouts.map(l => `<option value="${esc(l.id)}" ${S.openId === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        <button type="button" data-layoutsave>Save as…</button>
        <button type="button" data-layoutupdate ${open ? '' : 'disabled'}>Save changes</button>
        <button type="button" data-layoutdelete ${open ? '' : 'disabled'} class="x">Delete</button>
        ${open ? `<label class="ms-chk"><input type="checkbox" data-layoutauto ${open.auto ? 'checked' : ''}> Auto-save every change</label> <span class="ms-status" data-autonote></span>` : ''}`;
    }
    function drawLayoutBar() {
      const el = $('[data-layoutbar]');
      if (el) el.innerHTML = layoutBarHtml();
    }

    function panelHtml() {
      return { columns: columnsPanel, sort: sortPanel, filter: filterPanel, lines: linesPanel }[S.panel]?.() || '';
    }
    // Redrawing the panel or the grid replaces its HTML, which used to send every scroller
    // back to the top (the page, the quick-filter list, the sheet itself). This notes each
    // scroll position first and puts it back after the redraw.
    function keepScroll() {
      const outer = [];
      for (let n = host; n; n = n.parentElement) if (n.scrollTop || n.scrollLeft) outer.push([n, n.scrollTop, n.scrollLeft]);
      const wy = window.scrollY, wx = window.scrollX;
      const inner = ['.ms-quick', '.ms-panel', '.ms-wrap'].map(sel => { const e = host.querySelector(sel); return e ? [sel, e.scrollTop, e.scrollLeft] : null; }).filter(Boolean);
      return () => {
        outer.forEach(([n, t, l]) => { n.scrollTop = t; n.scrollLeft = l; });
        if (window.scrollY !== wy || window.scrollX !== wx) window.scrollTo(wx, wy);
        inner.forEach(([sel, t, l]) => { const e = host.querySelector(sel); if (e) { e.scrollTop = t; e.scrollLeft = l; } });
      };
    }
    function drawPanel() {
      const p = $('[data-panel]');
      const restore = keepScroll();
      if (p) p.innerHTML = panelHtml();
      drawLayoutBar();
      host.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.panel));
      restore();
    }

    // Which scan options' fields are in the sheet, always in view (not only in Columns).
    function drawOptBar() {
      const bar = $('[data-optbar]');
      if (!bar) return;
      bar.innerHTML = env.options.length > 1 ? `<div class="ms-opts"><span class="ms-h">Marks from</span>${optionList()}</div>` : '';
    }

    function drawAll() {
      host.innerHTML = `<div class="ms">
        <div class="ms-layoutbar" data-layoutbar title="A saved layout keeps the columns, totals, rank, sorting, filters (including the quick filters) and page lines, and is shared with the other admins of this circular. With Auto-save ticked, every change is written to the layout."></div>
        <div class="ms-bar">
          <input type="search" data-search value="${esc(S.cfg.search)}" placeholder="Search the sheet…" aria-label="Search" title='Every word must appear in the row. Put words in "quotes" to find them together in one cell.'>
          <div class="ms-tabs">
            <button type="button" data-tab="columns">Columns</button>
            <button type="button" data-tab="sort" data-sortbtn>Sort</button>
            <button type="button" data-tab="filter">Filter <span class="ms-n" data-filtercount></span></button>
            <button type="button" data-addrank>Add rank</button>
            <button type="button" data-tab="lines">Header &amp; text</button>
            <button type="button" data-refresh title="Load the latest marks">↻</button>
          </div>
          <div class="ms-exp"><span class="ms-count" data-count></span><span class="ms-status" data-status></span>
            <button type="button" data-export="xlsx">Excel</button><button type="button" data-export="csv">CSV</button><button type="button" data-export="pdf">PDF</button></div>
        </div>
        <div data-optbar></div>
        <div data-panel></div>
        <div data-pagers class="ms-pagers"></div>
        <div data-grid class="ms-gridbox"></div>
        <div data-pagers2 class="ms-pagers"></div>
      </div>`;
      drawOptBar();
      drawPanel();
      drawGrid();
    }

    // ── Persisting the layout ──

    let saveTimer = null;
    const remember = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { try { bridge.remember(S.cfg); } catch (_) {} autoSave(); }, 400);
    };
    function changed({ panel = false, rows = true } = {}) {
      remember();
      if (rows) { S.rows.forEach(dropCalc); recompute(); }
      if (panel) drawPanel();
      drawGrid();
    }

    // ── Who entered what ──

    const stamp = iso => { const d = new Date(iso); if (Number.isNaN(d.getTime())) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`; };
    const valueText = (opt, v) => {
      if (v === null || v === undefined) return 'emptied';
      if (typeof v !== 'object') return String(v);
      const parts = (opt ? opt.fields : []).filter(f => v[f.key] !== undefined && v[f.key] !== '').map(f => `${f.label} ${v[f.key]}`);
      return parts.join(' · ') || 'no values';
    };
    function closeHistory() { const m = $('[data-histmodal]'); if (m) m.remove(); }
    async function openHistory(rowId) {
      const row = S.byId.get(String(rowId));
      if (!row || !env.history) return;
      closeHistory();
      const box = document.createElement('div');
      box.className = 'ms-modal';
      box.setAttribute('data-histmodal', '');
      const who = row.app.name_english || row.app.tracking_id || row.app.token || '#' + row.id;
      const shell = body => `<div class="ms-modalbox" role="dialog" aria-modal="true" aria-label="History"><div class="ms-modalhead"><b>${esc(who)} — history</b><button type="button" data-histclose>Close</button></div><div class="ms-modalbody">${body}</div></div>`;
      box.innerHTML = shell('<p class="ms-hint">Loading…</p>');
      box.addEventListener('click', ev => { if (ev.target === box) closeHistory(); });
      host.querySelector('.ms').appendChild(box);
      try {
        const opts = env.options.filter(o => S.cfg.opts.includes(o.key));
        const lists = await Promise.all(opts.map(o => env.history(row.id, o.key).then(list => ({ o, list }))));
        const html = lists.map(({ o, list }) => `<p class="ms-h">${esc(o.label)}</p>` + (list.length
          ? list.map(h => `<div class="ms-he"><span>${esc(stamp(h.scanned_at))}</span> <b>${esc(h.entered_by_name || h.entered_by || 'Unknown')}</b><div>${esc(valueText(o, h.value))}</div></div>`).join('')
          : '<p class="ms-hint">Nothing entered yet.</p>')).join('');
        if (box.isConnected) box.innerHTML = shell(html + '<p class="ms-hint">Newest first. Entries made before who-entered-it was recorded show Unknown. The last 50 entries of each option are listed.</p>');
      } catch (e) {
        if (box.isConnected) box.innerHTML = shell(`<p class="ms-hint">${esc((e && e.message) || 'Could not load the history.')}</p>`);
      }
    }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && host.isConnected) closeHistory(); });

    // ── Events ──

    function setQuick(key, value) {
      if (value === '' || value === undefined || value === null) delete S.cfg.quick[key]; else S.cfg.quick[key] = String(value);
    }

    const num = v => parseInt(v, 10);
    const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };

    host.addEventListener('click', async e => {
      if (e.target.closest('.ms-rz')) return;   // finishing a resize drag is not a click on the heading
      const t = e.target.closest('button, th[data-sortcol], th[data-hist]');
      if (!t || !host.contains(t)) return;
      const d = t.dataset;
      if (d.hist !== undefined) { openHistory(d.hist); return; }
      if (d.histclose !== undefined) { closeHistory(); return; }
      if (d.tab !== undefined) { S.panel = S.panel === d.tab ? '' : d.tab; if (S.panel !== 'columns') S.editing = null; drawPanel(); return; }
      if (d.sortcol) {
        const cur = S.cfg.sort[0];
        S.cfg.sort = !cur || cur.col !== d.sortcol ? [{ col: d.sortcol, dir: 'asc' }] : cur.dir === 'asc' ? [{ col: d.sortcol, dir: 'desc' }] : [];
        changed({ panel: S.panel === 'sort' });
        return;
      }
      if (d.act === 'prev' || d.act === 'next') { S.page += d.act === 'next' ? 1 : -1; drawGrid(); $('[data-grid]')?.scrollIntoView?.({ block: 'start' }); return; }
      if (d.refresh !== undefined) { await refresh(); return; }
      if (d.export) { d.export === 'xlsx' ? exportExcel() : d.export === 'csv' ? exportCsv() : printPdf(); return; }
      if (d.addrank !== undefined) { addRank(); return; }
      // columns
      if (d.colmove !== undefined) { const [i, dir] = d.colmove.split(':').map(Number); move(S.cfg.cols, i, dir); changed({ panel: true }); return; }
      if (d.colremove) { S.cfg.cols = S.cfg.cols.filter(c => c.id !== d.colremove); S.cfg.sort = S.cfg.sort.filter(s => s.col !== d.colremove); S.cfg.filters = S.cfg.filters.filter(f => f.col !== d.colremove); changed({ panel: true }); return; }
      if (d.coledit) { S.editing = S.editing === d.coledit ? null : d.coledit; drawPanel(); return; }
      if (d.addtotal !== undefined) { addTotal(); return; }
      if (d.addcombined !== undefined) { addCombined(); return; }
      if (d.colfmt) { S.fmt = S.fmt === 'col:' + d.colfmt ? '' : 'col:' + d.colfmt; drawPanel(); return; }
      if (d.colwreset !== undefined) { S.cfg.cols.forEach(x => { delete x.width; }); delete S.cfg.serialW; changed({ panel: true, rows: false }); return; }
      if (d.colhide) { const c = colById(d.colhide); if (c) { c.hide = !c.hide; changed({ panel: true }); } return; }
      if (d.itemfmt !== undefined) { S.fmt = S.fmt === 'item:' + S.editing + ':' + d.itemfmt ? '' : 'item:' + S.editing + ':' + d.itemfmt; drawPanel(); return; }
      if (d.linefmt !== undefined) { S.fmt = S.fmt === 'line:' + d.linefmt ? '' : 'line:' + d.linefmt; drawPanel(); return; }
      if (d.sttoggle || d.streset !== undefined || d.stnocolor !== undefined) {
        const target = t.closest('.ms-fmt')?.dataset.fmt;
        const h = styleHolder(target);
        if (!h) return;
        if (d.sttoggle) { setStyle(target, d.sttoggle, !normStyle(h.style)[d.sttoggle]); return; }
        if (d.stnocolor !== undefined) { setStyle(target, 'color', ''); return; }
        delete h.style; changed({ panel: true });
        return;
      }
      if (d.additem) { const c = colById(S.editing); if (!c) return; const it = { kind: d.additem }; if (it.kind === 'col') it.col = (S.cfg.cols.find(x => x.kind === 'id') || S.cfg.cols.find(x => x.kind === 'value') || {}).id || ''; if (it.kind === 'text') it.text = ''; c.total.items.push(it); changed({ panel: true }); return; }
      if (d.itemmove !== undefined) { const c = colById(S.editing); const [i, dir] = d.itemmove.split(':').map(Number); move(c.total.items, i, dir); changed({ panel: true }); return; }
      if (d.itemremove !== undefined) { const c = colById(S.editing); c.total.items.splice(num(d.itemremove), 1); changed({ panel: true }); return; }
      // sort / filter
      if (d.sortadd !== undefined) { const first = S.cfg.cols[0]; if (first) S.cfg.sort.push({ col: first.id, dir: 'asc' }); changed({ panel: true }); return; }
      if (d.sortremove !== undefined) { S.cfg.sort.splice(num(d.sortremove), 1); changed({ panel: true }); return; }
      if (d.sortclear !== undefined) { S.cfg.sort = []; changed({ panel: true }); return; }
      if (d.resort !== undefined) { changed(); return; }
      if (d.qdim !== undefined) {
        const list = (S.cfg.quick[d.qdim] = Array.isArray(S.cfg.quick[d.qdim]) ? S.cfg.quick[d.qdim] : []);
        const at = list.indexOf(d.qval);
        if (at >= 0) list.splice(at, 1); else list.push(d.qval);
        if (!list.length) delete S.cfg.quick[d.qdim];
        S.page = 0;
        changed({ panel: true });
        return;
      }
      if (d.qclear !== undefined) { S.cfg.quick = {}; S.page = 0; changed({ panel: true }); return; }
      if (d.fadd !== undefined) { const first = S.cfg.cols[0]; if (first) S.cfg.filters.push({ col: first.id, op: 'contains', val: '' }); changed({ panel: true }); return; }
      if (d.fremove !== undefined) { S.cfg.filters.splice(num(d.fremove), 1); changed({ panel: true }); return; }
      if (d.fclear !== undefined) { S.cfg.filters = []; changed({ panel: true }); return; }
      // lines
      if (d.ladd) { S.cfg.lines.push(d.ladd === 'filters' ? { id: uid(), kind: 'subheader', text: '{filters}', align: 'center', repeat: false } : { id: uid(), kind: d.ladd, text: '', align: 'center', repeat: false }); changed({ panel: true, rows: false }); return; }
      if (d.lmove !== undefined) { const [i, dir] = d.lmove.split(':').map(Number); move(S.cfg.lines, i, dir); changed({ panel: true, rows: false }); return; }
      if (d.lremove !== undefined) { S.cfg.lines.splice(num(d.lremove), 1); changed({ panel: true, rows: false }); return; }
      // layouts
      if (d.layoutsave !== undefined) { await saveLayout(true); return; }
      if (d.layoutupdate !== undefined) { await saveLayout(false); return; }
      if (d.layoutdelete !== undefined) { await deleteLayout(); return; }
    });

    host.addEventListener('change', e => {
      const t = e.target, d = t.dataset;
      if (t.matches('input.ms-in')) { commitInput(t); return; }
      if (d.pagesize !== undefined) { S.cfg.pageSize = num(t.value); S.page = 0; recompute(); drawGrid(); remember(); return; }
      if (d.opt) { toggleOption(d.opt, t.checked); return; }
      if (d.serial !== undefined) { S.cfg.serial = t.checked; changed({ rows: false }); return; }
      if (d.addid !== undefined) { if (t.value) { const x = env.idColumns.find(c => c.key === t.value); S.cfg.cols.push({ id: uid(), kind: 'id', key: x.key, label: x.label }); changed({ panel: true }); } return; }
      if (d.addvalue !== undefined) { addMissingValue(num(t.value)); return; }
      if (d.stfont !== undefined || d.stsize !== undefined || d.stcolor !== undefined) {
        const target = t.closest('.ms-fmt')?.dataset.fmt;
        if (d.stfont !== undefined) setStyle(target, 'font', t.value);
        else if (d.stsize !== undefined) setStyle(target, 'size', t.value === '' ? '' : Number(t.value));
        else setStyle(target, 'color', t.value);
        return;
      }
      if (d.sumcol) { const c = colById(S.editing); const set = new Set(c.total.sum || []); t.checked ? set.add(d.sumcol) : set.delete(d.sumcol); c.total.sum = [...set]; changed(); return; }
      if (d.mode) { const c = colById(S.editing); c.total.mode = d.mode; if (d.mode !== 'concat' && !(c.total.sum || []).length) c.total.sum = S.cfg.cols.filter(x => x.kind === 'value' && x.type === 'number').map(x => x.id); if (d.mode !== 'both') c.total.items = c.total.items.filter(it => it.kind !== 'sum'); changed({ panel: true }); return; }
      if (d.decimals !== undefined) { const c = colById(S.editing); c.total.decimals = t.value === '' ? null : num(t.value); changed(); return; }
      if (d.skipblank !== undefined) { const c = colById(S.editing); c.total.skipBlank = t.checked; changed(); return; }
      if (d.itemcol !== undefined) { const c = colById(S.editing); c.total.items[num(d.itemcol)].col = t.value; changed(); return; }
      if (d.rankby !== undefined || d.rankdir !== undefined || d.rankties !== undefined || d.rankwithin !== undefined) {
        const c = colById(S.editing); const r = c.rank;
        if (d.rankby !== undefined) r.by = t.value; if (d.rankdir !== undefined) r.dir = t.value; if (d.rankties !== undefined) r.ties = t.value; if (d.rankwithin !== undefined) r.within = t.value;
        changed(); return;
      }
      if (d.sortcolsel !== undefined) { S.cfg.sort[num(d.sortcolsel)].col = t.value; changed(); return; }
      if (d.sortdir !== undefined) { S.cfg.sort[num(d.sortdir)].dir = t.value; changed(); return; }
      if (d.scope !== undefined) { S.cfg.scope = t.value; changed(); return; }
      if (d.qin !== undefined) { setQuick(d.qin, t.value); S.page = 0; changed({ panel: true }); return; }
      if (d.layoutauto !== undefined) { setAuto(t.checked); return; }
      if (d.fcol !== undefined) { S.cfg.filters[num(d.fcol)].col = t.value; changed({ panel: true }); return; }
      if (d.fop !== undefined) { S.cfg.filters[num(d.fop)].op = t.value; changed({ panel: true }); return; }
      if (d.lkind !== undefined) { S.cfg.lines[num(d.lkind)].kind = t.value; changed({ panel: true, rows: false }); return; }
      if (d.lalign !== undefined) { S.cfg.lines[num(d.lalign)].align = t.value; changed({ rows: false }); return; }
      if (d.lrepeat !== undefined) { S.cfg.lines[num(d.lrepeat)].repeat = t.checked; changed({ rows: false }); return; }
      if (d.paper !== undefined) { S.cfg.paper = t.value; remember(); return; }
      if (d.orient !== undefined) { S.cfg.orient = t.value; remember(); return; }
      if (d.layouts !== undefined) {
        const l = S.layouts.find(x => x.id === t.value);
        if (l) { openLayout(l); } else { S.layoutId = ''; S.openId = ''; rememberLast(); drawLayoutBar(); }
        return;
      }
    });

    let typing = null;
    host.addEventListener('input', e => {
      const t = e.target, d = t.dataset;
      if (t.matches('input.ms-in')) return;
      if (d.search !== undefined) { S.cfg.search = t.value; clearTimeout(typing); typing = setTimeout(() => { S.page = 0; recompute(); drawGrid(); remember(); }, 160); return; }
      const live = fn => { fn(); clearTimeout(typing); typing = setTimeout(() => { remember(); S.rows.forEach(dropCalc); recompute(); drawGrid(); }, 200); };
      if (d.label) { const c = colById(d.label); if (c) { c.label = t.value; remember(); drawGrid(); } return; }
      if (d.slw !== undefined) {
        const n = Math.round(Number(t.value));
        if (t.value !== '' && Number.isFinite(n) && n >= 24) S.cfg.serialW = Math.min(300, n); else delete S.cfg.serialW;
        clearTimeout(typing); typing = setTimeout(() => { remember(); drawGrid(); }, 250);
        return;
      }
      if (d.colw) {
        const c = colById(d.colw);
        if (c) {
          const n = Math.round(Number(t.value));
          if (t.value !== '' && Number.isFinite(n) && n >= 30) c.width = Math.min(800, n); else delete c.width;
          clearTimeout(typing); typing = setTimeout(() => { remember(); drawGrid(); }, 250);
        }
        return;
      }
      if (d.qin !== undefined) { live(() => { setQuick(d.qin, t.value); S.page = 0; }); return; }
      if (d.fval !== undefined) { live(() => { S.cfg.filters[num(d.fval)].val = t.value; }); return; }
      if (d.itemtext !== undefined) { live(() => { colById(S.editing).total.items[num(d.itemtext)].text = t.value; }); return; }
      if (d.itemsep !== undefined) { live(() => { colById(S.editing).total.items[num(d.itemsep)].sep = t.value; }); return; }
      if (d.sep !== undefined) { live(() => { colById(S.editing).total.sep = t.value === '' ? ' ' : t.value; }); return; }
      if (d.title !== undefined) { S.cfg.title = t.value; remember(); return; }
      if (d.ltext !== undefined) { S.cfg.lines[num(d.ltext)].text = t.value; clearTimeout(typing); typing = setTimeout(() => { remember(); drawGrid(); }, 200); return; }
    });

    // Drag the right edge of a column heading to resize it (desktop; phones show cards).
    host.addEventListener('pointerdown', e => {
      const h = e.target.closest && e.target.closest('.ms-rz');
      if (!h || !host.contains(h)) return;
      if (h.dataset.rz === '__sl') {   // the Sl no. column
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX, startW = rnW();
        const live = w => {
          S.cfg.serialW = w;
          const table = host.querySelector('table.ms-grid');
          if (!table) return;
          const cg = table.querySelector('colgroup col');
          if (cg) cg.style.width = w + 'px';
          if (anyWidth()) table.style.width = (w + visCols().reduce((n, x) => n + widthOf(x), 0)) + 'px';
          table.querySelectorAll('.ms-corner, .ms-rn').forEach(el => { el.style.width = el.style.minWidth = el.style.maxWidth = w + 'px'; });
          host.querySelectorAll('input.ms-w[data-slw]').forEach(i => { i.value = w; });
        };
        const move = ev => live(Math.max(24, Math.min(300, Math.round(startW + ev.clientX - startX))));
        const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); remember(); if (S.panel === 'columns') drawPanel(); };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        return;
      }
      const col = colById(h.dataset.rz);
      if (!col) return;
      e.preventDefault(); e.stopPropagation();
      if (!anyWidth()) {   // first resize: pin every column at its current width so the others do not jump
        host.querySelectorAll('th[data-sortcol]').forEach(th => { const c = colById(th.dataset.sortcol); if (c) c.width = Math.max(30, Math.min(800, Math.round(th.getBoundingClientRect().width))); });
        drawGrid();
      }
      const startX = e.clientX, startW = widthOf(col);
      const live = w => {
        col.width = w;
        const cols = visCols(), table = host.querySelector('table.ms-grid');
        if (!table) return;
        const cg = table.querySelectorAll('colgroup col');
        const at = cols.indexOf(col);
        if (cg[at + 1]) cg[at + 1].style.width = w + 'px';
        table.style.width = (rnW() + cols.reduce((n, x) => n + widthOf(x), 0)) + 'px';
        host.querySelectorAll('input.ms-w[data-colw="' + col.id + '"]').forEach(i => { i.value = w; });
      };
      const move = ev => live(Math.max(30, Math.min(800, Math.round(startW + ev.clientX - startX))));
      const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); remember(); if (S.panel === 'columns') drawPanel(); };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    // Moving between cells like a spreadsheet.
    function inputs() { return [...host.querySelectorAll('input.ms-in')]; }
    function focusAt(rowId, colId, selectIt = true) {
      const el = host.querySelector(`input.ms-in[data-r="${rowId}"][data-c="${colId}"]`);
      if (el) { el.focus(); if (selectIt) el.select(); }
      return !!el;
    }
    function neighbour(el, dRow, dCol) {
      const cols = S.cfg.cols.filter(c => c.kind === 'value');
      const ci = cols.findIndex(c => c.id === el.dataset.c);
      const ri = S.view.findIndex(r => String(r.id) === el.dataset.r);
      const nr = ri + dRow, nc = ci + dCol;
      if (nr < 0 || nr >= S.view.length || nc < 0 || nc >= cols.length) return null;
      return { row: S.view[nr], col: cols[nc] };
    }
    host.addEventListener('keydown', e => {
      const t = e.target;
      if (!t.matches || !t.matches('input.ms-in')) return;
      let to = null;
      if (e.key === 'Enter') { to = neighbour(t, e.shiftKey ? -1 : 1, 0); e.preventDefault(); }
      else if (e.key === 'ArrowDown') { to = neighbour(t, 1, 0); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { to = neighbour(t, -1, 0); e.preventDefault(); }
      else if (e.key === 'ArrowRight' && t.selectionStart === t.value.length && t.selectionEnd === t.value.length) { to = neighbour(t, 0, 1); e.preventDefault(); }
      else if (e.key === 'ArrowLeft' && t.selectionStart === 0 && t.selectionEnd === 0) { to = neighbour(t, 0, -1); e.preventDefault(); }
      else if (e.key === 'Escape') { const row = S.byId.get(t.dataset.r); t.value = cell(row, colById(t.dataset.c)); t.blur(); return; }
      else return;
      commitInput(t);
      if (to) {
        if (!focusAt(to.row.id, to.col.id)) { // the next row is on another page
          const at = S.view.indexOf(to.row);
          S.page = Math.floor(at / pageSize());
          drawGrid();
          focusAt(to.row.id, to.col.id);
        }
      }
    });

    // Pasting a block copied from Excel fills the marks columns from this cell.
    host.addEventListener('paste', e => {
      const t = e.target;
      if (!t.matches || !t.matches('input.ms-in')) return;
      const text = (e.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(text.replace(/[\r\n]+$/, ''))) return; // one value: let the browser paste it
      e.preventDefault();
      const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => l.split('\t'));
      const valueCols = S.cfg.cols.filter(c => c.kind === 'value');
      const c0 = valueCols.findIndex(c => c.id === t.dataset.c);
      const r0 = S.view.findIndex(r => String(r.id) === t.dataset.r);
      if (c0 < 0 || r0 < 0) return;
      const changes = [];
      lines.forEach((cells, i) => cells.forEach((v, j) => {
        const row = S.view[r0 + i], col = valueCols[c0 + j];
        if (row && col) changes.push({ row, col, value: v });
      }));
      changes.forEach(ch => setInput(ch.row.id, ch.col.id, ch.value));
      save(changes).then(() => bridge.toast(`Pasted ${changes.length} value${changes.length === 1 ? '' : 's'}`, 'success'));
    });

    function commitInput(el) {
      const row = S.byId.get(el.dataset.r);
      const col = colById(el.dataset.c);
      if (!row || !col) return;
      if (String(el.value).trim() === cell(row, col)) { el.classList.remove('err'); return; }
      save([{ row, col, value: el.value }]);
    }

    // ── Changing the setup ──

    function addTotal() {
      const nums = S.cfg.cols.filter(c => c.kind === 'value' && c.type === 'number').map(c => c.id);
      const col = { id: uid(), kind: 'total', label: 'Total', total: { mode: 'sum', sum: nums, items: [], sep: ' ', decimals: null, skipBlank: true } };
      S.cfg.cols.push(col);
      S.panel = 'columns';
      S.editing = col.id;
      changed({ panel: true });
    }
    function addRank() {
      const existing = S.cfg.cols.find(c => c.kind === 'rank');
      if (existing) { S.panel = 'columns'; S.editing = existing.id; drawPanel(); return; }
      const totals = S.cfg.cols.filter(c => c.kind === 'total');
      const by = (totals[totals.length - 1] || S.cfg.cols.find(c => c.kind === 'value' && c.type === 'number') || {}).id || '';
      const col = { id: uid(), kind: 'rank', label: 'Rank', rank: { by, dir: 'desc', ties: 'same', within: '' } };
      S.cfg.cols.push(col);
      S.panel = 'columns';
      S.editing = col.id;
      changed({ panel: true });
    }
    function addMissingValue(k) {
      const haveValue = new Set(S.cfg.cols.filter(c => c.kind === 'value').map(c => c.opt + '|' + c.field));
      const missing = env.options.filter(o => S.cfg.opts.includes(o.key)).flatMap(o => o.fields.filter(f => !haveValue.has(o.key + '|' + f.key)).map(f => ({ o, f })));
      const m = missing[k];
      if (!m) return;
      const at = S.cfg.cols.map(c => c.kind).lastIndexOf('value');
      S.cfg.cols.splice(at + 1, 0, valueCol(m.o, m.f));
      changed({ panel: true });
    }
    function toggleOption(key, on) {
      const opt = env.options.find(o => o.key === key);
      if (!opt) return;
      if (on) {
        if (!S.cfg.opts.includes(key)) S.cfg.opts.push(key);
        const have = new Set(S.cfg.cols.filter(c => c.kind === 'value').map(c => c.opt + '|' + c.field));
        const at = S.cfg.cols.map(c => c.kind).lastIndexOf('value');
        const add = opt.fields.filter(f => !have.has(key + '|' + f.key)).map(f => valueCol(opt, f));
        S.cfg.cols.splice(at + 1 || S.cfg.cols.length, 0, ...add);
      } else {
        S.cfg.opts = S.cfg.opts.filter(k => k !== key);
        const gone = new Set(S.cfg.cols.filter(c => c.kind === 'value' && c.opt === key).map(c => c.id));
        S.cfg.cols = S.cfg.cols.filter(c => !gone.has(c.id));
        S.cfg.sort = S.cfg.sort.filter(s => !gone.has(s.col));
        S.cfg.filters = S.cfg.filters.filter(f => !gone.has(f.col));
      }
      changed({ panel: true });
      drawOptBar();
    }

    async function refresh() {
      const btn = $('[data-refresh]');
      if (btn) btn.disabled = true;
      try {
        await bridge.reload();
        buildRows();
        recompute();
        drawGrid();
        bridge.toast('Marks refreshed', 'success');
      } catch (e) { bridge.toast(e.message || 'Could not refresh', 'error'); }
      if (btn) btn.disabled = false;
    }

    // Remember which layout is open on this device, so it loads again next time.
    const rememberLast = () => { try { if (bridge.rememberOpen) bridge.rememberOpen(S.openId || ''); } catch (_) {} };
    function openLayout(l) {
      S.cfg = mend(JSON.parse(JSON.stringify(l.cfg)), env);
      S.openId = S.layoutId = l.id;
      S.page = 0; S.editing = null;
      rememberLast();
      drawAll();
      changed({ panel: true });
    }
    const layoutCfg = () => JSON.parse(JSON.stringify({ ...S.cfg, search: '', page: undefined }));

    // A layout with "Auto-save" ticked keeps itself up to date: every change to
    // the columns, totals, rank, sorting, filters, lines and paper is written to it.
    let autoChain = Promise.resolve();
    function autoSave() {
      const layout = S.layouts.find(l => l.id === S.openId);
      if (!layout || !layout.auto) return;
      const cfg = layoutCfg();
      if (JSON.stringify(cfg) === JSON.stringify(layout.cfg)) return;
      layout.cfg = cfg;
      layout.updated = new Date().toISOString();
      setAutoNote('Saving the layout…');
      autoChain = autoChain.then(() => persistLayouts()).then(
        () => setAutoNote('Layout saved automatically'),
        e => { setAutoNote(''); bridge.toast((e && e.message) || 'Could not auto-save the layout', 'error'); });
    }
    function setAutoNote(text) {
      const el = $('[data-autonote]');
      if (el) el.textContent = text;
    }
    async function setAuto(on) {
      const layout = S.layouts.find(l => l.id === S.openId);
      if (!layout) return;
      layout.auto = !!on;
      if (on) { layout.cfg = layoutCfg(); layout.updated = new Date().toISOString(); }
      try { await persistLayouts(); bridge.toast(on ? 'Auto-save is on for this layout' : 'Auto-save is off', 'success'); }
      catch (e) { layout.auto = !on; bridge.toast((e && e.message) || 'Could not change auto-save', 'error'); }
      drawPanel();
    }

    async function persistLayouts() {
      await bridge.saveLayouts(S.layouts);
    }
    async function saveLayout(asNew) {
      let layout = asNew ? null : S.layouts.find(l => l.id === S.layoutId);
      if (asNew) {
        const name = (await bridge.ask('Name for this layout', S.cfg.title || '')) || '';
        if (!name.trim()) return;
        layout = { id: uid(), name: name.trim().slice(0, 80) };
        S.layouts.push(layout);
        S.layoutId = layout.id;
      }
      if (!layout) return;
      S.openId = S.layoutId = layout.id;
      rememberLast();
      layout.cfg = layoutCfg();
      layout.updated = new Date().toISOString();
      try { await persistLayouts(); bridge.toast('Layout saved', 'success'); } catch (e) { bridge.toast(e.message || 'Could not save the layout', 'error'); }
      drawPanel();
    }
    async function deleteLayout() {
      const at = S.layouts.findIndex(l => l.id === S.layoutId);
      if (at < 0) return;
      if (!(await bridge.confirm(`Delete the layout "${S.layouts[at].name}"?`))) return;
      if (S.openId === S.layouts[at].id) S.openId = '';
      S.layouts.splice(at, 1);
      S.layoutId = '';
      rememberLast();
      try { await persistLayouts(); bridge.toast('Layout deleted', 'success'); } catch (e) { bridge.toast(e.message || 'Could not delete', 'error'); }
      drawPanel();
    }

    // ── Start ──

    const wide = window.matchMedia ? window.matchMedia('(max-width: 767px)') : { matches: false, addEventListener() {} };
    const onSize = () => { const m = !!wide.matches; if (m !== S.mobile) { S.mobile = m; drawGrid(); if (S.panel === 'columns') drawPanel(); } };
    S.mobile = !!wide.matches;
    if (wide.addEventListener) wide.addEventListener('change', onSize);

    // Start on the layout that was open last time (or, with none remembered on this
    // device, the newest saved layout); otherwise the remembered working copy.
    const saved = bridge.recall();
    let lastId = '';
    try { lastId = (bridge.recallOpen && bridge.recallOpen()) || ''; } catch (_) {}
    const startLayout = S.layouts.find(l => l.id === lastId) || (!saved && S.layouts.length ? S.layouts[S.layouts.length - 1] : null);
    if (startLayout) { S.cfg = mend(JSON.parse(JSON.stringify(startLayout.cfg)), env); S.openId = S.layoutId = startLayout.id; }
    else if (saved) S.cfg = mend(saved, env);
    buildRows();
    recompute();
    drawAll();

    return {
      state: S, cell, recompute, model, evalTotal, save, exportCsv, exportExcel, printPdf, drawAll,
      setConfig(cfg) { S.cfg = mend(cfg, env); recompute(); drawAll(); },
      destroy() { if (wide.removeEventListener) wide.removeEventListener('change', onSize); host.innerHTML = ''; },
    };
  }

  // ── Style ─────────────────────────────────────────────────────────────────

  const CSS = `
  .ms { --ms-line:#cbd5e1; --ms-head:#f1f5f9; --ms-ink:#0f172a; --ms-mute:#64748b; --ms-green:#217346; --ms-bad:#dc2626; font:13px/1.35 -apple-system,Segoe UI,Roboto,Arial,sans-serif; color:var(--ms-ink); }
  .ms * { box-sizing:border-box; }
  .ms button, .ms select, .ms input { font:inherit; color:inherit; }
  .ms-layoutbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:8px; padding:6px 8px; background:#f8fafc; border:1px solid var(--ms-line); border-radius:10px; }
  .ms-layoutbar > select { flex:1 1 160px; min-width:130px; max-width:320px; padding:6px 8px; border:1px solid var(--ms-line); border-radius:8px; background:#fff; }
  .ms-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:8px; }
  .ms-bar > input[type=search] { flex:1 1 180px; min-width:140px; max-width:280px; padding:7px 10px; border:1px solid var(--ms-line); border-radius:8px; background:#fff; }
  .ms-tabs { display:flex; flex-wrap:wrap; gap:6px; }
  .ms button { padding:6px 10px; border:1px solid var(--ms-line); border-radius:8px; background:#fff; cursor:pointer; font-weight:700; font-size:12px; }
  .ms button:hover:not(:disabled) { background:#f8fafc; }
  .ms button:disabled { opacity:.4; cursor:default; }
  .ms button.on, .ms button[aria-pressed=true] { background:#1e293b; color:#fff; border-color:#1e293b; }
  .ms button.x { color:var(--ms-bad); }
  .ms-n { display:none; min-width:16px; padding:0 4px; border-radius:9px; background:#1e293b; color:#fff; font-size:10px; text-align:center; }
  .ms-n.on { display:inline-block; }
  .ms-tabs .on .ms-n { background:#fff; color:#1e293b; }
  .ms-exp { margin-left:auto; display:flex; gap:6px; align-items:center; }
  .ms-exp button { background:var(--ms-green); border-color:var(--ms-green); color:#fff; }
  .ms-exp button:hover:not(:disabled) { background:#1a5c38; }
  .ms-count { color:var(--ms-mute); font-weight:700; }
  .ms-status { color:#b45309; font-weight:700; min-width:60px; }
  .ms-panel { border:1px solid var(--ms-line); border-radius:10px; background:#f8fafc; padding:10px; margin-bottom:8px; display:flex; flex-direction:column; gap:8px; }
  .ms-h { margin:2px 0 0; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:.08em; color:var(--ms-mute); }
  .ms-hint { margin:0; color:var(--ms-mute); font-size:12px; }
  .ms select, .ms-panel input:not([type=checkbox]):not([type=radio]) { padding:6px 8px; border:1px solid var(--ms-line); border-radius:8px; background:#fff; min-width:0; }
  .ms-chks { display:flex; flex-wrap:wrap; gap:6px 14px; }
  .ms-chk { display:inline-flex; align-items:center; gap:5px; font-weight:600; }
  .ms-inl { display:inline-flex; align-items:center; gap:6px; font-weight:600; flex-wrap:wrap; }
  .ms-adds { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .ms-slname { flex:1; font-size:12px; font-weight:700; }
  .ms-clist { display:flex; flex-direction:column; gap:4px; }
  .ms-opts { display:flex; flex-wrap:wrap; gap:4px 14px; align-items:center; margin-bottom:8px; padding:6px 10px; background:#f8fafc; border:1px solid var(--ms-line); border-radius:8px; }
  .ms-opts .ms-h { margin:0; }
  .ms-quick { display:flex; flex-direction:column; gap:8px; max-height:48vh; overflow:auto; padding:8px; margin:4px 0 6px; background:#fff; border:1px solid var(--ms-line); border-radius:8px; }
  .ms-qd .ms-h { margin:0 0 4px; }
  .ms-h .ms-hint { text-transform:none; letter-spacing:0; font-weight:600; }
  .ms-pills { display:flex; flex-wrap:wrap; gap:5px; }
  .ms-pill { padding:4px 10px; border:1px solid #cbd5e1; border-radius:999px; background:#fff; color:#475569; font-size:10px; font-weight:800; text-transform:uppercase; cursor:pointer; }
  .ms-pill.on { background:#1e293b; border-color:#1e293b; color:#fff; }
  .ms-qrow { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
  .ms-qrow input { padding:5px 8px; border:1px solid #cbd5e1; border-radius:8px; max-width:150px; }
  .ms-crow { display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:5px 6px; background:#fff; border:1px solid #e2e8f0; border-radius:8px; }
  .ms-crow > input { flex:1 1 140px; }
  .ms-badge { min-width:88px; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:.06em; color:var(--ms-mute); }
  .ms-mv { display:inline-flex; gap:4px; margin-left:auto; }
  .ms-mv button { padding:3px 8px; }
  .ms-edit { flex-basis:100%; display:flex; flex-direction:column; gap:8px; padding:8px; margin-top:2px; background:#f1f5f9; border-radius:8px; }
  .ms-modes { display:flex; gap:0; }
  .ms-modes label { cursor:pointer; }
  .ms-modes input { position:absolute; opacity:0; pointer-events:none; }
  .ms-modes span { display:inline-block; padding:6px 12px; border:1px solid var(--ms-line); background:#fff; font-weight:700; }
  .ms-modes label:first-child span { border-radius:8px 0 0 8px; } .ms-modes label:last-child span { border-radius:0 8px 8px 0; }
  .ms-modes input:checked + span { background:#1e293b; color:#fff; border-color:#1e293b; }
  .ms-modes input:focus-visible + span { outline:2px solid #2563eb; outline-offset:1px; }
  .ms-items { display:flex; flex-direction:column; gap:4px; }
  .ms-item { display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:4px 6px; background:#fff; border:1px solid #e2e8f0; border-radius:8px; }
  .ms-chip { font-size:10px; font-weight:800; text-transform:uppercase; padding:2px 7px; border-radius:9px; background:#e2e8f0; }
  .ms-chip.col { background:#dbeafe; } .ms-chip.text { background:#fef3c7; } .ms-chip.sum { background:#dcfce7; }
  .ms-sep { width:96px; }
  .ms-srow, .ms-frow, .ms-lrow { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .ms-lrow input[data-ltext] { flex:1 1 220px; }
  .ms-pagers { margin:6px 0; }
  .ms-pager { display:flex; flex-wrap:wrap; gap:10px; align-items:center; color:var(--ms-mute); font-weight:700; }
  .ms-pager em { font-weight:500; }
  .ms-pg { display:inline-flex; gap:6px; align-items:center; margin-left:auto; color:var(--ms-ink); }
  .ms-gridbox { min-width:0; }
  .ms-lines { padding:10px 6px 6px; display:flex; flex-direction:column; gap:2px; background:#fff; border:1px solid var(--ms-line); border-bottom:0; border-radius:8px 8px 0 0; }
  .ms-ln.header { font-size:18px; font-weight:800; } .ms-ln.subheader { font-size:14px; font-weight:700; } .ms-ln.text { font-size:12.5px; }
  .ms-rep { margin-left:6px; color:var(--ms-mute); font-size:11px; }
  .ms-wrap { overflow:auto; max-height:72vh; border:1px solid var(--ms-line); border-radius:8px; background:#fff; }
  .ms-lines + .ms-wrap { border-radius:0 0 8px 8px; }
  table.ms-grid { border-collapse:separate; border-spacing:0; width:max-content; min-width:100%; font-variant-numeric:tabular-nums; }
  .ms-grid th, .ms-grid td { border-right:1px solid var(--ms-line); border-bottom:1px solid var(--ms-line); padding:0 8px; height:30px; white-space:pre-line; vertical-align:middle; text-align:left; }
  .ms-grid thead th { position:sticky; top:0; z-index:2; background:var(--ms-head); font-weight:800; cursor:pointer; user-select:none; white-space:nowrap; }
  .ms-grid thead th small { color:var(--ms-mute); font-weight:600; margin-left:3px; }
  .ms-sortmark { margin-left:5px; font-size:9px; color:var(--ms-green); }
  .ms-corner, .ms-rn { position:sticky; left:0; z-index:3; background:var(--ms-head); width:42px; min-width:42px; text-align:center !important; color:var(--ms-mute); font-weight:700; padding:0 4px !important; cursor:default !important; }
  .ms-grid thead .ms-corner { z-index:4; }
  .ms-sl { text-align:center !important; color:var(--ms-mute); width:42px; }
  .ms-grid td.num, .ms-grid td.ms-k-rank, .ms-grid td.ms-k-total { text-align:right; }
  .ms-grid td.ms-k-id { background:#fff; }
  .ms-grid td.ms-k-total, .ms-grid td.ms-k-rank { background:#f8fafc; font-weight:800; }
  .ms-grid thead th.ms-k-total, .ms-grid thead th.ms-k-rank { background:#e2e8f0; }
  .ms-grid thead th.ms-k-value { background:#dcfce7; }
  .ms-grid td.ms-e { padding:0; min-width:78px; }
  .ms-grid.ms-fx td.ms-e { min-width:0; }
  .ms-grid.ms-fx thead th { overflow:hidden; text-overflow:ellipsis; }
  .ms-grid.ms-fx td { overflow:hidden; text-overflow:ellipsis; overflow-wrap:anywhere; }
  .ms-rz { position:absolute; top:0; right:0; width:7px; height:100%; cursor:col-resize; touch-action:none; }
  .ms-rz:hover { background:rgba(33,115,70,.35); }
  .ms-crow input.ms-w { width:74px; }
  .ms-grid tbody tr:hover td { background-color:#f8fafc; }
  .ms-fmt { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .ms-fmt select { max-width:190px; } .ms-fmt input[type=number] { width:96px; }
  .ms-fmt input[type=color] { width:38px; height:30px; padding:1px; border:1px solid #cbd5e1; border-radius:6px; background:#fff; }
  .ms-tg { min-width:32px; padding:4px 8px; }
  .ms-tg.on, .ms-crow button.on, .ms-lrow button.on, .ms-item button.on { background:#1e293b; border-color:#1e293b; color:#fff; }
  .ms-cidv { font-style:normal; }
  .ms-rn[data-hist] { cursor:pointer; text-decoration:underline dotted; }
  .ms-hbtn { margin-left:auto; padding:3px 8px; }
  .ms-modal { position:fixed; inset:0; z-index:60; background:rgba(15,23,42,.45); display:flex; align-items:center; justify-content:center; padding:12px; }
  .ms-modalbox { background:#fff; border-radius:12px; width:min(640px,100%); max-height:86vh; display:flex; flex-direction:column; box-shadow:0 20px 50px rgba(0,0,0,.3); }
  .ms-modalhead { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px 14px; border-bottom:1px solid var(--ms-line); }
  .ms-modalbody { padding:8px 14px 14px; overflow:auto; }
  .ms-he { padding:6px 0; border-bottom:1px solid #f1f5f9; font-size:13px; } .ms-he span { color:var(--ms-mute); font-size:12px; } .ms-he div { margin-top:2px; }
  .ms-in { font:inherit; width:100%; height:29px; border:0; border-radius:0; padding:0 8px; background:transparent; outline:0; font-variant-numeric:tabular-nums; }
  .ms-grid td.num .ms-in { text-align:right; }
  .ms-in[type=number] { -moz-appearance:textfield; appearance:textfield; } .ms-in[type=number]::-webkit-outer-spin-button, .ms-in[type=number]::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }
  .ms-in:focus { outline:2px solid var(--ms-green); outline-offset:-2px; background:#fff; }
  .ms-in.saving { background:#fef3c7; } .ms-in.ok { background:#dcfce7; } .ms-in.err { background:#fee2e2; color:#7f1d1d; }
  .ms-empty { padding:24px; text-align:center; color:var(--ms-mute); }
  .ms-cards { display:flex; flex-direction:column; gap:10px; }
  .ms-card { border:1px solid var(--ms-line); border-radius:12px; background:#fff; padding:10px; display:flex; flex-direction:column; gap:8px; }
  .ms-card-head { display:flex; gap:10px; align-items:flex-start; }
  .ms-card-head > b { min-width:26px; height:26px; border-radius:13px; background:#1e293b; color:#fff; display:inline-flex; align-items:center; justify-content:center; font-size:11px; }
  .ms-cid { font-weight:700; word-break:break-word; } .ms-cid span { display:block; font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:.06em; color:var(--ms-mute); }
  .ms-cvals { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
  .ms-cv span { display:block; font-size:10.5px; font-weight:800; color:var(--ms-mute); margin-bottom:2px; }
  .ms-cv .ms-in { border:1px solid var(--ms-line); border-radius:8px; height:40px; font-size:16px; background:#fff; }
  .ms-ccalcs { display:flex; flex-wrap:wrap; gap:6px; }
  .ms-cc { padding:4px 10px; border-radius:8px; background:#f1f5f9; } .ms-cc span { font-size:10px; font-weight:800; text-transform:uppercase; color:var(--ms-mute); margin-right:6px; } .ms-cc b { white-space:pre-line; }
  @media (max-width:767px) {
    .ms-bar > input[type=search] { max-width:none; flex-basis:100%; }
    .ms-exp { margin-left:0; width:100%; }
    .ms-exp button { flex:1; }
    .ms-lines { border-bottom:1px solid var(--ms-line); border-radius:8px; margin-bottom:10px; }
    .ms-badge { order:1; }
    .ms-mv { order:2; margin-left:auto; }
    .ms-crow > input { order:3; flex-basis:100%; }
    .ms-edit { order:4; }
    .ms select, .ms-panel input:not([type=checkbox]):not([type=radio]) { max-width:100%; flex:1 1 100%; }
    .ms-sep { width:100%; }
    .ms-pg { margin-left:0; }
  }`;

  function ensureStyle() {
    if (document.getElementById('admMarksStyle')) return;
    const el = document.createElement('style');
    el.id = 'admMarksStyle';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  // ── Entry point ───────────────────────────────────────────────────────────

  // bridge: {
  //   load() -> Promise<{ apps, options: [{ key, label, fields: [{ key, label, input_type, max_marks }] }], idColumns: [{ key, label }], layouts }>
  //   reload() -> Promise (refreshes apps), reader(key) -> candidate => text,
  //   save({ id, option, set, clear }) -> Promise, saveLayouts(list) -> Promise,
  //   remember(cfg), recall() -> cfg|null, circularName(), toast(text, type),
  //   ensureXlsx() -> Promise, print(title, bodyHtml, css), ask(text, value) -> Promise<string>, confirm(text) -> Promise<boolean> }
  async function open(host, bridge) {
    ensureStyle();
    // A fresh container each time, so a reopened sheet never keeps the old one's listeners.
    host.innerHTML = '<p style="padding:24px;color:#64748b">Loading the marks…</p>';
    const data = await bridge.load();
    const box = document.createElement('div');
    host.innerHTML = '';
    host.appendChild(box);
    const env = {
      options: (data.options || []).map(o => ({ key: o.key, label: o.label || o.key, fields: (o.fields || []).map(f => ({ key: f.key, label: f.label, input_type: f.input_type, max_marks: f.max_marks })) })).filter(o => o.fields.length),
      idColumns: data.idColumns || [],
      layouts: data.layouts || [],
      apps: () => bridge.apps(),
      history: bridge.history ? (id, option) => bridge.history({ id, option }) : null,
      dims: bridge.filterDims ? () => bridge.filterDims() : null,
      quickFilter: bridge.quickFilter ? q => bridge.quickFilter(q) : null,
    };
    return createSheet(box, bridge, env);
  }

  window.ADM_MARKS = { open, _t: { toNum, round, mend, blankLayout, starterLayout, cleanQuick } };
})();
