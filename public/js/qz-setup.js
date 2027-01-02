// Study Zone Settings (Admin): the school's own badges and awards, crowns, and
// class reviewers. Plain script; the page itself is in qz-xp.js. Each part is
// given a fresh box and { audience, data, api, reload }.
(function () {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // The look (szs-…) is the settings page's own stylesheet in qz-xp.js.
  const btn = (text, attrs, tone) => `<button type="button" ${attrs} class="szs-btn ${tone || ''}">${text}</button>`;
  const toggle = (attrs, on, text) => `<label class="szs-switch-line"><input type="checkbox" class="szs-switch" ${attrs} ${on ? 'checked' : ''}> ${text}</label>`;
  const heading = (title, about) => `<h3>${title}</h3>${about ? `<p class="szs-help">${about}</p>` : ''}`;
  const ICONS = ['🏅', '🌟', '🏆', '🎖️', '🤝', '💡', '🎯', '🔥', '📚', '📝', '👏', '🚀'];
  const ask = text => new Promise(resolve => {
    if (typeof window.showConfirm !== 'function') { resolve(window.confirm(text)); return; }
    window.showConfirm(text, () => resolve(true));
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    const watch = new MutationObserver(() => {
      if (modal.classList.contains('hidden')) { watch.disconnect(); setTimeout(() => resolve(false), 0); }
    });
    watch.observe(modal, { attributes: true, attributeFilter: ['class'] });
  });

  // Runs a save, showing its error beside the button that was pressed.
  async function send(button, work) {
    const line = button.closest('[data-form]')?.querySelector('[data-error]');
    button.disabled = true;
    if (line) line.textContent = '';
    try {
      await work();
    } catch (err) {
      if (line) line.textContent = err.message; else window.alert(err.message);
      button.disabled = false;
    }
  }
  const errorLine = '<p class="szs-error" role="alert" data-error></p>';

  // ── The school's own badges ───────────────────────────────────────────────

  function badges(box, ctx) {
    const { audience, data, api, reload } = ctx;
    const mine = data.badges.filter(b => b.audience === audience);
    const measures = data.measures.filter(m => m.audience === audience);
    const measureName = key => measures.find(m => m.key === key);
    let editing = null;    // the badge in the form, or null
    let giving = null;     // the hand-given badge being awarded, or null
    let person = null;     // who is chosen for it
    const people = audience === 'teacher' ? 'teachers' : 'students';

    const summary = b => {
      if (b.kind === 'award') return `Given by hand${b.about ? ` · ${esc(b.about)}` : ''}`;
      const m = measureName(b.measure);
      return `Counts: ${esc(m ? m.label : b.measure)}<br>★ ${b.goal1} · ★★ ${b.goal2} · ★★★ ${b.goal3} · ★★★★ ${b.goal4} · ★★★★★ ${b.goal5}${m && !m.active ? '<br><span class="text-rose-600">Its XP rule is switched off under Points, so nothing is counted.</span>' : ''}`;
    };

    function form(b) {
      const isNew = !b.id;
      return `
        <div class="szs-card editing szs-form" data-form data-badge-form>
          <p class="szs-title">${isNew ? 'New badge' : `Change "${esc(b.title)}"`} for ${people}</p>
          ${isNew ? `<label class="szs-label">Kind<select class="szs-in" data-f="kind">
              <option value="auto" ${b.kind === 'auto' ? 'selected' : ''}>Automatic (counted)</option>
              <option value="award" ${b.kind === 'award' ? 'selected' : ''}>Given by hand</option></select></label>` : ''}
          <label class="szs-label">Name<input class="szs-in" data-f="title" maxlength="40" value="${esc(b.title)}" placeholder="${b.kind === 'award' ? 'Best Mentor' : 'Helpful Voice'}"></label>
          <div class="szs-label"><span>Picture</span>
            <div class="szs-icons">${ICONS.map(i => `<button type="button" data-icon="${i}" aria-pressed="${b.icon === i}">${i}</button>`).join('')}</div>
          </div>
          ${b.kind === 'auto' ? `
            <label class="szs-label">What it counts<select class="szs-in" data-f="measure">
              <option value="">Choose…</option>${measures.map(m => `<option value="${esc(m.key)}" ${b.measure === m.key ? 'selected' : ''}>${esc(m.label)}${m.active ? '' : ' (switched off)'}</option>`).join('')}</select></label>
            <label class="szs-label">Word after the number<input class="szs-in" data-f="unit" maxlength="20" value="${esc(b.unit)}" placeholder="posts"></label>
            <div class="szs-label"><span>Name and count for each star</span>
              <div class="szs-stars">${[1, 2, 3, 4, 5].map(n => `
                <div class="szs-star"><span aria-hidden="true">${'★'.repeat(n)}</span>
                  <input class="szs-in" data-f="name${n}" maxlength="40" value="${esc(b[`name${n}`])}" aria-label="Name for star ${n}" placeholder="Name">
                  <input class="szs-in szs-num" data-f="goal${n}" type="number" min="1" inputmode="numeric" value="${esc(b[`goal${n}`])}" aria-label="Count needed for star ${n}" placeholder="Count">
                </div>`).join('')}</div>
            </div>`
    : `<label class="szs-label">What it is for (optional)<input class="szs-in" data-f="about" maxlength="160" value="${esc(b.about)}"></label>`}
          ${isNew ? '' : toggle('data-f="active"', b.active, 'Switched on')}
          ${errorLine}
          <div class="szs-actions">${btn('Cancel', 'data-cancel')}${btn(isNew ? 'Create badge' : 'Save badge', 'data-save-badge', 'main')}</div>
        </div>`;
    }

    function giveForm(b) {
      return `
        <div class="szs-form mt-3" data-form data-give-form>
          ${audience === 'teacher'
    ? `<label class="szs-label">Teacher or staff<select class="szs-in" data-person><option value="">Choose…</option>${data.staff.map(s => `<option value="${esc(s.id)}" ${person === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>`
    : `<label class="szs-label">Student name or ID<input type="text" class="szs-in" data-find autocomplete="off" placeholder="Type at least 2 letters"></label><div class="szs-chips" data-found></div>`}
          <label class="szs-label">Reason (the person sees this)<input class="szs-in" data-reason maxlength="160" placeholder="Best mentor of December"></label>
          ${errorLine}
          <div class="szs-actions">${btn('Cancel', 'data-cancel')}${btn('Give badge', 'data-give', 'main')}</div>
        </div>`;
    }

    function draw() {
      const awards = data.awards.filter(w => mine.some(b => b.id === w.badge_id));
      box.innerHTML = `
        ${heading('Your own badges', 'Automatic badges add five stars each. Badges given by hand add no stars.')}
        ${mine.map(b => (editing && editing.id === b.id ? form(editing) : `
          <div class="szs-card ${b.active ? '' : 'opacity-60'}" data-badge="${b.id}">
            <div class="szs-row">
              <span class="text-2xl" aria-hidden="true">${esc(b.icon)}</span>
              <div class="grow">
                <p class="szs-title">${esc(b.title)}${b.active ? '' : ' <small>Off</small>'}</p>
                <p class="szs-help">${summary(b)}</p>
              </div>
            </div>
            ${giving === b.id ? giveForm(b) : `<div class="szs-actions mt-2">${btn('Change', `data-edit="${b.id}"`)}${b.kind === 'award' && b.active ? btn('Give to someone', `data-open-give="${b.id}"`, 'main') : ''}</div>`}
          </div>`)).join('')}
        ${editing && !editing.id ? form(editing) : btn('＋ New badge', 'data-new', 'add')}
        ${awards.length ? `${heading('Badges given by hand')}
          <ul class="szs-list" data-given>${awards.map(w => {
    const b = mine.find(x => x.id === w.badge_id);
    return `<li class="szs-rule szs-row">
              <span class="grow szs-help">${esc(b.icon)} <b class="text-slate-800">${esc(w.name)}</b><br>${esc(b.title)}${w.reason ? ` · ${esc(w.reason)}` : ''}</span>
              ${btn('Take back', `data-take="${w.id}"`, 'danger')}</li>`;
  }).join('')}</ul>` : ''}`;
    }

    const read = () => {
      const f = box.querySelector('[data-badge-form]');
      if (!f || !editing) return;
      f.querySelectorAll('[data-f]').forEach(el => { editing[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; });
    };

    let timer = 0;
    box.addEventListener('input', e => {
      if (!e.target.matches('[data-find]')) return;
      const q = e.target.value.trim();
      person = null;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const found = box.querySelector('[data-found]');
        if (!found) return;
        if (q.length < 2) { found.innerHTML = ''; return; }
        try {
          const res = await api('find_students', { q });
          found.innerHTML = res.students.length
            ? res.students.map(s => `<button type="button" data-pick="${esc(s.id)}" aria-pressed="false" class="szs-chip">${esc(s.name)} · ${esc(s.about)}</button>`).join('')
            : '<p class="szs-help">No student found.</p>';
        } catch (err) { found.innerHTML = `<p class="szs-error">${esc(err.message)}</p>`; }
      }, 300);
    });
    box.addEventListener('change', e => {
      if (e.target.matches('[data-person]')) person = e.target.value;
      if (e.target.matches('[data-f="kind"]')) { read(); draw(); }
    });
    box.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.hasAttribute('data-new')) { editing = { kind: 'auto', icon: '🏅', title: '', about: '', measure: '', unit: '', name1: '', name2: '', name3: '', name4: '', name5: '', goal1: '', goal2: '', goal3: '', goal4: '', goal5: '', active: true }; giving = null; draw(); }
      else if (t.dataset.edit) { editing = { ...mine.find(b => b.id === Number(t.dataset.edit)) }; giving = null; draw(); }
      else if (t.dataset.openGive) { giving = Number(t.dataset.openGive); person = null; editing = null; draw(); }
      else if (t.hasAttribute('data-cancel')) { editing = null; giving = null; draw(); }
      else if (t.dataset.icon) { read(); editing.icon = t.dataset.icon; draw(); }
      else if (t.dataset.pick) {
        person = t.dataset.pick;
        box.querySelectorAll('[data-pick]').forEach(x => x.setAttribute('aria-pressed', String(x === t)));
      } else if (t.hasAttribute('data-save-badge')) {
        read();
        send(t, async () => {
          await api('save_badge', { badge: { ...editing, audience, goals: [editing.goal1, editing.goal2, editing.goal3, editing.goal4, editing.goal5], names: [editing.name1, editing.name2, editing.name3, editing.name4, editing.name5] } });
          await reload();
        });
      } else if (t.hasAttribute('data-give')) {
        const reason = box.querySelector('[data-reason]').value;
        send(t, async () => {
          if (!person) throw new Error('Choose who gets the badge.');
          await api('award_badge', { badge_id: giving, user_id: person, reason });
          await reload();
        });
      } else if (t.dataset.take) {
        const w = data.awards.find(x => x.id === Number(t.dataset.take));
        if (await ask(`Take this badge back from ${w ? w.name : 'this person'}?`)) send(t, async () => { await api('remove_award', { id: Number(t.dataset.take) }); await reload(); });
      }
    });
    draw();
  }

  // ── Crowns ────────────────────────────────────────────────────────────────

  function crowns(box, ctx) {
    const { audience, data, api, reload } = ctx;
    const stars = 5 * (6 + data.badges.filter(b => b.audience === audience && b.kind === 'auto' && b.active).length);
    const rows = data.crowns.filter(c => c.audience === audience).map(c => ({ ...c }));
    let added = null;
    const row = c => `
      <div class="szs-card szs-form ${c.active ? '' : 'opacity-60'}" data-form data-crown-row="${c.id || 'new'}">
        <div class="szs-row">
          <input type="color" data-c="color" value="${esc(c.color)}" aria-label="Colour">
          <input type="text" class="szs-in grow" data-c="name" maxlength="40" value="${esc(c.name)}" aria-label="Name" placeholder="Diamond Crown">
          <input type="checkbox" class="szs-switch" data-c="active" aria-label="Switched on" ${c.active ? 'checked' : ''}>
        </div>
        <div class="szs-row">
          <label class="szs-row szs-help">Stars needed <input class="szs-in szs-num" data-c="stars_needed" type="number" min="1" inputmode="numeric" value="${esc(c.stars_needed)}"></label>
          <span class="grow"></span>
          ${c.id ? btn('Save', `data-save-crown="${c.id}" ${c.dirty ? '' : 'hidden'}`, 'main') : ''}
        </div>
        ${c.id ? '' : `<div class="szs-actions">${btn('Cancel', 'data-cancel')}${btn('Add crown', 'data-save-crown="0"', 'main')}</div>`}
        ${Number(c.stars_needed) > stars ? `<p class="szs-help !text-amber-700">Nobody can reach this yet: only ${stars} stars can be won.</p>` : ''}
        ${errorLine}
      </div>`;
    function draw() {
      box.innerHTML = `
        ${heading('Crowns', `A person wears the biggest crown their stars reach. ${stars} stars can be won now (five for each badge).`)}
        ${rows.map(row).join('')}
        ${added ? row(added) : btn('＋ New crown', 'data-new', 'add')}`;
    }
    // what was typed is kept when the list is drawn again
    const typed = e => {
      const f = e.target.closest('[data-crown-row]');
      const key = e.target.dataset.c;
      if (!f || !key) return;
      const c = f.dataset.crownRow === 'new' ? added : rows.find(r => String(r.id) === f.dataset.crownRow);
      c[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      c.dirty = true;
      f.querySelector('[data-save-crown]').hidden = false;
    };
    box.addEventListener('input', typed);
    box.addEventListener('change', typed);
    box.addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.hasAttribute('data-new')) { added = { name: '', color: '#34d399', stars_needed: Math.min(999, stars), active: true }; draw(); }
      else if (t.hasAttribute('data-cancel')) { added = null; draw(); }
      else if (t.dataset.saveCrown !== undefined) {
        const f = t.closest('[data-crown-row]');
        const crown = { id: Number(t.dataset.saveCrown) || undefined, audience };
        f.querySelectorAll('[data-c]').forEach(el => { crown[el.dataset.c] = el.type === 'checkbox' ? el.checked : el.value; });
        send(t, async () => { await api('save_crown', { crown }); await reload(); });
      }
    });
    draw();
  }

  // ── Reviewers ─────────────────────────────────────────────────────────────

  const ROLES = [
    ['card', 'Flashcard reviewers', 'Check students’ flashcards of these classes, along with the teacher the student chose. They can also correct or remove published cards.'],
    ['question', 'Question reviewers', 'Check students’ questions of these classes, along with the chosen teacher. They can also correct or archive Question Bank questions of these classes.'],
    ['quiz', 'Quiz reviewers', 'Teachers publish as usual. The reviewer can then see, correct, close or archive quizzes of these classes.'],
  ];

  function reviewers(box, ctx) {
    const { data, api, reload } = ctx;
    let open = null;     // { role, teacher_id, classes:Set, fresh }
    const name = id => data.staff.find(s => s.id === id)?.name || id;
    const grouped = role => {
      const map = new Map();
      data.reviewers.filter(r => r.role === role).forEach(r => map.set(r.teacher_id, [...(map.get(r.teacher_id) || []), r.class_name]));
      return [...map].map(([id, classes]) => ({ id, classes: data.classes.filter(c => classes.includes(c)).concat(classes.filter(c => !data.classes.includes(c))) }))
        .sort((a, b) => name(a.id).localeCompare(name(b.id)));
    };
    const form = () => `
      <div class="szs-card editing szs-form" data-form data-reviewer-form>
        ${open.fresh ? `<label class="szs-label">Teacher<select class="szs-in" data-teacher><option value="">Choose…</option>${data.staff.map(s => `<option value="${esc(s.id)}" ${open.teacher_id === s.id ? 'selected' : ''}>${esc(s.name)}${s.designation ? ` · ${esc(s.designation)}` : ''}</option>`).join('')}</select></label>`
    : `<p class="szs-title">${esc(name(open.teacher_id))}</p>`}
        <div class="szs-label"><span>Classes</span>
          <div class="szs-chips">${data.classes.map(c => `<button type="button" class="szs-chip" data-class="${esc(c)}" aria-pressed="${open.classes.has(c)}">${esc(c)}</button>`).join('')}</div>
        </div>
        ${errorLine}
        <div class="szs-actions">${btn('Cancel', 'data-cancel')}${btn('Save reviewer', 'data-save-reviewer', 'main')}</div>
      </div>`;
    function draw() {
      box.innerHTML = `
        <p class="szs-help">Reviewers work alongside the teachers and Admins who can already do these things.</p>
        ${ROLES.map(([role, title, about]) => `
          <section data-role="${role}">
            ${heading(title, about)}
            ${grouped(role).map(r => (open && open.role === role && !open.fresh && open.teacher_id === r.id ? form() : `
              <div class="szs-card" data-reviewer="${esc(r.id)}">
                <p class="szs-title">${esc(name(r.id))}</p>
                <div class="flex flex-wrap gap-1 mt-1">${r.classes.map(c => `<span class="szs-tag">${esc(c)}</span>`).join('')}</div>
                <div class="szs-actions mt-2">${btn('Change classes', `data-change="${esc(r.id)}"`)}${btn('Remove', `data-remove="${esc(r.id)}"`, 'danger')}</div>
              </div>`)).join('')}
            ${open && open.role === role && open.fresh ? form() : btn('＋ Add reviewer', `data-add="${role}"`, 'add')}
          </section>`).join('')}`;
    }
    box.addEventListener('change', e => { if (e.target.matches('[data-teacher]')) open.teacher_id = e.target.value; });
    box.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t) return;
      const role = t.closest('[data-role]')?.dataset.role;
      if (t.dataset.add) { open = { role, teacher_id: '', classes: new Set(), fresh: true }; draw(); }
      else if (t.dataset.change) { open = { role, teacher_id: t.dataset.change, classes: new Set(grouped(role).find(r => r.id === t.dataset.change).classes), fresh: false }; draw(); }
      else if (t.hasAttribute('data-cancel')) { open = null; draw(); }
      else if (t.dataset.class !== undefined) { if (open.classes.has(t.dataset.class)) open.classes.delete(t.dataset.class); else open.classes.add(t.dataset.class); draw(); }
      else if (t.hasAttribute('data-save-reviewer')) {
        const { teacher_id: teacher, classes, fresh } = open;
        send(t, async () => {
          if (!teacher) throw new Error('Choose the teacher.');
          if (!classes.size) throw new Error('Choose at least one class.');
          // adding a teacher who already reviews some classes keeps those too
          const before = fresh ? grouped(open.role).find(r => r.id === teacher)?.classes || [] : [];
          await api('set_reviewer', { role: open.role, teacher_id: teacher, classes: [...new Set([...before, ...classes])] });
          await reload();
        });
      } else if (t.dataset.remove) {
        if (await ask(`Remove ${name(t.dataset.remove)} as a reviewer?`)) send(t, async () => { await api('set_reviewer', { role, teacher_id: t.dataset.remove, classes: [] }); await reload(); });
      }
    });
    draw();
  }

  // ── Questions, lesson plans and lesson distribution: the subject list ─────

  function subjects(box, { api }) {
    const USES = [['study', 'Questions & lessons', 'Lessons'], ['routine', 'Routine & distribution', 'Routine'], ['exam', 'Exams', 'Exams']];
    let list = null, find = '', use = '';
    const phone = window.matchMedia('(max-width: 767px)');
    const save = rows => { list = rows; if (window.CCPC_SUBJECTS) window.CCPC_SUBJECTS.set(rows); };
    const aliasText = s => ((s.aliases || []).length ? `<br><small class="szs-help">Also read as this: ${esc(s.aliases.slice(0, 5).join(', '))}</small>` : '');
    const remove = s => ((s.aliases || []).length ? '' : btn('Delete', `data-del="${s.id}" aria-label="Delete ${esc(s.name)}"`));
    const shown = () => list.filter(s => s.name.toLowerCase().includes(find) && (!use || (use === 'none' ? !s.uses.length : s.uses.includes(use))));
    const rows = () => {
      const some = shown();
      if (!some.length) return '<p class="szs-help">No subject matches.</p>';
      return phone.matches
        ? some.map(s => `<div class="szs-rule" style="padding:12px;margin-bottom:8px"><div class="szs-row"><span class="grow"><b class="text-slate-800">${esc(s.name)}</b>${aliasText(s)}</span>${remove(s)}</div>
            <div style="display:flex;gap:16px;margin-top:6px">${USES.map(([k, t, short]) => `<label style="display:flex;align-items:center;gap:7px;min-height:40px;font-size:13px;font-weight:700;color:#334155"><input type="checkbox" data-use="${k}" data-id="${s.id}" aria-label="${esc(s.name)}: ${t}" ${s.uses.includes(k) ? 'checked' : ''}>${short}</label>`).join('')}</div></div>`).join('')
        : `<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:8px">Subject</th>${USES.map(([, t]) => `<th style="padding:8px;text-align:center">${t}</th>`).join('')}<th></th></tr></thead><tbody>
            ${some.map(s => `<tr style="border-top:1px solid #e2e8f0"><td style="padding:8px"><b class="text-slate-800">${esc(s.name)}</b>${aliasText(s)}</td>${USES.map(([k, t]) => `<td style="text-align:center;padding:8px"><input type="checkbox" class="szs-switch" data-use="${k}" data-id="${s.id}" aria-label="${esc(s.name)}: ${t}" ${s.uses.includes(k) ? 'checked' : ''}></td>`).join('')}<td style="text-align:right;padding:8px">${remove(s)}</td></tr>`).join('')}</tbody></table>`;
    };
    const drawRows = () => { box.querySelector('[data-rows]').innerHTML = rows(); box.querySelector('[data-count]').textContent = `${shown().length} of ${list.length} subjects`; };
    const draw = () => {
      box.innerHTML = `${heading('Subjects', 'Questions, lesson plans, lesson distribution, the routine and exams all choose a subject from this list. Nobody types one.')}
        <div class="szs-rule" data-form style="padding:14px;margin-bottom:14px">
          <label class="szs-label">New subject<input class="szs-in" data-new maxlength="80" autocomplete="off" placeholder="Agricultural Studies"></label>
          <p class="szs-help" style="margin-top:8px">Use it in</p>
          ${USES.map(([k, t]) => toggle(`data-newuse="${k}"`, k === 'study', t)).join('')}
          ${errorLine}${btn('Add subject', 'data-add', 'main')}
        </div>
        <div class="szs-row" style="margin-bottom:8px"><input type="search" class="szs-in grow" data-find placeholder="Find a subject" aria-label="Find a subject">
          <select class="szs-in" data-show aria-label="Show" style="width:auto"><option value="">All</option>${USES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}<option value="none">Hidden everywhere</option></select></div>
        <p class="szs-help" data-count></p><div data-rows></div>`;
      box.querySelector('[data-find]').value = find; box.querySelector('[data-show]').value = use;
      drawRows();
    };
    const flip = () => { if (!box.isConnected) phone.removeEventListener('change', flip); else if (list) drawRows(); };
    phone.addEventListener('change', flip);
    box.addEventListener('input', e => { if (e.target.matches('[data-find]')) { find = e.target.value.trim().toLowerCase(); drawRows(); } });
    box.addEventListener('change', async e => {
      const t = e.target;
      if (t.matches('[data-show]')) { use = t.value; drawRows(); return; }
      if (!t.dataset.use) return;
      const s = list.find(x => x.id === Number(t.dataset.id)), uses = USES.map(u => u[0]).filter(k => (k === t.dataset.use ? t.checked : s.uses.includes(k)));
      t.disabled = true;
      try { save((await api('save_subject', { id: s.id, uses })).subjects); } catch (err) { t.checked = !t.checked; window.alert(err.message); }
      t.disabled = false;
    });
    box.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-add')) send(b, async () => {
        const uses = [...box.querySelectorAll('[data-newuse]:checked')].map(x => x.dataset.newuse), name = box.querySelector('[data-new]').value;
        save((await api('save_subject', { name, uses })).subjects);
        find = name.trim().toLowerCase(); use = '';
        draw();
      });
      else if (b.dataset.del) {
        const s = list.find(x => x.id === Number(b.dataset.del));
        if (await ask(`Delete "${s.name}" from the list? Work already saved under it stays as it is.`)) send(b, async () => { save((await api('delete_subject', { id: s.id })).subjects); drawRows(); });
      }
    });
    box.innerHTML = '<p class="szs-help">Loading…</p>';
    api('subjects').then(r => { save(r.subjects); draw(); }).catch(err => { box.innerHTML = `<p class="szs-error">${esc(err.message)}</p>`; });
  }

  window.CCPCStudySetup = { badges, crowns, reviewers, subjects };
})();
