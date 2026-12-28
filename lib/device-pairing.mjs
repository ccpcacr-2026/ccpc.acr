// Which P10 rows to rewrite when an attendance terminal is saved.
// A P10 finds its terminal by name (paired_device_name), and belongs to one terminal only.
export const terminalName = t => t.device_name_by_system || t.device_name || t.device_hash || '';

// name / p10Hash: undefined = not being changed; p10Hash '' = no display.
export function planPairing({ terminals, displays, hash, name, p10Hash }) {
  const me = terminals.find(t => t.device_hash === hash);
  if (!me) return { error: 'Device not found. Reload the page.' };
  const before = terminalName(me);
  const after = name === undefined ? before : (name || me.device_name || me.device_hash);
  const others = new Set(terminals.filter(t => t.device_hash !== hash).map(terminalName));
  if ((after !== before || p10Hash) && others.has(after)) return { error: `Another device is already named "${after}". Give this one a different name.` };

  // names that are certainly this terminal's own
  const mine = new Set([before, after].filter(n => n && !others.has(n)));
  if (p10Hash === undefined) {
    if (after === before || !mine.has(before)) return { patches: [] };
    return { patches: displays.filter(d => d.paired_device_name === before).map(d => ({ hash: d.device_hash, paired: after })) };
  }
  const chosen = p10Hash ? displays.find(d => d.device_hash === p10Hash) : null;
  if (p10Hash && !chosen) return { error: 'That P10 display was not found. Reload the page.' };
  const user = chosen && chosen.paired_device_name;
  if (user && !mine.has(user) && others.has(user)) return { error: `That P10 is already used by "${user}".` };
  const patches = displays.filter(d => d.device_hash !== p10Hash && mine.has(d.paired_device_name)).map(d => ({ hash: d.device_hash, paired: null }));
  if (chosen && chosen.paired_device_name !== after) patches.push({ hash: p10Hash, paired: after });
  return { patches };
}
