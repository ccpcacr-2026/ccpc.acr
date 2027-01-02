// Question Bank & Quizzes: shared look and helpers.
// Plain script (not run through scripts/obfuscate.js), lazy-loaded by
// _ensureQuizAssets() in _src/app.js. Everything hangs off window.QZ.
// It uses these app.js globals: showToast, showConfirm, ensureXLSX, lucide.
(function () {
  'use strict';
  const QZ = (window.QZ = window.QZ || {});

  // The same tokens as the student quiz screen (ccpc-students/public/quiz.js).
  QZ.COLORS = ['#6D28D9', '#0F766E', '#C2410C', '#BE185D', '#1D4ED8', '#4D7C0F'];
  QZ.THEMES = {
    ocean: ['#0B3D91', '#1E88E5', 'Ocean'],
    sunset: ['#7B1E5A', '#E8553D', 'Sunset'],
    forest: ['#0F5132', '#2E9E66', 'Forest'],
    galaxy: ['#24124A', '#6A3FD8', 'Galaxy'],
    candy: ['#7A1450', '#D63A8A', 'Candy'],
    ember: ['#5A1A00', '#C2570C', 'Ember'],
  };
  QZ.LABELS = { ABCD: ['A', 'B', 'C', 'D', 'E', 'F'], 'কখগঘ': ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'] };
  QZ.OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
  QZ.TAG_LEVELS = ['class_name', 'subject', 'chapter', 'topic'];
  QZ.TAG_NAMES = { class_name: 'Class', subject: 'Subject', chapter: 'Chapter', topic: 'Topic' };
  QZ.INSTITUTION = 'Chattogram Cantonment Public College, Bayezid, Chattogram';

  QZ.VERSIONS = ['Bangla Version', 'English Version'];
  // mirrors versionOf in lib/quiz-core.mjs — change both
  QZ.versionOf = v => {
    const t = String(v ?? '').trim().toLowerCase().replace(/\s*(version|medium|ভার্সন|মাধ্যম)$/, '').trim();
    if (['bangla', 'bengali', 'bn', 'b', 'বাংলা'].includes(t)) return 'Bangla Version';
    if (['english', 'en', 'e', 'ইংরেজি', 'ইংলিশ'].includes(t)) return 'English Version';
    return null;
  };
  QZ.versionSelect = (attrs, value, blank, cls) => `<select class="${cls || 'qz-input'}" aria-label="Version" ${attrs}><option value="">${blank || 'Version'}</option>${QZ.VERSIONS.map(v => `<option ${v === value ? 'selected' : ''}>${v}</option>`).join('')}</select>`;

  // ── Small utilities ───────────────────────────────────────────────────────

  const esc = (QZ.esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const norm = (QZ.norm = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase());

  // Fuzzy word search (same code as the Study Zone's flashcard search).
  QZ.fuzzy = (function () {
    // Fuzzy word matching for search boxes. A query is split into words; every word is
    // matched against the words of each field (exact, prefix, inside a word, or a small
    // typing mistake); the score is the average of the best match per word, lifted toward the
    // best single word so that finding just one of the words is enough. Fields can carry a weight.
    const FUZZY_MIN = 0.4;

    function fuzzyWords(text) {
      return String(text == null ? '' : text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
        .split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
    }

    // Edit distance (insert, delete, change, swap of two letters), giving up above `max`.
    function fuzzyDistance(a, b, max) {
      if (Math.abs(a.length - b.length) > max) return max + 1;
      const A = Array.from(a), B = Array.from(b);
      let prev2 = null, prev = Array.from({ length: B.length + 1 }, (_, j) => j);
      for (let i = 1; i <= A.length; i++) {
        const row = [i];
        let low = i;
        for (let j = 1; j <= B.length; j++) {
          let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
          if (prev2 && i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
          row[j] = v;
          if (v < low) low = v;
        }
        if (low > max) return max + 1;
        prev2 = prev; prev = row;
      }
      return prev[B.length];
    }

    // 0 to 1: how well the typed word q matches the word w.
    function fuzzyWord(q, w) {
      if (q === w) return 1;
      const ql = Array.from(q).length;
      if (ql >= 2 && w.startsWith(q)) return 0.85 + 0.1 * ql / Array.from(w).length;
      if (ql >= 3 && w.includes(q)) return 0.7;
      const k = ql <= 3 ? 0 : ql <= 6 ? 1 : 2;
      if (!k) return 0;
      const wl = Array.from(w).length;
      let d = fuzzyDistance(q, w, k);
      if (d <= k) return 0.62 - 0.1 * (d - 1);
      if (wl > ql) {                                 // a mistake inside the part typed so far
        d = fuzzyDistance(q, Array.from(w).slice(0, ql).join(''), k);
        if (d <= k) return 0.5 - 0.1 * (d - 1);
      }
      return 0;
    }

    const fuzzyQuery = text => [...new Set(fuzzyWords(text))].slice(0, 8);

    // fields: [{ text, weight }]. Prepare once per item, score many times.
    const fuzzyIndex = fields => fields.map(f => ({ weight: f.weight == null ? 1 : f.weight, words: [...new Set(fuzzyWords(f.text))] }));

    // 0 when nothing is close enough, else 0 to 1 (best first).
    function fuzzyScore(query, indexed) {
      if (!query.length) return 0;
      let total = 0, top = 0;
      for (const q of query) {
        let best = 0;
        for (const f of indexed) for (const w of f.words) {
          const s = f.weight * fuzzyWord(q, w);
          if (s > best) best = s;
        }
        total += best;
        if (best > top) top = best;
      }
      const mean = total / query.length;
      const score = query.length === 1 ? mean : 0.5 * mean + 0.5 * top;   // any one word finds it; more words found rank higher
      return score >= FUZZY_MIN ? score : 0;
    }
    return { words: fuzzyWords, query: fuzzyQuery, index: fuzzyIndex, score: fuzzyScore };
  })();
  QZ.uid = () => Math.random().toString(36).slice(2, 10);
  QZ.qid = () => 'q_' + Math.floor(Math.random() * 36 ** 8).toString(36).padStart(8, '0');
  QZ.clone = v => JSON.parse(JSON.stringify(v));
  QZ.isMobile = () => window.matchMedia('(max-width: 767px)').matches;
  QZ.hasBangla = v => /[ঀ-৿]/.test(String(v ?? ''));
  QZ.userId = () => (window.APP_USER && window.APP_USER.user_id) || '';
  QZ.roles = () => window.USER_ROLES || [window.ACTIVE_ROLE];
  // The Principal's read-only view (same rule as lib/overseer.mjs, which is what refuses the writes): a Principal with no
  // working role looks at every teacher's questions, quizzes, material and challenges, and has none of their own.
  QZ.readOnly = () => { const r = QZ.roles(); return r.includes('Principal') && !r.some(x => ['Admin', 'Teacher', 'Cord', 'VP', 'Class Teacher', 'Study Zone Admin', 'School Cord', 'College Cord', 'Honours Cord', 'Class Cord'].includes(x)); };

  QZ.debounce = (fn, ms) => {
    let t = null;
    const out = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    out.cancel = () => clearTimeout(t);
    return out;
  };

  QZ.fmtDate = v => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  QZ.fmtDateTime = v => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  QZ.fmtDuration = sec => {
    if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return '—';
    const s = Math.max(0, Math.round(Number(sec)));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}h ${m}m` : m ? `${m}m ${String(r).padStart(2, '0')}s` : `${r}s`;
  };

  QZ.toast = (msg, type) => showToast(esc(msg), type || 'success');
  QZ.fail = err => { console.error(err); QZ.toast((err && err.message) || 'Something went wrong.', 'error'); };
  QZ.confirm = msg => new Promise(resolve => {
    showConfirm(msg, () => resolve(true));
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    const watch = new MutationObserver(() => {
      if (modal.classList.contains('hidden')) { watch.disconnect(); setTimeout(() => resolve(false), 0); }
    });
    watch.observe(modal, { attributes: true, attributeFilter: ['class'] });
  });

  QZ.api = async function (action, payload) {
    let res;
    try {
      res = await fetch('/api/quiz-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, user_id: QZ.userId() }),
      });
    } catch (_) {
      throw new Error('No connection. Check your internet and try again.');
    }
    let body = null;
    try { body = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok || !body || body.result !== 'success') {
      const err = new Error((body && body.message) || `Server error (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return body;
  };

  // Disables a button and shows a spinner while fn runs.
  QZ.busy = async function (button, fn) {
    if (!button) return fn();
    if (button.dataset.busy) return undefined;
    const html = button.innerHTML;
    button.dataset.busy = '1';
    button.disabled = true;
    button.classList.add('opacity-60');
    button.innerHTML = '<span class="qz-spin"></span>';
    try {
      return await fn();
    } finally {
      if (button.isConnected) {
        button.innerHTML = html;
        button.disabled = false;
        button.classList.remove('opacity-60');
        delete button.dataset.busy;
        QZ.icons();
      }
    }
  };

  QZ.icons = () => { if (window.lucide) window.lucide.createIcons(); };
  QZ.icon = (name, cls) => `<i data-lucide="${name}" class="${cls || 'h-4 w-4'}"></i>`;

  QZ.loadScript = (src, test) => {
    if (test && test()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { s.remove(); reject(new Error('Could not load a needed library. Check your connection and retry.')); };
      document.head.appendChild(s);
    });
  };

  QZ.download = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  QZ.safeName = v => String(v || '').replace(/[\\/:*?"<>|·\n\r\t]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 90) || 'file';
  QZ.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ── Look ──────────────────────────────────────────────────────────────────

  QZ.injectStyle = function () {
    if (document.getElementById('qz-style')) return;
    const font = document.createElement('link');
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@500;600;700;800&display=swap';
    document.head.appendChild(font);
    const style = document.createElement('style');
    style.id = 'qz-style';
    style.textContent = `
.qz-font{font-family:'Baloo Da 2','Hind Siliguri','Noto Sans Bengali',system-ui,sans-serif}
.qz-num{font-variant-numeric:tabular-nums}
.qz-solid,.qz-solid.bg-white{background-color:#fff!important;backdrop-filter:none!important}
.qz-pop{animation:qz-pop .22s ease-out}
@keyframes qz-pop{from{transform:scale(.96);opacity:0}to{transform:scale(1);opacity:1}}
.qz-wiggle{animation:qz-wiggle .45s ease-in-out}
@keyframes qz-wiggle{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
.qz-spin{display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:99px;animation:qz-spin .7s linear infinite;vertical-align:-2px}
@keyframes qz-spin{to{transform:rotate(360deg)}}
.qz-confetti{position:fixed;top:-16px;width:9px;height:14px;border-radius:2px;pointer-events:none;z-index:600;animation:qz-fall linear forwards}
@keyframes qz-fall{to{transform:translate3d(var(--dx),108vh,0) rotate(760deg)}}
.qz-hero{position:relative;overflow:hidden;border-radius:24px;color:#fff;background:linear-gradient(120deg,var(--t1,#6D28D9),var(--t2,#C026D3) 55%,var(--t3,var(--t2,#C026D3)))}
.qz-hero .qz-shape{position:absolute;opacity:.22;pointer-events:none;font-size:84px;line-height:1}
.qz-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:8px 14px;border-radius:14px;font-weight:800;font-size:12px;white-space:nowrap;transition:transform .12s ease,box-shadow .12s ease,background-color .15s ease;cursor:pointer}
.qz-btn:active{transform:translateY(2px)}
.qz-btn:disabled{cursor:default}
.qz-btn-primary{background:#2563eb;color:#fff;box-shadow:0 3px 0 #1e40af}
.qz-btn-primary:hover{background:#1d4ed8}
.qz-btn-fun{background:#FDE047;color:#422006;box-shadow:0 3px 0 #CA8A04}
.qz-btn-fun:hover{background:#FACC15}
.qz-btn-go{background:#16a34a;color:#fff;box-shadow:0 3px 0 #166534}
.qz-btn-go:hover{background:#15803d}
.qz-btn-plain{background:#fff;color:#334155;border:1px solid #e2e8f0}
.qz-btn-plain:hover{background:#f8fafc}
.qz-btn-glass{background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.3)}
.qz-btn-glass:hover{background:rgba(255,255,255,.26)}
.qz-btn-danger{background:#fff;color:#b91c1c;border:1px solid #fecaca}
.qz-btn-danger:hover{background:#fef2f2}
.qz-input{width:100%;min-height:40px;padding:8px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;font-size:13px;font-weight:600;color:#0f172a;outline:none}
.qz-input:focus{background:#fff;border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.18)}
.qz-input.qz-bad{border-color:#ef4444;background:#fef2f2}
.qz-label{display:block;font-size:10px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:4px}
.qz-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;line-height:1.7;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qz-tab{flex:none;padding:8px 14px;border-radius:12px;font-size:12px;font-weight:800;color:#64748b;white-space:nowrap}
.qz-tab.on{background:#312e81;color:#fff}
.qz-tabs{display:flex;flex-wrap:wrap;gap:4px}.qz-tabs>.qz-tab{flex:none}
.qz-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}@media (min-width:768px){.qz-stats{grid-template-columns:repeat(6,minmax(0,1fr))}}
.qz-switch{position:relative;display:inline-block;width:42px;height:24px;flex:none}
.qz-switch input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer;z-index:1}
.qz-switch span{position:absolute;inset:0;border-radius:99px;background:#cbd5e1;transition:background-color .15s}
.qz-switch span::after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:99px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .15s}
.qz-switch input:checked+span{background:#16a34a}
.qz-switch input:checked+span::after{transform:translateX(18px)}
.qz-switch input:focus-visible+span{outline:2px solid #6366f1;outline-offset:2px}
.fc-shots{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;white-space:normal}
.fc-shot{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;max-width:100%}
.fc-shot img{max-width:100%;max-height:10rem;object-fit:contain;border-radius:12px;background:#fff;border:1px solid #e2e8f0}
.fc-shot em{font-style:normal;font-size:12px;font-weight:600;line-height:1.3;color:#475569;text-align:center;overflow-wrap:anywhere}
.fc-shots.horizontal{flex-direction:row;align-items:flex-start;justify-content:center}
.fc-shots.horizontal .fc-shot{flex:1 1 0}
.fc-shots.horizontal img{width:100%;aspect-ratio:1}
.fc-shots.random{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
.fc-shots.random.n1{grid-template-columns:minmax(0,1fr);justify-items:center}
.fc-shots.random:not(.n1) img{width:100%;aspect-ratio:1}
.fc-shots.random.n2.mix0{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:center}
.fc-shots.random.n2.mix1{grid-template-columns:minmax(0,2fr) minmax(0,3fr);align-items:center}
.fc-shots.random.n2.mix2{grid-template-columns:minmax(0,1fr)}
.fc-shots.random.n2.mix2 .fc-shot{width:72%;justify-self:start}
.fc-shots.random.n2.mix2 .fc-shot+.fc-shot{justify-self:end}
.fc-shots.random.n3.mix0 .fc-shot:first-child,.fc-shots.random.n3.mix1 .fc-shot:last-child{grid-column:1/-1}
.fc-shots.random.n3.mix0 .fc-shot:first-child img,.fc-shots.random.n3.mix1 .fc-shot:last-child img{aspect-ratio:16/10}
.fc-shots.random.n3.mix2{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.fc-shots.random.n3.mix2 .fc-shot:first-child{grid-row:span 2;align-self:center}
.fc-thumb{flex:none;width:84px;height:84px;object-fit:contain;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0}
.fc-seg{display:flex;gap:6px}
.fc-seg label{position:relative;flex:1;min-width:0}
.fc-seg input{position:absolute;opacity:0;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important}
.fc-seg span{display:flex;align-items:center;justify-content:center;min-height:40px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;color:#334155;font-size:12px;font-weight:800;cursor:pointer}
.fc-seg input:checked+span{background:#312e81;border-color:#312e81;color:#fff}
.fc-seg input:focus-visible+span{outline:2px solid #6366f1;outline-offset:2px}
.fc-preview{padding:8px;border-radius:12px;background:#f1f5f9}
.qz-opt-letter{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:8px;color:#fff;font-weight:800;font-size:13px}
.qz-phone{width:312px;max-width:100%;margin:0 auto;border:9px solid #0f172a;border-radius:38px;overflow:hidden;background:#0f172a;box-shadow:0 28px 50px -24px rgba(15,23,42,.65)}
.qz-screen{height:560px;overflow-y:auto;padding:14px 12px 18px;color:#fff;background:linear-gradient(165deg,var(--t1),var(--t2))}
.qz-hud{display:flex;align-items:center;gap:8px;font-weight:700}
.qz-pill{background:rgba(0,0,0,.3);border-radius:999px;padding:2px 10px;font-size:12px;white-space:nowrap}
.qz-segs{flex:1;display:flex;gap:3px}
.qz-seg{flex:1;height:7px;border-radius:99px;background:rgba(255,255,255,.28)}
.qz-seg.on{background:#FDE047}
.qz-qcard{margin-top:10px;background:#fff;color:#0f172a;border-radius:20px;padding:14px;font-weight:700;font-size:16px;line-height:1.45;white-space:pre-wrap;word-break:break-word;box-shadow:0 12px 24px -14px rgba(0,0,0,.55)}
.qz-qcard img{display:block;max-width:100%;max-height:200px;margin:8px auto 0;border-radius:12px}
.qz-opts{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px}
.qz-opts.one{grid-template-columns:1fr}
.qz-tile{position:relative;display:flex;align-items:center;gap:8px;min-height:56px;padding:9px;border-radius:16px;color:#fff;font-weight:700;font-size:14px;line-height:1.3;word-break:break-word;box-shadow:0 4px 0 rgba(0,0,0,.22);border:3px solid transparent}
.qz-tile img{display:block;max-width:100%;max-height:90px;border-radius:9px;margin-bottom:3px}
.qz-tile .qz-badge{flex:none;width:28px;height:28px;border-radius:9px;background:rgba(255,255,255,.22);display:flex;align-items:center;justify-content:center;font-size:14px}
.qz-tile.sel{border-color:#fff}
.qz-tile.sel::after{content:'✓';position:absolute;top:-9px;right:-7px;width:22px;height:22px;border-radius:99px;background:#fff;color:#15803d;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 2px 6px rgba(0,0,0,.3)}
.qz-correct-btn{flex:none;width:38px;height:38px;border-radius:99px;border:2px solid #cbd5e1;background:#fff;color:#cbd5e1;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px;transition:transform .12s}
.qz-correct-btn.on{background:#16a34a;border-color:#16a34a;color:#fff;transform:scale(1.06)}
.qz-drop{outline:3px dashed #6366f1;outline-offset:3px}
.qz-thumb{position:relative;display:inline-block}
.qz-thumb img{display:block;max-height:110px;max-width:100%;border-radius:12px;border:1px solid #e2e8f0}
.qz-thumb button{position:absolute;top:-8px;right:-8px;width:24px;height:24px;border-radius:99px;background:#0f172a;color:#fff;font-size:13px;line-height:1}
.qz-combo{position:relative}
.qz-menu{position:absolute;z-index:60;left:0;right:0;top:calc(100% + 4px);max-height:230px;overflow-y:auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 16px 32px -14px rgba(15,23,42,.35);padding:4px}
.qz-menu button{display:block;width:100%;text-align:left;padding:8px 10px;border-radius:10px;font-size:13px;font-weight:600;color:#334155}
.qz-menu button:hover,.qz-menu button.hi{background:#eef2ff;color:#312e81}
input.qz-check,.qz-thumb button{min-width:0;min-height:0;flex:none}
.qz-btn svg{flex:none}
.qz-sheet-handle{width:44px;height:5px;border-radius:99px;background:#e2e8f0;margin:0 auto 8px}
.qz-media{position:relative;display:block;width:100%;max-width:520px;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#0f172a;white-space:normal}
.qz-media iframe,.qz-media video,.qz-media>img{position:absolute;inset:0;width:100%;height:100%;border:0;object-fit:contain;max-height:none;margin:0;border-radius:0}
.qz-media button{position:absolute;inset:0;width:100%;display:flex;align-items:center;justify-content:center;cursor:pointer}
.qz-media button b{display:flex;align-items:center;justify-content:center;width:58px;height:58px;border-radius:99px;background:rgba(15,23,42,.78);color:#fff;font-size:22px;padding-left:4px;box-shadow:0 0 0 4px rgba(255,255,255,.85);transition:transform .12s}
.qz-media button:hover b,.qz-media button:focus-visible b{transform:scale(1.08)}
.qz-media-tag{position:absolute;left:8px;bottom:8px;pointer-events:none;background:rgba(15,23,42,.8);color:#fff;border-radius:99px;padding:1px 9px;font-size:11px;font-weight:800;line-height:1.7}
.qz-media.anim{aspect-ratio:auto;background:#f1f5f9}
.qz-media.anim>img{position:static;display:block;height:auto;max-height:260px}
@media (prefers-reduced-motion:reduce){.qz-pop,.qz-wiggle{animation:none}.qz-confetti{display:none}.qz-btn,.qz-correct-btn{transition:none}}
/* Phones and tablets: a field under 16px makes iPhones zoom the page when tapped. */
button.qz-chip{min-height:30px}
@media (max-width:767px),(pointer:coarse){input.qz-input.qz-input,select.qz-input.qz-input,textarea.qz-input.qz-input{font-size:16px!important}button.qz-chip{min-height:40px;padding:4px 12px;font-size:12px}}
/* Phone held sideways: the save bar becomes one row. */
@media (max-height:500px){.qz-foot{padding:6px 10px!important;flex-wrap:nowrap!important;border-radius:18px!important}.qz-foot>.grow{flex-basis:0!important}.qz-foot .qz-foot-track{display:none}}
`;
    document.head.appendChild(style);
  };

  QZ.confetti = function (count) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#FDE047', ...QZ.COLORS];
    for (let i = 0; i < (count || 90); i++) {
      const bit = document.createElement('span');
      bit.className = 'qz-confetti';
      bit.style.left = Math.random() * 100 + 'vw';
      bit.style.background = colors[i % colors.length];
      bit.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
      bit.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
      bit.style.animationDelay = Math.random() * 0.35 + 's';
      bit.addEventListener('animationend', () => bit.remove());
      document.body.appendChild(bit);
    }
  };

  QZ.switchHtml = (attrs, checked, label) =>
    `<label class="inline-flex items-center gap-2 cursor-pointer select-none"><span class="qz-switch"><input type="checkbox" ${attrs} ${checked ? 'checked' : ''}><span></span></span>${label ? `<span class="text-xs font-bold text-slate-600">${label}</span>` : ''}</label>`;

  // Modal ids end in "Modal" so the app's mobile back button closes them.
  // z-index stays under the app's own confirm dialog (200) and toasts (500).
  QZ.modal = function ({ id, title, html, footer, size, onClose }) {
    document.getElementById(id)?.remove();
    const el = document.createElement('div');
    el.id = id;
    el.className = 'fixed inset-0 z-[150] flex items-end md:items-center justify-center bg-slate-900/60 md:p-4 qz-page';
    const width = { sm: 'md:max-w-md', md: 'md:max-w-xl', lg: 'md:max-w-3xl', xl: 'md:max-w-5xl' }[size || 'md'];
    el.innerHTML = `
      <div class="modal-box bg-white w-full ${width} max-h-[92vh] rounded-t-3xl md:rounded-3xl shadow-2xl flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-100">
          <h3 class="font-black text-slate-800 text-sm">${esc(title)}</h3>
          <button type="button" data-x class="w-9 h-9 -mr-2 rounded-xl text-slate-400 hover:bg-slate-100 text-lg" aria-label="Close">✕</button>
        </div>
        <div class="overflow-y-auto px-5 py-4 grow" data-body>${html || ''}</div>
        <div class="px-5 py-3 border-t border-slate-100 flex flex-wrap justify-end gap-2 ${footer ? '' : 'hidden'}" data-foot>${footer || ''}</div>
      </div>`;
    const close = () => { el.remove(); if (onClose) onClose(); };
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-x]')) close(); });
    document.body.appendChild(el);
    QZ.icons();
    return { el, body: el.querySelector('[data-body]'), foot: el.querySelector('[data-foot]'), close };
  };

  // ── Study Zone as a student ──────────────────────────────────────────────
  // Every teacher and the Principal can open the student portal's Study Zone as one chosen student, view only
  // (app/api/study-preview/route.js). The student's own tab is opened by the click so it is not blocked.
  QZ.previewButton = () => `<button type="button" data-preview-student class="qz-btn qz-btn-plain">${QZ.icon('eye', 'h-3.5 w-3.5')} See Study Zone as a student</button>`;
  QZ.previewAsStudent = function () {
    const call = async (action, payload) => {
      const res = await fetch('/api/study-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action, user_id: QZ.userId() }, payload || {})) });
      const j = await res.json().catch(() => null);
      if (!j || j.result !== 'success') throw new Error((j && j.message) || 'Could not reach the server.');
      return j;
    };
    const m = QZ.modal({
      id: 'studyPreviewModal', title: 'See the Study Zone as a student', size: 'md',
      html: `<p class="text-xs font-bold text-slate-500 mb-3">Pick a student to see their Study Zone exactly as they do: flashcards, material, learning paths, quizzes, challenges and XP. View only: nothing is saved and nothing counts for the student.</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <select class="qz-input" data-class aria-label="Class"><option value="">Pick a class…</option></select>
          <input type="search" class="qz-input" data-q placeholder="or search a name or ID" aria-label="Search a student" autocomplete="off">
        </div>
        <div data-list class="space-y-1.5 mt-3"><p class="text-center text-xs font-bold text-slate-400 py-6">Pick a class or type at least two letters.</p></div>`,
    });
    const list = m.body.querySelector('[data-list]'), sel = m.body.querySelector('[data-class]'), q = m.body.querySelector('[data-q]');
    const draw = items => {
      list.innerHTML = items.length ? items.map(s => `<button type="button" data-id="${esc(s.id)}" class="w-full text-left flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-indigo-50 hover:border-indigo-200"><span class="min-w-0"><span class="block text-sm font-black text-slate-800 truncate">${esc(s.name)}</span><span class="block text-[11px] font-bold text-slate-400">${esc(s.detail)}</span></span><span class="text-[10px] font-black uppercase tracking-widest text-indigo-600 shrink-0">Open</span></button>`).join('')
        : '<p class="text-center text-xs font-bold text-slate-400 py-6">No student found.</p>';
    };
    call('classes').then(r => {
      const order = r.items.slice().sort((a, b) => String(a.class_name).localeCompare(String(b.class_name), undefined, { numeric: true }) || String(a.section).localeCompare(String(b.section)));
      sel.innerHTML = '<option value="">Pick a class…</option>' + order.map(c => `<option value='${esc(JSON.stringify(c))}'>${esc(c.class_name)}${c.section ? ' / ' + esc(c.section) : ''}</option>`).join('');
    }).catch(() => {});
    sel.addEventListener('change', async () => {
      if (!sel.value) return;
      q.value = '';
      list.innerHTML = '<p class="text-center text-xs font-bold text-slate-400 py-6">Loading…</p>';
      try { draw((await call('roster', JSON.parse(sel.value))).items); } catch (e) { QZ.fail(e); }
    });
    let timer = 0;
    q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (q.value.trim().length < 2) return;
        sel.value = '';
        try { draw((await call('search', { q: q.value })).items); } catch (e) { QZ.fail(e); }
      }, 300);
    });
    list.addEventListener('click', async e => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      const tab = window.open('about:blank', '_blank');
      b.disabled = true;
      try {
        const r = await call('start', { target_id: b.dataset.id });
        if (tab) tab.location.href = r.url; else window.location.href = r.url;
        QZ.toast(`Opened ${r.name} in a new tab.`);
        m.close();
      } catch (err) { if (tab) tab.close(); b.disabled = false; QZ.fail(err); }
    });
  };
  document.addEventListener('click', e => { if (e.target.closest('[data-preview-student]')) QZ.previewAsStudent(); });

  // ── Tag combobox: pick an existing label or add a new one ─────────────────

  // Typing slips; two letters swapped ("Motoin") count as one.
  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const d = [Array.from({ length: b.length + 1 }, (_, i) => i)];
    for (let i = 1; i <= a.length; i++) {
      d[i] = [i];
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  const bare = v => norm(v).replace(/[\s.,'’"()\-_:;/]+/g, '');
  QZ.similarLabel = (value, options) => {
    const mine = bare(value);
    if (mine.length < 4 || options.some(o => norm(o) === norm(value))) return null;
    const digits = v => (v.match(/[0-9০-৯]+/g) || []).join();
    return options.find(o => bare(o) === mine)
      || options.find(o => digits(bare(o)) === digits(mine) && editDistance(bare(o), mine) <= (mine.length > 7 ? 2 : 1))
      || null;
  };

  // QZ.combo(host, {value, placeholder, options: () => [..], onChange, id})
  QZ.combo = function (host, cfg) {
    host.classList.add('qz-combo');
    host.innerHTML = `<input type="text" class="qz-input" autocomplete="off" spellcheck="false" ${cfg.id ? `id="${cfg.id}"` : ''} placeholder="${esc(cfg.placeholder || '')}" aria-label="${esc(cfg.label || cfg.placeholder || '')}" value="${esc(cfg.value || '')}">`;
    const input = host.querySelector('input');
    let menu = null, highlight = -1, committed = cfg.value || '';

    const close = () => { if (menu) menu.remove(); menu = null; highlight = -1; };
    const commit = value => {
      const clean = String(value || '').trim().replace(/\s+/g, ' ');
      const same = cfg.options().find(o => norm(o) === norm(clean));
      const next = same || clean;
      input.value = next;
      input.classList.remove('qz-bad');
      close();
      if (next !== committed) { committed = next; cfg.onChange(next); }
    };
    const render = typed => {
      const all = [...new Set(cfg.options().filter(Boolean))];
      const q = norm(typed);
      const list = q ? all.filter(o => norm(o).includes(q)) : all;
      const exact = all.some(o => norm(o) === q);
      const similar = q && !exact ? QZ.similarLabel(typed, all) : null;
      const rows = [];
      if (similar) rows.push({ value: similar, html: `Did you mean <b>${esc(similar)}</b>?` });
      list.slice(0, 60).forEach(o => { if (o !== similar) rows.push({ value: o, html: esc(o) }); });
      if (q && !exact) rows.push({ value: String(typed).trim(), html: `<span class="text-indigo-600">+ Add “${esc(String(typed).trim())}”</span>` });
      if (!rows.length) { close(); return; }
      if (!menu) { menu = document.createElement('div'); menu.className = 'qz-menu'; host.appendChild(menu); }
      highlight = -1;
      menu.innerHTML = rows.map(r => `<button type="button" tabindex="-1" data-v="${esc(r.value)}">${r.html}</button>`).join('');
      menu.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => { e.preventDefault(); commit(b.dataset.v); }));
    };

    input.addEventListener('focus', () => { render(''); input.select(); });
    input.addEventListener('click', () => { if (!menu) render(''); });
    input.addEventListener('input', () => render(input.value));
    input.addEventListener('blur', () => commit(input.value));
    input.addEventListener('keydown', e => {
      const items = menu ? [...menu.querySelectorAll('button')] : [];
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
        e.preventDefault();
        highlight = (highlight + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((b, i) => b.classList.toggle('hi', i === highlight));
        items[highlight].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commit(highlight >= 0 && items[highlight] ? items[highlight].dataset.v : input.value);
      } else if (e.key === 'Escape') {
        close();
      }
    });
    return {
      input,
      set(value) { committed = value || ''; input.value = committed; },
    };
  };

  // ── NCTB subject names ────────────────────────────────────────────────────
  // The subject names of the NCTB textbooks, by class. These exact spellings
  // are offered in every subject list and written into the NotebookLM prompts.
  // ccpc-students/public/js/study-cards.js carries the same list: change both.
  const NCTB_BANDS = [
    { classes: ['one', 'two', 'three', 'four', 'five'], subjects: ['Bangla', 'English', 'Mathematics', 'Science', 'Bangladesh and Global Studies', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Arts and Culture'] },
    { classes: ['six', 'seven', 'eight'], subjects: ['Bangla', 'English', 'Mathematics', 'Science', 'Bangladesh and Global Studies', 'Digital Technology', 'Life and Livelihood', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Health Protection', 'Arts and Culture'] },
    { classes: ['nine', 'ten'], subjects: ['Bangla', 'English', 'Mathematics', 'ICT', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Physics', 'Chemistry', 'Biology', 'Higher Mathematics', 'Accounting', 'Finance and Banking', 'Business Entrepreneurship', 'Geography and Environment', 'Economics', 'Bangladesh and Global Studies', 'History of Bangladesh and World Civilization', 'Civics and Citizenship', 'Agricultural Studies', 'Home Science', 'Fine Arts and Crafts', 'Music', 'Quran Majid and Tajweed', 'Hadith', 'Fiqh', 'Arabic 1st Paper', 'Arabic 2nd Paper'] },
    { classes: ['eleven', 'twelve'], subjects: ['Bangla', 'English', 'ICT', 'Higher Mathematics', 'Physics', 'Chemistry', 'Biology', 'Statistics', 'Business Organisation and Management', 'Accounting', 'Economics', 'Logic', 'Civics', 'Geography', 'Psychology'] },
  ];
  const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  // "Nine", "Class 9", "Nine-Ten" -> the lists of every class it names; no class -> all of them.
  QZ.nctbSubjects = className => {
    const words = String(className || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(w => NUMBER_WORDS[Number(w)] || w);
    const bands = NCTB_BANDS.filter(b => words.some(w => b.classes.includes(w)));
    const list = (bands.length ? bands : NCTB_BANDS).flatMap(b => b.subjects);
    return [...new Set(list)];
  };

  // Subject lists: the teacher's own subjects, then what is already saved, then the NCTB names for the class.
  // Subjects are never typed: a list of the teacher's own, the class's and all other subjects on the school's list.
  QZ.subjectGroups = className => {
    const S = window.CCPC_SUBJECTS, all = S.names('study');
    const own = (window._mySubjectNames ? window._mySubjectNames() : []).map(n => S.find(n)).filter(n => all.includes(n));
    return [['Your subjects', own], [className ? `Class ${String(className).replace(/^class\s+/i, '')}` : 'Common subjects', QZ.nctbSubjects(className).filter(n => all.includes(n))], ['All other subjects', all]];
  };
  QZ.subjectSelect = function (host, cfg) {
    const S = window.CCPC_SUBJECTS;
    host.innerHTML = `<select class="qz-input" ${cfg.id ? `id="${cfg.id}"` : ''} aria-label="${esc(cfg.label || 'Subject')}"></select>`;
    const input = host.querySelector('select');
    let value = S.find(cfg.value) || cfg.value || '', drawn = '';
    const draw = () => {
      const html = S.options(QZ.subjectGroups(cfg.className ? cfg.className() : ''), value, cfg.blank || 'Choose a subject');
      if (html !== drawn) { input.innerHTML = drawn = html; input.value = value; }
    };
    draw();
    S.load().then(draw);
    input.addEventListener('pointerdown', draw);   // the class may have changed since
    input.addEventListener('focus', draw);
    input.addEventListener('change', () => { value = input.value; drawn = ''; cfg.onChange(value); });
    return { input, set(v) { value = S.find(v) || v || ''; drawn = ''; draw(); } };
  };
  QZ.subjectOptions = (values, className) => {
    const seen = new Set();
    return [...(window._mySubjectNames ? window._mySubjectNames() : []), ...values, ...QZ.nctbSubjects(className)]
      .filter(v => { const k = norm(v); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  };

  // Distinct values for one level, narrowed by the levels above it. Lesson
  // plans write "Class Four" where student records say "Four".
  const classKey = v => norm(v).replace(/^class\s+/, '');
  QZ.tagValues = function (tags, level, above) {
    const depth = QZ.TAG_LEVELS.indexOf(level);
    const same = (row, k) => !above[k] || (k === 'class_name' ? classKey(row[k]) === classKey(above[k]) : norm(row[k]) === norm(above[k]));
    const seen = new Map();
    (tags || []).forEach(row => {
      if (QZ.TAG_LEVELS.slice(0, depth).every(k => same(row, k)) && row[level]) {
        const key = norm(row[level]);
        if (!seen.has(key)) seen.set(key, row[level]);
      }
    });
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  };

  // ── Video and animation stems ─────────────────────────────────────────────
  // parseClock and parseMedia mirror lib/quiz-core.mjs — change both.

  QZ.MEDIA_MAX_BYTES = 25 * 1024 * 1024;
  QZ.MEDIA_MIME = ['video/mp4', 'video/webm', 'image/gif', 'image/webp'];
  const MEDIA_NAMES = { youtube: 'YouTube', vimeo: 'Vimeo', drive: 'Google Drive', file: 'Video', animation: 'Animation' };

  QZ.parseClock = v => {
    const t = String(v ?? '').trim().toLowerCase();
    if (!t) return null;
    if (/^\d+$/.test(t)) return Number(t);
    let m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : null;
  };

  QZ.parseMedia = input => {
    let raw = String(input ?? '').trim();
    const frame = raw.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
    if (frame) raw = frame[1].replace(/&amp;/g, '&');
    if (!raw || raw.length > 1000 || /\s/.test(raw)) return null;
    if (/^\/\//.test(raw)) raw = `https:${raw}`;
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
    let url;
    try { url = new URL(raw); } catch (_) { return null; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    const param = k => url.searchParams.get(k);
    if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
      let id = null;
      if (host === 'youtu.be') id = parts[0];
      else if (parts[0] === 'watch') id = param('v');
      else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1];
      if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return null;
      return { type: 'youtube', vid: id, url: `https://www.youtube.com/watch?v=${id}`, start: QZ.parseClock(param('t') || param('start')), end: QZ.parseClock(param('end')) };
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const at = parts.findIndex(x => /^\d{6,12}$/.test(x));
      if (at < 0) return null;
      const id = parts[at];
      const hash = param('h') || (/^[a-f0-9]{8,16}$/i.test(parts[at + 1] || '') ? parts[at + 1] : '');
      return { type: 'vimeo', vid: id, hash: /^[a-f0-9]{8,16}$/i.test(hash) ? hash : '', url: `https://vimeo.com/${id}${/^[a-f0-9]{8,16}$/i.test(hash) ? `/${hash}` : ''}`, start: null, end: null };
    }
    if (host === 'drive.google.com') {
      const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : param('id');
      if (!/^[A-Za-z0-9_-]{10,}$/.test(id || '')) return null;
      return { type: 'drive', vid: id, url: `https://drive.google.com/file/d/${id}/view`, start: null, end: null };
    }
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null;   // browsers trust localhost like https
    if (/\.(mp4|webm|m4v|ogv)$/i.test(url.pathname)) return { type: 'file', url: url.href, start: null, end: null };
    if (/\.(gif|webp)$/i.test(url.pathname)) return { type: 'animation', url: url.href, start: null, end: null };
    return null;
  };

  // A new media value for a question. watch_sec is added to the per-question timer.
  QZ.newMedia = (found, duration) => {
    const span = found.end && found.end > (found.start || 0) ? found.end - (found.start || 0) : null;
    const length = duration ? Math.ceil(duration) - (found.start || 0) : null;
    const guess = found.type === 'animation' ? 10 : span || length || 60;
    return { ...found, watch_sec: Math.min(600, Math.max(1, guess)) };
  };

  QZ.mediaName = media => (media ? MEDIA_NAMES[media.type] || 'Video' : '');

  // A still with a play button; the real player is created on the first tap, so
  // long question lists stay light.
  QZ.mediaHtml = media => {
    const m = media && QZ.parseMedia(media.url);
    if (!m) return '';
    if (m.type === 'animation') return `<div class="qz-media anim"><img src="${esc(m.url)}" alt="Animation for this question" loading="lazy"></div>`;
    const still = m.type === 'youtube' ? `<img src="https://i.ytimg.com/vi/${m.vid}/hqdefault.jpg" alt="" loading="lazy" style="object-fit:cover">` : '';
    return `<div class="qz-media" data-url="${esc(m.url)}" data-start="${Number(media.start) || ''}" data-end="${Number(media.end) || ''}">${still}<button type="button" data-qz-play aria-label="Play the video"><b>▶</b></button><span class="qz-media-tag">${QZ.mediaName(m)}</span></div>`;
  };

  QZ.playerHtml = media => {
    const m = media && QZ.parseMedia(media.url);
    if (!m) return '';
    const start = Number(media.start) || 0, end = Number(media.end) || 0;
    const frame = src => `<iframe src="${esc(src)}" title="Question video" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    if (m.type === 'youtube') return frame(`https://www.youtube-nocookie.com/embed/${m.vid}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ''}${end ? `&end=${end}` : ''}`);
    if (m.type === 'vimeo') return frame(`https://player.vimeo.com/video/${m.vid}?autoplay=1&playsinline=1${m.hash ? `&h=${m.hash}` : ''}`);
    if (m.type === 'drive') return frame(`https://drive.google.com/file/d/${m.vid}/preview`);
    if (m.type === 'animation') return `<img src="${esc(m.url)}" alt="">`;
    const clip = start || end ? `#t=${start}${end ? `,${end}` : ''}` : '';
    return `<video src="${esc(m.url + clip)}" controls autoplay playsinline controlslist="nodownload"></video>`;
  };

  document.addEventListener('click', e => {
    const button = e.target.closest && e.target.closest('[data-qz-play]');
    if (!button) return;
    e.preventDefault();
    e.stopPropagation();
    const box = button.parentElement;
    box.innerHTML = QZ.playerHtml({ url: box.dataset.url, start: box.dataset.start, end: box.dataset.end });
  }, true);

  // Length of a video file or address; null if this browser cannot read it.
  QZ.videoDuration = source => new Promise(resolve => {
    const video = document.createElement('video');
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const done = value => {
      clearTimeout(timer);
      if (typeof source !== 'string') URL.revokeObjectURL(url);
      video.removeAttribute('src');
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 8000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => done(null);
    video.src = url;
  });

  // The file goes straight to storage using a one-off address from the server.
  QZ.uploadMedia = async (file, onProgress) => {
    const mime = file && file.type;
    if (!QZ.MEDIA_MIME.includes(mime)) throw new Error('Use an MP4 or WebM video, or a GIF animation.');
    if (file.size > QZ.MEDIA_MAX_BYTES) throw new Error('That file is over 25 MB. Upload it to YouTube (it can be Unlisted) and paste the link instead.');
    const duration = /^video\//.test(mime) ? await QZ.videoDuration(file) : null;
    const ticket = await QZ.api('create_media_upload', { mime, size: file.size });
    await new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', ticket.upload_url);
      x.setRequestHeader('Content-Type', mime);
      x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Upload failed (${x.status}). Please try again.`)));
      x.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
      x.send(file);
    });
    return { url: ticket.url, duration, unplayable: /^video\//.test(mime) && duration === null };
  };

  // ── Questions ─────────────────────────────────────────────────────────────

  QZ.isTrueFalse = q => {
    const texts = (q.options || []).map(o => norm(o.text));
    return q.type !== 'multi' && texts.length === 2 && (texts.join() === 'true,false' || texts.join() === 'সত্য,মিথ্যা');
  };
  QZ.blankQuestion = tags => ({
    key: QZ.uid(), type: 'single', tf: false, text: '', image: null, media: null,
    options: [0, 1, 2, 3].map(i => ({ id: QZ.OPTION_IDS[i], text: '', image: null })),
    correct: [], marks: 1, explanation: '', fixed_order: false, time_sec: null,
    chapter: (tags && tags.chapter) || '', topic: (tags && tags.topic) || '',
  });
  QZ.isBlank = q => !String(q.text || '').trim() && !q.image && !q.media && (q.options || []).every(o => !String(o.text || '').trim() && !o.image);

  // Mirrors validateQuestion in lib/quiz-core.mjs (the server checks again).
  QZ.problem = q => {
    if (q.media && !QZ.parseMedia(q.media.url)) return 'That video link cannot be played here.';
    if (!String(q.text || '').trim() && !q.image && !q.media) return 'Write the question, or add a picture or video.';
    const options = q.options || [];
    if (options.length < 2) return 'Add at least two options.';
    if (options.some(o => !String(o.text || '').trim() && !o.image)) return 'Every option needs text or a picture.';
    const correct = (q.correct || []).filter(id => options.some(o => o.id === id));
    if (!correct.length) return 'Mark the correct answer.';
    if (q.type !== 'multi' && correct.length !== 1) return 'A single-answer question needs exactly one correct option.';
    if (!(Number(q.marks) > 0)) return 'Marks must be more than 0.';
    return null;
  };

  QZ.wideOptions = options => (options || []).some(x => x.image || String(x.text || '').length > 22 || String(x.text || '').split(/\s+/).some(w => w.length > 10));

  // The student's screen, for the live preview.
  QZ.phoneHtml = function (q, opt) {
    const o = opt || {};
    const theme = QZ.THEMES[o.theme] || QZ.THEMES.ocean;
    const labels = QZ.LABELS[o.labels] || QZ.LABELS.ABCD;
    const total = Math.max(1, o.total || 1);
    const index = Math.min(total - 1, o.index || 0);
    const segs = Math.min(total, 12);
    // Two columns only when no option would wrap in the middle of a word.
    const wide = QZ.wideOptions(q.options);
    const watch = (q.media && Number(q.media.watch_sec)) || 0;
    const timer = o.timerMode === 'per_question' ? `${Number(q.time_sec || o.seconds || 30) + watch}s` : o.timerMode === 'none' ? '0:07' : `${Math.max(1, Math.round(o.minutes || 10))}:00`;
    return `
      <div class="qz-screen qz-font" style="--t1:${theme[0]};--t2:${theme[1]}">
        <div class="qz-hud"><span class="qz-pill qz-num">⏱ ${timer}</span>
          <span class="qz-segs">${Array.from({ length: segs }, (_, i) => `<span class="qz-seg ${i <= Math.floor((index / total) * segs) ? 'on' : ''}"></span>`).join('')}</span>
          <span class="qz-pill qz-num">★ 0</span></div>
        <div class="flex flex-wrap items-center justify-between gap-1 mt-3">
          <span class="qz-pill">Question ${index + 1} of ${total}</span>
          <span class="qz-pill">${q.type === 'multi' ? 'Select all that apply' : `${Number(q.marks) || 1} mark${Number(q.marks) > 1 ? 's' : ''}`}</span>
        </div>
        <div class="qz-qcard">${q.text ? esc(q.text) : q.image || q.media ? '' : '<span style="opacity:.4">Your question appears here…</span>'}${q.media ? `<div style="margin-top:${q.text ? 8 : 0}px">${QZ.mediaHtml(q.media)}</div>` : ''}${q.image ? `<img src="${esc(q.image)}" alt="">` : ''}</div>
        <div class="qz-opts ${wide ? 'one' : ''}">
          ${(q.options || []).map((x, i) => `
            <div class="qz-tile ${o.showKey && (q.correct || []).includes(x.id) ? 'sel' : ''}" style="background:${QZ.COLORS[i % 6]}">
              <span class="qz-badge">${labels[i]}</span>
              <span style="min-width:0">${x.image ? `<img src="${esc(x.image)}" alt="">` : ''}${esc(x.text || '')}</span>
            </div>`).join('')}
        </div>
      </div>`;
  };

  QZ.showPhone = function (q, opt) {
    QZ.modal({ id: 'qzPhoneModal', title: 'Student view', size: 'sm', html: `<div class="qz-phone">${QZ.phoneHtml(q, opt)}</div>` });
  };

  // ── Pictures ──────────────────────────────────────────────────────────────

  const dataBytes = url => Math.ceil((url.length - url.indexOf(',') - 1) * 0.75);

  QZ.compressImage = function (file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || '')) return reject(new Error('Choose a picture file.'));
      if (file.size > 15 * 1024 * 1024) return reject(new Error('That picture is over 15 MB.'));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas');
        let side = 1200, out = '';
        for (let round = 0; round < 6; round++, side = Math.round(side * 0.78)) {
          const scale = Math.min(1, side / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; // transparent PNGs would otherwise turn black
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          for (const quality of [0.85, 0.74, 0.62, 0.5]) {
            out = canvas.toDataURL('image/jpeg', quality);
            if (dataBytes(out) <= 150 * 1024) return resolve(out);
          }
          if (side < 700 && dataBytes(out) <= 290 * 1024) return resolve(out);
        }
        return dataBytes(out) <= 290 * 1024 ? resolve(out) : reject(new Error('Could not shrink that picture enough.'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be read as a picture.')); };
      img.src = url;
    });
  };

  QZ.uploadImage = async file => (await QZ.api('upload_image', { base64: await QZ.compressImage(file) })).url;

  // What an Excel picture cell may hold: an https link, or one of our own pictures.
  QZ.isPictureLink = v => /^https:\/\/\S+$/i.test(v) || /^http:\/\/\S+\/storage\/v1\/object\/public\/\S+$/i.test(v);

  // A picture given as a web link (Excel import): the server reads it, then it is
  // shrunk and kept with our own pictures, so it cannot disappear later.
  QZ.pictureFromLink = async link => {
    const got = await QZ.api('fetch_image', { link });
    if (got.url) return got.url; // already one of ours
    const blob = await (await fetch(got.base64)).blob();
    return QZ.uploadImage(blob);
  };

  // ── Pictures on a flashcard ──────────────────────────────────────────────

  // Up to three on each side, each with a description. A card saved earlier has
  // one picture in front_image / back_image.
  const LAYOUTS = [['horizontal', 'Horizontal'], ['vertical', 'Vertical'], ['random', 'Random']];
  const layoutOf = v => (LAYOUTS.some(([key]) => key === v) ? v : 'vertical');
  const picsOf = (card, side) => (Array.isArray(card?.[`${side}_pics`]) ? card[`${side}_pics`]
    : card?.[`${side}_image`] ? [{ url: card[`${side}_image`] }] : []);

  // A random arrangement mixes the order and the sizes each time it is drawn.
  function shots(pics, layout) {
    const list = pics.filter(p => /^https?:\/\//i.test(String(p.url || '')));
    if (!list.length) return '';
    let mix = '';
    if (layout === 'random' && list.length > 1) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      mix = ` mix${Math.floor(Math.random() * 3)}`;
    }
    return `<span class="fc-shots ${layoutOf(layout)} n${list.length}${mix}">${list.map(p => `<span class="fc-shot"><img src="${QZ.esc(p.url)}" alt="${QZ.esc(p.note || 'Picture on the card')}" loading="lazy">${p.note ? `<em>${QZ.esc(p.note)}</em>` : ''}</span>`).join('')}</span>`;
  }

  QZ.card = { PICTURES: 3, LAYOUTS, layoutOf, picsOf, shots };

  QZ.imageFromEvent = e => {
    const items = (e.clipboardData && e.clipboardData.items) || (e.dataTransfer && e.dataTransfer.items) || [];
    for (const item of items) {
      if (item.kind === 'file' && /^image\//.test(item.type)) return item.getAsFile();
    }
    const files = (e.dataTransfer && e.dataTransfer.files) || [];
    return [...files].find(f => /^image\//.test(f.type)) || null;
  };

  // Some Android WebViews only open the picker for an input that is in the page.
  QZ.pickFile = accept => new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.className = 'hidden';
    input.setAttribute('data-qz-pick', '');
    const done = file => { input.remove(); resolve(file || null); };
    input.addEventListener('change', () => done(input.files[0]));
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });

  // ── Smart floating Study Zone tutorial button (non-intrusive) ─────────────
  const TUTORIAL_VID = 'yUOAgPEYRUk';
  const TUTORIAL_URL = `https://youtu.be/${TUTORIAL_VID}`;
  let tutorialDismissed = false;

  QZ.openTutorialModal = function () {
    const m = QZ.modal({
      id: 'studyZoneTutorialModal',
      title: 'Study Zone & Lesson Plan Tutorial (Bangla)',
      size: 'lg',
      html: `<div class="space-y-3">
        <div class="relative w-full overflow-hidden rounded-2xl bg-slate-950 shadow-inner" style="padding-top:56.25%;">
          <iframe class="absolute inset-0 w-full h-full border-0" src="https://www.youtube-nocookie.com/embed/${TUTORIAL_VID}?rel=0" title="CCPC Study Zone Tutorial" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500">
          <span>Step-by-step Bangla guide: Lesson Plans, Flashcards, Question Bank, Quizzes &amp; Study Material</span>
          <a href="${TUTORIAL_URL}" target="_blank" rel="noopener" class="px-3.5 py-2 rounded-xl bg-red-600 text-white font-black text-[10px] uppercase tracking-widest hover:bg-red-700">Open on YouTube</a>
        </div>
      </div>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain" data-close>Close</button>`,
    });
    m.footer.querySelector('[data-close]')?.addEventListener('click', () => m.close());
  };

  function syncTutorialFab() {
    let fab = document.getElementById('qz-tutorial-fab');
    const vc = document.getElementById('view-container');
    const inStudyZone = Boolean(vc && vc.querySelector('.qz-wrap, .wq, .qz-head'));
    const hasModal = Boolean(document.querySelector('.qz-modal-back'));
    if (!inStudyZone || tutorialDismissed || hasModal) {
      if (fab) fab.style.display = 'none';
      return;
    }
    if (!fab) {
      fab = document.createElement('div');
      fab.id = 'qz-tutorial-fab';
      fab.style.cssText = 'position:fixed;bottom:84px;right:18px;z-index:42;display:flex;align-items:center;gap:4px;background:rgba(15,23,42,0.92);color:#fff;border:1.5px solid rgba(56,189,248,0.65);border-radius:999px;padding:6px 10px 6px 12px;box-shadow:0 8px 24px rgba(15,23,42,0.28);backdrop-filter:blur(8px);';
      fab.innerHTML = `<button type="button" data-tut-open style="display:inline-flex;align-items:center;gap:6px;background:none;border:0;color:#fff;font-size:11px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;cursor:pointer;padding:2px 4px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:999px;background:#ef4444;font-size:10px;">▶</span><span>Tutorial</span></button><button type="button" data-tut-hide aria-label="Hide tutorial button" style="background:none;border:0;color:#94a3b8;font-size:14px;line-height:1;cursor:pointer;padding:2px 4px;">×</button>`;
      fab.querySelector('[data-tut-open]').addEventListener('click', () => QZ.openTutorialModal());
      fab.querySelector('[data-tut-hide]').addEventListener('click', () => { tutorialDismissed = true; fab.style.display = 'none'; });
      document.body.appendChild(fab);
    }
    fab.style.display = 'flex';
  }

  if (typeof MutationObserver !== 'undefined') {
    const startObs = () => {
      const vc = document.getElementById('view-container');
      if (!vc) return;
      new MutationObserver(() => syncTutorialFab()).observe(vc, { childList: true });
      new MutationObserver(() => syncTutorialFab()).observe(document.body, { childList: true });
      syncTutorialFab();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObs);
    else startObs();
  }
})();
