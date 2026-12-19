// Result "groups": several result blocks on one transcript (Half Yearly,
// Annual, and an Aggregated block that averages them).
//
//   groups: [
//     { label: 'Half Yearly', sources: [0, 1] },      // add up exams 0 and 1 of the template
//     { label: 'Annual',      sources: [2, 3] },
//     { label: 'Aggregated',  of: [0, 1] },            // the average of groups 0 and 1
//   ]
//
// Every group gets, per student and subject, the same figures the whole
// result already has (final, full, percent, grade, gp, pass, highest, and the
// part marks) and, per student, a total, GPA, grade and positions. A subject
// that is left out of the GPA (e.g. Arts & Crafts) is left out of the total too.
const r2 = n => Math.round(n * 100) / 100;
const baseName = n => String(n || '').replace(/\s*\d+(st|nd|rd|th)\s*paper\s*$/i, '').trim().toLowerCase();

function mergeParts(list, key, mode) {
  const out = {};
  const count = {};
  list.forEach(c => {
    Object.entries((c && c[key]) || {}).forEach(([name, v]) => {
      const n = Number(v) || 0;
      out[name] = (out[name] || 0) + n;
      count[name] = (count[name] || 0) + 1;
    });
  });
  Object.keys(out).forEach(k => { out[k] = r2(mode === 'avg' ? out[k] / count[k] : out[k]); });
  return out;
}

function cellFrom(list, mode, passRule) {
  const cs = list.filter(Boolean);
  if (!cs.length) return null;
  const sum = f => cs.reduce((a, c) => a + (Number(c[f]) || 0), 0);
  const div = mode === 'avg' ? cs.length : 1;
  const final = sum('final') / div, full = sum('full') / div;
  const needsKnown = cs.every(c => c.pass_needed !== undefined && c.pass_needed !== null);
  const passNeeded = needsKnown ? sum('pass_needed') / div : null;
  const pass = passRule === 'each' || passNeeded === null ? cs.every(c => c.pass) : final + 1e-9 >= passNeeded;
  return {
    final, full, pass, pass_needed: passNeeded,
    raw: sum('raw') / div, raw_full: sum('raw_full') / div,
    parts: mergeParts(cs, 'parts', mode), part_full: mergeParts(cs, 'part_full', mode), part_conv: mergeParts(cs, 'part_conv', mode),
  };
}

export function computeResultGroups({ results, subjects, groups, scales, gradeFor, passRule, pairPapers, skipEmpty, excludeIds, excludeNames }) {
  if (!Array.isArray(groups) || !groups.length) return [];
  const pair = pairPapers !== false, skip = skipEmpty !== false;
  const exId = new Set((excludeIds || []).map(String));
  const exName = new Set((excludeNames || []).map(n => String(n).trim().toLowerCase()));
  const isExcluded = s => exId.has(String(s.id)) || exName.has(String(s.name || '').trim().toLowerCase());
  const counted = subjects.filter(s => !isExcluded(s));
  const gpaSets = new Map();
  counted.forEach(s => {
    const k = pair ? (baseName(s.name) || String(s.id)) : String(s.id);
    if (!gpaSets.has(k)) gpaSets.set(k, []);
    gpaSets.get(k).push(s.id);
  });

  groups.forEach((g, gi) => {
    // 1. each subject's figures for this group
    results.forEach(r => {
      subjects.forEach(sub => {
        const sv = r.subjects && r.subjects[sub.id];
        if (!sv) return;
        let cell = null;
        if (Array.isArray(g.sources)) cell = cellFrom(g.sources.map(i => (sv.sources || [])[i]), 'sum', passRule);
        else if (Array.isArray(g.of)) cell = cellFrom(g.of.map(i => sv.grp && sv.grp[i]), 'avg', passRule);
        if (!cell) return;
        const pct = cell.full ? cell.final / cell.full * 100 : 0;
        const gr = gradeFor(scales, pct);
        cell.percent = r2(pct);
        cell.grade = cell.pass ? (gr ? gr.letter_grade : '') : 'F';
        cell.gp = cell.pass && gr ? Number(gr.gp) || 0 : 0;
        (sv.grp = sv.grp || {})[gi] = cell;
      });
    });
    // 2. the highest in the class, per subject
    subjects.forEach(sub => {
      let top = null;
      results.forEach(r => { const c = r.subjects[sub.id] && r.subjects[sub.id].grp && r.subjects[sub.id].grp[gi]; if (c && (top === null || c.final > top)) top = c.final; });
      results.forEach(r => { const c = r.subjects[sub.id] && r.subjects[sub.id].grp && r.subjects[sub.id].grp[gi]; if (c) c.highest = top === null ? '' : r2(top); });
    });
    // 3. each student's totals and GPA for this group
    results.forEach(r => {
      let total = 0, full = 0, anyFail = false, gpSum = 0, n = 0;
      counted.forEach(sub => {
        const c = r.subjects[sub.id] && r.subjects[sub.id].grp && r.subjects[sub.id].grp[gi];
        if (!c) return;
        total += c.final; full += c.full;
      });
      gpaSets.forEach(ids => {
        const cells = ids.map(id => r.subjects[id] && r.subjects[id].grp && r.subjects[id].grp[gi]).filter(Boolean);
        if (!cells.length) return;
        const fin = cells.reduce((a, c) => a + c.final, 0), ful = cells.reduce((a, c) => a + c.full, 0);
        if (!ful || (skip && fin <= 0)) return;
        const gr = gradeFor(scales, fin / ful * 100);
        const pass = cells.every(c => c.pass);
        if (!pass) anyFail = true;
        gpSum += pass && gr ? Number(gr.gp) || 0 : 0; n++;
      });
      const pct = full ? total / full * 100 : 0;
      const overall = gradeFor(scales, pct);
      (r.grp = r.grp || {})[gi] = {
        label: g.label || `Result ${gi + 1}`, total: r2(total), full: r2(full), percentage: r2(pct),
        gp_total: r2(gpSum), gpa_subjects: n, gpa: anyFail ? 0 : r2(n ? gpSum / n : 0),
        letter_grade: anyFail ? 'F' : (overall ? overall.letter_grade : ''), pass: !anyFail,
      };
    });
    // 4. positions: in the class and in the student's own section
    [...results].sort((a, b) => b.grp[gi].total - a.grp[gi].total).forEach((r, i) => { r.grp[gi].position = i + 1; });
    const bySection = new Map();
    results.forEach(r => { const k = String((r.info && r.info.section) ?? r.section ?? ''); if (!bySection.has(k)) bySection.set(k, []); bySection.get(k).push(r); });
    bySection.forEach(list => [...list].sort((a, b) => b.grp[gi].total - a.grp[gi].total).forEach((r, i) => { r.grp[gi].section_position = i + 1; }));
  });
  return groups.map((g, i) => g.label || `Result ${i + 1}`);
}
