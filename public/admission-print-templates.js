/* ═══════════════════════════════════════════════════════
   Admission Admin — Shared print templates
   Lazy-loaded by the native Admission Admin module (Settings →
   Admit Card Designer / Form Designer, and the Print/Admit Card
   buttons) via _ensureAdmissionPrintTemplates() in _src/app.js.
   Ported verbatim from ccpc-admission/public/print-templates.js
   (plus its DEMO_APP sample data, originally in that app's app.js) —
   pure HTML-string generators, no backend calls, no adaptation needed.
   ═══════════════════════════════════════════════════════ */

function fmtDate(d){if(!d)return'';try{const dt=new Date(d);return isNaN(dt)?d:dt.toLocaleDateString('en-BD');}catch{return d;}}
function deepMerge(def,ovr){const r={...def};for(const k in(ovr||{})){if(ovr[k]&&typeof ovr[k]==='object'&&!Array.isArray(ovr[k]))r[k]=deepMerge(def[k]||{},ovr[k]);else r[k]=ovr[k];}return r;}
// openPrintTab() writes this HTML into a blank window.open('','_blank') popup, whose
// base URI is about:blank — a bare relative path like '/logo.jpg' can silently fail to
// resolve there, so the logo needs an absolute URL (same pattern already used elsewhere
// in this app, e.g. _src/app.js's letterhead/share-QR code: location.origin + '/logo.jpg').
const SITE_ORIGIN=(typeof window!=='undefined'&&window.location&&window.location.origin)||'';
// Arial has no real Bangla glyph shaping -- conjuncts/matras render wrong or as
// tofu boxes when a Bangla field (name_bangla, labels like নাম) hits the printed
// page. This is the fallback chain used when the designer's Font setting is left
// on "Auto": Kalpurush/SutonnyMJ/SolaimanLipi are fonts Bangladeshi offices
// commonly already have installed locally (tried first, free if present); the
// two Noto families are loaded below as full variable fonts (wght 100-900, wdth
// 62.5-100) so the Weight/Width sliders have something to actually move; Tiro
// Bangla/Hind Siliguri are static Google Font fallbacks; Arial is the last resort.
const BANGLA_FONT_STACK="'Kalpurush','SutonnyMJ','SolaimanLipi','Noto Sans Bengali','Tiro Bangla','Hind Siliguri',Arial,sans-serif";
const BANGLA_FONT_LINK='<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Tiro+Bangla&family=Hind+Siliguri:wght@300;400;500;600;700&family=Noto+Sans+Bengali:wdth,wght@62.5..100,100..900&family=Noto+Serif+Bengali:wdth,wght@62.5..100,100..900&display=swap">';
// Picked explicitly in the designer's Font dropdown -- 'auto' (the default)
// keeps the full fallback chain above; anything else is tried first, THEN falls
// back to the same chain if that exact font isn't actually available.
const BANGLA_FONT_OPTIONS=[
  {value:'auto',label:'Auto (best available)'},
  {value:'Kalpurush',label:'Kalpurush (needs local install)'},
  {value:'SutonnyMJ',label:'SutonnyMJ (needs local install)'},
  {value:'SolaimanLipi',label:'SolaimanLipi (needs local install)'},
  {value:'Noto Sans Bengali',label:'Noto Sans Bengali (Google Font)'},
  {value:'Noto Serif Bengali',label:'Noto Serif Bengali (Google Font)'},
  {value:'Tiro Bangla',label:'Tiro Bangla (Google Font)'},
  {value:'Hind Siliguri',label:'Hind Siliguri (Google Font)'},
  {value:'Arial',label:'Arial (no real Bangla shaping)'},
];
function banglaFontFamily(bf){const f=bf&&bf.family;return(f&&f!=='auto')?`'${f}',${BANGLA_FONT_STACK}`:BANGLA_FONT_STACK;}
// font-stretch/font-weight only actually move the glyph if the active font is a
// variable font exposing that axis -- true for Noto Sans/Serif Bengali here, a
// no-op (or synthetic bold) for any static font (Kalpurush/SutonnyMJ/
// SolaimanLipi/Tiro Bangla/Hind Siliguri/Arial) winning instead.
function banglaFontCss(bf){const w=(bf&&bf.weight)||400,s=(bf&&bf.width)||100;return`font-weight:${w};font-stretch:${s}%;`;}

