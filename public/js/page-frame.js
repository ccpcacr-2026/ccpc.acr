// On a computer, the pages that are built as a full-screen layer (Events, Class Coordinator, the committee reader) open
// inside the normal page: beside the menu, under the top bar, with the page name in the top bar and the menu item marked.
// On a phone they stay full screen. The look is in styles.css ("Framed pages"); this file only measures and keeps the top bar right.
(function () {
  if (window.CCPC_FRAME) return;
  var PAGES = {
    evPage: { title: 'Events & House Points', nav: 'nav-events', close: 'evClose' },
    coPage: { title: 'Class Coordinator', nav: 'nav-my-classes', close: 'coClose' },
    ciPage: { title: '', nav: '', close: 'ciClose' }
  };
  var root = document.documentElement, open = null, back = null;
  function el(id) { return document.getElementById(id); }
  function wide() { return window.innerWidth >= 768; }
  function measure() {
    var side = el('main-sidebar'), head = el('content-header'), bar = el('dvBar');
    var h = head && head.offsetParent !== null ? head.getBoundingClientRect() : null, s = side ? side.getBoundingClientRect() : null;
    root.style.setProperty('--pg-l', (h ? h.left : s ? Math.max(0, s.right) : 0) + 'px');
    root.style.setProperty('--pg-t', (h ? Math.max(0, h.bottom) : 0) + 'px');
    root.style.setProperty('--pg-b', (bar && bar.offsetParent !== null || bar && getComputedStyle(bar).position === 'fixed' ? Math.max(0, window.innerHeight - bar.getBoundingClientRect().top) : 0) + 'px');
  }
  function mark(id) { [].forEach.call(document.querySelectorAll('.nav-link.active'), function (a) { a.classList.remove('active'); }); var n = id && el(id); if (n) n.classList.add('active'); }
  function shown(id) {
    if (!wide()) return;
    var p = PAGES[id], t = el('content-header-title'), h = el(id).querySelector('header h2'), now = document.querySelector('.nav-link.active');
    measure();
    // one page opened over another (the reader over Events) keeps the first page's way back
    if (!back) back = { title: t ? t.textContent : '', nav: now ? now.id : '' };
    open = { id: id, title: p.title || (h ? h.textContent : '') };
    if (t) t.textContent = open.title;
    if (p.nav) mark(p.nav);
  }
  function gone() {
    var t = el('content-header-title'), under = Object.keys(PAGES).filter(el).pop();
    if (under) { open = null; shown(under); return; }
    if (open && back && t && t.textContent === open.title) { t.textContent = back.title; mark(back.nav); }
    open = back = null;
  }
  // another page was opened from the menu, the search or a link: this one steps aside
  function renamed() {
    var t = el('content-header-title'); if (!open || !wide() || !t || t.textContent === open.title) return;
    Object.keys(PAGES).forEach(function (id) { var b = el(id) && el(PAGES[id].close); if (b) b.click(); });
    if (el('ciPage') && open) t.textContent = open.title;   // "Close without saving?" was answered with No
  }
  function start() {
    new MutationObserver(function (l) {
      l.forEach(function (m) {
        [].forEach.call(m.addedNodes, function (n) { if (PAGES[n.id]) shown(n.id); });
        [].forEach.call(m.removedNodes, function (n) { if (PAGES[n.id] && !el(n.id)) gone(); });
      });
    }).observe(document.body, { childList: true });
    var t = el('content-header-title'); if (t) new MutationObserver(renamed).observe(t, { childList: true, characterData: true, subtree: true });
    window.addEventListener('resize', measure);
    if (window.ResizeObserver && el('main-sidebar')) new ResizeObserver(measure).observe(el('main-sidebar'));
  }
  window.CCPC_FRAME = { measure: measure };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
