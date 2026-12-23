import { NextResponse } from 'next/server';
import { supabaseRequest } from '../../../lib/supabase.js';
import { validateAnswers } from '../../../lib/hr-form.mjs';
import { sendApplicantCode, checkApplicantCode, readApplicantPass } from '../../../lib/hr-otp.mjs';

// Public page for one HR circular: the applicant gives a mobile number, gets a code by SMS, then fills the form HR designed.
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
  return page(HTML.replace('__TITLE__', () => esc(c.post_name || c.title)).replace('__BOOT__', () => boot));
}

export async function POST(request, { params }) {
  const { id } = await params;
  let b;
  try { b = await request.json(); } catch { return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400 }); }
  const c = await circularOf(id);
  if (!c) return NextResponse.json({ ok: false, message: 'This circular is not available.' }, { status: 404 });
  const reply = (o, status = 200) => NextResponse.json(o, { status });
  try {
    if (b.action === 'send_code') {
      if (!isOpen(c)) return reply({ ok: false, message: 'Applications for this circular are closed.' });
      const r = await sendApplicantCode(c.id, b.phone, c.title);
      return reply(r.ok ? { ok: true } : r);
    }
    if (b.action === 'verify_code') {
      const r = checkApplicantCode(c.id, b.phone, b.otp);
      if (!r.ok) return reply(r);
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${r.phone}&select=data,status,ref_no`);
      return reply({ ok: true, pass: r.pass, phone: r.phone, existing: (Array.isArray(rows) && rows[0]) || null });
    }
    if (b.action === 'submit') {
      const phone = readApplicantPass(c.id, b.pass);
      if (!phone) return reply({ ok: false, message: 'Please verify your number again.', again: true });
      if (!isOpen(c)) return reply({ ok: false, message: 'Applications for this circular are closed.' });
      const v = validateAnswers(c.fields, b.answers);
      if (v.error) return reply({ ok: false, message: v.error });
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,status,ref_no`);
      const old = Array.isArray(rows) && rows[0];
      if (old) {
        if (old.status !== 'submitted') return reply({ ok: false, message: 'Your application is already being processed and can no longer be changed.' });
        const u = await supabaseRequest(`hr_applications?id=eq.${old.id}`, 'patch', { data: v.data, updated_at: new Date().toISOString() });
        if (u && u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
        return reply({ ok: true, ref: old.ref_no, edited: true });
      }
      const ref = 'HR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const u = await supabaseRequest('hr_applications', 'post', { circular_id: c.id, phone, data: v.data, ref_no: ref });
      if (u && u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
      return reply({ ok: true, ref });
    }
  } catch (e) {
    console.error('[hr-apply]', e);
    return reply({ ok: false, message: 'Something went wrong. Please try again.' }, 500);
  }
  return reply({ ok: false, message: 'Bad request.' }, 400);
}

