/* The profile on a phone, laid out like a social profile: cover band, round photo with a completion ring,
   profile % / XP / level beside it, name and designation, detail chips, pill buttons, underlined tabs,
   then the sections as white cards. Desktop keeps its own layout.
   Nothing is stored or sent from here: the header reads the form that is already on the page and its
   buttons call the page's own Edit / Preview / Print / Text size. */
(function () {
  'use strict';

  const R = '#profileRoot.pm';
  const CSS = `
  #pmHead,#pmFab{display:none}
  @media screen and (max-width:767px){
    #pmFab:not([hidden]){position:fixed;right:14px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:9980;display:flex;align-items:center;gap:7px;height:48px;padding:0 18px;border:0;border-radius:99px;background:#1d4ed8;color:#fff;font-size:14px;font-weight:700;box-shadow:0 8px 22px rgba(29,78,216,.4)}
    #pmFab:active{transform:scale(.97)}
    ${R} #profileTitleBlock,${R} #photoHeader,${R} #profileLockBanner{display:none !important}
    ${R}{padding-bottom:5.5rem}
    ${R} #pmHead{display:block;order:-2;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;margin-bottom:8px}
    ${R} #xpCard:not(.pm-open){display:none}
    ${R} #xpCard{order:-1;margin-bottom:8px}
    ${R} #xpCard > button{display:none !important}
    ${R} #xpCard [data-xp-detail]{margin-top:0;border-radius:12px}
    #pmHead [hidden]{display:none !important}
    #pmHead .pm-cover{height:112px;background-color:#1c2c5b}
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
    ${R} #teacherForm.form-locked .pf-input::placeholder{color:transparent !important;-webkit-text-fill-color:transparent !important;opacity:0 !important}
    ${R} #teacherForm.form-locked .pf-input::-webkit-calendar-picker-indicator{display:none}
  }

  /* Desktop: a profile header with cover and photo, then an "About" layout: sections on the left, details on the right. */
  @media screen and (min-width:768px){
    ${R}{display:block !important;max-width:1120px !important;padding-bottom:6rem}
    ${R} #profileTitleBlock,${R} #photoHeader,${R} #profileLockBanner{display:none !important}
    #pmFab:not([hidden]){position:fixed;right:5.5rem;bottom:1rem;z-index:9980;display:flex;align-items:center;gap:8px;height:56px;padding:0 24px;border:0;border-radius:99px;background:#1d4ed8;color:#fff;font-size:14px;font-weight:700;box-shadow:0 10px 28px rgba(29,78,216,.38);cursor:pointer;transition:transform .15s}
    #pmFab:hover{transform:translateY(-2px)}
    ${R} #pmHead{display:block;position:relative;background:#fff;border:1px solid #e8ebf0;border-radius:20px;overflow:hidden;margin-bottom:16px;box-shadow:0 1px 2px rgba(15,23,42,.04),0 12px 32px -18px rgba(15,23,42,.22)}
    ${R} #xpCard:not(.pm-open){display:none}
    ${R} #xpCard{margin-bottom:16px}
    ${R} #xpCard > button{display:none !important}
    ${R} #xpCard [data-xp-detail]{margin-top:0;border-radius:16px}
    #pmHead [hidden]{display:none !important}
    #pmHead .pm-cover{height:180px;background-color:#1c2c5b}
    #pmHead .pm-body{position:relative;display:grid;grid-template-columns:184px minmax(0,1fr) auto;column-gap:26px;align-content:start;padding:0 32px 24px}
    #pmHead .pm-top{display:contents}
    #pmHead .pm-photo{grid-column:1;grid-row:1 / span 6;position:relative;width:184px;height:184px;margin-top:-92px;border-radius:50%;padding:4px;border:0;cursor:pointer;background:conic-gradient(#16a34a calc(var(--pm-pct,0)*1%),#e5e7eb 0);box-shadow:0 8px 24px rgba(15,23,42,.16)}
    #pmHead .pm-face{position:absolute;inset:4px;border-radius:50%;border:5px solid #fff;background:#e2e8f0;overflow:hidden;display:grid;place-items:center}
    #pmHead .pm-face img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    #pmHead .pm-ini{font-size:54px;font-weight:700;color:#64748b}
    #pmHead .pm-cam{position:absolute;right:10px;bottom:12px;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#fff;color:#1d4ed8;border:1px solid #dbe3ef;box-shadow:0 2px 6px rgba(15,23,42,.16)}
    #pmHead .pm-cam svg{width:19px;height:19px}
    #pmHead .pm-name{grid-column:2;margin:18px 0 0;font-size:30px;line-height:1.15;font-weight:750;color:#0f172a;letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
    #pmHead .pm-bn{grid-column:2;margin:3px 0 0;font-size:16px;color:#475569}
    #pmHead .pm-role{grid-column:2;margin:5px 0 0;font-size:16px;line-height:1.35;color:#1e293b}
    #pmHead .pm-meta{grid-column:2;margin:3px 0 0;font-size:13px;color:#64748b}
    #pmHead .pm-chips{grid-column:2;display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
    #pmHead .pm-chip{display:flex;align-items:center;gap:6px;height:32px;padding:0 13px;border-radius:99px;background:#f1f5f9;color:#334155;font-size:13px;font-weight:600}
    #pmHead .pm-chip svg{color:#1d4ed8}
    #pmHead .pm-stats{grid-column:3;grid-row:3 / span 4;justify-self:end;align-self:start;display:flex;gap:4px;margin-top:12px}
    #pmHead .pm-stat{min-width:84px;min-height:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:14px;border:0;background:#f8fafc;cursor:pointer;transition:background .15s}
    #pmHead .pm-stat:hover{background:#eef2f7}
    #pmHead .pm-stat b{font-size:20px;line-height:1.1;font-weight:750;color:#0f172a;font-variant-numeric:tabular-nums}
    #pmHead .pm-stat small{margin-top:2px;font-size:11.5px;font-weight:600;color:#64748b}
    #pmHead .pm-acts{grid-column:3;grid-row:1 / span 2;justify-self:end;align-self:start;display:flex;gap:8px;margin-top:18px}
    #pmHead .pm-btn{height:40px;display:flex;align-items:center;justify-content:center;gap:7px;padding:0 18px;border-radius:11px;border:1px solid transparent;background:#f1f5f9;color:#1e293b;font-size:14px;font-weight:600;white-space:nowrap;cursor:pointer;transition:background .15s}
    #pmHead .pm-btn:hover{background:#e2e8f0}
    #pmHead .pm-btn.pm-main{background:#1d4ed8;color:#fff}
    #pmHead .pm-btn.pm-main:hover{background:#1e40af}
    #pmHead .pm-btn.pm-dots{width:40px;padding:0}
    #pmHead .pm-more{position:absolute;right:32px;top:66px;z-index:5;display:flex;align-items:center;gap:6px;padding:8px 10px;border-radius:14px;background:#fff;border:1px solid #e2e8f0;box-shadow:0 12px 28px -10px rgba(15,23,42,.25)}
    #pmHead .pm-more span{font-size:12px;font-weight:600;color:#475569;margin-right:4px}
    #pmHead .pm-more button{width:36px;height:36px;border-radius:10px;border:1px solid #dbe3ef;background:#fff;color:#374151;font-weight:700;cursor:pointer}
    #pmHead .pm-more button.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}

    ${R} #profileEditMode:not(.hidden){display:grid !important;grid-template-columns:252px minmax(0,1fr);gap:16px;align-items:start}
    ${R} #profileTabBar{grid-column:1;position:sticky !important;top:12px !important;overflow:visible !important;margin:0 !important;padding:10px !important;background:#fff !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border:1px solid #e8ebf0 !important;border-radius:18px !important;box-shadow:0 1px 2px rgba(15,23,42,.04) !important}
    ${R} #profileTabBar::before{content:"About";display:block;padding:4px 10px 10px;font-size:20px;font-weight:750;color:#0f172a;letter-spacing:-.01em}
    ${R} #profileTabBar > div{flex-direction:column !important;gap:2px !important;min-width:0 !important}
    ${R} .ptab-btn{width:100% !important;min-width:0 !important;height:auto !important;min-height:46px !important;padding:9px 12px !important;border-radius:11px !important;border:0 !important;background:transparent !important;box-shadow:none !important;color:#475569 !important;font-size:14.5px !important;font-weight:600 !important;text-transform:none !important;letter-spacing:0 !important;text-align:left;transition:background .15s,color .15s}
    ${R} .ptab-btn:hover{background:#f1f5f9 !important}
    ${R} .ptab-btn.active-ptab{background:#e8f0fe !important;color:#1d4ed8 !important}
    ${R} .ptab-btn.active-ptab span{color:#1d4ed8 !important}
    ${R} .ptab-btn .tab-bar-wrap{display:none}
    ${R} .ptab-btn .tab-pct{font-size:11.5px !important;font-weight:600 !important;opacity:.75}
    ${R} #teacherForm{grid-column:2;min-width:0}
    ${R} .pcard{background:#fff !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border:1px solid #e8ebf0 !important;border-radius:18px !important;box-shadow:0 1px 2px rgba(15,23,42,.04) !important;overflow:hidden}
    ${R} .pcard-hdr{background:#fff !important;border:0 !important;padding:20px 24px 8px !important;font-size:17px !important;font-weight:700 !important;text-transform:none !important;letter-spacing:-.005em !important;color:#0f172a !important}
    ${R} #teacherForm .pf-rows{padding-bottom:10px}
    ${R} #teacherForm.form-locked .pf-wrap{display:grid !important;grid-template-columns:230px minmax(0,1fr) !important;gap:18px !important;align-items:baseline !important;padding:11px 24px !important;border:0 !important;background:transparent !important}
    ${R} #teacherForm.form-locked .pf-wrap[data-cond-hidden][style*="none"]{display:none !important}
    ${R} #teacherForm.form-locked .pf-wrap:hover{background:#f8fafc !important}
    ${R} #teacherForm.form-locked .pf-lbl{margin:0 !important;font-size:13.5px !important;font-weight:500 !important;text-transform:none !important;letter-spacing:0 !important;color:#64748b !important;line-height:1.4 !important}
    ${R} #teacherForm.form-locked .pf-input{background:transparent !important;border:0 !important;border-radius:0 !important;box-shadow:none !important;min-height:22px !important;height:auto !important;padding:0 !important;font-size:15px !important;font-weight:600 !important;color:#0f172a !important;-webkit-appearance:none;appearance:none;background-image:none !important}
    ${R} #teacherForm.form-locked .pf-input::placeholder{color:transparent !important;-webkit-text-fill-color:transparent !important;opacity:0 !important}
    ${R} #teacherForm.form-locked .pf-input::-webkit-calendar-picker-indicator{display:none}
    ${R} #profilePreviewMode{background:#fff;border:1px solid #e8ebf0;border-radius:18px;padding:16px}
  }
  @media (prefers-reduced-motion:reduce){#pmFab,#pmHead *{transition:none !important}}`;

  // Details, Posts, Photos and About as tabs of one profile page, once the newsfeed is on.
  const SOCIAL = [['details', 'Details'], ['posts', 'Posts'], ['photos', 'Photos'], ['about', 'About']];
  let socialTab = 'details';
  function feedCall(action, payload) {
    const id = window.APP_USER && window.APP_USER.user_id;
    return fetch('/api/exec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: 'feedApi', args: [id, action, payload] }) }).then(r => r.json());
  }
  function showSocial(root, key) {
    socialTab = key;
    root.classList.toggle('pm-social', key !== 'details');
    root.querySelectorAll('#pmTabs button').forEach(b => { b.classList.toggle('on', b.dataset.t === key); b.setAttribute('aria-selected', b.dataset.t === key); });
    let box = document.getElementById('pmFeed');
    if (box) box.remove();
    if (key === 'details') return;
    box = document.createElement('div');
    box.id = 'pmFeed';
    document.getElementById('pmTabs').after(box);
    window.CCPCFeed.embed(box, {
      call: feedCall,
      tab: () => socialTab,
      open: (view, arg) => {
        window._feedOpenArg = view === 'one' ? null : arg;
        window.loadNewsfeedView(view === 'one' ? arg : null, view);
      }
    });
  }
  function socialTabs(root, head) {
    let bar = document.getElementById('pmTabs');
    const on = window._feedOn && window.CCPCFeed && window.CCPCFeed.embed;
    if (!on) { if (bar) { bar.remove(); root.classList.remove('pm-social'); document.getElementById('pmFeed')?.remove(); } return; }
    const cv = head.querySelector('.pm-cover');
    if (cv && !cv.dataset.cover && window.CCPCFeed.cover) { cv.dataset.cover = '1'; window.CCPCFeed.cover(cv, feedCall); }
    if (bar && root.contains(bar)) return;
    socialTab = 'details';
    root.classList.remove('pm-social');
    bar = document.createElement('div');
    bar.id = 'pmTabs';
    bar.setAttribute('role', 'tablist');
    bar.innerHTML = SOCIAL.map(t => `<button type="button" role="tab" data-t="${t[0]}" class="${t[0] === 'details' ? 'on' : ''}" aria-selected="${t[0] === 'details'}">${t[1]}</button>`).join('');
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-t]');
      if (b && b.dataset.t !== socialTab) showSocial(root, b.dataset.t);
    });
    head.after(bar);
  }
  const socialCss = document.createElement('style');
  socialCss.textContent = `
    #profileRoot.pm #pmHead .pm-btn.pm-main{display:none !important}
    /* the portal's older floating Edit: it used to show for a moment before this page took over */
    #profileEditFab{display:none !important}
    #pmTabs{display:flex;background:#fff;border:1px solid #e3e6ea;border-radius:10px;margin-bottom:12px;padding:0 6px}
    #pmTabs button{min-height:44px;padding:0 16px;border:0;background:none;color:#5f6670;font-size:14.5px;font-weight:500;cursor:pointer;box-shadow:inset 0 -2px 0 transparent}
    #pmTabs button.on{color:#17191c;font-weight:600;box-shadow:inset 0 -2px 0 #1f3f8f}
    @media (max-width:767px){#pmTabs{padding:0}#pmTabs button{flex:1;padding:0 4px;font-size:13.5px}}
    html.ccpc-dark #pmTabs{background:#1b1e23;border-color:#2d3239}
    html.ccpc-dark #pmTabs button.on{color:#e6e8eb}
    #profileRoot.pm-social > :not(#pmHead):not(#pmTabs):not(#pmFeed){display:none !important}
    #profileRoot.pm-social #pmFab{display:none !important}
    #profileRoot.pm-social #profileEditMode,#profileRoot.pm-social #profilePreviewMode,#profileRoot.pm-social #profileSaveBar{display:none !important}
  `;
  document.head.appendChild(socialCss);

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
      </div>
      <button type="button" id="pmFab" data-pm="edit" hidden>${icon(I.edit)}<span>Edit</span></button>`;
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

    const edit = q('.pm-main'), isEd = editing();
    q('#pmFab').hidden = isEd || previewing();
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
    sync(root, head);
    socialTabs(root, head);
  }, 300);
})();
