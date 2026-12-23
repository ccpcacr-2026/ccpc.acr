// The application form HR designs for a circular, and the checking of what an applicant fills in.
// A form is a list of fields:
//   { id, type, label, required, help, options: [text], columns: [{ id, label, type }], rows: n, rowLabels: [text], maxRows: n }
// Types: heading (a title only), text, textarea, number, date, select, radio, checkbox (one tick), table, photo and signature (an image the
// applicant uploads; the answer is the file's path in the private storage bucket, see lib/hr-files.mjs).
// A table is the paper form's grid: columns are named, and it has either fixed rows (rowLabels, like SSC/HSC/Degree) or up to rows lines.

export const FIELD_TYPES = ['heading', 'text', 'textarea', 'number', 'date', 'select', 'radio', 'checkbox', 'table', 'photo', 'signature'];
// <11-digit mobile>/<photo|signature>-<id>.<jpg|png>
export const FILE_PATH = /^\d{11}\/(photo|signature)-[a-z0-9]{3,16}\.(jpg|png)$/;
const COL_TYPES = ['text', 'number', 'date'];
const ID = /^[a-z][a-z0-9_]{0,30}$/;
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

function uniqueId(raw, taken, prefix) {
  let base = String(raw || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^[^a-z]+/, '');
  if (!ID.test(base)) base = prefix + (taken.size + 1);
  let id = base, n = 2;
  while (taken.has(id)) id = base.slice(0, 27) + '_' + n++;
  taken.add(id);
  return id;
}

// What the designer sends (or the template holds) made safe and complete. Never throws.
export function cleanFields(list) {
  const taken = new Set();
  const out = [];
  for (const f of Array.isArray(list) ? list.slice(0, 80) : []) {
    if (!f || typeof f !== 'object') continue;
    const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
    const label = clip(f.label, 200);
    if (!label) continue;
    const field = { id: uniqueId(f.id, taken, 'f'), type, label, required: type !== 'heading' && !!f.required, help: clip(f.help, 300) };
    if (type === 'select' || type === 'radio') {
      field.options = (Array.isArray(f.options) ? f.options : String(f.options || '').split('\n')).map(o => clip(o, 100)).filter(Boolean).slice(0, 40);
      if (field.options.length < 2) field.options = ['Option 1', 'Option 2'];
    }
    if (type === 'table') {
      const ct = new Set();
      field.columns = (Array.isArray(f.columns) ? f.columns : []).slice(0, 8).map(c => ({
        id: uniqueId(c && c.id, ct, 'c'), label: clip(c && c.label, 80) || 'Column', type: COL_TYPES.includes(c && c.type) ? c.type : 'text',
      }));
      if (!field.columns.length) field.columns = [{ id: 'c1', label: 'Details', type: 'text' }];
      const labels = (Array.isArray(f.rowLabels) ? f.rowLabels : []).map(l => clip(l, 80)).filter(Boolean).slice(0, 20);
      if (labels.length) field.rowLabels = labels;
      else field.rows = Math.max(1, Math.min(20, parseInt(f.rows, 10) || 3));
    }
    out.push(field);
  }
  return out;
}

// The answers an applicant gave, checked against the form. Returns { data } or { error }.
export function validateAnswers(fields, answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  const data = {};
  for (const f of fields || []) {
    if (f.type === 'heading') continue;
    const v = a[f.id];
    const missing = () => ({ error: `${f.label} is required.` });
    if (f.type === 'table') {
      const cols = f.columns || [];
      const max = f.rowLabels ? f.rowLabels.length : (f.rows || 3);
      const rows = (Array.isArray(v) ? v : []).slice(0, max).map(r => {
        const row = {};
        for (const c of cols) {
          const cell = clip(r && r[c.id], 200);
          if (cell && c.type === 'number' && !Number.isFinite(Number(cell))) row.__bad = c.label;
          if (cell && c.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(cell)) row.__bad = c.label;
          row[c.id] = cell;
        }
        return row;
      });
      const bad = rows.find(r => r.__bad);
      if (bad) return { error: `${f.label}: ${bad.__bad} is not valid.` };
      const filled = rows.some(r => cols.some(c => r[c.id]));
      if (f.required && !filled) return missing();
      data[f.id] = f.rowLabels ? rows : rows.filter(r => cols.some(c => r[c.id]));
      continue;
    }
    if (f.type === 'photo' || f.type === 'signature') {
      const s = clip(v, 100);
      if (!s) { if (f.required) return missing(); data[f.id] = ''; continue; }
      if (!FILE_PATH.test(s) || !s.includes('/' + f.type + '-')) return { error: `${f.label}: please upload the image again.` };
      data[f.id] = s;
      continue;
    }
    if (f.type === 'checkbox') {
      const on = v === true || v === 'true' || v === 'yes';
      if (f.required && !on) return missing();
      data[f.id] = on;
      continue;
    }
    const s = clip(v, f.type === 'textarea' ? 3000 : 500);
    if (!s) { if (f.required) return missing(); data[f.id] = ''; continue; }
    if (f.type === 'number' && !Number.isFinite(Number(s))) return { error: `${f.label} must be a number.` };
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: `${f.label} must be a date.` };
    if ((f.type === 'select' || f.type === 'radio') && !f.options.includes(s)) return { error: `${f.label}: pick one of the choices.` };
    data[f.id] = s;
  }
  return { data };
}