function prQrBlock(data, caption, size){
  if(!data) return '';
  size = size || 70;
  const url = 'https://api.qrserver.com/v1/create-qr-code/?size='+size+'x'+size+'&ecc=M&data=' + encodeURIComponent(data);
  return `<div style="width:${size}px;text-align:center;font-size:6.5pt;color:#555;flex-shrink:0"><img src="${url}" style="width:${size}px;height:${size}px;border:1px solid #ddd;display:block;margin:0 auto 2px" alt="QR">${caption||'Scan to verify'}</div>`;
}
// QR encodes a public, no-login verify link (public/verify.html in
// ccpc-admission — the applicant-facing domain) rather than plain text, so
// scanning it (e.g. an invigilator checking an admit card) opens a page
// confirming the record is genuine, instead of just showing raw text.
// a.qr_data overrides this with a raw, plain-text payload instead -- used by
// the External-Candidate module (exam_candidates aren't in admission_applications,
// so the verify.html link above would never resolve for them) whose own Scan
// tab expects the QR to BE the bare token/external_key, nothing wrapped around it.
function verifyQrData(a, collegeName){
  if (a.qr_data) return String(a.qr_data);
  const code = a.tracking_id || a.index_id || '';
  return 'https://ccpc.admission.getinstigen.com/verify.html?code=' + encodeURIComponent(code);
}
function fmtAge(dob){
  if(!dob) return '';
  try{
    const b=new Date(dob), n=new Date();
    if(isNaN(b)) return '';
    let y=n.getFullYear()-b.getFullYear(), m=n.getMonth()-b.getMonth();
    if(n.getDate()<b.getDate()) m--;
    if(m<0){y--;m+=12;}
    return `${y} year${y!==1?'s':''} ${m} month${m!==1?'s':''}`;
  }catch{return '';}
}

const DEMO_APP = {
  tracking_id:'1A2B', index_id:'26NU0001', session:'2026', class:'Nursery', category:'Army', version:'Bangla', quota:'No',
  name_english:'MD. DEMO STUDENT NAME', name_bangla:'মো. ডেমো ছাত্রের নাম', date_of_birth:'2010-01-15',
  blood_group:'B+', gender:'Male', religion:'Islam', birth_reg_no:'12345678901234567',
  nationality:'Bangladeshi', emergency_contact:'01700000000', height:'48', co_curricular:'Football, Drawing',
  last_institute:'Demo Primary School', last_class:'5', last_version:'Bangla',
  present_address:'123 Test Road, Cantonment, Chattogram', permanent_address:'Village: Demo, PO: Test, PS: Sample, Chattogram',
  father_name:'MD. DEMO FATHER', father_age:'45', father_date_of_decease:'', father_profession:'Army Officer', father_designation:'Major', father_education:'MSc Physics',
  father_contact:'01700000001', father_nid:'1234567890123', father_office_address:'33 Artillery Brigade, Cantonment', father_yearly_income:'1200000',
  mother_name:'MRS. DEMO MOTHER', mother_age:'40', mother_date_of_decease:'', mother_profession:'Housewife', mother_designation:'', mother_education:'BA',
  mother_contact:'01700000002', mother_nid:'9876543210987', mother_office_address:'', mother_yearly_income:'0',
  guardian_name:'MD. DEMO GUARDIAN', guardian_profession:'Civil Service', guardian_designation:'Executive Officer', guardian_education:'MBA',
  guardian_contact:'01700000003', guardian_relation:'Uncle', guardian_office_address:'Demo Office, Agrabad, Chattogram',
  student_photo:null, father_photo:null, mother_photo:null, guardian_photo:null,
  academic_records:[
    {exam:'PSC',year:'2019',board:'Dhaka',roll:'234567',result:'GPA 5.00'},
    {exam:'JSC',year:'2022',board:'Chattogram',roll:'345678',result:'GPA 4.75'},
    {exam:'SSC',year:'2024',board:'Chattogram',roll:'456789',result:'GPA 5.00'},
  ],
  siblings:[
    {name:'Demo Sister',age:'14',cls:'Nine',institution:'Chattogram Cantonment Girls School'},
  ],
};

const DEFAULT_FORM = {
  header: {
    logoUrl: SITE_ORIGIN+'/logo.jpg',
    collegeName: 'Chattogram Cantonment Public College',
    address: 'Bayezid Bostami-4210, Chattogram Cantonment',
    phone: '02339243170', website: 'http://ccpc.edu.bd', email: 'ccpc1961@yahoo.com',
    formTitle: 'APPLICATION FORM', qrEnabled: true,
  },
  indexBar: {
    bgColor: '#1a2b5c', textColor: '#ffffff',
    fields: { tracking_id: false, index_id: true, class: true, category: true, version: true, quota: true },
  },
  sectionHeader: { bgColor: '#e8e8e8', textColor: '#1a2b5c' },
  sections: {
    student:  { visible: true,  label: "Applicant's Information",    showPhoto: true },
    father:   { visible: true,  label: "Father's Details",           showPhoto: true },
    mother:   { visible: true,  label: "Mother's Details",           showPhoto: true },
    guardian: { visible: true,  label: "Local Guardian's Details",   showPhoto: true },
  },
  studentFields: {
    name_en: true, name_bn: true, tracking_id: true, dob: true, blood: true, age: true, gender: true, religion: true,
    birth_reg: true, nationality: true, emergency: true, height: true,
    co_curr: true, last_inst: true, last_cls: true, last_ver: true, present: true, permanent: true,
  },
  // Father's/Mother's Details is Name/Age/Date of Decease/Occupation by
  // default now -- desig/edu/contact/nid/office/income are kept here (never
  // removed, so a circular that already saved one of these as `true` keeps
  // showing it -- see generateFormHtml's `fs.fatherFields||DEFAULT_FORM...`
  // fallback) but default to hidden.
  fatherFields:  { name: true, age: true, decease: true, prof: true, desig: false, edu: false, contact: false, nid: false, office: false, income: false },
  motherFields:  { name: true, age: true, decease: true, prof: true, desig: false, edu: false, contact: false, nid: false, office: false, income: false },
  guardianFields:{ name: true, prof: true, desig: true, edu: true, contact: true, relation: true, office: true },
  terms: { visible: true, text: 'I hereby declare that all information provided in this application is true and correct to the best of my knowledge. Any false information may result in cancellation of admission.\nI agree to abide by all rules and regulations of Chattogram Cantonment Public College.' },
  tables: {
    academic: {
      visible: true,
      title: 'Educational Qualifications',
      columns: { exam: true, year: true, board: true, roll: true, result: true },
      labels: { exam: 'Exam Name', year: 'Year', board: 'Board / Institution', roll: 'Roll No.', result: 'GPA / Result' },
    },
    sibling: {
      visible: true,
      title: 'Information of Siblings',
      columns: { name: true, age: true, cls: true, institution: true },
      labels: { name: 'Name', age: 'Age', cls: 'Class / Standard', institution: 'Institution' },
    },
  },
  footer: 'Chattogram Cantonment Public College — Official Admission Form — Page 1 of 1',
  signatureLabel: "Guardian's Signature & Date",
  banglaFont: { family: 'auto', weight: 400, width: 100 },
};

