// The routine's short subject names -> the book names they may stand for (first = the usual one).
import { canon } from './coordinator.mjs';

const ANY = {
  bangla: ['Bangla', 'Amar Bangla Boi', 'আমার বাংলা বই', 'Amar Boi'], amarboi: ['Amar Boi', 'আমার বাংলা বই', 'Bangla'],
  english: ['English for Today', 'English For Today', 'English'], math: ['Elementary Mathematics', 'Mathematics'], mathematics: ['Elementary Mathematics', 'Mathematics'],
  science: ['Elementary Science', 'Science'], bgs: ['Bangladesh and Global Studies'],
  religion: ['Islamic Studies', 'Islam and Moral Education', 'Islam Education'],
  ict: ['Information and Communication Technology', 'ICT', 'Digital Technology'],
  english1st: ['English For Today', 'English for Today'], english2nd: ['English Grammar and Composition'],
  gmath: ['Mathematics'], hmath: ['Higher Mathematics'], highermathematics: ['Higher Mathematics'], physics: ['Physics'], chemistry: ['Chemistry'], biology: ['Biology'],
  accounting: ['Accounting'], be: ['Business Entrepreneurship'], finance: ['Finance and Banking'], hscience: ['Home Science'],
  wle: ['Work and Life Oriented Education'], ce: ['Career Education'],
  pedu: ['Physical Education and Health', 'Physical Education, Health Science and Sports'],
};
const BY_CLASS = {
  bangla1st: { six: ['Bangla'], seven: ['Bangla'], eight: ['Sahitto Konika'], nine: ['Bangla Sahitto'], ten: ['Bangla Sahitto'] },
  bangla2nd: { six: ['বাংলা ব্যাকরণ ও নির্মিতি'], seven: ['Bangla Bekaron O Nirmiti'], eight: ['Bangla Grammar and Composition'], nine: ['বাংলা ভাষার ব্যাকরণ ও নির্মিতি'], ten: ['বাংলা ভাষার ব্যাকরণ ও নির্মিতি'] },
};

export function bookNames(part, grade) {
  const key = String(part || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const cls = canon(String(grade || '').split('-')[0]);
  const list = (BY_CLASS[key] && BY_CLASS[key][cls]) || ANY[key] || [];
  return [...new Set([...list, String(part || '').trim()])];
}
