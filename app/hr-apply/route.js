import { NextResponse } from 'next/server';
import { handleAccount } from '../../lib/hr-account.mjs';
import { HEAD, CSS, FORM_CSS, TOP, FOOT, AUTH_JS, FORM_JS } from '../../lib/hr-apply-ui.mjs';

// Public applicant account page: sign in (or create the account once, with an SMS code) and see every application,
// its progress, the open circulars and the activity, all in one place. The same address answers the account requests
// of the circular pages (POST).
export const dynamic = 'force-dynamic';
const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export async function GET() {
  return new NextResponse(HTML, { status: 200, headers });
}

export async function POST(request) {
  let b;
  try { b = await request.json(); } catch { return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400 }); }
  try {
    return NextResponse.json(await handleAccount(b && typeof b === 'object' ? b : {}), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[hr-apply account]', e);
    return NextResponse.json({ ok: false, message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

const SCRIPT = `
var D=null,panel='apply',PF=null,pdata={};
function pill(s,t){return '<span class="pill '+esc(s)+'">'+esc(t)+'</span>'}
var IC={
 apply:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
 apps:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
 profile:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 activity:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 account:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>'
};
function ico(k){return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+IC[k]+'</svg>'}
// The side menu (a bottom bar on a phone). The badge on My applications counts fees still to pay, or else the applications.
function nav(){
 var due=D.applications.filter(function(a){return a.payment_state==='due'}).length;
 var items=[['apply','Open circulars','Posts',D.circulars.length||0,''],['apps','My applications','Applied',due||D.applications.length||0,due?'due':''],['profile','My profile','Profile',0,''],['activity','Activity','Activity',0,''],['account','Account','Account',0,'']];
 return '<nav class="sn" aria-label="Applicant menu">'+items.map(function(x){return '<button type="button" class="'+(panel===x[0]?'on':'')+'" data-p="'+x[0]+'"'+(panel===x[0]?' aria-current="page"':'')+'>'+ico(x[0])+'<span class="nl">'+x[1]+'</span><span class="ns">'+x[2]+'</span>'+(x[3]?'<i class="bd'+(x[4]?' due':'')+'">'+x[3]+'</i>':'')+'</button>'}).join('')+'</nav>';
}
function side(){
 return '<aside class="side"><div class="who"><b>'+esc(D.me.name)+'</b><span>'+esc(D.me.phone)+'</span></div>'+nav()+'<button class="lnk so" id="so" type="button">Sign out</button></aside>';
}
function phoneBar(){
 return '<div class="pbar"><div>Signed in as <b>'+esc(D.me.name)+'</b> &middot; '+esc(D.me.phone)+'</div><button class="lnk" id="so2" type="button">Sign out</button></div>';
}
function show(p){panel=p;try{history.replaceState(null,'','#'+p)}catch(e){}draw();window.scrollTo(0,0)}
function wireTop(){
 $('so').onclick=function(){Auth.out()};$('so2').onclick=function(){Auth.out()};
 Array.prototype.forEach.call(document.querySelectorAll('.pnav button'),function(b){b.onclick=function(){show(b.getAttribute('data-p'))}});
}
function pApply(){
 var h='<h2>Choose a post to apply for</h2>';
 if(D.profile.done<D.profile.total)h+='<div class="notice">Your profile is <b>'+D.profile.done+' of '+D.profile.total+'</b> key details complete. Fill it once and every application starts filled in. <button class="lnk" type="button" data-go="profile">Complete my profile</button></div>';
 else h+='<div class="notice">Your profile is complete. Each application will be filled in from it automatically, and you can change anything for the post.</div>';
 if(!D.circulars.length)h+='<div class="card mute">No circular is open right now. New posts will appear here.</div>';
 D.circulars.forEach(function(c){
  var a=c.applied,can=a&&a.status==='submitted';
  h+='<div class="card app"><div class="h"><div><b>'+esc(c.post||c.title)+'</b>'+(c.post?'<div class="mute">'+esc(c.title)+'</div>':'')+'</div>'+(a?pill(a.status,a.text):'')+'</div>'
   +(c.about?'<div class="mute">'+esc(c.about)+'</div>':'')+'<div class="mute">'+(c.deadline?'Last date '+esc(c.deadline):'Open')+(a?' &middot; Reference <b>'+esc(a.ref)+'</b>':'')+'</div>'
   +(c.fee?'<div class="mute"><b>Application fee:</b> BDT '+Number(c.fee).toFixed(2)+'</div>':'')+'<div><a class="btn sm'+(a&&!can?' alt':'')+'" href="/hr-apply/'+esc(c.id)+'">'+(a?(can?'Edit my application':'View my application'):'Apply now')+'</a></div></div>';
 });
 return h;
}
function pApps(){
 var h=payBanner()+'<h2>My applications</h2>';
 if(!D.applications.length)return h+'<div class="card mute">You have not applied for anything yet. <button class="lnk" type="button" data-go="apply">Choose a post</button></div>';
 D.applications.forEach(function(a){
  h+='<div class="card app"><div class="h"><div><b>'+esc(a.title)+'</b><div class="mute">'+esc(a.circular)+'</div></div>'+pill(a.status,a.status_text)+'</div>'
   +'<div class="mute">Reference <b>'+esc(a.ref)+'</b> &middot; Applied '+esc(day(a.applied))+(a.updated&&a.updated!==a.applied?' &middot; Updated '+esc(day(a.updated)):'')+(a.deadline?' &middot; Last date '+esc(a.deadline):'')+'</div>'
   +payLine(a)
   +'<div class="two"><a class="btn sm'+(a.can_edit?'':' alt')+'" href="/hr-apply/'+esc(a.circular_id)+'">'+(a.can_edit?'Edit my application':'View my application')+'</a></div></div>';
 });
 return h;
}
function payLine(a){
 if(a.payment_state==='due')return '<div class="notice"><b>Fee not paid yet.</b> Your application is sent to the college when the fee of BDT '+Number(a.amount).toFixed(2)+' is paid.<div class="two"><button class="btn green sm" type="button" data-pay="'+esc(a.circular_id)+'">Pay BDT '+Number(a.amount).toFixed(2)+' now</button><button class="btn alt sm" type="button" data-chk="'+esc(a.circular_id)+'">Check my payment</button></div></div>';
 if(a.payment_state==='paid'&&a.payment)return '<div class="mute"><span class="pill selected">Fee paid</span> BDT '+Number(a.amount).toFixed(2)+' &middot; Transaction '+esc(a.payment.tran_id)+(a.payment.paid_at?' &middot; '+esc(day(a.payment.paid_at)):'')+'</div>';
 return '';
}
function wirePay(){
 Array.prototype.forEach.call(document.querySelectorAll('[data-pay]'),function(b){b.onclick=function(){b.disabled=true;call({action:'pay',token:Auth.token},'/hr-apply/'+b.getAttribute('data-pay')).then(function(r){if(r.again){Auth.out();return}if(r.ok&&r.url){location.href=r.url}else{b.disabled=false;alert(r.message||'Could not open the payment page.')}})}});
 Array.prototype.forEach.call(document.querySelectorAll('[data-chk]'),function(b){b.onclick=function(){b.disabled=true;call({action:'check',token:Auth.token},'/hr-apply/'+b.getAttribute('data-chk')).then(function(r){b.disabled=false;if(r.again){Auth.out();return}if(r.ok&&r.payment_state==='paid'){ready()}else alert(r.ok?'We have not received this payment yet. If you just paid, wait a minute and check again.':(r.message||'Could not check.'))})}});
}
function payBanner(){
 var m=(location.search.match(/[?&]pay=([a-z]+)/)||[])[1];
 var t={ok:['ok','Payment received. Thank you. Your application has been sent to the college.'],check:['','We are confirming your payment with the bank. It will show here shortly. If it does not, press Check my payment.'],failed:['err','The payment was not completed. You can try again.'],cancelled:['err','The payment was cancelled. You can pay again whenever you are ready.']}[m];
 return t?'<div class="notice"'+(t[0]==='err'?' style="background:#fde8e8;border-color:#f3b4b4;color:#8c1d24"':'')+'>'+esc(t[1])+'</div>':'';
}
function pActivity(){
 return '<h2>Activity</h2><div class="card"><ul class="tl">'+D.activity.map(function(e){return '<li><b>'+esc(e.text)+'</b><div class="mute">'+(e.title?esc(e.title)+' &middot; ':'')+esc(when(e.at))+'</div></li>'}).join('')+'</ul></div>';
}
function pAccount(){
 return '<h2>My account</h2><div class="card"><p class="mute">Mobile number <b>'+esc(D.me.phone)+'</b> &middot; one account for every circular.</p><form id="pwf"><input type="hidden" name="username" autocomplete="username" value="'+esc(D.me.phone)+'"><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password" required><label for="np">New password (6 or more characters)</label><input id="np" type="password" autocomplete="new-password" minlength="6" required><button class="btn sm" id="pwb" style="margin-top:14px">Change password</button></form><div id="msg" class="msg"></div></div>';
}
function pProfile(){
 return '<h2>My profile</h2><div class="notice">Fill this in once. It is used to fill every application form for you. It is updated when you send an application, and you can change it here at any time.</div><div id="pbox"><div class="card mute">Loading your profile...</div></div>';
}
function loadProfile(){
 call({action:'profile',token:Auth.token}).then(function(r){
  if(!r.ok){if(r.again){Auth.out();return}$('pbox').innerHTML='<div class="card err">'+esc(r.message||'Could not load.')+'</div>';return}
  PF=r.fields;pdata=r.data||{};Files=Object.assign(Files,r.files||{});
  if(!pdata.applicant_name)pdata.applicant_name=D.me.name;
  $('pbox').innerHTML='<div class="prog"><div class="t"><span id="ptxt"></span><span></span></div><div class="b"><i id="pbar"></i></div>'+Form.jump(PF)+'</div>'+Form.html(PF,pdata,true)+'<div class="submit"><button class="btn" id="psave">Save my profile</button><div class="two"><button class="btn alt sm" type="button" id="pprint">Preview and print my profile</button></div><div id="msg" class="msg"></div></div>';
  $('form').addEventListener('input',function(){Form.refresh(PF,'key details done')});
  $('form').addEventListener('change',function(){Form.refresh(PF,'key details done')});
  Form.refresh(PF,'key details done');
  $('pprint').onclick=function(){Form.print(PF,Form.collect(PF),{title:'Applicant profile',sub:D.me.name+'  |  '+D.me.phone})};
  $('psave').onclick=function(){
   var b=$('psave');b.disabled=true;say('');
   call({action:'profile_save',token:Auth.token,answers:Form.collect(PF)}).then(function(r){b.disabled=false;if(!r.ok){if(r.again){Auth.out();return}return say(r.message,1)}D.profile=r.score;if(r.name)D.me.name=r.name;say('Profile saved. Your next applications will be filled in from it.')})
  };
 });
}
function draw(){
 var h=panel==='apply'?pApply():panel==='apps'?pApps():panel==='profile'?pProfile():panel==='activity'?pActivity():pAccount();
 $('dw').className='dw wide';
 $('main').innerHTML='<div class="shell">'+side()+'<section class="pane">'+phoneBar()+h+'</section></div>';wireTop();wirePay();
 Array.prototype.forEach.call(document.querySelectorAll('[data-go]'),function(b){b.onclick=function(){show(b.getAttribute('data-go'))}});
 if(panel==='profile')loadProfile();
 if(panel==='account')$('pwf').onsubmit=function(e){e.preventDefault();var b=$('pwb');b.disabled=true;say('');call({action:'change_password',token:Auth.token,current:$('cp').value,password:$('np').value,remember:!!localStorage.getItem('hrA')}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);Auth.save(r.token,!!localStorage.getItem('hrA'));$('cp').value='';$('np').value='';say('Password changed.')})};
}
function ready(){
 $('main').innerHTML='<div class="card mute" style="margin-top:14px">Loading your dashboard...</div>';
 call({action:'dashboard',token:Auth.token}).then(function(d){
  if(!d.ok){if(d.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(d.message||'Could not load.')+'</div>';return}
  D=d;var hs=(location.hash||'').replace('#','');
  panel=['apply','apps','profile','activity','account'].indexOf(hs)>-1?hs:(/[?&]pay=/.test(location.search)?'apps':'apply');
  draw();
 });
}
Auth.start($('main'),ready);
`;

// The signed-in view: a menu down the left side on a computer, a bar along the bottom on a phone. The sign-in box stays narrow.
const DASH_CSS = `<style>
.dw{max-width:760px;margin:0 auto;padding:6px 16px 50px}.dw.wide{max-width:1080px}
.shell{display:grid;grid-template-columns:240px minmax(0,1fr);gap:22px;align-items:start;margin-top:14px}
.side{position:sticky;top:14px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;box-shadow:0 1px 2px rgba(0,0,0,.04);display:flex;flex-direction:column;gap:10px}
.side .who{padding:6px 8px 12px;border-bottom:1px solid var(--line)}.side .who b{display:block;font-size:15px;line-height:1.25;word-break:break-word}.side .who span{color:var(--mute);font-size:12.5px}
.sn{display:flex;flex-direction:column;gap:4px}
.sn button{position:relative;display:flex;align-items:center;gap:11px;width:100%;border:0;background:transparent;color:var(--mute);border-radius:11px;padding:11px 12px;font:inherit;font-weight:800;font-size:14px;cursor:pointer;text-align:left}
.sn button:hover{background:var(--soft);color:var(--ink)}.sn button.on{background:var(--brand);color:#fff}
.sn svg{flex:none}.sn .ns{display:none}.sn .bd{margin-left:auto;font-style:normal;font-size:11px;font-weight:900;min-width:20px;text-align:center;padding:2px 6px;border-radius:99px;background:var(--line);color:var(--ink)}
.sn button.on .bd{background:rgba(255,255,255,.25);color:#fff}.sn .bd.due{background:var(--gold);color:#4a3a00}
.side .so{margin:4px 0 0;padding:10px 12px;text-align:left}
.pane{min-width:0}.pane>h2:first-of-type{margin-top:0}.pbar{display:none}
@media(max-width:759px){
 .dw.wide{padding-bottom:84px}.shell{display:block;margin-top:0}
 .side{position:static;background:none;border:0;box-shadow:none;padding:0;gap:0}.side .who,.side .so{display:none}
 .sn{position:fixed;left:0;right:0;bottom:0;z-index:20;flex-direction:row;gap:0;background:var(--card);border-top:1px solid var(--line);box-shadow:0 -4px 14px rgba(0,0,0,.08);padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
 .sn button{flex:1 1 0;min-width:0;flex-direction:column;gap:3px;padding:7px 2px;font-size:10.5px;text-align:center;border-radius:10px;line-height:1.2}
 .sn .nl{display:none}.sn .ns{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
 .sn .bd{position:absolute;top:2px;left:calc(50% + 6px);margin:0;min-width:17px;font-size:10px;padding:1px 5px}
 .pbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:14px 0 2px;font-size:13px}
 .foot{padding-bottom:70px}
}
</style>`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('My applications — CCPC Recruitment')}${CSS}${FORM_CSS}${DASH_CSS}</head><body>${TOP('Recruitment &middot; My applications')}<div class="dw" id="dw"><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${FORM_JS}${SCRIPT}</script></body></html>`;
