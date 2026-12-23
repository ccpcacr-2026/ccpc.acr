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
function nav(){
 var items=[['apply','Apply'],['apps','My applications'+(D&&D.applications.length?' ('+D.applications.length+')':'')],['profile','My profile'],['activity','Activity'],['account','Account']];
 return '<div class="pnav">'+items.map(function(x){return '<button type="button" class="'+(panel===x[0]?'on':'')+'" data-p="'+x[0]+'">'+x[1]+'</button>'}).join('')+'</div>';
}
function hdr(){
 return '<div class="bar"><div>Signed in as <b>'+esc(D.me.name)+'</b> &middot; '+esc(D.me.phone)+'</div><button class="lnk" id="so">Sign out</button></div>'+nav();
}
function show(p){panel=p;try{history.replaceState(null,'','#'+p)}catch(e){}draw();window.scrollTo(0,0)}
function wireTop(){
 $('so').onclick=function(){Auth.out()};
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
 var h=hdr();
 h+=panel==='apply'?pApply():panel==='apps'?pApps():panel==='profile'?pProfile():panel==='activity'?pActivity():pAccount();
 $('main').innerHTML=h;wireTop();wirePay();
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

const HTML = `<!doctype html><html lang="en"><head>${HEAD('My applications — CCPC Recruitment')}${CSS}${FORM_CSS}</head><body>${TOP('Recruitment &middot; My applications')}<div class="w"><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${FORM_JS}${SCRIPT}</script></body></html>`;
