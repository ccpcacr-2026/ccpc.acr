import { NextResponse } from 'next/server';
import { supabaseRequest } from '../../../lib/supabase.js';
import { validateAnswers } from '../../../lib/hr-form.mjs';
import { sessionOf, addEvent, mergeProfile, ownsFiles, saveImage } from '../../../lib/hr-account.mjs';
import { signedUrls, imagePaths } from '../../../lib/hr-files.mjs';
import { HEAD, CSS, FORM_CSS, LAND_CSS, TOP, FOOT, AUTH_JS, FORM_JS } from '../../../lib/hr-apply-ui.mjs';
import { startPayment, checkPayment, dbStore } from '../../../lib/hr-pay.mjs';
import { getGateway, payable } from '../../../lib/sslcommerz.mjs';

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
  const rows = await supabaseRequest(`hr_circulars?id=eq.${id}&select=id,title,post_name,description,deadline,status,fields,fee`);
  const c = Array.isArray(rows) && rows[0];
  return c && c.status !== 'draft' ? c : null;
}
const isOpen = c => c.status === 'open' && (!c.deadline || today() <= c.deadline);

export async function GET(request, { params }) {
  const { id } = await params;
  const c = await circularOf(id);
  if (!c) return page('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><body style="font-family:system-ui;padding:3rem;text-align:center"><h2>This circular is not available.</h2>', 404);
  const fee = Number(c.fee) || 0;
  const g = fee > 0 ? await getGateway().catch(() => ({})) : {};
  const boot = JSON.stringify({ id: c.id, title: c.title, post: c.post_name, about: c.description, deadline: c.deadline, open: isOpen(c), fields: c.fields, fee: fee > 0 ? payable(fee, g) : 0, payOn: fee > 0 ? !!g.enabled : true, refund: fee > 0 ? g.refundText || '' : '' }).replace(/</g, '\\u003c');
  return page(HTML.replace('__TITLE__', () => esc((c.post_name || c.title) + ' — CCPC Recruitment')).replace('__BOOT__', () => boot));
}

