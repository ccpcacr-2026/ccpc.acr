import { NextResponse } from 'next/server';
import { handleAccount } from '../../lib/hr-account.mjs';
import { HEAD, CSS, FORM_CSS, LAND_CSS, TOP, FOOT, AUTH_JS, FORM_JS } from '../../lib/hr-apply-ui.mjs';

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
var D=null,panel='home',PF=null,pdata={};
function pill(s,t){return '<span class="pill '+esc(s)+'">'+esc(t)+'</span>'}
var IC={
 home:'<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
 apply:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
 apps:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
 profile:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 account:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
 card:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
 alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
 phone:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'
};
function ico(k,s){s=s||20;return '<svg viewBox="0 0 24 24" width="'+s+'" height="'+s+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+IC[k]+'</svg>'}
var RANK={submitted:0,shortlisted:1,interview:2,selected:3,rejected:-1};
var NAV=[['home','Home','Home'],['apply','Open circulars','Posts'],['apps','My applications','Applied'],['profile','My profile','Profile'],['account','Account','Account']];
function dueCount(){return D.applications.filter(function(a){return a.payment_state==='due'}).length}
function freshPosts(){return D.circulars.filter(function(c){return !c.applied})}
function pct(){return D.profile.total?Math.round(D.profile.done*100/D.profile.total):100}
// The side menu (a bottom bar on a phone). A badge shows what needs attention: fees to pay, or posts you have not applied for.
function nav(){
 var due=dueCount(),fresh=freshPosts().length;
 var badge={home:[0,''],apply:[fresh,''],apps:[due||D.applications.length,due?'due':''],profile:[0,''],account:[0,'']};
 return '<nav class="sn" aria-label="Applicant menu">'+NAV.map(function(x){var b=badge[x[0]];return '<button type="button" class="'+(panel===x[0]?'on':'')+'" data-p="'+x[0]+'"'+(panel===x[0]?' aria-current="page"':'')+'>'+ico(x[0])+'<span class="nl">'+x[1]+'</span><span class="ns">'+x[2]+'</span>'+(b[0]?'<i class="bd'+(b[1]?' due':'')+'">'+b[0]+'</i>':'')+'</button>'}).join('')+'</nav>';
}
function side(){
 return '<aside class="side"><div class="who"><b>'+esc(D.me.name)+'</b><span>'+esc(D.me.phone)+'</span></div>'+nav()+'<button class="lnk so" id="so" type="button">Sign out</button></aside>';
}
function phoneBar(){
 return '<div class="pbar"><div>Signed in as <b>'+esc(D.me.name)+'</b></div><button class="lnk" id="so2" type="button">Sign out</button></div>';
}
function show(p){panel=p;try{history.replaceState(null,'','#'+p)}catch(e){}draw();window.scrollTo(0,0)}
function wireTop(){
 $('so').onclick=function(){Auth.out()};$('so2').onclick=function(){Auth.out()};
 Array.prototype.forEach.call(document.querySelectorAll('.sn button'),function(b){b.onclick=function(){show(b.getAttribute('data-p'))}});
}
// What the applicant should do now, in one sentence and one button.
function nextStep(){
 var due=D.applications.filter(function(a){return a.payment_state==='due'});
 function banner(cls,icon,title,text,btn,go){return '<div class="next '+cls+'"><div class="ni">'+ico(icon,24)+'</div><div class="nt"><b>'+title+'</b><p>'+text+'</p></div>'+(btn?'<button class="btn" type="button" data-go="'+go+'">'+btn+'</button>':'')+'</div>'}
 if(due.length)return banner('alert','card','Pay the fee for '+esc(due[0].title),'Your application reaches the college only after the fee of BDT '+Number(due[0].amount).toFixed(2)+' is paid.','Go to payment','apps');
 var call_=D.applications.filter(function(a){return a.status==='interview'});
 if(call_.length)return banner('good','phone','You are called for an interview ('+esc(call_[0].title)+')','Keep your documents ready. The college may also contact you on your mobile number.','See my application','apps');
 var sel=D.applications.filter(function(a){return a.status==='selected'});
 if(sel.length)return banner('good','check','Congratulations! You are selected ('+esc(sel[0].title)+')','The college will contact you about the next steps.','See my application','apps');
 if(D.profile.done<D.profile.total)return banner('','profile','Complete your profile ('+D.profile.done+' of '+D.profile.total+' key details)','Fill it once and every application starts already filled in. It saves you time.','Complete my profile','profile');
 if(!D.applications.length)return D.circulars.length?banner('','apply','Choose a post to apply for',D.circulars.length+' post'+(D.circulars.length===1?' is':'s are')+' open right now.','See open posts','apply'):banner('','apply','No post is open right now','New posts will appear here when the college publishes them. Come back soon.','','');
 if(freshPosts().length)return banner('','apply',freshPosts().length+' more post'+(freshPosts().length===1?' is':'s are')+' open','You can apply for more than one post with the same account.','See open posts','apply');
 return banner('good','check','Everything is up to date','We will show every update about your applications here. Nothing else is needed from you now.','','');
}
// The five stages of one application, with the current one marked.
function tracker(a){
 var r=RANK[a.status],wait=a.payment_state==='due',st=[['Sent','t-done']];
 if(a.payment_state==='due'||a.payment_state==='paid')st.push(['Fee',wait?'t-now':'t-done']);
 if(a.status==='rejected')st.push(['Not selected','t-bad']);
 else['Shortlisted','Interview','Selected'].forEach(function(n,i){st.push([n,r>=i+1?'t-done':(!wait&&r===i?'t-now':'')])});
 return '<ol class="trk" aria-label="Progress of this application">'+st.map(function(x){return '<li class="'+x[1]+'"><i>'+(x[1]==='t-done'?'&#10003;':x[1]==='t-bad'?'&#10005;':'')+'</i>'+x[0]+'</li>'}).join('')+'</ol>';
}
function statusHelp(a){
 if(a.payment_state==='due')return '<div class="shelp"><b>What this means:</b> your application is saved, and it is sent to the college when you pay the fee.</div>';
 var t={submitted:a.can_edit?'We have received your application. The college will look at it after the last date. You can still change your answers until then.':'We have received your application and it is being processed.',shortlisted:'You are on the shortlist. Please wait for the interview call.',interview:'You are called for an interview. Keep your documents ready. The college may contact you on your mobile number.',selected:'Congratulations! You are selected. The college will contact you about the next steps.',rejected:'You were not selected this time. Thank you for applying. You can apply for other open posts.'}[a.status]||'';
 return t?'<div class="shelp '+esc(a.status)+'"><b>What this means:</b> '+t+'</div>':'';
}
function appCard(a){
 return '<div class="card app"><div class="h"><div><b>'+esc(a.title)+'</b><div class="mute">'+esc(a.circular)+'</div></div>'+pill(a.status,a.status_text)+'</div>'
  +tracker(a)+statusHelp(a)
  +'<div class="mute">Reference <b>'+esc(a.ref)+'</b> &middot; Applied '+esc(day(a.applied))+(a.updated&&a.updated!==a.applied?' &middot; Updated '+esc(day(a.updated)):'')+(a.deadline?' &middot; Last date '+esc(a.deadline):'')+'</div>'
  +payLine(a)
  +'<div class="two"><a class="btn sm'+(a.can_edit?'':' alt')+'" href="/hr-apply/'+esc(a.circular_id)+'">'+(a.can_edit?'Edit my application':'View my application')+'</a></div></div>';
}
function circCard(c){
 var a=c.applied,can=a&&a.status==='submitted';
 return '<div class="card app"><div class="h"><div><b>'+esc(c.post||c.title)+'</b>'+(c.post?'<div class="mute">'+esc(c.title)+'</div>':'')+'</div>'+(a?pill(a.status,a.text):'')+'</div>'
  +'<div class="chips">'+dl(c.deadline)+feeChip(c.fee)+'</div>'
  +(c.about?'<div class="mute">'+esc(c.about)+'</div>':'')+(c.deadline?'<div class="mute">Last date: <b>'+esc(c.deadline)+'</b>'+(a?' &middot; Reference <b>'+esc(a.ref)+'</b>':'')+'</div>':(a?'<div class="mute">Reference <b>'+esc(a.ref)+'</b></div>':''))
  +'<div><a class="btn sm'+(a&&!can?' alt':'')+'" href="/hr-apply/'+esc(c.id)+'">'+(a?(can?'Edit my application':'View my application'):'Apply now')+'</a></div></div>';
}
function profileNote(){
 var p=pct();
 if(D.profile.done<D.profile.total)return '<div class="notice"><b>Your profile is '+p+'% complete</b> ('+D.profile.done+' of '+D.profile.total+' key details). Fill it once and every application starts filled in.<div class="pbar2"><i style="width:'+p+'%"></i></div><button class="lnk" type="button" data-go="profile">Complete my profile</button></div>';
 return '<div class="notice">Your profile is complete. Each application is filled in from it automatically, and you can change anything for the post.</div>';
}
function pHome(){
 var first=String(D.me.name||'').split(' ')[0],due=dueCount();
 var h='<div class="greet"><h1>Hello, '+esc(first)+'</h1><p>Welcome to the CCPC recruitment portal. Here is where you stand.</p></div>'+nextStep();
 h+='<div class="tiles"><button type="button" class="tile" data-go="apps"><b>'+D.applications.length+'</b><span>Applications</span></button><button type="button" class="tile" data-go="apps"><b>'+due+'</b><span>Fees to pay</span></button><button type="button" class="tile" data-go="profile"><b>'+pct()+'%</b><span>Profile complete</span></button></div>';
 if(D.applications.length){h+='<h2>My applications</h2>'+D.applications.slice(0,2).map(appCard).join('');if(D.applications.length>2)h+='<button class="lnk" type="button" data-go="apps">See all '+D.applications.length+' applications</button>'}
 var f=freshPosts();
 if(f.length){h+='<h2>Posts you can apply for</h2>'+f.slice(0,3).map(circCard).join('');if(f.length>3)h+='<button class="lnk" type="button" data-go="apply">See all '+f.length+' open posts</button>'}
 if(D.activity.length){h+='<h2>Recent activity</h2><div class="card"><ul class="tl">'+D.activity.slice(0,3).map(function(e){return '<li><b>'+esc(e.text)+'</b><div class="mute">'+(e.title?esc(e.title)+' &middot; ':'')+esc(when(e.at))+'</div></li>'}).join('')+'</ul>'+(D.activity.length>3?'<button class="lnk" type="button" data-go="activity">See all activity</button>':'')+'</div>'}
 return h;
}
function pApply(){
 var h='<h2>Open circulars</h2><p class="mute" style="margin:-2px 0 8px">Choose a post and press Apply now. You can apply for more than one.</p>'+profileNote();
 if(!D.circulars.length)h+='<div class="card mute">No circular is open right now. New posts will appear here.</div>';
 D.circulars.forEach(function(c){h+=circCard(c)});
 return h;
}
function pApps(){
 var h=payBanner()+'<h2>My applications</h2>';
 if(!D.applications.length)return h+'<div class="card mute">You have not applied for anything yet. <button class="lnk" type="button" data-go="apply">Choose a post</button></div>';
 D.applications.forEach(function(a){h+=appCard(a)});
 return h+'<button class="lnk" type="button" data-go="activity">See all activity</button>';
}
function payLine(a){
 if(a.payment_state==='due')return '<div class="notice"><b>Fee not paid yet.</b> Your application is sent to the college when the fee of BDT '+Number(a.amount).toFixed(2)+' is paid. You can pay by card, bKash, Nagad, Rocket or internet banking.<div class="two"><button class="btn green sm" type="button" data-pay="'+esc(a.circular_id)+'">Pay BDT '+Number(a.amount).toFixed(2)+' now</button><button class="btn alt sm" type="button" data-chk="'+esc(a.circular_id)+'">I already paid. Check my payment</button></div></div>';
 if(a.payment_state==='paid'&&a.payment)return '<div class="mute" style="margin-top:6px"><span class="pill selected">Fee paid</span> BDT '+Number(a.amount).toFixed(2)+' &middot; Transaction '+esc(a.payment.tran_id)+(a.payment.paid_at?' &middot; '+esc(day(a.payment.paid_at)):'')+'</div>';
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
 return '<h2>My account</h2><div class="card"><p class="mute">Mobile number <b>'+esc(D.me.phone)+'</b> &middot; one account for every circular.</p><form id="pwf"><input type="hidden" name="username" autocomplete="username" value="'+esc(D.me.phone)+'"><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password" required><label for="np">New password (6 or more characters)</label><input id="np" type="password" autocomplete="new-password" minlength="6" required><button class="btn sm" id="pwb" style="margin-top:14px">Change password</button></form><div id="msg" class="msg"></div></div><div class="card"><h3>Sign out</h3><p class="mute">Use this on a shared or public computer.</p><button class="btn alt sm" type="button" id="so3">Sign out</button></div>';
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
 var h=panel==='home'?pHome():panel==='apply'?pApply():panel==='apps'?pApps():panel==='profile'?pProfile():panel==='activity'?pActivity():pAccount();
 $('dw').className='dw wide';
 $('main').innerHTML='<div class="shell">'+side()+'<section class="pane">'+phoneBar()+h+'</section></div>';wireTop();wirePay();
 Array.prototype.forEach.call(document.querySelectorAll('[data-go]'),function(b){b.onclick=function(){show(b.getAttribute('data-go'))}});
 if(panel==='profile')loadProfile();
 if(panel==='account'){
  $('so3').onclick=function(){Auth.out()};
  $('pwf').onsubmit=function(e){e.preventDefault();var b=$('pwb');b.disabled=true;say('');call({action:'change_password',token:Auth.token,current:$('cp').value,password:$('np').value,remember:!!localStorage.getItem('hrA')}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);Auth.save(r.token,!!localStorage.getItem('hrA'));$('cp').value='';$('np').value='';say('Password changed.')})};
 }
}
function ready(){
 document.body.classList.add('signed');
 $('main').innerHTML='<div class="card mute" style="margin-top:14px">Loading your dashboard...</div>';
 call({action:'dashboard',token:Auth.token}).then(function(d){
  if(!d.ok){if(d.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(d.message||'Could not load.')+'</div>';return}
  D=d;var hs=(location.hash||'').replace('#','');
  panel=['home','apply','apps','profile','activity','account'].indexOf(hs)>-1?hs:(/[?&]pay=/.test(location.search)?'apps':'home');
  draw();
 });
}
// Welcome page (before sign-in): the posts that are open right now.
function loadOpen(){
 var el=$('posts');if(!el)return;
 call({action:'open'}).then(function(r){
  if(!r.ok||!r.circulars.length){el.innerHTML='<div class="card mute">No post is open right now. New posts will appear here, so please come back soon.</div>';return}
  el.innerHTML=r.circulars.map(function(c){return '<div class="post"><div><b>'+esc(c.post||c.title)+'</b>'+(c.post?'<div class="mute">'+esc(c.title)+'</div>':'')+'<div class="chips">'+dl(c.deadline)+feeChip(c.fee)+'</div></div><a class="btn sm" href="/hr-apply/'+esc(c.id)+'">Apply</a></div>'}).join('');
 });
}
var _bx=Auth.box;Auth.box=function(el,r){document.body.classList.remove('signed');_bx.call(Auth,el,r)};
if(Auth.get())document.body.classList.add('signed');
Auth.start($('main'),ready);
loadOpen();
`;

// The signed-in view: a menu down the left side on a computer, a bar along the bottom on a phone. The sign-in box stays narrow.
const DASH_CSS = `<style>
.dw{max-width:760px;margin:0 auto;padding:6px 16px 50px}.dw.wide{max-width:1080px}
.shell{display:grid;grid-template-columns:240px minmax(0,1fr);gap:22px;align-items:start;margin-top:14px}
.side{position:sticky;top:14px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;box-shadow:var(--sh);display:flex;flex-direction:column;gap:10px}
.side .who{padding:6px 8px 12px;border-bottom:1px solid var(--line)}.side .who b{display:block;font-size:15px;line-height:1.25;word-break:break-word}.side .who span{color:var(--mute);font-size:12.5px}
.sn{display:flex;flex-direction:column;gap:4px}
.sn button{position:relative;display:flex;align-items:center;gap:11px;width:100%;border:0;background:transparent;color:var(--mute);border-radius:12px;padding:12px 12px;font:inherit;font-weight:800;font-size:14.5px;cursor:pointer;text-align:left}
.sn button:hover{background:var(--soft);color:var(--ink)}.sn button.on{background:var(--brand);color:#fff}
.sn svg{flex:none}.sn .ns{display:none}.sn .bd{margin-left:auto;font-style:normal;font-size:11px;font-weight:900;min-width:20px;text-align:center;padding:2px 6px;border-radius:99px;background:var(--line);color:var(--ink)}
.sn button.on .bd{background:rgba(255,255,255,.25);color:#fff}.sn .bd.due{background:var(--gold);color:#4a3a00}
.side .so{margin:4px 0 0;padding:10px 12px;text-align:left}
.pane{min-width:0}.pbar+h2{margin-top:0}.pbar{display:none}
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

const INTRO = `<div class="intro">
<h2>How it works</h2>
<div class="steps">
<div class="step"><div class="stn">1</div><b>Create your account</b><span>Use your mobile number. We send one SMS code to check that it is yours.</span><i>অ্যাকাউন্ট তৈরি করুন</i></div>
<div class="step"><div class="stn">2</div><b>Fill in your profile</b><span>Add your details once. Every application then starts already filled in.</span><i>প্রোফাইল পূরণ করুন</i></div>
<div class="step"><div class="stn">3</div><b>Apply for a post</b><span>Choose a post, check your answers and send. Pay the fee online if there is one.</span><i>আবেদন করুন ও ফি দিন</i></div>
<div class="step"><div class="stn">4</div><b>Follow your result</b><span>See each step here: received, shortlisted, interview, selected.</span><i>ফলাফল অনুসরণ করুন</i></div>
</div>
<h2>Posts open now</h2>
<div id="posts"><div class="card mute">Loading the open posts...</div></div>
<h2>Questions you may have</h2>
<div class="faq">
<details><summary>Which mobile number should I use?</summary><p>Your own active number. The SMS code goes to it, and you sign in with it. Use the same number for every application.</p></details>
<details><summary>Do I have to pay anything?</summary><p>Only if the post has an application fee. The fee is shown on the post. You pay online by card, bKash, Nagad, Rocket or internet banking after you send the form, and your application reaches the college once the fee is paid.</p></details>
<details><summary>Can I change my application after sending it?</summary><p>Yes, until the last date, as long as the college has not started processing it. Open <b>My applications</b> and choose <b>Edit my application</b>.</p></details>
<details><summary>I forgot my password</summary><p>Press <b>Sign in</b>, then <b>Forgot your password?</b>, and enter your mobile number. We send an SMS code and you choose a new password.</p></details>
<details><summary>Is my information safe?</summary><p>Your details are used only for this recruitment, and only authorised college staff can see them.</p></details>
</div>
</div>`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('Join CCPC — Recruitment')}${CSS}${FORM_CSS}${LAND_CSS}${DASH_CSS}</head><body class="wide">${TOP('Recruitment portal')}<div class="hero"><div class="in"><span class="eyebrow">We are hiring</span><h1>Join the CCPC family</h1><p>Apply for teaching and staff posts online. One account, every circular, no paperwork.</p><p class="bn">অনলাইনে আবেদন করুন। একটি অ্যাকাউন্টেই সব বিজ্ঞপ্তি।</p><a class="cta" href="#join">Sign in or create an account</a></div><div class="need"><b>Keep these ready</b><ul><li>Your own active mobile number</li><li>A passport-size photo</li><li>A picture of your signature</li><li>Education and experience details</li></ul></div></div></div><div class="dw wide" id="dw"><div class="lp" id="lp">${INTRO}<div class="auth" id="join"><div id="main"></div></div></div></div>${FOOT}<script>${AUTH_JS}${FORM_JS}${SCRIPT}</script></body></html>`;
