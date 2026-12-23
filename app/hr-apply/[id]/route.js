import { NextResponse } from 'next/server';
import { supabaseRequest } from '../../../lib/supabase.js';
import { validateAnswers } from '../../../lib/hr-form.mjs';
import { sessionOf, addEvent, mergeProfile, ownsFiles, saveImage } from '../../../lib/hr-account.mjs';
import { signedUrls, imagePaths } from '../../../lib/hr-files.mjs';
import { HEAD, CSS, FORM_CSS, TOP, FOOT, AUTH_JS, FORM_JS } from '../../../lib/hr-apply-ui.mjs';

// Public page for one HR circular: the applicant signs in to their account (made once with an SMS code), then fills the form HR designed.
// Open to everyone by design (the link goes on notices); it can only read this one circular and write the number's own application.
// The designer and the applicant list are in the portal (Administration > HR Admin), behind sign-in.
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (body, status = 200) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

async function circularOf(id) {
  if (!UUID.test(id)) return null;
  const rows = await supabaseRequest(`hr_circulars?id=eq.${id}&select=id,title,post_name,description,deadline,status,fields`);
  const c = Array.isArray(rows) && rows[0];
  return c && c.status !== 'draft' ? c : null;
}
const isOpen = c => c.status === 'open' && (!c.deadline || today() <= c.deadline);

export async function GET(request, { params }) {
  const { id } = await params;
  const c = await circularOf(id);
  if (!c) return page('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><body style="font-family:system-ui;padding:3rem;text-align:center"><h2>This circular is not available.</h2>', 404);
  const boot = JSON.stringify({ id: c.id, title: c.title, post: c.post_name, about: c.description, deadline: c.deadline, open: isOpen(c), fields: c.fields }).replace(/</g, '\\u003c');
  return page(HTML.replace('__TITLE__', () => esc((c.post_name || c.title) + ' — CCPC Recruitment')).replace('__BOOT__', () => boot));
}

// What was filled in is kept in the applicant's profile, so the next application starts filled (best effort).
async function keepProfile(account, fields, data) {
  try { await supabaseRequest(`hr_applicants?phone=eq.${encodeURIComponent(account.phone)}`, 'patch', { profile: mergeProfile(account.profile, fields, data) }); } catch { /* the application is already saved */ }
}

export async function POST(request, { params }) {
  const { id } = await params;
  let b;
  try { b = await request.json(); } catch { return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400 }); }
  const c = await circularOf(id);
  if (!c) return NextResponse.json({ ok: false, message: 'This circular is not available.' }, { status: 404 });
  const reply = (o, status = 200) => NextResponse.json(o, { status });
  try {
    const who = await sessionOf(b.token);
    if (!who) return reply({ ok: false, message: 'Please sign in again.', again: true });
    const phone = who.phone;
    if (b.action === 'load') {
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=data,status,ref_no`);
      const existing = (Array.isArray(rows) && rows[0]) || null;
      const profile = who.profile || {};
      const pv = Object.fromEntries(Object.entries(profile).map(([k, e]) => [k, e && e.value]));
      const files = await signedUrls([...imagePaths(c.fields, (existing && existing.data) || {}), ...imagePaths(c.fields, pv)]);
      return reply({ ok: true, existing, profile, name: who.name, files });
    }
    if (b.action === 'upload') {
      const r = await saveImage(phone, String(b.kind || ''), b.data);
      return reply(r.ok ? { ok: true, path: r.path, files: await signedUrls([r.path]) } : r);
    }
    if (b.action === 'save_profile') {
      // The answers so far go into the profile without sending the application (nothing is required here).
      const v = validateAnswers(c.fields.map(f => ({ ...f, required: false })), b.answers);
      if (v.error) return reply({ ok: false, message: v.error });
      if (!ownsFiles(phone, c.fields, v.data)) return reply({ ok: false, message: 'Please upload the picture again.' });
      await keepProfile(who, c.fields, v.data);
      return reply({ ok: true });
    }
    if (b.action === 'submit') {
      if (!isOpen(c)) return reply({ ok: false, message: 'Applications for this circular are closed.' });
      const v = validateAnswers(c.fields, b.answers);
      if (v.error) return reply({ ok: false, message: v.error });
      if (!ownsFiles(phone, c.fields, v.data)) return reply({ ok: false, message: 'Please upload the picture again.' });
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,status,ref_no`);
      const old = Array.isArray(rows) && rows[0];
      if (old) {
        if (old.status !== 'submitted') return reply({ ok: false, message: 'Your application is already being processed and can no longer be changed.' });
        const u = await supabaseRequest(`hr_applications?id=eq.${old.id}`, 'patch', { data: v.data, updated_at: new Date().toISOString() });
        if (u && u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
        await addEvent(old.id, 'edited', 'You changed your application.');
        if (b.keep !== false) await keepProfile(who, c.fields, v.data);
        return reply({ ok: true, ref: old.ref_no, edited: true });
      }
      const ref = 'HR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const u = await supabaseRequest('hr_applications', 'post', { circular_id: c.id, phone, data: v.data, ref_no: ref });
      if (!u || u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
      if (Array.isArray(u) && u[0]) await addEvent(u[0].id, 'submitted', 'You sent your application. Reference ' + ref + '.');
      if (b.keep !== false) await keepProfile(who, c.fields, v.data);
      return reply({ ok: true, ref });
    }
  } catch (e) {
    console.error('[hr-apply]', e);
    return reply({ ok: false, message: 'Something went wrong. Please try again.' }, 500);
  }
  return reply({ ok: false, message: 'Bad request.' }, 400);
}