const DEFAULT_ADMIT = {
  header: {
    logoUrl: SITE_ORIGIN+'/logo.jpg',
    collegeName: 'Chattogram Cantonment Public College',
    address: 'Bayezid Bostami-4210, Chattogram Cantonment',
    phone: '02339243170', website: 'http://ccpc.edu.bd', email: 'ccpc1961@yahoo.com',
    cardTitle: 'ADMIT CARD', qrEnabled: true,
  },
  bannerBg: '#1a2b5c', bannerText: '#ffffff',
  showPhoto: true,
  fields: {
    tracking_id: true, index_id: true, name_en: true, name_bn: false, class: true, category: true, version: true, session: true,
    father_name: true, mother_name: true, dob: true, age: true, birth_reg: true, gender: true, mobile: true, blood: false,
    present_address: true, permanent_address: true, room: true,
  },
  labels: {
    tracking_id: 'Roll / Tracking No.', index_id: 'Index ID', name_en: 'Name (English)', name_bn: 'নাম', class: 'Class', category: 'Category', version: 'Version', session: 'Session',
    father_name: "Father's Name", mother_name: "Mother's Name", dob: 'Date of Birth', age: 'Age', birth_reg: 'Birth Reg. No.', gender: 'Gender', mobile: 'Mobile', blood: 'Blood Group',
    present_address: 'Present Address', permanent_address: 'Permanent Address', room: 'Room No.',
  },
  examBox: { visible: true },
  examCenter: 'CCPC Examination Hall, Cantonment, Chattogram',
  examDate: '', examTime: '',
  instructions: '1. Bring this admit card to every examination.\n2. Report to the examination hall 15 minutes before start time.\n3. No mobile phones or electronic devices are allowed.',
  sig1: { visible: true, label: "Invigilator's Signature" },
  sig2: { visible: true, label: "Controller of Examination" },
  footer: 'Chattogram Cantonment Public College — Computer Generated Admit Card',
  banglaFont: { family: 'auto', weight: 400, width: 100 },
};

function openPrintTab(html){
  const w=window.open('','_blank','width=900,height=1100');
  w.document.write(html);w.document.close();
}

/* ─── Tables HTML Generator ──────────────────────── */
function generateTablesHtml(a,ts,sh){
  let html='';
  const secHdrStyle=`background:${sh?.bgColor||'#e8e8e8'};color:${sh?.textColor||'#1a2b5c'}`;

  // Academic records
  const at=ts?.academic||DEFAULT_FORM.tables.academic;
  if(at.visible!==false){
    const rows=Array.isArray(a.academic_records)?a.academic_records.filter(r=>r&&Object.values(r).some(v=>v)):[];
    if(rows.length){
      const ac=at.columns||{};const al=at.labels||DEFAULT_FORM.tables.academic.labels;
      html+=`<div class="pr-section"><div class="pr-sec-hdr" style="${secHdrStyle}">${at.title||'Educational Qualifications'}</div>
      <div class="pr-body"><table class="pr-custom-table"><thead><tr>
        ${ac.exam!==false?`<th>${al.exam||'Exam Name'}</th>`:''}
        ${ac.year!==false?`<th>${al.year||'Year'}</th>`:''}
        ${ac.board!==false?`<th>${al.board||'Board / Institution'}</th>`:''}
        ${ac.roll!==false?`<th>${al.roll||'Roll No.'}</th>`:''}
        ${ac.result!==false?`<th>${al.result||'GPA / Result'}</th>`:''}
      </tr></thead><tbody>
        ${rows.map(r=>`<tr>
          ${ac.exam!==false?`<td>${r.exam||''}</td>`:''}
          ${ac.year!==false?`<td>${r.year||''}</td>`:''}
          ${ac.board!==false?`<td>${r.board||''}</td>`:''}
          ${ac.roll!==false?`<td>${r.roll||''}</td>`:''}
          ${ac.result!==false?`<td>${r.result||''}</td>`:''}
        </tr>`).join('')}
      </tbody></table></div></div>`;
    }
  }

  // Sibling information
  const st=ts?.sibling||DEFAULT_FORM.tables.sibling;
  if(st.visible!==false){
    const rows=Array.isArray(a.siblings)?a.siblings.filter(r=>r&&Object.values(r).some(v=>v)):[];
    if(rows.length){
      const sc=st.columns||{};const sl=st.labels||DEFAULT_FORM.tables.sibling.labels;
      html+=`<div class="pr-section"><div class="pr-sec-hdr" style="${secHdrStyle}">${st.title||'Information of Siblings'}</div>
      <div class="pr-body"><table class="pr-custom-table"><thead><tr>
        ${sc.name!==false?`<th>${sl.name||'Name'}</th>`:''}
        ${sc.age!==false?`<th>${sl.age||'Age'}</th>`:''}
        ${sc.cls!==false?`<th>${sl.cls||'Class / Standard'}</th>`:''}
        ${sc.institution!==false?`<th>${sl.institution||'Institution'}</th>`:''}
      </tr></thead><tbody>
        ${rows.map(r=>`<tr>
          ${sc.name!==false?`<td>${r.name||''}</td>`:''}
          ${sc.age!==false?`<td>${r.age||''}</td>`:''}
          ${sc.cls!==false?`<td>${r.cls||''}</td>`:''}
          ${sc.institution!==false?`<td>${r.institution||''}</td>`:''}
        </tr>`).join('')}
      </tbody></table></div></div>`;
    }
  }
  return html;
}

