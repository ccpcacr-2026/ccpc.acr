// Keeps the page usable on phones with a big system font or the keyboard open.
//  - tells the CSS how tall the fixed top bar really is (--mh-h), so content never starts underneath it
//  - tells the CSS how tall the keyboard is (--kb) on phones that do not resize the page for it
//  - when you tap a field, scrolls it clear of the top bar and the keyboard
// Same file in both portals. Loaded in <head>.
(function () {
  var root = document.documentElement;
  var css = 'html{scroll-padding-top:calc(var(--mh-h,0px) + 12px);scroll-padding-bottom:calc(var(--kb,0px) + 16px)}' +
    // a phone browser's address bar makes 100vh taller than what can be seen
    '@supports(height:100dvh){#app-screen{height:100dvh}}' +
    'html.kb-open .content-area{padding-bottom:calc(var(--kb,0px) + 24px)!important}';
  var st = document.createElement('style'); st.id = 'ccpc-mobile-fit-css'; st.textContent = css; (document.head || root).appendChild(st);

  var header = null;
  function topBarHeight() {
    header = header && header.isConnected ? header : document.getElementById('mobile-header');
    if (!header) return 0;
    var cs = getComputedStyle(header);
    return cs.display === 'none' || cs.position !== 'fixed' ? 0 : Math.ceil(header.getBoundingClientRect().height);
  }
  function measure() { root.style.setProperty('--mh-h', topBarHeight() + 'px'); }

  var vv = window.visualViewport;
  function keyboard() {
    if (!vv) return;
    var k = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--kb', k + 'px');
    root.classList.toggle('kb-open', k > 120);
  }

  var FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]),textarea,select,[contenteditable="true"]';
  function reveal(el) {
    var v = window.visualViewport;
    var top = topBarHeight() + 8, bottom = (v ? v.height + v.offsetTop : window.innerHeight) - 8;
    var r = el.getBoundingClientRect();
    if (r.top < top || r.bottom > bottom) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
  }

  function start() {
    measure(); keyboard();
    var h = document.getElementById('mobile-header');
    if (h && window.ResizeObserver) new ResizeObserver(measure).observe(h);
    window.addEventListener('resize', function () { measure(); keyboard(); });
    window.addEventListener('orientationchange', function () { setTimeout(measure, 300); });
    if (vv) { vv.addEventListener('resize', keyboard); vv.addEventListener('scroll', keyboard); }
    // the bar is shown after sign-in, so look again when the page changes around it
    if (window.MutationObserver && h) new MutationObserver(measure).observe(h, { attributes: true, attributeFilter: ['class', 'style'] });
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if (!t || !t.matches || !t.matches(FIELD)) return;
      setTimeout(function () { if (document.activeElement === t) reveal(t); }, 350); // wait for the keyboard to finish opening
    });
  }
  // the status row of the phone's top bar tucks away while reading further down, and comes back at the top
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (!t || t.id !== 'main-scroll-area') return;
    if (t.scrollTop > 90) document.body.classList.add('hdr-tight'); else if (t.scrollTop < 8) document.body.classList.remove('hdr-tight');
  }, true);

  // The phone's search button floats in the gap under the top bar only while that spot is empty. Where the screen
  // has a button or words there, or once scrolled, it sits in the top bar instead, so it never covers anything.
  var TAPPABLE = 'button,a,input,select,textarea,label,summary,[onclick],[role="button"],[role="tab"]';
  function wordsIn(el, box) {
    var range = document.createRange();
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      range.selectNodeContents(n);
      var rects = range.getClientRects();
      for (var i = 0; i < rects.length; i++) if (rects[i].right > box.left && rects[i].left < box.right && rects[i].bottom > box.top && rects[i].top < box.bottom) return true;
    }
    return false;
  }
  function taken() {
    var bar = document.getElementById('mobileTopBar');
    if (!bar || !bar.offsetHeight) return false;
    var top = bar.getBoundingClientRect().bottom + 2, right = window.innerWidth - 8, box = { left: right - 30, right: right, top: top, bottom: top + 30 };
    for (var x = 0; x < 3; x++) for (var y = 0; y < 3; y++) {
      var under = document.elementsFromPoint(box.left + 1 + x * 14, box.top + 1 + y * 14);
      for (var i = 0; i < under.length; i++) {
        var e = under[i];
        if (bar.contains(e)) continue;
        if (e.closest(TAPPABLE) || wordsIn(e, box)) return true;
        break;
      }
    }
    return false;
  }
  var pending = 0;
  function dock() {
    clearTimeout(pending);
    pending = setTimeout(function () {
      var area = document.getElementById('main-scroll-area');
      document.body.classList.toggle('ms-docked', window.innerWidth < 768 && (document.body.classList.contains('hdr-tight') || (!!area && area.scrollTop > 8) || taken()));
    }, 120);
  }
  function watchSpot() {
    var view = document.getElementById('view-container');
    if (view && window.MutationObserver) new MutationObserver(dock).observe(view, { childList: true, subtree: true });
    document.addEventListener('scroll', dock, true);
    window.addEventListener('resize', dock);
    // a new screen slides in, and fonts and pictures settle late
    document.addEventListener('animationend', dock, true);
    document.addEventListener('click', function () { setTimeout(dock, 700); }, true);
    dock();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchSpot); else watchSpot();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
