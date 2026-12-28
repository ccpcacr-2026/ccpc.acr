// Clock time of each routine period (the same tables the Routine page shows).
// School has a summer and a winter timetable; College and Honours keep one all year.
export const PERIOD_ORDER = ['1st', '2nd', '3rd', '4th/junior tiffin', '4th/senior tiffin', '5th', '6th', '7th'];
const SCHOOL = {
  '1st': ['7:45-8:30', '8:15-9:00'], '2nd': ['8:30-9:15', '9:00-9:45'], '3rd': ['9:15-9:45', '9:45-10:15'],
  '4th/junior tiffin': ['9:45-10:30', '10:15-11:00'], '4th/senior tiffin': ['10:30-11:15', '11:00-11:45'],
  '5th': ['11:15-12:00', '11:45-12:30'], '6th': ['12:00-12:45', '12:30-1:15'], '7th': ['12:45-1:30', '1:15-2:00'],
};
const COLLEGE = { '1st': '7:45-8:30', '2nd': '8:30-9:15', '3rd': '9:15-10:00', '4th/senior tiffin': '10:30-11:15', '5th': '11:15-12:00', '6th': '12:00-12:45', '7th': '12:45-1:30' };

// "1:15" in a school day is the afternoon.
const minutes = t => { const [h, m] = t.split(':').map(Number); return (h < 7 ? h + 12 : h) * 60 + m; };

/** { start, end } in minutes after midnight, or null. season: 'summer' | 'winter' | null (then by month). */
export function periodRange(section, label, season, date) {
  let text;
  if (section && section !== 'school') text = COLLEGE[label];
  else if (SCHOOL[label]) {
    const month = Number(String(date).slice(5, 7));
    const winter = season ? season === 'winter' : (month >= 11 || month <= 3);
    text = SCHOOL[label][winter ? 1 : 0];
  }
  if (!text) return null;
  const [start, end] = text.split('-').map(minutes);
  return { start, end };
}
