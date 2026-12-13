// Fills an XP guide (guides/xp-*.html) with the present settings, so a value
// changed in Study Zone Settings shows at the guide's link at once.
//   <tr data-rule="key">   an XP row: value, daily limit, gone when switched off
//   <tr data-badge="track"> a standard badge: its three targets and star names
//   <!--crowns-->…          the crown table
//   <!--more-rules-->       rules that have no row of their own in the guide
//   <span data-text="…">    sentences that quote a value
// Without settings (database unreachable) the page shows as it was written.

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => `${Number(v) < 0 ? '−' : ''}${Math.abs(Number(v)).toLocaleString('en-US')}`;

// "First study of the day" can only happen once, so its own limit says nothing.
const limited = rule => rule.daily_cap !== null && rule.daily_cap !== undefined
  && !(rule.key === 'daily_first' && Number(rule.daily_cap) >= Number(rule.xp));
const capText = rule => (limited(rule) ? `Up to ${num(rule.daily_cap)} XP a day.` : '');

const row = (rule, label, note) => `<tr data-rule="${esc(rule.key)}"><td>${label}</td><td class="n">${num(rule.xp)}</td><td class="note">${[note, capText(rule)].filter(Boolean).join(' ')}</td></tr>`;

export function renderGuide(html, { rules, goals, crowns } = {}) {
  if (!rules?.length) return html;
  const byKey = new Map(rules.map(r => [r.key, r]));
  const listed = new Set();

  let out = html.replace(/<tr data-rule="([a-z0-9_]+)"><td>([\s\S]*?)<\/td><td class="n">[\s\S]*?<\/td><td class="note">([\s\S]*?)<\/td><\/tr>/g, (all, key, label, note) => {
    listed.add(key);
    const rule = byKey.get(key);
    return rule && rule.active ? row(rule, label, note) : '';
  });
  // a group whose every rule is switched off goes with its heading
  out = out.replace(/<h3>[^<]*<\/h3><table class="earn"><thead>(?:(?!<\/thead>)[\s\S])*<\/thead><tbody><\/tbody><\/table>/g, '');

  const others = rules.filter(r => r.active && !listed.has(r.key));
  out = out.replace('<!--more-rules-->', others.length
    ? `<h3>Also</h3><table class="earn"><thead><tr><th>What you do</th><th class="n">XP</th><th>Remarks</th></tr></thead><tbody>${others.map(r => row(r, esc(r.label), '')).join('')}</tbody></table>`
    : '');

  const badges = new Map((goals || []).map(g => [g.track, g]));
  // Once the database holds five stars, the table gets five columns; before that it stays as written.
  const stars = (goals || []).some(g => g.goal4 != null) ? 5 : 3;
  if (stars === 5) {
    out = out.replace('Each has three stars, and', 'Each has five stars, and')
      .replace('<th>Badge</th><th>One star</th><th>Two stars</th><th>Three stars</th>', '<th>Badge</th><th>One star</th><th>Two stars</th><th>Three stars</th><th>Four stars</th><th>Five stars</th>');
  }
  out = out.replace(/<tr data-badge="([a-z0-9_]+)">(<td>[\s\S]*?<\/td>)[\s\S]*?<\/tr>/g, (all, track, first) => {
    const g = badges.get(track);
    if (!g) return all;
    return `<tr data-badge="${track}">${first}${Array.from({ length: stars }, (_, i) => i + 1).map(i => `<td>${num(g[`goal${i}`])}<br><span class="note">${esc(g[`name${i}`])}</span></td>`).join('')}</tr>`;
  });

  if (crowns?.length) {
    const short = name => esc(String(name).replace(/\s*crown$/i, '') || name);
    out = out.replace(/<!--crowns-->[\s\S]*<!--\/crowns-->/, () => `<div class="scroll"><table><thead><tr><th>Crown</th>${crowns.map(c => `<th>${short(c.name)}</th>`).join('')}</tr></thead><tbody><tr><td>Stars needed</td>${crowns.map(c => `<td>${num(c.stars_needed)}</td>`).join('')}</tr></tbody></table></div>`);
  }

  const xp = key => (byKey.get(key)?.active ? Number(byKey.get(key).xp) : 0);
  const texts = {
    asof: () => 'The XP values, badge targets and crowns on this page follow the school’s present settings.',
    example: () => `if you write one lesson plan (${num(xp('t_lesson'))}), add five questions (${num(5 * xp('t_question'))}) and answer one forum post (${num(xp('t_forum'))}), you have earned ${num(xp('t_lesson') + 5 * xp('t_question') + xp('t_forum'))} XP.`,
    limits: () => {
      const capped = rules.filter(r => r.active && limited(r));
      return capped.length ? `Only on these: ${capped.map(r => `${esc(r.label)}, up to ${num(r.daily_cap)} XP a day`).join('; ')}.` : 'No. Nothing has a daily limit at present.';
    },
  };
  return out.replace(/<span data-text="(\w+)">[\s\S]*?<\/span>/g, (all, name) => (texts[name] ? `<span data-text="${name}">${texts[name]()}</span>` : all));
}
