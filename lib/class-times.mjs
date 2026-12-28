// Activation times of a device's classes: "Six-A=08:00-10:00,Five-D=10:00-12:00".
// The Class_in_out firmware reads this text as it is, so it is checked here before saving.
const ENTRY = /^([^=,]+)=([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_LENGTH = 399; // the firmware's buffer

export function cleanClassTimes(text) {
  const out = [];
  for (const raw of String(text || '').split(',')) {
    const entry = raw.trim();
    if (!entry) continue;
    const m = entry.match(ENTRY);
    if (!m) return { error: `Set both times for "${entry.split('=')[0]}".` };
    if (`${m[4]}${m[5]}` <= `${m[2]}${m[3]}`) return { error: `${m[1]}: the end time must be after the start time.` };
    out.push(entry);
  }
  const value = out.join(',');
  if (value.length > MAX_LENGTH) return { error: 'Too many class times for one device.' };
  return { value };
}