// What the applicant pays for this circular: the fee plus the gateway charge if the Super Admin added one.
async function amountOf(c) { return payable(Number(c.fee) || 0, await getGateway().catch(() => ({}))); }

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
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,data,status,ref_no,payment_state`);
      const existing = (Array.isArray(rows) && rows[0]) || null;
      const profile = who.profile || {};
      const pv = Object.fromEntries(Object.entries(profile).map(([k, e]) => [k, e && e.value]));
      const files = await signedUrls([...imagePaths(c.fields, (existing && existing.data) || {}), ...imagePaths(c.fields, pv)]);
      return reply({ ok: true, existing, profile, name: who.name, files, pay: existing && existing.payment_state === 'due' ? { due: true, amount: await amountOf(c) } : null });
    }
    if (b.action === 'pay') {
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,status,payment_state`);
      const app = Array.isArray(rows) && rows[0];
      if (!app) return reply({ ok: false, message: 'Send your application first.' });
      // The fee can be paid whenever it is due, whatever stage HR has moved the application to (HR may ask for it later).
      if (app.payment_state === 'paid') return reply({ ok: false, message: 'The fee for this application is already paid.' });
      if (app.payment_state !== 'due') return reply({ ok: false, message: 'No fee is due for this application.' });
      const r = await startPayment({ account: who, circular: c, application: app });
      return reply(r);
    }
    if (b.action === 'check') {
      // "Check my payment": ask SSLCommerz about this application's open payment attempts
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,payment_state`);
      const app = Array.isArray(rows) && rows[0];
      if (!app) return reply({ ok: false, message: 'No application found.' });
      const pays = await supabaseRequest(`hr_payments?application_id=eq.${app.id}&status=in.(created,pending,failed,cancelled)&order=created_at.desc&limit=5&select=*`);
      for (const p of Array.isArray(pays) ? pays : []) await checkPayment(p);
      const now = await supabaseRequest(`hr_applications?id=eq.${app.id}&select=payment_state`);
      const st = Array.isArray(now) && now[0] ? now[0].payment_state : app.payment_state;
      return reply({ ok: true, payment_state: st });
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
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,status,ref_no,payment_state`);
      const old = Array.isArray(rows) && rows[0];
      const fee = Number(c.fee) || 0;
      if (old) {
        if (old.status !== 'submitted') return reply({ ok: false, message: 'Your application is already being processed and can no longer be changed.' });
        const u = await supabaseRequest(`hr_applications?id=eq.${old.id}`, 'patch', { data: v.data, updated_at: new Date().toISOString() });
        if (u && u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
        await addEvent(old.id, 'edited', 'You changed your application.');
        if (b.keep !== false) await keepProfile(who, c.fields, v.data);
        return reply({ ok: true, ref: old.ref_no, edited: true, pay: old.payment_state === 'due' ? { due: true, amount: await amountOf(c) } : null });
      }
      const ref = 'HR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const u = await supabaseRequest('hr_applications', 'post', { circular_id: c.id, phone, data: v.data, ref_no: ref, payment_state: fee > 0 ? 'due' : 'none' });
      if (!u || u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
      if (Array.isArray(u) && u[0]) await addEvent(u[0].id, 'submitted', 'You sent your application. Reference ' + ref + '.');
      if (b.keep !== false) await keepProfile(who, c.fields, v.data);
      return reply({ ok: true, ref, pay: fee > 0 ? { due: true, amount: await amountOf(c) } : null });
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
 var prep='<details class="prep"'+(C.open?' open':'')+'><summary>Before you start</summary><ul><li>It takes about 10 to 15 minutes. Your answers are saved on this device as you type, so you can leave and come back.</li><li>Keep ready: a passport-size photo and a picture of your signature (JPEG or PNG), and your education and experience details.</li><li>You can change your application until the last date.</li>'+(C.fee?'<li>After you send the form you pay <b>BDT '+C.fee.toFixed(2)+'</b> online (card, bKash, Nagad, Rocket or internet banking). Your application reaches the college once the fee is paid.</li>':'')+'</ul></details>';
 var flow='<div class="flow"><span>1. Fill the form</span><em>&rsaquo;</em><span>2. Submit</span>'+(C.fee?'<em>&rsaquo;</em><span>3. Pay the fee</span>':'')+'<em>&rsaquo;</em><span>Done</span></div>';
 $('head').innerHTML='<div class="card job"><span class="eyebrow">Job circular</span><h1 style="margin-top:8px">'+esc(C.post||C.title)+'</h1>'+(C.post?'<div class="mute">'+esc(C.title)+'</div>':'')+'<div class="chips">'+(C.open?dl(C.deadline):'<span class="chip urgent">Closed</span>')+feeChip(C.fee)+'</div>'+(C.about?'<p>'+esc(C.about).split(NL).join('<br>')+'</p>':'')+(C.deadline?'<div class="mute"><b>Last date:</b> '+esc(C.deadline)+'</div>':'')+(C.fee&&C.refund?'<div class="mute">'+esc(C.refund)+'</div>':'')+flow+(C.open?prep:'')+'</div>';
}
var draftKey=function(){return 'hrDraft:'+C.id+':'+Auth.phone};
var saver=null;
function bar(){
 return '<div class="bar"><div>Signed in as <b>'+esc(Auth.name)+'</b> &middot; '+esc(Auth.phone)+'</div><div><a class="lnk" href="/hr-apply">&larr; My dashboard and other posts</a> &nbsp; <button class="lnk" id="so">Sign out</button></div></div>';
}
function payCard(pay,ref){
 var h='<div class="card"><h3>One more step: pay the application fee</h3><p class="mute">Your application is saved'+(ref?' (reference <b>'+esc(ref)+'</b>)':'')+'. It is sent to the college when the fee of <b>BDT '+Number(pay.amount).toFixed(2)+'</b> is paid. You can pay now by card, bKash, Nagad, Rocket or internet banking.</p><button class="btn green" id="paynow">Pay BDT '+Number(pay.amount).toFixed(2)+' now</button><button class="lnk" type="button" id="chkpay">I already paid. Check my payment</button><div id="msg" class="msg"></div></div>';
 return h;
}
function wirePay(){
 var p=$('paynow'),c=$('chkpay');
 if(p)p.onclick=function(){p.disabled=true;say('Opening the payment page...');call({action:'pay',token:Auth.token},location.pathname).then(function(r){if(r.again){Auth.out();return}if(r.ok&&r.url){location.href=r.url}else{p.disabled=false;say(r.message||'Could not open the payment page.',1)}})};
 if(c)c.onclick=function(){c.disabled=true;say('Checking...');call({action:'check',token:Auth.token},location.pathname).then(function(r){c.disabled=false;if(r.again){Auth.out();return}if(r.ok&&r.payment_state==='paid'){say('Payment received. Thank you.');setTimeout(function(){location.href='/hr-apply?pay=ok#apps'},900)}else say(r.ok?'We have not received this payment yet. If you just paid, wait a minute and check again.':r.message,!r.ok)})};
}
function form(ex,profile,pay){
 var locked=!!ex&&ex.status!=='submitted',d=(ex&&ex.data)||{},note='';
 if(!ex){
  d=Form.fromProfile(C.fields,profile);
  var filledN=Object.keys(d).length;
  if(!d.applicant_name&&Auth.name&&C.fields.some(function(f){return f.id==='applicant_name'}))d.applicant_name=Auth.name;
  try{var dr=localStorage.getItem(draftKey());if(dr){var x=JSON.parse(dr)||{};Object.keys(x).forEach(function(k){var v=x[k];if(v!==''&&v!==false&&v!=null)d[k]=v});note='We brought back the answers you had typed but not yet sent.'}}catch(e){}
  if(!note&&filledN)note='We filled in what we could from <a href="/hr-apply#profile"><b>your profile</b></a>. Please check it, change anything that is different for this post, and send.';
 }
 var secs=Form.secs(C.fields),h=bar();
 if(pay&&pay.due)h+=payCard(pay,ex&&ex.ref_no);
 if(ex)h+='<div class="notice">You applied before (reference <b>'+esc(ex.ref_no)+'</b>). '+(locked?'It is being processed and can no longer be changed.':'You can change your answers until the last date.')+'</div>';
 else if(note)h+='<div class="notice">'+note+'</div>';
 h+='<div class="prog"><div class="t"><span id="ptxt"></span><span>'+secs.length+(secs.length===1?' part':' parts')+'</span></div><div class="b"><i id="pbar"></i></div>'+Form.jump(C.fields)+'</div>'+Form.html(C.fields,d)
  +'<div class="card" id="opts">'+(locked?'':'<label class="chk" style="margin-top:0"><input type="checkbox" id="keep" checked> Keep these details in my profile for my next application</label>')+'<div class="two">'+(locked?'':'<button class="btn alt sm" type="button" id="psv">Save to my profile</button>')+'<button class="btn alt sm" type="button" id="prv">Preview and print</button></div>'+(locked?'':'<div class="mute" style="margin-top:8px">Your answers are also saved on this device as you type.</div>')+'</div>'
  +(locked?'':'<div class="submit"><button class="btn" id="sub">'+(ex?'Save changes':'Submit my application')+'</button><div id="msg" class="msg"></div></div><div class="draft" id="draft"></div>');
 $('main').innerHTML=h;
 $('so').onclick=function(){Auth.out()};
 wirePay();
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
  if(r.ok&&r.pay&&r.pay.due){try{localStorage.removeItem(draftKey())}catch(e){}$('main').innerHTML=bar()+payCard(r.pay,r.ref)+'<div class="two"><button class="btn alt sm" type="button" id="prv3">Preview and print</button><a class="btn alt sm" href="/hr-apply">Pay later from my dashboard</a></div>';$('so').onclick=function(){Auth.out()};wirePay();$('prv3').onclick=function(){Form.print(C.fields,ans,{title:'Application for the post of '+(C.post||C.title),sub:C.title+'  |  Reference '+r.ref})};window.scrollTo(0,0);return}
  if(r.ok){try{localStorage.removeItem(draftKey())}catch(e){}$('main').innerHTML=bar()+'<div class="card done"><div class="ok-ic"><svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg></div><h1>'+(r.edited?'Changes saved':'Application received')+'</h1><div class="mute">Your reference number</div><div class="ref">'+esc(r.ref)+'</div><div class="mute">Please keep this number. It is also on your dashboard.</div><ul class="nexts"><li>The college reviews applications after the last date.</li><li>Every update appears on your dashboard, step by step.</li><li>You can change your answers there until the last date.</li><li>What you filled in is kept in your profile for your next application.</li></ul><div class="two" style="justify-content:center"><button class="btn alt sm" type="button" id="prv2" style="max-width:240px">Preview and print</button><a class="btn sm" href="/hr-apply" style="max-width:240px">Go to my dashboard</a></div></div>';$('prv2').onclick=function(){Form.print(C.fields,ans,{title:'Application for the post of '+(C.post||C.title),sub:C.title+'  |  Reference '+r.ref})};$('so').onclick=function(){Auth.out()};window.scrollTo(0,0)}
  else{if(r.again){Auth.out();return}say(r.message,1)}
 });
}
function ready(){
 if(!C.open){$('main').innerHTML=bar()+'<div class="card"><b>Applications for this circular are closed.</b></div>';$('so').onclick=function(){Auth.out()};return}
 $('main').innerHTML='<div class="card mute">Opening the form...</div>';
 call({action:'load',token:Auth.token},location.pathname).then(function(r){if(!r.ok){if(r.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(r.message||'Could not open the form.')+'</div>';return}Files=Object.assign(Files,r.files||{});form(r.existing,r.profile||{},r.pay)});
}
head();
if(!C.open){$('main').innerHTML='<div class="card"><b>Applications for this circular are closed.</b></div>'}else{Auth.start($('main'),ready)}
`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('__TITLE__')}${CSS}${FORM_CSS}${LAND_CSS}</head><body>${TOP('Recruitment')}<div class="w"><div id="head"></div><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${FORM_JS}${SCRIPT}</script></body></html>`;