// The page. Plain HTML and a little script, no build step; phone first. The script uses no template strings, so it sits safely in this one.
const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>__TITLE__</title>
<style>
:root{--ink:#0f172a;--mute:#64748b;--line:#e2e8f0;--bg:#f1f5f9;--card:#fff;--blue:#2563eb;--green:#059669;--red:#dc2626}
@media(prefers-color-scheme:dark){:root{--ink:#e2e8f0;--mute:#94a3b8;--line:#334155;--bg:#0f172a;--card:#1e293b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.w{max-width:720px;margin:0 auto;padding:16px 16px 60px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;margin-top:14px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;padding-bottom:6px;border-bottom:2px solid var(--line)}.mute{color:var(--mute);font-size:13px}
label{display:block;font-weight:700;font-size:13px;margin:14px 0 4px}label i{color:var(--red);font-style:normal}
input,select,textarea{width:100%;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit}
textarea{min-height:80px;resize:vertical}input:focus,select:focus,textarea:focus{outline:2px solid var(--blue);border-color:transparent}
.btn{display:block;width:100%;margin-top:18px;padding:13px;border:0;border-radius:12px;background:var(--blue);color:#fff;font-weight:800;font-size:15px;cursor:pointer}.btn:disabled{opacity:.5}
.msg{margin-top:12px;font-weight:700;font-size:13px}.err{color:var(--red)}.ok{color:var(--green)}
.row{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:10px}.row b{display:block;font-size:13px;margin-bottom:2px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.cols label{margin:6px 0 2px;font-weight:600;font-size:12px;color:var(--mute)}
.opt{display:flex;gap:8px;align-items:center;margin:6px 0;font-weight:500}.opt input{width:auto}
.done{text-align:center;padding:26px 8px}.ref{font-size:26px;font-weight:900;letter-spacing:2px;margin:10px 0}
</style></head><body><div class="w"><div class="card" id="head"></div><div id="main"></div></div>
<script>
var C=__BOOT__,pass='',phone='',$=function(i){return document.getElementById(i)};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function post(b){b.action=b.action;return fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()}).catch(function(){return{ok:false,message:'Connection error. Please try again.'}})}
function say(t,bad){var m=$('msg');if(m){m.textContent=t||'';m.className='msg '+(bad?'err':'ok')}}
function head(){var d=C.deadline?'Last date: '+esc(C.deadline):'';$('head').innerHTML='<h1>'+esc(C.post||C.title)+'</h1>'+(C.post?'<div class="mute">'+esc(C.title)+'</div>':'')+(C.about?'<p>'+esc(C.about).replace(/\\n/g,'<br>')+'</p>':'')+(d?'<div class="mute">'+d+'</div>':'')}
function step1(){
 if(!C.open){$('main').innerHTML='<div class="card"><b>Applications for this circular are closed.</b></div>';return}
 $('main').innerHTML='<div class="card"><h2 style="margin-top:0">Your mobile number</h2><p class="mute">We send a 6-digit code to this number to check it is yours. Your application is saved against it.</p><label for="ph">Mobile number</label><input id="ph" inputmode="tel" placeholder="01XXXXXXXXX" autocomplete="tel"><button class="btn" id="go">Send code</button><div id="codebox" style="display:none"><label for="otp">6-digit code</label><input id="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><button class="btn" id="ver" style="background:var(--green)">Verify and continue</button></div><div id="msg" class="msg"></div></div>';
 $('go').onclick=function(){var b=$('go');b.disabled=true;say('');post({action:'send_code',phone:$('ph').value}).then(function(r){b.disabled=false;if(r.ok){$('codebox').style.display='block';b.textContent='Send the code again';say('Code sent. It works for 10 minutes.')}else say(r.message,1)})};
 $('ver').onclick=function(){var b=$('ver');b.disabled=true;say('');post({action:'verify_code',phone:$('ph').value,otp:$('otp').value}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);pass=r.pass;phone=r.phone;form(r.existing)})}
}
function input(f,v){
 var id='f_'+f.id,val=v==null?'':v;
 if(f.type==='textarea')return '<textarea id="'+id+'">'+esc(val)+'</textarea>';
 if(f.type==='select')return '<select id="'+id+'"><option value="">Choose</option>'+f.options.map(function(o){return '<option'+(o===val?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>';
 if(f.type==='radio')return f.options.map(function(o,i){return '<label class="opt"><input type="radio" name="'+id+'" value="'+esc(o)+'"'+(o===val?' checked':'')+'>'+esc(o)+'</label>'}).join('');
 if(f.type==='checkbox')return '<label class="opt"><input type="checkbox" id="'+id+'"'+(v===true?' checked':'')+'>'+esc(f.label)+(f.required?' <i>*</i>':'')+'</label>';
 return '<input id="'+id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" value="'+esc(val)+'"'+(f.type==='number'?' step="any"':'')+'>';
}
function table(f,v){
 var n=f.rowLabels?f.rowLabels.length:f.rows,out='';
 for(var r=0;r<n;r++){var row=(v&&v[r])||{};
  out+='<div class="row">'+(f.rowLabels?'<b>'+esc(f.rowLabels[r])+'</b>':'<b>'+(r+1)+'</b>')+'<div class="cols">'+f.columns.map(function(c){return '<div><label for="t_'+f.id+'_'+r+'_'+c.id+'">'+esc(c.label)+'</label><input id="t_'+f.id+'_'+r+'_'+c.id+'" type="'+(c.type==='number'?'number':c.type==='date'?'date':'text')+'" value="'+esc(row[c.id])+'"></div>'}).join('')+'</div></div>'}
 return out;
}
function form(ex){
 var d=(ex&&ex.data)||{},locked=ex&&ex.status!=='submitted',h='<div class="card"><div class="mute">Mobile number: <b>'+esc(phone)+'</b> (verified)'+(ex?' &middot; Reference <b>'+esc(ex.ref_no)+'</b>':'')+'</div>'+(ex?'<p class="mute">You applied before. You can change your answers until the last date.</p>':'');
 C.fields.forEach(function(f){
  if(f.type==='heading'){h+='<h2>'+esc(f.label)+'</h2>';return}
  if(f.type==='checkbox'){h+=input(f,d[f.id]);return}
  h+='<label'+(f.type==='radio'||f.type==='table'?'':' for="f_'+f.id+'"')+'>'+esc(f.label)+(f.required?' <i>*</i>':'')+'</label>'+(f.help?'<div class="mute">'+esc(f.help)+'</div>':'')+(f.type==='table'?table(f,d[f.id]):input(f,d[f.id]));
 });
 h+='<button class="btn" id="sub"'+(locked?' disabled':'')+'>'+(ex?'Save changes':'Submit application')+'</button><div id="msg" class="msg">'+(locked?'Your application is already being processed and can no longer be changed.':'')+'</div></div>';
 $('main').innerHTML=h;$('sub').onclick=submit;
}
function collect(){
 var a={};
 C.fields.forEach(function(f){
  if(f.type==='heading')return;
  if(f.type==='checkbox'){a[f.id]=$('f_'+f.id).checked;return}
  if(f.type==='radio'){var s=document.querySelector('input[name="f_'+f.id+'"]:checked');a[f.id]=s?s.value:'';return}
  if(f.type==='table'){var n=f.rowLabels?f.rowLabels.length:f.rows,rows=[];for(var r=0;r<n;r++){var o={};f.columns.forEach(function(c){o[c.id]=$('t_'+f.id+'_'+r+'_'+c.id).value});rows.push(o)}a[f.id]=rows;return}
  a[f.id]=$('f_'+f.id).value;
 });
 return a;
}
function submit(){
 var b=$('sub');b.disabled=true;say('');
 post({action:'submit',pass:pass,answers:collect()}).then(function(r){
  b.disabled=false;
  if(r.ok){$('main').innerHTML='<div class="card done"><h1>'+(r.edited?'Changes saved':'Application received')+'</h1><div class="mute">Your reference number</div><div class="ref">'+esc(r.ref)+'</div><div class="mute">Keep it safe. You can come back to this page with the same number to change your answers until the last date.</div></div>';window.scrollTo(0,0)}
  else{say(r.message,1);if(r.again)step1()}
 });
}
head();step1();
</script></body></html>`;
