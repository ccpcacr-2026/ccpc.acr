import { NextResponse } from 'next/server';
import { supabaseRequest } from '../../../lib/supabase.js';
import { validateAnswers } from '../../../lib/hr-form.mjs';
import { sessionOf, addEvent } from '../../../lib/hr-account.mjs';
import { HEAD, CSS, FORM_CSS, TOP, FOOT, AUTH_JS } from '../../../lib/hr-apply-ui.mjs';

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
      return reply({ ok: true, existing: (Array.isArray(rows) && rows[0]) || null });
    }
    if (b.action === 'submit') {
      if (!isOpen(c)) return reply({ ok: false, message: 'Applications for this circular are closed.' });
      const v = validateAnswers(c.fields, b.answers);
      if (v.error) return reply({ ok: false, message: v.error });
      const rows = await supabaseRequest(`hr_applications?circular_id=eq.${c.id}&phone=eq.${phone}&select=id,status,ref_no`);
      const old = Array.isArray(rows) && rows[0];
      if (old) {
        if (old.status !== 'submitted') return reply({ ok: false, message: 'Your application is already being processed and can no longer be changed.' });
        const u = await supabaseRequest(`hr_applications?id=eq.${old.id}`, 'patch', { data: v.data, updated_at: new Date().toISOString() });
        if (u && u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
        await addEvent(old.id, 'edited', 'You changed your application.');
        return reply({ ok: true, ref: old.ref_no, edited: true });
      }
      const ref = 'HR-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const u = await supabaseRequest('hr_applications', 'post', { circular_id: c.id, phone, data: v.data, ref_no: ref });
      if (!u || u.error) return reply({ ok: false, message: 'Could not save. Please try again.' });
      if (Array.isArray(u) && u[0]) await addEvent(u[0].id, 'submitted', 'You sent your application. Reference ' + ref + '.');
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
var C=__BOOT__,NL=String.fromCharCode(10),started=false;
function head(){
 var h='<div class="card job"><h1>'+esc(C.post||C.title)+'</h1>'+(C.post?'<div class="mute">'+esc(C.title)+'</div>':'')+(C.about?'<p>'+esc(C.about).split(NL).join('<br>')+'</p>':'')+(C.deadline?'<div class="mute"><b>Last date:</b> '+esc(C.deadline)+'</div>':'')+'</div>';
 $('head').innerHTML=h;
}
function sections(){var s=[],cur=null;C.fields.forEach(function(f){if(f.type==='heading'){cur={title:f.label,fields:[]};s.push(cur)}else{if(!cur){cur={title:'Your details',fields:[]};s.push(cur)}cur.fields.push(f)}});return s}
function ctl(f,v){
 var id='f_'+f.id,val=v==null?'':v;
 if(f.type==='textarea')return '<textarea id="'+id+'">'+esc(val)+'</textarea>';
 if(f.type==='select')return '<select id="'+id+'"><option value="">Choose one</option>'+f.options.map(function(o){return '<option'+(o===val?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>';
 if(f.type==='radio')return '<div class="opts">'+f.options.map(function(o){return '<label><input type="radio" name="'+id+'" value="'+esc(o)+'"'+(o===val?' checked':'')+'><span>'+esc(o)+'</span></label>'}).join('')+'</div>';
 if(f.type==='checkbox')return '<div class="opts"><label><input type="checkbox" id="'+id+'"'+(v===true?' checked':'')+'><span>'+esc(f.label)+(f.required?'<i style="color:var(--red);font-style:normal"> *</i>':'')+'</span></label></div>';
 return '<input id="'+id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" value="'+esc(val)+'"'+(f.type==='number'?' step="any" inputmode="decimal"':'')+'>';
}
function tbl(f,v){
 var n=f.rowLabels?f.rowLabels.length:f.rows,out='<div class="tbl" data-t="'+f.id+'">';
 for(var r=0;r<n;r++){var row=(v&&v[r])||{};
  out+='<div class="trow"><div class="rt">'+(f.rowLabels?esc(f.rowLabels[r]):'Entry '+(r+1))+'</div><div class="g'+(f.columns.length<=2?' c2':'')+'">'+f.columns.map(function(c){var i='t_'+f.id+'_'+r+'_'+c.id;return '<div><label for="'+i+'">'+esc(c.label)+'</label><input id="'+i+'" type="'+(c.type==='number'?'number':c.type==='date'?'date':'text')+'" value="'+esc(row[c.id])+'"'+(c.type==='number'?' step="any" inputmode="decimal"':'')+'></div>'}).join('')+'</div></div>'}
 return out+'</div>';
}
function fld(f,d){
 var h='<div class="fld" id="w_'+f.id+'">';
 if(f.type!=='checkbox')h+='<label class="lb" for="f_'+f.id+'">'+esc(f.label)+(f.required?'<i>*</i>':'<em>optional</em>')+'</label>';
 if(f.help)h+='<div class="help">'+esc(f.help)+'</div>';
 h+=(f.type==='table'?tbl(f,d[f.id]):ctl(f,d[f.id]))+'<div class="em">'+(f.type==='select'||f.type==='radio'?'Please choose an answer.':f.type==='checkbox'?'Please tick this to continue.':'Please fill this in.')+'</div></div>';
 return h;
}
function filled(f){
 if(f.type==='checkbox')return $('f_'+f.id).checked;
 if(f.type==='radio')return !!document.querySelector('input[name="f_'+f.id+'"]:checked');
 if(f.type==='table')return Array.prototype.some.call(document.querySelectorAll('[data-t="'+f.id+'"] input'),function(i){return i.value.trim()!==''});
 return $('f_'+f.id).value.trim()!=='';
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
var draftKey=function(){return 'hrDraft:'+C.id+':'+Auth.phone};
function refresh(){
 var req=C.fields.filter(function(f){return f.required&&f.type!=='heading'}),done=0;
 req.forEach(function(f){var ok=filled(f);if(ok){done++;var w=$('w_'+f.id);if(w)w.classList.remove('bad')}});
 var pct=req.length?Math.round(done*100/req)/1:100;
 if($('pbar')){$('pbar').style.width=(req.length?Math.round(done*100/req.length):100)+'%';$('ptxt').innerHTML=req.length?'<b>'+done+'</b> of '+req.length+' required answers done':'Fill in the form below'}
 sections().forEach(function(s,i){var r=s.fields.filter(function(f){return f.required}),d=r.filter(filled).length,hd=$('sh_'+i);if(hd){hd.className='sh'+(r.length&&d===r.length?' ok':'');var sm=hd.querySelector('small');if(sm)sm.textContent=r.length?d+'/'+r.length+' required':''}});
}
var saver=null;
function wire(locked){
 $('form').addEventListener('input',function(){refresh();if(locked)return;clearTimeout(saver);saver=setTimeout(function(){try{localStorage.setItem(draftKey(),JSON.stringify(collect()));$('draft').textContent='Draft saved on this device'}catch(e){}},700)});
 $('form').addEventListener('change',refresh);
}
function bar(){
 return '<div class="bar"><div>Signed in as <b>'+esc(Auth.name)+'</b> &middot; '+esc(Auth.phone)+'</div><div><a class="lnk" href="/hr-apply">My dashboard</a> &nbsp; <button class="lnk" id="so">Sign out</button></div></div>';
}
function form(ex){
 var locked=!!ex&&ex.status!=='submitted',d=(ex&&ex.data)||{},restored=false;
 if(!ex){try{var dr=localStorage.getItem(draftKey());if(dr){d=JSON.parse(dr)||{};restored=true}}catch(e){}}
 var secs=sections(),h=bar();
 if(ex)h+='<div class="notice">You applied before (reference <b>'+esc(ex.ref_no)+'</b>). '+(locked?'It is being processed and can no longer be changed.':'You can change your answers until the last date.')+'</div>';
 else if(restored)h+='<div class="notice">We brought back the answers you had typed but not yet sent.</div>';
 h+='<div class="prog"><div class="t"><span id="ptxt"></span><span>'+secs.length+' parts</span></div><div class="b"><i id="pbar"></i></div></div><div id="form">';
 secs.forEach(function(s,i){h+='<div class="sec"><div class="sh" id="sh_'+i+'"><span class="n">'+(i+1)+'</span><b>'+esc(s.title)+'</b><small></small></div><div class="sb">'+s.fields.map(function(f){return fld(f,d)}).join('')+'</div></div>'});
 h+='</div>'+(locked?'':'<div class="submit"><button class="btn" id="sub">'+(ex?'Save changes':'Submit my application')+'</button><div id="msg" class="msg"></div></div><div class="draft" id="draft"></div>');
 $('main').innerHTML=h;
 $('so').onclick=function(){Auth.out()};
 if(locked){Array.prototype.forEach.call(document.querySelectorAll('#form input,#form select,#form textarea'),function(i){i.disabled=true})}
 else $('sub').onclick=submit;
 wire(locked);refresh();
}
function submit(){
 var bad=C.fields.filter(function(f){return f.required&&f.type!=='heading'&&!filled(f)});
 C.fields.forEach(function(f){var w=$('w_'+f.id);if(w)w.classList.toggle('bad',bad.indexOf(f)>-1)});
 if(bad.length){say('Please complete '+bad.length+' required '+(bad.length===1?'answer':'answers')+' marked in red.',1);var w=$('w_'+bad[0].id);if(w)w.scrollIntoView({behavior:'smooth',block:'center'});return}
 var b=$('sub');b.disabled=true;say('');
 call({action:'submit',token:Auth.token,answers:collect()},location.pathname).then(function(r){
  b.disabled=false;
  if(r.ok){try{localStorage.removeItem(draftKey())}catch(e){}$('main').innerHTML=bar()+'<div class="card done"><h1>'+(r.edited?'Changes saved':'Application received')+'</h1><div class="mute">Your reference number</div><div class="ref">'+esc(r.ref)+'</div><div class="mute">You can follow its progress, and change your answers until the last date, from your dashboard.</div><a class="btn" href="/hr-apply" style="max-width:320px;margin:18px auto 0">Go to my dashboard</a></div>';$('so').onclick=function(){Auth.out()};window.scrollTo(0,0)}
  else{if(r.again){Auth.out();return}say(r.message,1)}
 });
}
function ready(){
 if(!C.open){$('main').innerHTML=bar()+'<div class="card"><b>Applications for this circular are closed.</b></div>';$('so').onclick=function(){Auth.out()};return}
 $('main').innerHTML='<div class="card mute">Opening the form...</div>';
 call({action:'load',token:Auth.token},location.pathname).then(function(r){if(!r.ok){if(r.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(r.message||'Could not open the form.')+'</div>';return}form(r.existing)});
}
head();
if(!C.open){$('main').innerHTML='<div class="card"><b>Applications for this circular are closed.</b></div>'}else{Auth.start($('main'),ready)}
`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('__TITLE__')}${CSS}${FORM_CSS}</head><body>${TOP('Recruitment')}<div class="w"><div id="head"></div><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${SCRIPT}</script></body></html>`;
