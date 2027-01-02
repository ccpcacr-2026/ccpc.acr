/* Maths equations for the portal — one shared helper, loaded on demand.
 *
 * Write an equation between dollar signs and it is shown as real maths:
 *     $\frac{a}{b}$   $x^2+3x-4=0$   $\sqrt{16}=4$   $$\int_0^1 x\,dx$$ (own line)
 * also \( ... \) and \[ ... \]. Plain text around it is left as it is.
 * A price like "$5 and $10" is not taken for an equation (no space just inside the dollar signs).
 *
 *   CCPC_MATH.ready()      -> Promise; loads KaTeX (script + style + fonts) once
 *   CCPC_MATH.loaded()     -> true once KaTeX is there
 *   CCPC_MATH.has(text)    -> does the text contain an equation?
 *   CCPC_MATH.toHtml(text) -> safe HTML: text escaped, equations drawn (plain text if KaTeX is not loaded)
 *   CCPC_MATH.split(text)  -> [{text}|{tex, raw}] pieces in order (used by the Word papers)
 *   CCPC_MATH.CSS_URL      -> style sheet a separate page (print window, iframe) must link to
 *
 * See "Maths equations" in GEMINI.md before showing maths anywhere new.
 */
(function () {
  'use strict';
  if (window.CCPC_MATH) return;
  const VER = '0.16.11';
  const BASE = 'https://cdn.jsdelivr.net/npm/katex@' + VER + '/dist/';
  let loading = null;

  function ready() {
    if (window.katex) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-katex]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = BASE + 'katex.min.css'; l.setAttribute('data-katex', '1');
        document.head.appendChild(l);
      }
      const sc = document.createElement('script');
      sc.src = BASE + 'katex.min.js';
      sc.onload = () => resolve();
      sc.onerror = () => { sc.remove(); loading = null; reject(new Error('Could not load the equation tool.')); };
      document.head.appendChild(sc);
    });
    return loading;
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // $$..$$  \[..\]  \(..\)  $..$ (no space just inside, not followed by a digit)
  const pattern = () => /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?![\s$])([^$\n]*?[^\s$\\])\$(?!\d)/g;
  const has = text => pattern().test(String(text == null ? '' : text));

  function draw(tex, display, original) {
    if (!window.katex) return esc(original);
    try {
      return window.katex.renderToString(tex.trim(), { displayMode: display, throwOnError: false, strict: 'ignore', trust: false });
    } catch (e) { return esc(original); }
  }
  function toHtml(raw) {
    const s = String(raw == null ? '' : raw);
    let out = '', last = 0;
    s.replace(pattern(), (m, a, b, c, d, at) => {
      out += esc(s.slice(last, at));
      out += draw(a || b || c || d, !!(a || b), m);
      last = at + m.length;
      return m;
    });
    return out + esc(s.slice(last));
  }

  function split(raw) {
    const s = String(raw == null ? '' : raw), out = [];
    let last = 0;
    s.replace(pattern(), (m, a, b, c, d, at) => {
      if (at > last) out.push({ text: s.slice(last, at) });
      out.push({ tex: (a || b || c || d).trim(), raw: m });
      last = at + m.length;
      return m;
    });
    if (last < s.length) out.push({ text: s.slice(last) });
    return out;
  }

  window.CCPC_MATH = { ready, loaded: () => !!window.katex, has, split, toHtml, CSS_URL: BASE + 'katex.min.css' };
})();