// The page. The script uses no template strings, so it sits safely in this one.
const SCRIPT = `
var C=__BOOT__,NL=String.fromCharCode(10);
function head(){
 $('head').innerHTML='<div class="card job"><h1>'+esc(C.post||C.title)+'</h1>'+(C.post?'<div class="mute">'+esc(C.title)+'</div>':'')+(C.about?'<p>'+esc(C.about).split(NL).join('<br>')+'</p>':'')+(C.deadline?'<div class="mute"><b>Last date:</b> '+esc(C.deadline)+'</div>':'')+'</div>';
}
var draftKey=function(){return 'hrDraft:'+C.id+':'+Auth.phone};
var saver=null;
function bar(){
 return '<div class="bar"><div>Signed in as <b>'+esc(Auth.name)+'</b> &middot; '+esc(Auth.phone)+'</div><div><a class="lnk" href="/hr-apply">My profile and applications</a> &nbsp; <button class="lnk" id="so">Sign out</button></div></div>';
}
function form(ex,profile){
 var locked=!!ex&&ex.status!=='submitted',d=(ex&&ex.data)||{},note='';
 if(!ex){
  d=Form.fromProfile(C.fields,profile);
  var filledN=Object.keys(d).length;
  if(!d.applicant_name&&Auth.name&&C.fields.some(function(f){return f.id==='applicant_name'}))d.applicant_name=Auth.name;
  try{var dr=localStorage.getItem(draftKey());if(dr){var x=JSON.parse(dr)||{};Object.keys(x).forEach(function(k){var v=x[k];if(v!==''&&v!==false&&v!=null)d[k]=v});note='We brought back the answers you had typed but not yet sent.'}}catch(e){}
  if(!note&&filledN)note='We filled in what we could from <a href="/hr-apply#profile"><b>your profile</b></a>. Please check it, change anything that is different for this post, and send.';
 }
 var secs=Form.secs(C.fields),h=bar();
 if(ex)h+='<div class="notice">You applied before (reference <b>'+esc(ex.ref_no)+'</b>). '+(locked?'It is being processed and can no longer be changed.':'You can change your answers until the last date.')+'</div>';
 else if(note)h+='<div class="notice">'+note+'</div>';
 h+='<div class="prog"><div class="t"><span id="ptxt"></span><span>'+secs.length+' parts</span></div><div class="b"><i id="pbar"></i></div>'+Form.jump(C.fields)+'</div>'+Form.html(C.fields,d)
  +'<div class="card" id="opts">'+(locked?'':'<label class="chk" style="margin-top:0"><input type="checkbox" id="keep" checked> Keep these details in my profile for my next application</label>')+'<div class="two">'+(locked?'':'<button class="btn alt sm" type="button" id="psv">Save to my profile</button>')+'<button class="btn alt sm" type="button" id="prv">Preview and print</button></div>'+(locked?'':'<div class="mute" style="margin-top:8px">Your answers are also saved on this device as you type.</div>')+'</div>'
  +(locked?'':'<div class="submit"><button class="btn" id="sub">'+(ex?'Save changes':'Submit my application')+'</button><div id="msg" class="msg"></div></div><div class="draft" id="draft"></div>');
 $('main').innerHTML=h;
 $('so').onclick=function(){Auth.out()};
 if(locked){Array.prototype.forEach.call(document.querySelectorAll('#form input,#form select,#form textarea'),function(i){i.disabled=true})}
 else{$('sub').onclick=submit;$('psv').onclick=saveProfile}
 $('prv').onclick=function(){preview(ex)};
 $('form').addEventListener('input',function(){Form.refresh(C.fields);if(locked)return;clearTimeout(saver);saver=setTimeout(function(){try{localStorage.setItem(draftKey(),JSON.stringify(Form.collect(C.fields)));$('draft').textContent='Draft saved on this device'}catch(e){}},700)});
 $('form').addEventListener('change',function(){Form.refresh(C.fields)});
 Form.refresh(C.fields);
}
function meta(ex){return {title:'Application for the post of '+(C.post||C.title),sub:C.title+(ex&&ex.ref_no?'  |  Reference '+ex.ref_no:'')}}
function preview(ex){Form.print(C.fields,Form.collect(C.fields),meta(ex))}
function saveProfile(){
 var b=$('psv');b.disabled=true;say('');
 call({action:'save_profile',token:Auth.token,answers:Form.collect(C.fields)},location.pathname).then(function(r){b.disabled=false;if(r.again){Auth.out();return}say(r.ok?'Saved to your profile. Your next applications will start filled in.':r.message,!r.ok)});
}
function submit(){
 var bad=C.fields.filter(function(f){return f.required&&f.type!=='heading'&&!Form.filled(f)});
 C.fields.forEach(function(f){var w=$('w_'+f.id);if(w)w.classList.toggle('bad',bad.indexOf(f)>-1)});
 if(bad.length){say('Please complete '+bad.length+' required '+(bad.length===1?'answer':'answers')+' marked in red.',1);var w=$('w_'+bad[0].id);if(w)w.scrollIntoView({behavior:'smooth',block:'center'});return}
 var b=$('sub'),ans=Form.collect(C.fields);b.disabled=true;say('');
 call({action:'submit',token:Auth.token,answers:ans,keep:$('keep')?$('keep').checked:true},location.pathname).then(function(r){
  b.disabled=false;
  if(r.ok){try{localStorage.removeItem(draftKey())}catch(e){}$('main').innerHTML=bar()+'<div class="card done"><h1>'+(r.edited?'Changes saved':'Application received')+'</h1><div class="mute">Your reference number</div><div class="ref">'+esc(r.ref)+'</div><div class="mute">You can follow its progress, and change your answers until the last date, from your dashboard. What you filled in is kept in your profile for your next application.</div><div class="two" style="justify-content:center"><button class="btn alt sm" type="button" id="prv2" style="max-width:240px">Preview and print</button><a class="btn sm" href="/hr-apply" style="max-width:240px">Go to my dashboard</a></div></div>';$('prv2').onclick=function(){Form.print(C.fields,ans,{title:'Application for the post of '+(C.post||C.title),sub:C.title+'  |  Reference '+r.ref})};$('so').onclick=function(){Auth.out()};window.scrollTo(0,0)}
  else{if(r.again){Auth.out();return}say(r.message,1)}
 });
}
function ready(){
 if(!C.open){$('main').innerHTML=bar()+'<div class="card"><b>Applications for this circular are closed.</b></div>';$('so').onclick=function(){Auth.out()};return}
 $('main').innerHTML='<div class="card mute">Opening the form...</div>';
 call({action:'load',token:Auth.token},location.pathname).then(function(r){if(!r.ok){if(r.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(r.message||'Could not open the form.')+'</div>';return}Files=Object.assign(Files,r.files||{});form(r.existing,r.profile||{})});
}
head();
if(!C.open){$('main').innerHTML='<div class="card"><b>Applications for this circular are closed.</b></div>'}else{Auth.start($('main'),ready)}
`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('__TITLE__')}${CSS}${FORM_CSS}</head><body>${TOP('Recruitment')}<div class="w"><div id="head"></div><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${FORM_JS}${SCRIPT}</script></body></html>`;