/* ─── Form HTML Generator ────────────────────────── */
function prRow(label,value,visible=true,width){
  if(!visible||value===null||value===undefined||value==='')return'';
  return`<tr><td class="pr-lbl" style="width:${width||'38%'}">${label}</td><td class="pr-val">${value}</td></tr>`;
}
function prPairRow(l1,v1,vis1,l2,v2,vis2,w1,w2){
  const has1=vis1&&v1!==null&&v1!==undefined&&v1!=='', has2=vis2&&v2!==null&&v2!==undefined&&v2!=='';
  if(!has1&&!has2) return '';
  if(has1&&has2) return `<tr><td class="pr-lbl" style="width:${w1||'38%'}">${l1}</td><td class="pr-val">${v1}</td><td class="pr-lbl" style="width:${w2||'38%'}">${l2}</td><td class="pr-val">${v2}</td></tr>`;
  const l=has1?l1:l2, v=has1?v1:v2, w=has1?w1:w2;
  return `<tr><td class="pr-lbl" style="width:${w||'38%'}">${l}</td><td class="pr-val" colspan="3">${v}</td></tr>`;
}
function prPhoto(url,show){
  if(!show)return'';
  return`<div class="pr-photo-box">${url?`<img src="${url}" class="pr-photo">`:`<div class="pr-photo-empty">Photo</div>`}</div>`;
}

