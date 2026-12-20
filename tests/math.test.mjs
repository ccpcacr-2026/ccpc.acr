import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/js/math.js is the one place equations are found in text; KaTeX itself is stubbed here.
function load(withKatex) {
  const code = fs.readFileSync(new URL('../public/js/math.js', import.meta.url), 'utf8');
  const win = {};
  if (withKatex) win.katex = { renderToString: (t, o) => `<m${o.displayMode ? ' d' : ''}>${t}</m>` };
  const ctx = { window: win, document: {} };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return win.CCPC_MATH;
}

test('finds equations between dollar signs, brackets and parentheses', () => {
  const M = load(true);
  assert.equal(M.has('solve $x^2=4$ now'), true);
  assert.equal(M.has('own line $$\\int_0^1 x\\,dx$$'), true);
  assert.equal(M.has('\\(a+b\\) and \\[c\\]'), true);
  assert.equal(M.has('plain words only'), false);
});

test('a price is not an equation', () => {
  const M = load(true);
  assert.equal(M.has('It costs $5 and $10 in total'), false);
  assert.equal(M.has('Tk $5'), false);
  assert.equal(M.toHtml('pay $5 or $10'), 'pay $5 or $10');
});

test('equations are drawn, the words around them are escaped', () => {
  const M = load(true);
  assert.equal(M.toHtml('a < b: $x^2$ & more'), 'a &lt; b: <m>x^2</m> &amp; more');
  assert.equal(M.toHtml('$$y=1$$'), '<m d>y=1</m>');
  assert.equal(M.toHtml('<script>alert(1)</script> $z$'), '&lt;script&gt;alert(1)&lt;/script&gt; <m>z</m>');
});

test('without KaTeX the equation stays as typed text, safely', () => {
  const M = load(false);
  assert.equal(M.loaded(), false);
  assert.equal(M.toHtml('see $a<b$'), 'see $a&lt;b$');
});