const T = (id, label, extra = {}) => ({ id, type: 'text', label, ...extra });

// The ready form: the college's "Profile (for teacher)" paper form.
export const TEACHER_TEMPLATE = cleanFields([
  { id: 'h_personal', type: 'heading', label: 'Personal information' },
  T('applicant_name', "Applicant's name", { required: true }),
  { id: 'photo', type: 'photo', label: 'Passport size photo', required: true, help: 'A clear, recent photo of your face on a plain background.' },
  { id: 'date_of_birth', type: 'date', label: 'Date of birth', required: true },
  T('height', 'Height'),
  T('weight', 'Weight'),
  T('index_no', 'Index'),
  { id: 'marital_status', type: 'select', label: 'Marital status', options: ['Single', 'Married', 'Divorced', 'Widowed'], required: true },
  { id: 'gender', type: 'radio', label: 'Gender', options: ['Male', 'Female', 'Other'], required: true },
  T('father_name', "Father's name", { required: true }),
  T('mother_name', "Mother's name", { required: true }),
  T('spouse_name', "Spouse's name"),
  { id: 'ssc_version', type: 'select', label: 'SSC version', options: ['Bangla', 'English'] },
  { id: 'hsc_version', type: 'select', label: 'HSC version', options: ['Bangla', 'English'] },
  { id: 'h_edu', type: 'heading', label: 'Educational qualification' },
  {
    id: 'education', type: 'table', label: 'Educational qualification', required: true,
    rowLabels: ['SSC', 'HSC', 'Degree / Honors', 'Masters', 'Others'],
    columns: [{ id: 'board', label: 'Board and institution', type: 'text' }, { id: 'result', label: 'Result', type: 'text' }, { id: 'year', label: 'Year', type: 'text' }, { id: 'marks', label: 'Obtained marks', type: 'text' }],
  },
  { id: 'extra_curriculum', type: 'table', label: 'Extra curriculum', rows: 3, columns: [{ id: 'activity', label: 'Activity', type: 'text' }] },
  {
    id: 'experience', type: 'table', label: 'Professional experience', rows: 5,
    columns: [{ id: 'institution', label: 'Institution', type: 'text' }, { id: 'post', label: 'Post', type: 'text' }, { id: 'from', label: 'From', type: 'date' }, { id: 'to', label: 'To', type: 'date' }],
  },
  {
    id: 'ict', type: 'table', label: 'ICT knowledge', rows: 3,
    columns: [{ id: 'course', label: 'Course name', type: 'text' }, { id: 'duration', label: 'Duration', type: 'text' }, { id: 'authority', label: 'Authority', type: 'text' }, { id: 'marks', label: 'Marks', type: 'text' }],
  },
  { id: 'h_family', type: 'heading', label: 'Family and other' },
  T('father_profession', "Father's profession"),
  T('mother_profession', "Mother's profession"),
  T('spouse_profession', "Spouse's profession"),
  { id: 'travel_inland', type: 'textarea', label: 'Travel history: inland' },
  { id: 'travel_foreign', type: 'textarea', label: 'Travel history: foreign' },
  T('hobby', 'Hobby'),
  { id: 'present_address', type: 'textarea', label: 'Present address', required: true },
  { id: 'signature', type: 'signature', label: 'Signature', required: true, help: 'Sign on white paper, take a photo, and upload it.' },
  { id: 'declaration', type: 'checkbox', label: 'I declare that the information above is true.', required: true },
]);