function generateFormHtml(a,fs,isPreview=false){
  const h=fs.header||DEFAULT_FORM.header;
  const ib=fs.indexBar||DEFAULT_FORM.indexBar;
  const sh=fs.sectionHeader||DEFAULT_FORM.sectionHeader;
  const sec=fs.sections||DEFAULT_FORM.sections;
  const sf=fs.studentFields||DEFAULT_FORM.studentFields;
  const ff=fs.fatherFields||DEFAULT_FORM.fatherFields;
  const mf=fs.motherFields||DEFAULT_FORM.motherFields;
  const gf=fs.guardianFields||DEFAULT_FORM.guardianFields;
  const tr=fs.terms||DEFAULT_FORM.terms;
  const lw=fs.labelWidths||{};
  const bf=fs.banglaFont||DEFAULT_FORM.banglaFont;

  const indexFields=[];
  if(ib.fields?.tracking_id&&a.tracking_id)indexFields.push({l:'Tracking ID',v:a.tracking_id});
  if(ib.fields?.index_id)indexFields.push({l:'Index ID',v:a.index_id||'—'});
  if(ib.fields?.class)indexFields.push({l:'Class',v:a.class||'—'});
  if(ib.fields?.category)indexFields.push({l:'Category',v:a.category||'—'});
  if(ib.fields?.version)indexFields.push({l:'Version',v:a.version||'—'});
  if(ib.fields?.quota)indexFields.push({l:'Quota',v:a.quota||'No'});
  const infoStripHtml=indexFields.length?`<div class="pr-info-strip">${indexFields.map(f=>`<span><b>${f.l}:</b> ${f.v}</span>`).join('')}</div>`:'';

  const studentHtml=!(sec.student?.visible)?'':`
    <div class="pr-section"><div class="pr-sec-hdr" style="background:${sh.bgColor};color:${sh.textColor}">${sec.student.label||"Applicant's Information"}</div>
    ${infoStripHtml}
    <div class="pr-body"><div class="pr-row-photo">
      <div class="pr-fields"><table class="pr-table">
        ${prPairRow("Student's Name",`<strong>${a.name_english||''}</strong>`,sf.name_en,'Tracking ID',a.tracking_id,sf.tracking_id,lw.name_en,lw.tracking_id)}
        ${prPairRow("Student's Name Bangla",a.name_bangla,sf.name_bn,'Blood Group',a.blood_group,sf.blood,lw.name_bn,lw.blood)}
        ${prPairRow('Date of Birth',fmtDate(a.date_of_birth),sf.dob,'Religion',a.religion,sf.religion,lw.dob,lw.religion)}
        ${prPairRow('Age',fmtAge(a.date_of_birth),sf.age,'Birth Registration No.',a.birth_reg_no,sf.birth_reg,lw.age,lw.birth_reg)}
        ${prPairRow('Gender',a.gender,sf.gender,'Nationality',a.nationality,sf.nationality,lw.gender,lw.nationality)}
        ${prPairRow('Emergency Contact No.',a.emergency_contact,sf.emergency,'Height (Inch)',a.height,sf.height,lw.emergency,lw.height)}
        ${prPairRow('Last Class',a.last_class,sf.last_cls,'Last Version',a.last_version,sf.last_ver,lw.last_cls,lw.last_ver)}
        ${prRow('Last Institute',a.last_institute,sf.last_inst,lw.last_inst)}
        ${prRow('Present Address',a.present_address,sf.present,lw.present)}
        ${prRow('Permanent Address',a.permanent_address,sf.permanent,lw.permanent)}
        ${prRow('Co-curricular Activities',a.co_curricular,sf.co_curr,lw.co_curr)}
      </table></div>
      ${prPhoto(a.student_photo,sec.student.showPhoto)}
    </div></div></div>`;

  const fatherHtml=!(sec.father?.visible)?'':`
    <div class="pr-section"><div class="pr-sec-hdr" style="background:${sh.bgColor};color:${sh.textColor}">${sec.father.label||"Father's Details"}</div>
    <div class="pr-body"><div class="pr-row-photo">
      <div class="pr-fields"><table class="pr-table">
        ${prPairRow("Father's Name",`<strong>${a.father_name||''}</strong>`,ff.name,'Occupation',a.father_profession,ff.prof,lw.father_name,lw.father_prof)}
        ${prPairRow('Age',a.father_age,ff.age,'Date of Decease (if not alive)',a.father_date_of_decease,ff.decease,lw.father_age,lw.father_decease)}
        ${prPairRow('Designation / Rank',a.father_designation,ff.desig,'Education',a.father_education,ff.edu,lw.father_desig,lw.father_edu)}
        ${prPairRow('Contact No',a.father_contact,ff.contact,'NID',a.father_nid,ff.nid,lw.father_contact,lw.father_nid)}
        ${prPairRow('Office Address / Unit',a.father_office_address,ff.office,'Yearly Income',a.father_yearly_income,ff.income,lw.father_office,lw.father_income)}
      </table></div>
      ${prPhoto(a.father_photo,sec.father.showPhoto)}
    </div></div></div>`;

  const motherHtml=!(sec.mother?.visible)?'':`
    <div class="pr-section"><div class="pr-sec-hdr" style="background:${sh.bgColor};color:${sh.textColor}">${sec.mother.label||"Mother's Details"}</div>
    <div class="pr-body"><div class="pr-row-photo">
      <div class="pr-fields"><table class="pr-table">
        ${prPairRow("Mother's Name",`<strong>${a.mother_name||''}</strong>`,mf.name,'Occupation',a.mother_profession,mf.prof,lw.mother_name,lw.mother_prof)}
        ${prPairRow('Age',a.mother_age,mf.age,'Date of Decease (if not alive)',a.mother_date_of_decease,mf.decease,lw.mother_age,lw.mother_decease)}
        ${prPairRow('Designation / Rank',a.mother_designation,mf.desig,'Education',a.mother_education,mf.edu,lw.mother_desig,lw.mother_edu)}
        ${prPairRow('Contact No',a.mother_contact,mf.contact,'NID',a.mother_nid,mf.nid,lw.mother_contact,lw.mother_nid)}
        ${prPairRow('Office Address / Unit',a.mother_office_address,mf.office,'Yearly Income',a.mother_yearly_income,mf.income,lw.mother_office,lw.mother_income)}
      </table></div>
      ${prPhoto(a.mother_photo,sec.mother.showPhoto)}
    </div></div></div>`;

  const guardianHtml=!(sec.guardian?.visible)?'':`
    <div class="pr-section"><div class="pr-sec-hdr" style="background:${sh.bgColor};color:${sh.textColor}">${sec.guardian.label||"Local Guardian's Details"}</div>
    <div class="pr-body"><div class="pr-row-photo">
      <div class="pr-fields"><table class="pr-table">
        ${prPairRow("Guardian's Name",`<strong>${a.guardian_name||''}</strong>`,gf.name,'Profession / Occupation',a.guardian_profession,gf.prof,lw.guardian_name,lw.guardian_prof)}
        ${prPairRow('Designation / Rank',a.guardian_designation,gf.desig,'Education',a.guardian_education,gf.edu,lw.guardian_desig,lw.guardian_edu)}
        ${prPairRow('Contact No',a.guardian_contact,gf.contact,'Relation',a.guardian_relation,gf.relation,lw.guardian_contact,lw.guardian_relation)}
        ${prRow('Office Address',a.guardian_office_address,gf.office,lw.guardian_office)}
      </table></div>
      ${prPhoto(a.guardian_photo,sec.guardian.showPhoto)}
    </div></div></div>`;

  const termsHtml=!tr?.visible?'':
    `<div class="pr-terms"><div class="pr-terms-title">Terms &amp; Conditions</div>
    <ol>${(tr.text||'').split('\n').filter(l=>l.trim()).map(l=>`<li>${l}</li>`).join('')}</ol></div>`;

  return`<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>Application — ${a.tracking_id||''}</title>
${BANGLA_FONT_LINK}
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:${banglaFontFamily(bf)};font-size:10pt;color:#111;background:#fff;${banglaFontCss(bf)}}
@page{size:A4 portrait;margin:12mm}
.pr-header{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid ${ib.bgColor};padding-bottom:8px;margin-bottom:6px}
.pr-logo{width:60px;height:60px;object-fit:contain}
.pr-college-name{font-size:14pt;font-weight:900;color:${ib.bgColor};line-height:1.2;letter-spacing:.3px}
.pr-college-addr{font-size:8pt;color:#555;margin-top:2px}
.pr-form-badge{margin-top:4px;display:inline-block;border:1.5px solid ${ib.bgColor};padding:3px 14px;font-size:10pt;font-weight:900;color:${ib.bgColor};text-transform:uppercase;letter-spacing:1px}
.pr-info-strip{background:#f0f0f0;padding:5px 10px;font-size:8pt;font-weight:700;color:#333;display:flex;flex-wrap:wrap;gap:4px 18px;border-bottom:1px solid #ccc}
.pr-info-strip b{color:${ib.bgColor};font-weight:900}
.pr-index-bar{background:${ib.bgColor};color:${ib.textColor};display:flex;margin:6px 0;border-radius:3px;overflow:hidden}
.pr-index-cell{flex:1;padding:5px 8px;font-size:8pt;font-weight:900;border-right:1px solid rgba(255,255,255,.2)}
.pr-index-cell:last-child{border-right:none}
.pr-index-label{font-size:6pt;font-weight:400;text-transform:uppercase;letter-spacing:.5px;opacity:.7;display:block}
.pr-section{margin-bottom:6px;border:1px solid #ccc;border-radius:2px;overflow:hidden}
.pr-sec-hdr{padding:4px 10px;font-size:9pt;font-weight:900;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid #ccc}
.pr-body{padding:6px 8px}
.pr-row-photo{display:flex;gap:10px}
.pr-fields{flex:1}
.pr-photo-box{flex-shrink:0;width:88px;display:flex;align-items:flex-start;justify-content:center}
.pr-photo{width:80px;height:90px;object-fit:cover;border:1px solid #bbb;display:block}
.pr-photo-empty{width:80px;height:90px;border:1px solid #bbb;display:flex;align-items:center;justify-content:center;font-size:7pt;color:#aaa}
.pr-table{width:100%;border-collapse:collapse}
.pr-lbl{font-size:8pt;color:#555;padding:2.5px 6px 2.5px 0;width:21%;vertical-align:top;white-space:nowrap}
.pr-val{font-size:8.5pt;color:#111;padding:2.5px 6px 2.5px 0;vertical-align:top;border-bottom:.5px solid #eee}
.pr-terms{border:1px solid #bbb;padding:6px 10px;margin:6px 0;font-size:7.5pt;color:#333}
.pr-terms-title{font-weight:900;font-size:8pt;margin-bottom:3px;color:${ib.bgColor}}
.pr-terms ol{padding-left:14px}
.pr-terms li{margin-bottom:2px;line-height:1.4}
.pr-sign-area{display:flex;justify-content:flex-end;margin-top:8px}
.pr-sign-line{border-top:1px solid #333;width:160px;margin-bottom:3px}
.pr-sign-label{font-size:7.5pt;color:#555;text-align:center}
.pr-footer{text-align:center;font-size:7pt;color:#aaa;margin-top:10px;padding-top:4px;border-top:.5px solid #ddd}
.pr-custom-table{width:100%;border-collapse:collapse;font-size:8.5pt}
.pr-custom-table th{background:${sh.bgColor};color:${sh.textColor};padding:4px 7px;text-align:left;font-size:7.5pt;font-weight:900;letter-spacing:.4px;border:1px solid rgba(0,0,0,.12)}
.pr-custom-table td{padding:4px 7px;border:1px solid #ddd;vertical-align:top}
.pr-custom-table tr:nth-child(even) td{background:#f9f9f9}
${isPreview?'@media screen{body{background:#f5f5f5;padding:10px}.pr-page{background:#fff;padding:12mm;max-width:100%;box-shadow:0 2px 12px rgba(0,0,0,.1)}}':'@media screen{body{background:#e0e0e0}.pr-page{max-width:210mm;margin:10mm auto;background:#fff;padding:12mm;box-shadow:0 4px 20px rgba(0,0,0,.2)}}'}
</style></head>
<body><div class="pr-page">
<div class="pr-header">
  <img src="${h.logoUrl}" class="pr-logo" alt="CCPC">
  <div style="text-align:center;flex:1">
    <div class="pr-college-name">${h.collegeName}</div>
    <div class="pr-college-addr">${h.address}${h.phone?` &nbsp;|&nbsp; Phone: ${h.phone}`:''}${h.website?` &nbsp;|&nbsp; ${h.website}`:''}${h.email?` &nbsp;|&nbsp; ${h.email}`:''}</div>
    <div class="pr-form-badge">${h.formTitle}</div>
    <div style="font-size:9pt;font-weight:700;color:${ib.bgColor};margin-top:2px">Session - ${a.session||new Date().getFullYear()}</div>
  </div>
  ${h.qrEnabled!==false?prQrBlock(verifyQrData(a,h.collegeName),'Scan to verify',58):'<div style="width:58px"></div>'}
</div>
${sec.student?.visible?'':infoStripHtml}
${studentHtml}${fatherHtml}${motherHtml}${guardianHtml}${generateTablesHtml(a,fs.tables||DEFAULT_FORM.tables,sh)}
${termsHtml}
<div class="pr-sign-area"><div class="pr-sign-box"><div style="height:28px"></div><div class="pr-sign-line"></div><div class="pr-sign-label">${fs.signatureLabel||DEFAULT_FORM.signatureLabel}</div></div></div>
<div class="pr-footer">${fs.footer||DEFAULT_FORM.footer}</div>
</div>${isPreview?'':'<script>window.onload=()=>window.print();<\/script>'}</body></html>`;
}

