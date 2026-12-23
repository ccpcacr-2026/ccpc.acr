import { NextResponse } from 'next/server';
import { handleAccount } from '../../lib/hr-account.mjs';
import { HEAD, CSS, TOP, FOOT, AUTH_JS } from '../../lib/hr-apply-ui.mjs';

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
function pill(s,t){return '<span class="pill '+esc(s)+'">'+esc(t)+'</span>'}
function ready(){
 $('main').innerHTML='<div class="card mute" style="margin-top:14px">Loading your dashboard...</div>';
 call({action:'dashboard',token:Auth.token}).then(function(d){
  if(!d.ok){if(d.again){Auth.out();return}$('main').innerHTML='<div class="card err">'+esc(d.message||'Could not load.')+'</div>';return}
  var inprog=d.applications.filter(function(a){return a.status==='shortlisted'||a.status==='interview'}).length,h='';
  h+='<div class="bar"><div>Signed in as <b>'+esc(d.me.name)+'</b> &middot; '+esc(d.me.phone)+'</div><button class="lnk" id="so">Sign out</button></div>';
  h+='<div class="tiles"><div class="tile"><b>'+d.applications.length+'</b><span>Applications</span></div><div class="tile"><b>'+inprog+'</b><span>In progress</span></div><div class="tile"><b>'+d.open.length+'</b><span>New circulars</span></div></div>';
  h+='<h2>My applications</h2>';
  if(!d.applications.length)h+='<div class="card mute">You have not applied for anything yet.'+(d.open.length?' See the open circulars below.':'')+'</div>';
  d.applications.forEach(function(a){
   h+='<div class="card app"><div class="h"><div><b>'+esc(a.title)+'</b><div class="mute">'+esc(a.circular)+'</div></div>'+pill(a.status,a.status_text)+'</div>'
    +'<div class="mute">Reference <b>'+esc(a.ref)+'</b> &middot; Applied '+esc(day(a.applied))+(a.updated&&a.updated!==a.applied?' &middot; Updated '+esc(day(a.updated)):'')+(a.deadline?' &middot; Last date '+esc(a.deadline):'')+'</div>'
    +'<div><a class="btn sm'+(a.can_edit?'':' alt')+'" href="/hr-apply/'+esc(a.circular_id)+'">'+(a.can_edit?'Edit my application':'View my application')+'</a></div></div>';
  });
  if(d.open.length){
   h+='<h2>Open circulars</h2>';
   d.open.forEach(function(c){h+='<div class="card app"><b>'+esc(c.post||c.title)+'</b>'+(c.post?'<div class="mute">'+esc(c.title)+'</div>':'')+(c.about?'<div class="mute">'+esc(c.about)+'</div>':'')+'<div class="mute">'+(c.deadline?'Last date '+esc(c.deadline):'Open')+'</div><div><a class="btn sm" href="/hr-apply/'+esc(c.id)+'">Apply now</a></div></div>'});
  }
  h+='<h2>Activity</h2><div class="card"><ul class="tl">'+d.activity.map(function(e){return '<li><b>'+esc(e.text)+'</b><div class="mute">'+(e.title?esc(e.title)+' &middot; ':'')+esc(when(e.at))+'</div></li>'}).join('')+'</ul></div>';
  h+='<h2>My account</h2><div class="card"><form id="pwf"><input type="hidden" name="username" autocomplete="username" value="'+esc(d.me.phone)+'"><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password" required><label for="np">New password (6 or more characters)</label><input id="np" type="password" autocomplete="new-password" minlength="6" required><button class="btn sm" id="pwb" style="margin-top:14px">Change password</button></form><div id="msg" class="msg"></div></div>';
  $('main').innerHTML=h;
  $('so').onclick=function(){Auth.out()};
  $('pwf').onsubmit=function(e){e.preventDefault();var b=$('pwb');b.disabled=true;say('');call({action:'change_password',token:Auth.token,current:$('cp').value,password:$('np').value,remember:!!localStorage.getItem('hrA')}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);Auth.save(r.token,!!localStorage.getItem('hrA'));$('cp').value='';$('np').value='';say('Password changed.')})};
 });
}
Auth.start($('main'),ready);
`;

const HTML = `<!doctype html><html lang="en"><head>${HEAD('My applications — CCPC Recruitment')}${CSS}</head><body>${TOP('Recruitment &middot; My applications')}<div class="w"><div id="main"></div></div>${FOOT}<script>${AUTH_JS}${SCRIPT}</script></body></html>`;
