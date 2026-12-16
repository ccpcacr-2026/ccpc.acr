/* The profile on a phone, laid out like a social profile: cover band, round photo with a completion ring,
   profile % / XP / level beside it, name and designation, detail chips, pill buttons, underlined tabs,
   then the sections as white cards. Desktop keeps its own layout.
   Nothing is stored or sent from here: the header reads the form that is already on the page and its
   buttons call the page's own Edit / Preview / Print / Text size. */
(function () {
  'use strict';

  const R = '#profileRoot.pm';
  const CSS = `
  #pmHead{display:none}
  @media screen and (max-width:767px){
    ${R} #profileTitleBlock,${R} #photoHeader,${R} #profileLockBanner{display:none !important}
    ${R}{padding-bottom:5.5rem}
    ${R} #pmHead{display:block;order:-2;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;margin-bottom:8px}
    ${R} #xpCard:not(.pm-open){display:none}
    ${R} #xpCard{order:-1;margin-bottom:8px}
    ${R} #xpCard > button{display:none !important}
    ${R} #xpCard [data-xp-detail]{margin-top:0;border-radius:12px}
    #pmHead [hidden]{display:none !important}
    #pmHead .pm-cover{height:72px;background:radial-gradient(120% 140% at 85% 0%,rgba(250,204,21,.38) 0%,rgba(250,204,21,0) 55%),linear-gradient(115deg,#172554 0%,#1d4ed8 62%,#38bdf8 100%)}
    #pmHead .pm-body{padding:0 14px 13px}
    #pmHead .pm-top{display:flex;align-items:flex-end;gap:10px}
    #pmHead .pm-photo{position:relative;flex:none;width:92px;height:92px;margin-top:-42px;border-radius:50%;padding:3px;background:conic-gradient(#16a34a calc(var(--pm-pct,0)*1%),#e5e7eb 0);box-shadow:0 1px 4px rgba(15,23,42,.14)}
    #pmHead .pm-face{position:absolute;inset:3px;border-radius:50%;border:3px solid #fff;background:#e2e8f0;overflow:hidden;display:grid;place-items:center}
    #pmHead .pm-face img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    #pmHead .pm-ini{font-size:27px;font-weight:800;color:#64748b}
    #pmHead .pm-cam{position:absolute;right:-3px;bottom:0;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:#fff;color:#1d4ed8;border:1px solid #dbe3ef;box-shadow:0 1px 3px rgba(15,23,42,.14)}
    #pmHead .pm-stats{flex:1;min-width:0;display:flex;padding-top:6px}
    #pmHead .pm-stat{flex:1 1 0;min-width:0;min-height:44px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:10px;padding:2px;background:transparent}
    #pmHead .pm-stat:active{background:#f3f6fb}
    #pmHead .pm-stat b{font-size:16px;line-height:1.15;font-weight:800;color:#111827;font-variant-numeric:tabular-nums}
    #pmHead .pm-stat small{font-size:10.5px;font-weight:600;color:#6b7280}
    #pmHead .pm-name{margin:8px 0 0;font-size:19px;line-height:1.25;font-weight:800;color:#111827;letter-spacing:-.01em;overflow-wrap:anywhere}
    #pmHead .pm-bn{margin:1px 0 0;font-size:13px;color:#4b5563}
    #pmHead .pm-role{margin:3px 0 0;font-size:14px;line-height:1.35;color:#1f2937}
    #pmHead .pm-meta{margin:2px 0 0;font-size:12px;color:#6b7280}
    #pmHead .pm-chips{display:flex;gap:6px;margin-top:9px;overflow-x:auto;scrollbar-width:none}
    #pmHead .pm-chips::-webkit-scrollbar{display:none}
    #pmHead .pm-chip{flex:none;display:flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:99px;background:#f3f6fb;color:#374151;font-size:12px;font-weight:600}
    #pmHead .pm-chip svg{color:#1d4ed8}
    #pmHead .pm-acts{display:flex;gap:7px;margin-top:11px}
    #pmHead .pm-btn{flex:1 1 0;min-width:0;height:40px;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:99px;border:1.5px solid #1d4ed8;background:#fff;color:#1d4ed8;font-size:13px;font-weight:700;white-space:nowrap;padding:0 8px}
    #pmHead .pm-btn.pm-main{flex:1.35 1 0;background:#1d4ed8;color:#fff}
    #pmHead .pm-btn.pm-dots{flex:0 0 40px;padding:0;border-color:#9ca3af;color:#4b5563}
    #pmHead .pm-btn:active{transform:scale(.97)}
    #pmHead .pm-more{display:flex;align-items:center;gap:6px;margin-top:9px;padding:8px;border-radius:12px;background:#f3f6fb}
    #pmHead .pm-more span{flex:1;font-size:12px;font-weight:600;color:#4b5563}
    #pmHead .pm-more button{width:38px;height:38px;border-radius:10px;border:1px solid #dbe3ef;background:#fff;color:#374151;font-weight:700}
    #pmHead .pm-more button.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}

    ${R} #profileTabBar{top:0 !important;background:#fff !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border:1px solid #e5e7eb !important;border-radius:12px !important;padding:0 4px !important;margin-bottom:8px !important;box-shadow:none !important;scrollbar-width:none}
    ${R} #profileTabBar::-webkit-scrollbar{display:none}
    ${R} #profileTabBar > div{gap:0 !important}
    ${R} .ptab-btn{flex-direction:row !important;align-items:center !important;justify-content:center !important;min-width:0 !important;min-height:44px !important;height:44px !important;padding:0 11px !important;border-radius:0 !important;font-size:13px !important;font-weight:700 !important;text-transform:none !important;letter-spacing:0 !important;background:transparent !important;color:#6b7280 !important;border:0 !important;border-bottom:3px solid transparent !important;box-shadow:none !important}
    ${R} .ptab-btn > div:first-child{gap:6px !important}
    ${R} .ptab-btn.active-ptab{color:#1d4ed8 !important;border-bottom-color:#1d4ed8 !important}
    ${R} .ptab-btn.active-ptab .tab-pct{color:#1d4ed8 !important}
    ${R} .ptab-btn.active-ptab .tab-dot.filled{background:#10b981 !important}
    ${R} .ptab-btn .tab-bar-wrap{display:none}
    ${R} .ptab-btn .tab-pct{display:none}
    ${R} .ptab-btn span{white-space:nowrap}

    ${R} .pcard{background:#fff !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border:1px solid #e5e7eb !important;border-radius:12px !important;margin-bottom:8px !important;box-shadow:none !important}
    ${R} #teacherForm > .psec{margin-top:0 !important}
    ${R} .psec > * + *{margin-top:0 !important}
    ${R} .pcard-hdr{background:#fff !important;border:0 !important;padding:12px 14px 4px !important;font-size:15px !important;font-weight:800 !important;text-transform:none !important;letter-spacing:-.005em !important;color:#111827 !important}
    ${R} .pf-wrap{padding:7px 14px !important;gap:2px !important;border-bottom:0 !important}
    ${R} .pf-lbl{margin:0 !important;font-size:11.5px !important;font-weight:600 !important;text-transform:none !important;letter-spacing:0 !important;color:#6b7280 !important;line-height:1.3 !important}
    ${R} .pf-input{background:#fff !important;border:1px solid #9ca3af !important;border-radius:9px !important;min-height:42px !important;font-size:16px !important;padding:8px 10px !important;box-shadow:none !important}
    ${R} .pf-input:focus{border-color:#1d4ed8 !important;box-shadow:0 0 0 3px rgba(29,78,216,.14) !important}
    ${R} .pf-input.pf-system{background:#f3f4f6 !important;border-color:#e5e7eb !important}
    ${R} #teacherForm.form-locked .pf-wrap{padding:5px 14px !important}
    ${R} #teacherForm.form-locked .pf-input{background:transparent !important;border:0 !important;border-bottom:1px solid #f0f2f5 !important;border-radius:0 !important;min-height:30px !important;height:auto !important;font-size:14.5px !important;font-weight:600 !important;color:#111827 !important;padding:2px 0 6px !important;-webkit-appearance:none;appearance:none;background-image:none !important}
    ${R} #teacherForm.form-locked .pf-input::placeholder{color:transparent !important}
    ${R} #teacherForm.form-locked .pf-input::-webkit-calendar-picker-indicator{display:none}
  }`;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const icon = d => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  };

  function build(root) {
    const head = document.createElement('div');
    head.id = 'pmHead';
    head.innerHTML = `<div class="pm-cover" aria-hidden="true"></div>
      <div class="pm-body">
        <div class="pm-top">
          <button type="button" class="pm-photo" data-pm="photo" aria-label="Change profile photo">
            <span class="pm-face"><span class="pm-ini" aria-hidden="true"></span><img alt="" hidden></span>
            <span class="pm-cam" aria-hidden="true">${icon(I.camera)}</span>
          </button>
          <div class="pm-stats">
            <button type="button" class="pm-stat" data-pm="finish" aria-label="Go to the least filled section"><b data-pm-pct></b><small>Complete</small></button>
            <button type="button" class="pm-stat" data-pm="xp" aria-label="How XP was earned" hidden><b data-pm-xp></b><small>XP ▾</small></button>
            <button type="button" class="pm-stat" data-pm="xp" aria-label="How XP was earned" hidden><b data-pm-level></b><small>Level</small></button>
          </div>
        </div>
        <h2 class="pm-name"></h2>
        <p class="pm-bn" hidden></p>
        <p class="pm-role" hidden></p>
        <p class="pm-meta" hidden></p>
        <div class="pm-chips" hidden></div>
        <div class="pm-acts">
          <button type="button" class="pm-btn pm-main" data-pm="edit"></button>
          <button type="button" class="pm-btn" data-pm="preview"></button>
          <button type="button" class="pm-btn" data-pm="print">Print</button>
          <button type="button" class="pm-btn pm-dots" data-pm="more" aria-label="Text size" aria-expanded="false">${icon(I.dots)}</button>
        </div>
        <div class="pm-more" hidden><span>Text size</span>${[1, 2, 3, 4, 5].map(n => `<button type="button" data-pm-size="${n}" aria-label="Text size ${n}">${n}</button>`).join('')}</div>
      </div>`;
    head.addEventListener('click', e => {
      const size = e.target.closest('[data-pm-size]');
      if (size) { window.setProfileFontSize(+size.dataset.pmSize); sync(root, head); return; }
      const b = e.target.closest('[data-pm]');
      if (!b) return;
      const a = b.dataset.pm;
      if (a === 'photo') { const box = document.getElementById('photoBox'); if (box) box.click(); }
      else if (a === 'edit') {
        if (editing()) window.lockProfileEdit();
        else { if (previewing()) window.toggleProfileMode('edit'); window.enableProfileEdit(); }
      }
      else if (a === 'preview') window.toggleProfileMode(previewing() ? 'edit' : 'preview');
      else if (a === 'xp') {
        const card = document.getElementById('xpCard');
        if (card) {
          const open = !card.classList.contains('pm-open');
          card.classList.toggle('pm-open', open);
          const detail = card.querySelector('[data-xp-detail]');
          if (detail) detail.classList.toggle('hidden', !open);
        }
      }
      else if (a === 'finish') {
        let best = '', low = 101;
        document.querySelectorAll('#profileTabBar .ptab-btn').forEach(t => {
          const p = parseInt((t.querySelector('.tab-pct') || {}).textContent || '0', 10) || 0;
          if (t.id !== 'ptab-career' && p < low) { low = p; best = t.id.replace('ptab-', ''); }
        });
        if (best) {
          if (previewing()) window.toggleProfileMode('edit');
          window.switchProfileTab(best);
          const t = document.getElementById('ptab-' + best);
          if (t) t.scrollIntoView({ block: 'start', inline: 'center', behavior: 'smooth' });
        }
      }
      else if (a === 'print') { const p = document.getElementById('btnPrint'); if (p) p.click(); }
      else if (a === 'more') {
        const m = head.querySelector('.pm-more');
        m.hidden = !m.hidden;
        b.setAttribute('aria-expanded', String(!m.hidden));
      }
      sync(root, head);
    });
    root.insertBefore(head, root.firstChild);
    root.classList.add('pm');
    return head;
  }

  const editing = () => { const f = document.getElementById('teacherForm'); return !!f && !f.classList.contains('form-locked'); };
  const previewing = () => { const p = document.getElementById('profilePreviewMode'); return !!p && !p.classList.contains('hidden'); };
  const field = name => {
    const f = document.getElementById('teacherForm');
    const el = f && f.elements[name];
    return el ? String(el.value || '').trim() : '';
  };
  function put(el, text) {
    if (el.textContent !== text) el.textContent = text;
    if (el.hidden !== !text) el.hidden = !text;
  }

  function sync(root, head) {
    const q = s => head.querySelector(s);
    const name = field('full_name');
    put(q('.pm-name'), name || 'My profile');
    put(q('.pm-bn'), field('name_bengali'));
    put(q('.pm-role'), field('designation'));
    const id = field('teacher_id');
    put(q('.pm-meta'), [field('school_college'), id && 'ID ' + id].filter(Boolean).join(' · '));
    put(q('.pm-ini'), (name || '?').split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase());

    const src = document.getElementById('photoPreviewImg'), img = q('img');
    const url = src && !src.classList.contains('hidden') ? (src.getAttribute('src') || '') : '';
    if (url) { if (img.getAttribute('src') !== url) img.setAttribute('src', url); img.hidden = false; }
    else img.hidden = true;

    const pctEl = document.getElementById('profileFillPct');
    const pct = Math.max(0, Math.min(100, parseInt((pctEl && pctEl.textContent) || '0', 10) || 0));
    put(q('[data-pm-pct]'), pct + '%');
    q('.pm-photo').style.setProperty('--pm-pct', pct);

    const total = document.querySelector('#xpCard [data-xp-total]');
    const level = document.querySelector('#xpCard > button[data-xp-more] > span');
    head.querySelectorAll('[data-pm="xp"]').forEach(b => { b.hidden = !total; });
    if (total) {
      put(q('[data-pm-xp]'), total.textContent.replace(/\s*XP\s*$/, ''));
      q('[data-pm-level]').textContent = level ? level.textContent.trim() : '';
    }

    const joined = field('joining_date');
    const chips = [['phone', field('mobile')], ['drop', field('blood_group')], ['calendar', /^\d{4}/.test(joined) ? 'Since ' + joined.slice(0, 4) : '']].filter(c => c[1]);
    const box = q('.pm-chips'), key = JSON.stringify(chips);
    if (box.dataset.k !== key) {
      box.dataset.k = key;
      box.textContent = '';
      chips.forEach(([k, text]) => {
        const c = document.createElement('span');
        c.className = 'pm-chip';
        c.innerHTML = icon(I[k]);
        c.appendChild(document.createTextNode(text));
        box.appendChild(c);
      });
    }
    box.hidden = !chips.length;

    const edit = q('[data-pm="edit"]'), isEd = editing();
    if (edit.dataset.on !== String(isEd)) {
      edit.dataset.on = String(isEd);
      edit.innerHTML = isEd ? 'Cancel' : icon(I.edit) + '<span>Edit</span>';
    }
    put(q('[data-pm="preview"]'), previewing() ? 'Back' : 'Preview');

    const sel = document.getElementById('fontSizeSelect');
    head.querySelectorAll('[data-pm-size]').forEach(b => b.classList.toggle('on', !!sel && sel.value === b.dataset.pmSize));
  }

  // The profile is drawn and filled by the portal whenever it is opened, so look for it a few times a second.
  setInterval(() => {
    const root = document.getElementById('profileRoot');
    if (!root) return;
    let head = document.getElementById('pmHead');
    if (!head || head.parentElement !== root) { if (head) head.remove(); head = build(root); }
    if (window.innerWidth < 768) sync(root, head);
  }, 300);
})();