/* ─── Admit Card HTML Generator ──────────────────── */
function generateAdmitHtml(a,as,isPreview=false){
  const h=as.header||DEFAULT_ADMIT.header;
  const fields=as.fields||DEFAULT_ADMIT.fields;
  const labels=as.labels||DEFAULT_ADMIT.labels;
  const lw=as.labelWidths||{};
  const fieldRows=[
    ['tracking_id',labels.tracking_id||'Roll / Tracking No.',a.tracking_id],
    ['index_id',labels.index_id||'Index ID',a.index_id],
    ['name_en',labels.name_en||'Name',a.name_english],
    ['name_bn',labels.name_bn||'নাম',a.name_bangla],
    ['class',labels.class||'Class',a.class],
    ['category',labels.category||'Category',a.category],
    ['version',labels.version||'Version',a.version],
    ['session',labels.session||'Session',a.session],
    ['father_name',labels.father_name||"Father's Name",a.father_name],
    ['mother_name',labels.mother_name||"Mother's Name",a.mother_name],
    ['dob',labels.dob||'Date of Birth',fmtDate(a.date_of_birth)],
    ['age',labels.age||'Age',fmtAge(a.date_of_birth)],
    ['birth_reg',labels.birth_reg||'Birth Reg. No.',a.birth_reg_no],
    ['gender',labels.gender||'Gender',a.gender],
    ['mobile',labels.mobile||'Mobile',a.emergency_contact],
    ['blood',labels.blood||'Blood Group',a.blood_group],
    ['present_address',labels.present_address||'Present Address',a.present_address],
    ['permanent_address',labels.permanent_address||'Permanent Address',a.permanent_address],
    ['room',labels.room||'Room No.',a.room_no],
  ].filter(([k])=>fields[k]);

  const sig1=as.sig1||DEFAULT_ADMIT.sig1;
  const sig2=as.sig2||DEFAULT_ADMIT.sig2;
  const bf=as.banglaFont||DEFAULT_ADMIT.banglaFont;

  return`<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>Admit Card — ${a.tracking_id||''}</title>
${BANGLA_FONT_LINK}
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:${banglaFontFamily(bf)};font-size:10pt;color:#111;background:#fff;${banglaFontCss(bf)}}
@page{size:A4 portrait;margin:15mm}
.ac-header{display:flex;align-items:center;justify-content:space-between;padding-bottom:8px;border-bottom:3px solid ${as.bannerBg||'#1a2b5c'};margin-bottom:0}
.ac-logo{width:60px;height:60px;object-fit:contain}
.ac-banner{background:${as.bannerBg||'#1a2b5c'};color:${as.bannerText||'#fff'};padding:8px 16px;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.ac-card-title{font-size:16pt;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.ac-session{font-size:10pt;opacity:.8}
.ac-body{display:flex;gap:16px;margin-bottom:12px}
.ac-fields{flex:1}
.pr-table{width:100%;border-collapse:collapse}
.pr-lbl{font-size:8pt;color:#555;padding:2.5px 6px 2.5px 0;width:38%;vertical-align:top;white-space:nowrap}
.pr-val{font-size:8.5pt;color:#111;padding:2.5px 0;vertical-align:top;border-bottom:.5px solid #eee}
.ac-photo-box{flex-shrink:0;width:100px;display:flex;flex-direction:column;align-items:center}
.ac-photo{width:90px;height:105px;object-fit:cover;border:1.5px solid #bbb;display:block}
.ac-photo-empty{width:90px;height:105px;border:1.5px solid #bbb;display:flex;align-items:center;justify-content:center;font-size:7pt;color:#aaa}
.ac-exam-box{border:1px solid #ccc;border-radius:3px;padding:8px 12px;margin-bottom:10px;background:#f9fafb}
.ac-exam-title{font-size:8pt;font-weight:900;text-transform:uppercase;color:${as.bannerBg||'#1a2b5c'};letter-spacing:.5px;margin-bottom:4px}
.ac-exam-row{font-size:8.5pt;color:#333;margin:2px 0}
.ac-room-badge{display:inline-block;background:${as.bannerBg||'#1a2b5c'};color:${as.bannerText||'#fff'};font-weight:900;font-size:10pt;padding:3px 12px;border-radius:3px;margin-top:3px;letter-spacing:1px}
.ac-instructions-box{border:1px solid #ccc;border-radius:3px;padding:8px 12px;margin-bottom:12px}
.ac-instr-title{font-size:8pt;font-weight:900;text-transform:uppercase;color:${as.bannerBg||'#1a2b5c'};letter-spacing:.5px;margin-bottom:4px}
.ac-instr-list{padding-left:14px;font-size:8pt;color:#333}
.ac-instr-list li{margin-bottom:2px;line-height:1.4}
.ac-sigs{display:flex;justify-content:space-between;margin-top:16px}
.ac-sig{text-align:center;min-width:150px}
.ac-sig-line{border-top:1px solid #333;margin-bottom:4px}
.ac-sig-label{font-size:7.5pt;color:#555}
.ac-footer{text-align:center;font-size:7pt;color:#aaa;margin-top:10px;padding-top:5px;border-top:.5px solid #ddd}
.ac-college-name{font-size:13pt;font-weight:900;color:${as.bannerBg||'#1a2b5c'}}
.ac-college-addr{font-size:7.5pt;color:#555;margin-top:1px}
${isPreview?'@media screen{body{background:#f5f5f5;padding:10px}.ac-page{background:#fff;padding:15mm;max-width:100%;box-shadow:0 2px 12px rgba(0,0,0,.1)}}':'@media screen{body{background:#e0e0e0}.ac-page{max-width:210mm;margin:10mm auto;background:#fff;padding:15mm;box-shadow:0 4px 20px rgba(0,0,0,.2)}}'}
</style></head>
<body><div class="ac-page">
<div class="ac-header">
  <img src="${h.logoUrl}" class="ac-logo" alt="CCPC">
  <div style="text-align:center;flex:1">
    <div class="ac-college-name">${h.collegeName}</div>
    <div class="ac-college-addr">${h.address}${h.phone?` &nbsp;|&nbsp; Phone: ${h.phone}`:''}${h.website?` &nbsp;|&nbsp; ${h.website}`:''}${h.email?` &nbsp;|&nbsp; ${h.email}`:''}</div>
  </div>
  ${h.qrEnabled!==false?prQrBlock(verifyQrData(a,h.collegeName),'Scan to verify',58):''}
</div>
<div class="ac-banner">
  <span class="ac-card-title">${h.cardTitle||'ADMIT CARD'}</span>
  <span class="ac-session">Session - ${a.session||new Date().getFullYear()}</span>
</div>
<div class="ac-body">
  <div class="ac-fields">
    <table class="pr-table">${fieldRows.map(([k,lbl,val])=>`<tr><td class="pr-lbl" style="width:${lw[k]||'38%'}">${lbl}</td><td class="pr-val">${val||'—'}</td></tr>`).join('')}</table>
  </div>
  ${as.showPhoto!==false?`<div class="ac-photo-box">${a.student_photo?`<img src="${a.student_photo}" class="ac-photo">`:`<div class="ac-photo-empty">Photo</div>`}</div>`:''}
</div>
${(as.examBox||DEFAULT_ADMIT.examBox).visible!==false?`<div class="ac-exam-box">
  <div class="ac-exam-title">Examination Details</div>
  ${as.examCenter?`<div class="ac-exam-row"><strong>Exam Center:</strong> ${as.examCenter}</div>`:''}
  ${as.examDate?`<div class="ac-exam-row"><strong>Date:</strong> ${as.examDate}</div>`:''}
  ${as.examTime?`<div class="ac-exam-row"><strong>Time:</strong> ${as.examTime}</div>`:''}
  ${a.room_no?`<div class="ac-exam-row"><strong>Exam Room:</strong> <span class="ac-room-badge">${a.room_no}</span></div>`:''}
</div>`:''}
${as.instructions?`<div class="ac-instructions-box"><div class="ac-instr-title">Instructions</div><ul class="ac-instr-list">${as.instructions.split('\n').filter(l=>l.trim()).map(l=>`<li>${l}</li>`).join('')}</ul></div>`:''}
<div class="ac-sigs">
  ${sig1.visible?`<div class="ac-sig"><div style="height:30px"></div><div class="ac-sig-line"></div><div class="ac-sig-label">${sig1.label}</div></div>`:''}
  ${sig2.visible?`<div class="ac-sig"><div style="height:30px"></div><div class="ac-sig-line"></div><div class="ac-sig-label">${sig2.label}</div></div>`:''}
</div>
<div class="ac-footer">${as.footer||DEFAULT_ADMIT.footer}</div>
<div class="ac-footer" style="margin-top:2px">This is a computer-generated document &nbsp;·&nbsp; Tracking ID #${a.tracking_id||''} &nbsp;·&nbsp; Printing Date: ${new Date().toLocaleDateString('en-GB').split('/').join('-')}</div>
</div>${isPreview?'':'<script>window.onload=()=>window.print();<\/script>'}</body></html>`;
}
