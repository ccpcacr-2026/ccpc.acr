/* Share an event in the newsfeed (Admin). Write the post by hand or with AI, pick a picture (AI, a ready college card or
 * an own photo), then the newsfeed's own post box opens with both, to check, choose who sees it and post.
 * Server: /api/event-share (text and picture only). window.CCPCEventShare.open(event, { done }) */
(function () {
  'use strict';
  if (window.CCPCEventShare) return;
  const COLLEGE = 'Chattogram Cantonment Public College';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k) => { if (window.showToast) window.showToast(m, k); };
  const day = (iso, short) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', short ? { day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const when = e => (!e.date ? '' : e.end_date && e.end_date > e.date ? `${day(e.date, true)} to ${day(e.end_date, true)}` : day(e.date));
  async function api(action, extra) {
    const r = await fetch('/api/event-share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action }, extra)) });
    const j = await r.json().catch(() => null);
    if (!j || j.result !== 'success') throw new Error((j && j.message) || 'Could not reach the server. Try again.');
    return j;
  }
  const CSS = `
.es{position:fixed;inset:0;z-index:1300;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-size:14px;color:#0f172a}
.es *{box-sizing:border-box}.es [hidden]{display:none!important}.es-box{background:#fff;border-radius:20px;width:min(980px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden}
.es-h{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid #e2e8f0}.es-h div{flex:1;min-width:0}.es-h b{display:block;font-size:16px}.es-h small{color:#64748b;font-weight:600}
.es-m{overflow:auto;padding:16px 18px;display:grid;grid-template-columns:1fr 1fr;gap:22px}.es-c{display:flex;flex-direction:column;gap:10px;min-width:0}
.es h4{margin:0;font-size:13px;font-weight:800;color:#334155}.es label.es-l{font-weight:700;font-size:12.5px;color:#475569;display:flex;flex-direction:column;gap:4px}
.es textarea,.es select,.es input[type=text]{width:100%;border:1px solid #cbd5e1;border-radius:12px;padding:9px 12px;font:inherit;font-weight:500;background:#fff;color:#0f172a}
.es-b{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:12px;padding:9px 14px;font:inherit;font-weight:700;cursor:pointer;min-height:40px}.es-b.go{background:#1e3a8a;border-color:#1e3a8a;color:#fff}.es-b:disabled{opacity:.55;cursor:wait}
.es-r{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.es-k{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.es-k .es-b{padding:8px 4px;font-size:12.5px}.es-k .on{background:#eef2ff;border-color:#4338ca;color:#3730a3}
.es-p{border:1px dashed #cbd5e1;border-radius:14px;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;color:#64748b;font-weight:600;text-align:center;padding:12px;overflow:hidden;background:#f8fafc}
.es-p.has{padding:0;border-style:solid}.es-p canvas{width:100%;height:100%;display:block}
.es-e{background:#fee2e2;color:#7f1d1d;border-radius:12px;padding:9px 12px;font-weight:600}.es small.n{color:#64748b;font-weight:500}
.es-f{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid #e2e8f0}.es details summary{cursor:pointer;font-weight:700;font-size:12.5px;color:#3730a3}.es details textarea{margin:8px 0}
.es.ph{padding:0;align-items:stretch}.es.ph .es-box{border-radius:0;max-height:none;height:100%}.es.ph .es-m{display:flex;flex-direction:column;padding:14px;gap:20px;flex:1}.es.ph textarea,.es.ph select,.es.ph input{font-size:16px}
.es.ph .es-k{grid-template-columns:1fr 1fr}.es.ph .es-b{min-height:44px}.es.ph .es-f{padding:10px 14px calc(10px + env(safe-area-inset-bottom))}.es.ph .es-f .go{flex:1}`;
  function css() { if (document.getElementById('es-css')) return; const s = document.createElement('style'); s.id = 'es-css'; s.textContent = CSS; document.head.appendChild(s); }
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be opened.')); i.src = src; });

  const W = 1600, H = 1200;
  function wrap(g, text, max) {
    const out = []; let line = '';
    for (const w of String(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && g.measureText(t).width > max) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line);
    return out;
  }
  // The finished picture: a base (AI picture, own photo or the plain college card) with the college, event and date on it.
  async function paint(cv, st, ev) {
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), font = (w, s) => `${w} ${s}px "Hind Siliguri","Noto Sans Bengali",Inter,system-ui,sans-serif`;
    if (st.base) {
      const i = st.base, k = Math.max(W / i.width, H / i.height);
      g.drawImage(i, (W - i.width * k) / 2, (H - i.height * k) / 2, i.width * k, i.height * k);
    } else {
      const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#16306f'); bg.addColorStop(1, '#0b1a40');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 3;
      for (let r = 160; r < 1500; r += 90) { g.beginPath(); g.arc(W, 0, r, 0, 7); g.stroke(); }
      g.fillStyle = '#d9a521'; g.fillRect(0, H - 20, W, 20);
    }
    if (!st.words && st.base) return;
    const logo = await load('/logo.jpg').catch(() => null), card = !st.base;
    let size = card ? 104 : 78, lines;
    do { g.font = font(800, size); lines = wrap(g, ev.title, W - 160); size -= 6; } while (lines.length > (card ? 4 : 3) && size > 40);
    size += 6;
    const lh = size * 1.22, date = when(ev), blockH = lines.length * lh + (date ? 70 : 0);
    let y = card ? (H - blockH) / 2 + 60 : H - blockH - 64;
    if (!card) {
      const top = y - 190, f = g.createLinearGradient(0, top - 160, 0, H); f.addColorStop(0, 'rgba(8,18,48,0)'); f.addColorStop(.35, 'rgba(8,18,48,.78)'); f.addColorStop(1, 'rgba(8,18,48,.94)');
      g.fillStyle = f; g.fillRect(0, top - 160, W, H);
    }
    const ly = card ? 90 : y - 150, lr = card ? 75 : 52;
    if (logo) { g.save(); g.beginPath(); g.arc(80 + lr, ly + lr, lr, 0, 7); g.fillStyle = '#fff'; g.fill(); g.clip(); const k = Math.min(lr * 1.8 / logo.width, lr * 1.8 / logo.height); g.drawImage(logo, 80 + lr - logo.width * k / 2, ly + lr - logo.height * k / 2, logo.width * k, logo.height * k); g.restore(); }
    g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = font(700, card ? 46 : 38); g.fillText(COLLEGE, 80 + lr * 2 + 28, ly + lr);
    g.textBaseline = 'top'; g.font = font(800, size);
    for (const l of lines) { g.fillText(l, 80, y); y += lh; }
    if (date) { g.fillStyle = '#f6cf5b'; g.font = font(700, 42); g.fillText(date, 80, y + 14); }
    if (st.kind === 'ai') { g.font = font(600, 24); g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText('AI illustration', W - 40, H - 44); g.textAlign = 'left'; }
  }

  function open(event, opt) {
    opt = opt || {};
    css();
    const ev = event, st = { kind: 'none', base: null, words: true, ai: null, own: null };
    const o = document.createElement('div');
    o.className = 'es' + (window.innerWidth < 768 ? ' ph' : '');
    o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Share event in newsfeed');
    o.innerHTML = `<div class="es-box"><div class="es-h"><div><b>${esc(ev.title)}</b><small>${esc([when(ev), ev.who].filter(Boolean).join(' · '))}</small></div><button type="button" class="es-b" data-a="close" aria-label="Close">✕</button></div>
      <div class="es-m"><div class="es-c"><h4>1. What to say</h4>
        <label class="es-l">More information for the AI (optional)<textarea rows="3" maxlength="2000" data-f="extra" placeholder="Time, place, guests, who takes part, what to bring…"></textarea></label>
        <div class="es-r"><select data-f="lang" aria-label="Language" style="width:auto;flex:1"><option value="en">English</option><option value="bn">Bangla</option><option value="both">Bangla and English</option></select><button type="button" class="es-b" data-a="write">✨ Write with AI</button></div>
        <label class="es-l">The post (write or change it yourself)<textarea rows="9" maxlength="5000" data-f="text" placeholder="Write the post here, or let AI write a first version."></textarea></label>
        <details><summary>About the college (used by the AI every time)</summary><textarea rows="4" maxlength="3000" data-f="info" placeholder="Address, founding year, motto, houses, what the campus and uniform look like…"></textarea><button type="button" class="es-b" data-a="info">Save</button></details></div>
      <div class="es-c"><h4>2. Picture</h4>
        <div class="es-k">${[['ai', '✨ AI picture'], ['card', 'College card'], ['own', 'My photo'], ['none', 'No picture']].map(k => `<button type="button" class="es-b" data-k="${k[0]}">${k[1]}</button>`).join('')}</div>
        <input type="file" accept="image/*" hidden data-file>
        <div data-ai hidden class="es-c"><label class="es-l">Wishes for the picture (optional)<input type="text" maxlength="400" data-f="style" placeholder="For example: students on a bus, green hills"></label><div class="es-r"><button type="button" class="es-b go" data-a="picture">Make the picture</button><small class="n">Google charges about $0.03 for each one.</small></div></div>
        <div class="es-p" data-p></div>
        <label data-words hidden style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" checked data-f="words" style="width:18px;height:18px"> Put the college name, event and date on the picture</label></div></div>
      <div class="es-e" data-e hidden style="margin:0 18px 10px"></div>
      <div class="es-f"><button type="button" class="es-b" data-a="close">Cancel</button><button type="button" class="es-b go" data-a="next">Next: check and post</button></div></div>`;
    document.body.appendChild(o);
    const q = s => o.querySelector(s), f = n => q(`[data-f="${n}"]`), err = q('[data-e]'), box = q('[data-p]');
    const say = m => { err.textContent = m || ''; err.hidden = !m; };
    const cv = document.createElement('canvas');
    async function draw() {
      o.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('on', b.dataset.k === st.kind));
      q('[data-ai]').hidden = st.kind !== 'ai';
      st.base = st.kind === 'ai' ? st.ai : st.kind === 'own' ? st.own : null;
      const has = st.kind === 'card' || !!st.base;
      q('[data-words]').hidden = !st.base;
      box.classList.toggle('has', has);
      if (!has) { box.textContent = st.kind === 'ai' ? 'Press “Make the picture”.' : 'The picture will show here.'; return; }
      await paint(cv, st, ev);
      box.replaceChildren(cv);
    }
    async function busy(b, label, work) {
      const old = b.textContent; say(''); b.disabled = true; b.textContent = label;
      try { await work(); } catch (x) { if (o.isConnected) say(x.message); }
      b.disabled = false; b.textContent = old;
    }
    o.addEventListener('change', async e => {
      if (e.target.dataset.f === 'words') { st.words = e.target.checked; draw(); }
      if ('file' in e.target.dataset && e.target.files[0]) {
        const url = URL.createObjectURL(e.target.files[0]);
        try { st.own = await load(url); st.kind = 'own'; say(''); await draw(); } catch (x) { say(x.message); }
        e.target.value = '';
      }
    });
    o.addEventListener('click', e => {
      const k = e.target.closest('[data-k]');
      if (k) { if (k.dataset.k === 'own') { q('[data-file]').click(); return; } st.kind = k.dataset.k; draw(); return; }
      const b = e.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'close') { if (!f('text').value.trim() || window.confirm('Close without sharing? What you wrote here will be lost.')) o.remove(); return; }
      if (a === 'info') busy(b, 'Saving…', async () => { await api('save_info', { text: f('info').value }); toast('Saved.'); });
      if (a === 'write') {
        if (f('text').value.trim() && !window.confirm('Replace the text in the post box with a new one?')) return;
        busy(b, 'Writing…', async () => { f('text').value = (await api('write', { event: ev, extra: f('extra').value, lang: f('lang').value })).text; });
      }
      if (a === 'picture') busy(b, 'Making the picture…', async () => { const r = await api('picture', { event: ev, extra: f('extra').value, style: f('style').value }); st.ai = await load(`data:${r.image.type};base64,${r.image.data}`); if (st.kind === 'ai') await draw(); });
      if (a === 'next') busy(b, 'One moment…', async () => {
        const text = f('text').value.trim(), pic = st.kind === 'card' || !!st.base;
        if (!text) throw new Error('Write the post first, or let AI write it.');
        if (st.kind === 'ai' && !st.ai) throw new Error('Make the AI picture first, or choose “No picture”.');
        const files = [];
        if (pic) { const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9)); if (!blob) throw new Error('The picture could not be saved. Try another one.'); files.push(new File([blob], 'event.jpg', { type: 'image/jpeg' })); }
        window._feedDraft = { body: text, files };
        o.remove();
        if (opt.done) opt.done();
        window.loadNewsfeedView();
      });
    });
    draw();
    api('start').then(r => { if (!f('info').value) f('info').value = r.info; }).catch(x => say(x.message));
  }
  window.CCPCEventShare = { open };
})();
