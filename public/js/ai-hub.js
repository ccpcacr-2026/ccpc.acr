/* One button for every AI helper. The helpers keep their own windows and rules (gyany.js, ai-widget.js,
   gemini-agent.js); their separate round buttons are hidden and this button lists what this person may use.
   It starts in the bottom right corner, just above the moving "value of the day" line. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var btn, menu, moved = null;

  var css = 'body.ai-hub-on #gy-btn,body.ai-hub-on #aiw-btn,body.ai-hub-on #gm-btn{display:none !important}'
    + '#aihub-btn{position:fixed;right:1rem;z-index:10002;width:52px;height:52px;border-radius:50%;border:0;padding:0;cursor:pointer;color:#fff;font:900 16px/1 inherit;touch-action:none;'
    + 'background:linear-gradient(135deg,#6d28d9,#2563eb);box-shadow:0 10px 26px rgba(79,70,229,.45);display:none;align-items:center;justify-content:center}'
    + '#aihub-btn.show{display:flex}#aihub-btn .dot{position:absolute;top:4px;right:4px;width:12px;height:12px;border-radius:50%;background:#ef4444;border:2px solid #fff;display:none}#aihub-btn.unread .dot{display:block}'
    + '#aihub-menu{position:fixed;z-index:10003;min-width:230px;max-width:calc(100vw - 16px);background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 20px 55px rgba(15,23,42,.3);padding:6px;display:none;flex-direction:column;gap:2px}'
    + '#aihub-menu.open{display:flex}#aihub-menu button{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:11px;padding:8px 10px;min-height:46px;cursor:pointer;font:800 14px/1.25 inherit;color:#0f172a}'
    + '#aihub-menu button:hover,#aihub-menu button:focus-visible{background:#eef2ff}#aihub-menu small{display:block;font-weight:600;font-size:11.5px;color:#64748b}'
    + '#gy-intro{bottom:var(--aihub-top) !important}body.ai-hub-on #profileEditFab{right:5.25rem !important}'
    + '@media (min-width:768px){body.ai-hub-on #gy-win,body.ai-hub-on #aiw-win,body.ai-hub-on #gm-win{bottom:var(--aihub-top);height:min(640px,calc(100dvh - var(--aihub-top) - 1rem))}}'
    + '@media (max-width:767px){#aihub-btn{width:46px;height:46px;right:.75rem}body.aihub-busy #aihub-btn,body.aihub-typing #aihub-btn,body.sb-open #aihub-btn{display:none}}'
    + 'body:has(#coPage) #aihub-btn,body:has(#evPage) #aihub-btn{display:none}'
    + '@media print{#aihub-btn,#aihub-menu{display:none !important}}';

  var press = function (id) { var e = $(id); if (e) e.click(); };
  var isOpen = function (id) { var e = $(id); return !!e && e.classList.contains('open'); };
  function closeAll() {
    if (isOpen('gy-win')) press('gy-close');
    if (isOpen('aiw-win')) press('aiw-x');
    if (isOpen('gm-win')) press('gm-x');
  }
  function gemini(people) {
    press('gm-btn');
    var p = $('gm-people');
    if (p && (p.textContent === 'Back') !== people) p.click();
  }

  // what this person can use right now
  function options() {
    var list = [], gy = $('gy-btn');
    if (!window.APP_USER || !window.APP_USER.user_id) return list;
    if (window.GYANY && gy && gy.classList.contains('show')) {
      list.push(['Gyany: help', 'How to use the portal', function () { if (document.body.classList.contains('gy-docked') && window.AIW) window.AIW.open('help'); else window.GYANY.open(); }]);
    }
    if ($('gm-btn')) {
      list.push(['Gemini assistant', 'Look things up, prepare work, read files', function () { gemini(false); }]);
      if ($('gm-people') && !$('gm-people').hidden) list.push(['Gemini: who can use', 'Choose who gets it', function () { gemini(true); }]);
    }
    if ($('aiw-btn') && window.AIW) {
      list.push(['Ask AI (your PC)', 'Explains the software', function () { window.AIW.open('ask'); }]);
      list.push(['Change the software', 'You approve before it goes live', function () { window.AIW.open('change'); }]);
    }
    return list;
  }

  function hideMenu() { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
  function showMenu() {
    var list = options();
    if (list.length === 1) { closeAll(); return list[0][2](); }
    menu.innerHTML = '';
    list.forEach(function (o) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.appendChild(document.createTextNode(o[0]));
      var s = document.createElement('small'); s.textContent = o[1]; b.appendChild(s);
      b.onclick = function (e) { e.stopPropagation(); hideMenu(); closeAll(); o[2](); tick(); };
      menu.appendChild(b);
    });
    menu.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    var r = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
    menu.style.top = Math.max(8, r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8) + 'px';
  }

  // above whatever sits at the bottom of the screen: the value line, or a student-style bottom bar
  function startBottom() {
    var bar = $('dvBar');
    if (bar && bar.offsetHeight) {
      var up = window.innerHeight - bar.getBoundingClientRect().top;
      if (up > 0 && up < window.innerHeight / 3) return up + 8;
    }
    return 16;
  }
  function place() {
    var bottom = moved ? moved.b : startBottom();
    btn.style.bottom = bottom + 'px';
    if (moved) btn.style.right = moved.r + 'px';
    document.documentElement.style.setProperty('--aihub-top', (startBottom() + (btn.offsetHeight || 52) + 10) + 'px');
  }

  function tick() {
    var has = options().length > 0;
    btn.classList.toggle('show', has);
    document.body.classList.toggle('ai-hub-on', has);
    document.body.classList.toggle('aihub-busy', isOpen('gy-win') || isOpen('aiw-win') || isOpen('gm-win'));
    var gy = $('gy-btn'), ai = $('aiw-btn');
    btn.classList.toggle('unread', !!((ai && ai.classList.contains('unread')) || (gy && gy.classList.contains('pulse'))));
    if (!has) hideMenu();
    place();
  }

  function build() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement('button'); btn.type = 'button'; btn.id = 'aihub-btn'; btn.title = 'AI helpers';
    btn.setAttribute('aria-label', 'AI helpers'); btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '✨AI<span class="dot"></span>';
    menu = document.createElement('div'); menu.id = 'aihub-menu'; menu.setAttribute('role', 'menu');
    document.body.appendChild(btn); document.body.appendChild(menu);

    // may be dragged out of the way; it is back in the corner the next time the portal is opened
    var drag = null, quiet = 0;
    btn.addEventListener('pointerdown', function (e) { var r = btn.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, r: window.innerWidth - r.right, b: window.innerHeight - r.bottom, on: false }; });
    window.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on && Math.abs(dx) + Math.abs(dy) < 10) return;
      drag.on = true; hideMenu();
      moved = { r: Math.max(4, Math.min(window.innerWidth - btn.offsetWidth - 4, drag.r - dx)), b: Math.max(4, Math.min(window.innerHeight - btn.offsetHeight - 4, drag.b - dy)) };
      place();
    });
    window.addEventListener('pointerup', function () { if (drag && drag.on) quiet = Date.now() + 300; drag = null; });
    window.addEventListener('pointercancel', function () { drag = null; });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (Date.now() < quiet) return;
      if (menu.classList.contains('open')) hideMenu(); else showMenu();
    });
    document.addEventListener('click', function (e) { if (!menu.contains(e.target)) hideMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideMenu(); });
    var typing = function (el) { return !!(el && el.matches && el.matches('textarea,select,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])') && !el.closest('#gy-win,#aiw-win,#gm-win')); };
    document.addEventListener('focusin', function (e) { if (typing(e.target)) document.body.classList.add('aihub-typing'); });
    document.addEventListener('focusout', function () { setTimeout(function () { if (!typing(document.activeElement)) document.body.classList.remove('aihub-typing'); }, 150); });
    window.addEventListener('resize', function () { moved = null; btn.style.right = ''; place(); });
    tick();
    setInterval(tick, 700);
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
