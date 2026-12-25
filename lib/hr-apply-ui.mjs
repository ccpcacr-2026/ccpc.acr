// The look and the sign-in box shared by the two public applicant pages (/hr-apply and /hr-apply/<circular>).
// Plain HTML, CSS and a little script, mobile first. Branded with the college crest and colours (crest red, gold, ribbon blue).
// The client script is kept free of backticks, ${ and backslashes so it can sit safely inside this template string.

export const BRAND = { name: 'Chattogram Cantonment Public College', bn: 'চট্টগ্রাম ক্যান্টনমেন্ট পাবলিক কলেজ', site: 'https://ccpc.edu.bd', est: 'Established 17 October 1961' };

export const HEAD = (title) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#8c1d24"><meta name="color-scheme" content="light">
<link rel="icon" href="/icons/favicon-48.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><title>${title}</title>`;

export const CSS = `<style>
:root{color-scheme:light;--ink:#1b1f2a;--mute:#5d6678;--line:#e6e1d6;--bg:#f6f3ec;--card:#fff;--brand:#8c1d24;--brand2:#6f161c;--gold:#e8b923;--blue:#2b8fb3;--green:#1f6b3a;--red:#c0262d;--soft:#fbf8f1;--sh:0 1px 2px rgba(40,25,10,.05),0 10px 28px -14px rgba(40,25,10,.18)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:15.5px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Bengali",sans-serif}
:focus-visible{outline:3px solid rgba(43,143,179,.55);outline-offset:2px}
.top{background:linear-gradient(135deg,#8c1d24,#6f161c);color:#fff;border-bottom:4px solid var(--gold)}
.top .in{max-width:760px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:12px}body.wide .top .in{max-width:1080px}
.top img{width:54px;height:54px;flex:none;background:#fff;border-radius:50%;padding:3px}
.top b{display:block;font-size:16px;line-height:1.2}.top .bn{font-size:13px;opacity:.92;margin-top:1px}.top small{display:none}
.tag{background:#fff8e1;color:#6b4e00;text-align:center;font-weight:800;letter-spacing:1.5px;font-size:11px;text-transform:uppercase;padding:6px;border-bottom:1px solid #f0e2b0}
.w{max-width:760px;margin:0 auto;padding:6px 16px 50px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:20px;margin-top:14px;box-shadow:var(--sh)}
.job{border-left:5px solid var(--brand)}
h1{font-size:22px;margin:0 0 4px;line-height:1.25}h2{font-size:16px;margin:24px 0 10px;padding-bottom:7px;border-bottom:2px solid var(--gold);color:var(--brand)}h3{font-size:15px;margin:0 0 6px}
.mute{color:var(--mute);font-size:13.5px}
label{display:block;font-weight:700;font-size:13px;margin:14px 0 4px}label i{color:var(--red);font-style:normal}
input,select,textarea{width:100%;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit}
textarea{min-height:80px;resize:vertical}input:focus,select:focus,textarea:focus{outline:2px solid var(--blue);border-color:transparent}
.btn{display:block;width:100%;margin-top:16px;padding:14px;border:0;border-radius:12px;background:var(--brand);color:#fff;font-weight:800;font-size:15.5px;cursor:pointer;text-align:center;text-decoration:none;transition:transform .12s,box-shadow .12s,background .12s}
.btn:hover{background:var(--brand2);transform:translateY(-1px);box-shadow:0 8px 18px -8px rgba(140,29,36,.55)}.btn:disabled{opacity:.5;cursor:default;transform:none;box-shadow:none}.btn.alt{background:transparent;color:var(--brand);border:1.5px solid var(--brand)}.btn.green{background:var(--green)}
.btn.sm{display:inline-block;width:auto;margin:0;padding:9px 16px;font-size:13px}
.lnk{background:none;border:0;color:var(--blue);font:inherit;font-weight:700;font-size:13px;padding:8px 0;cursor:pointer;text-decoration:underline}
.msg{margin-top:12px;font-weight:700;font-size:13px}.err{color:var(--red)}.ok{color:var(--green)}
.row{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:10px;background:var(--soft)}.row b{display:block;font-size:13px;margin-bottom:2px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.cols label{margin:6px 0 2px;font-weight:600;font-size:12px;color:var(--mute)}
.opt{display:flex;gap:8px;align-items:center;margin:6px 0;font-weight:500}.opt input{width:auto}
.done{text-align:center;padding:26px 8px}.ref{font-size:26px;font-weight:900;letter-spacing:2px;margin:10px 0;color:var(--brand)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:14px;font-size:13px}.bar b{font-size:14px}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px}.tile{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;text-align:center}.tile b{display:block;font-size:22px;color:var(--brand)}.tile span{font-size:11.5px;color:var(--mute)}
.pill{display:inline-block;padding:3px 10px;border-radius:99px;font-size:11.5px;font-weight:800;background:#efe9da;color:#5a4a1a}
.pill.shortlisted{background:#e3f1f7;color:#14607f}.pill.interview{background:#fff1cc;color:#7a5600}.pill.selected{background:#dcf1e2;color:#17592f}.pill.rejected{background:#f6dcdd;color:#8c1d24}
.app{display:flex;flex-direction:column;gap:6px}.app .h{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.tl{list-style:none;margin:0;padding:0 0 0 14px;border-left:2px solid var(--gold)}.tl li{position:relative;padding:0 0 14px 14px}.tl li:before{content:"";position:absolute;left:-22px;top:5px;width:10px;height:10px;border-radius:50%;background:var(--brand);border:2px solid var(--card)}
.foot{max-width:760px;margin:0 auto;padding:6px 16px 36px;text-align:center;color:var(--mute);font-size:12px}.foot a{color:var(--brand);font-weight:700;text-decoration:none}
.tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:var(--soft);border:1px solid var(--line);border-radius:12px;padding:4px;margin-bottom:12px}.tabs button{border:0;border-radius:9px;padding:11px 8px;font:inherit;font-weight:800;font-size:14px;background:transparent;color:var(--mute);cursor:pointer}.tabs button.on{background:var(--brand);color:#fff}
.pnav{display:flex;gap:6px;overflow-x:auto;padding:4px 0 2px;margin-top:10px;scrollbar-width:none;position:sticky;top:0;z-index:6;background:var(--bg)}.pnav::-webkit-scrollbar{display:none}.pnav button{flex:none;border:1.5px solid var(--line);background:var(--card);color:var(--mute);border-radius:99px;padding:9px 15px;font:inherit;font-weight:800;font-size:13.5px;cursor:pointer;white-space:nowrap}.pnav button.on{background:var(--brand);border-color:var(--brand);color:#fff}
.chk{display:flex;gap:8px;align-items:center;font-weight:500;font-size:13.5px;margin-top:12px}.chk input{width:auto}
@media(min-width:640px){.top img{width:58px;height:58px}.top b{font-size:18px}.btn.sm{padding:10px 20px}}
</style>`;

export const TOP = (tag) => `<div class="top"><div class="in"><img src="/icons/icon-192.png" alt="College crest" width="76" height="76"><div><b>${BRAND.name}</b><div class="bn">${BRAND.bn}</div><small>${BRAND.est}</small></div></div></div><div class="tag">${tag}</div>`;
export const FOOT = `<div class="foot">${BRAND.name} &middot; <a href="${BRAND.site}" target="_blank" rel="noopener">ccpc.edu.bd</a><br>Your mobile number and details are used only for this recruitment.</div>`;

// Shared client script: helpers, the stored sign-in, and the sign-in / create-account / reset box.
export const AUTH_JS = `
var $=function(i){return document.getElementById(i)};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function call(b,url){return fetch(url||'/hr-apply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()}).catch(function(){return{ok:false,message:'Connection error. Please try again.'}})}
function when(iso){try{return new Date(iso).toLocaleString('en-GB',{timeZone:'Asia/Dhaka',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true})}catch(e){return ''}}
function day(iso){try{return new Date(iso).toLocaleDateString('en-GB',{timeZone:'Asia/Dhaka',day:'2-digit',month:'short',year:'numeric'})}catch(e){return ''}}
function daysLeft(d){if(!d)return null;var t=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Dhaka'});return Math.round((Date.parse(d)-Date.parse(t))/864e5)}
function dl(d){var n=daysLeft(d);if(n===null)return '<span class="chip">Open</span>';var c=n<0?'urgent':n<=3?'soon':'';return '<span class="chip '+c+'">'+(n<0?'Closed':n===0?'Last day today':n===1?'1 day left':n+' days left')+'</span>'}
function feeChip(f){return Number(f)>0?'<span class="chip fee">Fee BDT '+Number(f).toFixed(0)+'</span>':'<span class="chip free">No fee</span>'}
function say(t,bad){var m=$('msg');if(m){m.textContent=t||'';m.className='msg '+(bad?'err':'ok')}}
var Auth={token:'',phone:'',name:'',
 get:function(){try{return localStorage.getItem('hrA')||sessionStorage.getItem('hrA')||''}catch(e){return ''}},
 save:function(t,remember){try{localStorage.removeItem('hrA');sessionStorage.removeItem('hrA');(remember?localStorage:sessionStorage).setItem('hrA',t)}catch(e){}this.token=t},
 out:function(){try{localStorage.removeItem('hrA');sessionStorage.removeItem('hrA')}catch(e){}location.reload()},
 // Opens the page for a signed-in applicant, or shows the box. ready(): called once there is a valid sign-in.
 start:function(el,ready){
  var t=this.get(),self=this;
  if(!t){self.box(el,ready);return}
  el.innerHTML='<div class="card mute">Checking your sign-in...</div>';
  call({action:'me',token:t}).then(function(r){if(r.ok){self.token=t;self.phone=r.phone;self.name=r.name;ready()}else{self.box(el,ready)}});
 },
 done:function(r,remember,ready){this.save(r.token,remember);this.phone=r.phone;this.name=r.name;ready()},
 box:function(el,ready){
  var self=this,ph='',wait=0,timer=null;
  function tick(btn,label){wait=60;btn.disabled=true;clearInterval(timer);timer=setInterval(function(){wait--;if(wait<=0){clearInterval(timer);btn.disabled=false;btn.textContent=label}else btn.textContent=label+' ('+wait+'s)'},1000)}
  function shell(h){el.innerHTML='<div class="card" style="margin-top:0">'+h+'<div id="msg" class="msg"></div></div>'}
  function tabs(on){return '<div class="tabs"><button type="button" id="tin" class="'+(on==='in'?'on':'')+'">Sign in</button><button type="button" id="tnew" class="'+(on==='new'?'on':'')+'">Create account</button></div>'}
  function step1(mode,note){
   mode=mode||'in';
   if(mode==='in'){
    shell(tabs('in')+'<h3 class="ct">Welcome back</h3><p class="mute">Sign in with your mobile number and password. No SMS is needed.</p><form id="f2"><label for="ph">Mobile number</label><input id="ph" name="username" type="tel" inputmode="tel" autocomplete="username" placeholder="01XXXXXXXXX" value="'+esc(ph)+'" required><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required><label class="chk"><input type="checkbox" id="sp"> Show my password</label><label class="chk"><input type="checkbox" id="rem" checked> Keep me signed in on this device</label><button class="btn" id="go">Sign in</button></form><button class="lnk" type="button" id="fg">Forgot your password? Reset it with an SMS code</button><p class="mute" style="margin-top:10px">First time here? Press <b>Create account</b> above. It takes about a minute.</p>');
    $('sp').onchange=function(){$('pw').type=this.checked?'text':'password'};
    if(note)say(note,1);
    $('tnew').onclick=function(){ph=$('ph').value;step1('new')};
    $('fg').onclick=function(){ph=$('ph').value;if(!ph.trim())return say('Enter your mobile number first.',1);reset()};
    $('f2').onsubmit=function(e){e.preventDefault();var b=$('go');b.disabled=true;say('');ph=$('ph').value;var rem=$('rem').checked;call({action:'login',phone:ph,password:$('pw').value,remember:rem}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);self.done(r,rem,ready)})};
   }else{
    shell(tabs('new')+'<h3 class="ct">Create your free account</h3><p class="mute">Do this once. The same account works for every circular, and all your applications appear on one dashboard. We send one SMS code to check your number.</p><form id="f1"><label for="ph">Mobile number</label><input id="ph" name="username" type="tel" inputmode="tel" autocomplete="username" placeholder="01XXXXXXXXX" value="'+esc(ph)+'" required><button class="btn" id="go">Continue</button></form>');
    $('tin').onclick=function(){ph=$('ph').value;step1('in')};
    $('f1').onsubmit=function(e){e.preventDefault();var b=$('go');b.disabled=true;say('');ph=$('ph').value;call({action:'status',phone:ph}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);if(r.exists)step1('in','This number already has an account. Please sign in.');else register()})};
   }
   if($('tin'))$('tin').onclick=function(){ph=$('ph').value;step1('in')};
  }
  function codeForm(kind){
   var reg=kind==='register';
   shell('<h3>'+(reg?'Create your account':'Reset your password')+'</h3><p class="mute">'+esc(ph)+' &middot; <button class="lnk" type="button" id="chg">change</button></p><p class="mute" id="sent"></p><form id="f3"><input type="hidden" name="username" autocomplete="username" value="'+esc(ph)+'"><label for="otp">6-digit code from the SMS</label><input id="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>'+(reg?'<label for="nm">Your full name</label><input id="nm" autocomplete="name" required>':'')+'<label for="np">'+(reg?'Choose a password':'New password')+' (6 or more characters)</label><input id="np" name="password" type="password" autocomplete="new-password" minlength="6" required><label class="chk"><input type="checkbox" id="sp"> Show my password</label><label class="chk"><input type="checkbox" id="rem" checked> Keep me signed in on this device</label><button class="btn" id="go">'+(reg?'Create account':'Save new password')+'</button></form><button class="btn alt sm" type="button" id="again" style="margin-top:14px">Send the code again</button>');
   $('chg').onclick=function(){step1('in')};
   $('sp').onchange=function(){$('np').type=this.checked?'text':'password'};
   function send(){var b=$('again');b.disabled=true;say('');call({action:'send_code',phone:ph,purpose:kind}).then(function(r){if(!r.ok){b.disabled=false;say(r.message,1);if(/already has an account|no account/.test(r.message||''))setTimeout(function(){step1('in')},1800);return}$('sent').textContent='We sent a code to '+ph+'. It works for 10 minutes.';tick(b,'Send the code again')})}
   $('again').onclick=send;send();
   $('f3').onsubmit=function(e){e.preventDefault();var b=$('go');b.disabled=true;say('');var rem=$('rem').checked;call({action:kind,phone:ph,otp:$('otp').value,name:reg?$('nm').value:'',password:$('np').value,remember:rem}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);self.done(r,rem,ready)})}
  }
  function register(){codeForm('register')}
  function reset(){codeForm('reset')}
  step1();
 }
};
`;

// The application form itself: sections as numbered cards, big labelled fields, tappable options, a progress bar.
export const FORM_CSS = `<style>
.prog{position:sticky;top:0;z-index:5;background:var(--bg);padding:10px 0 8px;margin-top:6px}
.prog .t{display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;color:var(--mute)}.prog .t b{color:var(--brand)}
.prog .b{height:8px;border-radius:99px;background:var(--line);overflow:hidden;margin-top:5px}.prog .b i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--brand),var(--gold));transition:width .25s}
.sec{background:var(--card);border:1px solid var(--line);border-radius:16px;margin-top:14px;overflow:hidden}
.sh{display:flex;align-items:center;gap:10px;padding:13px 16px;background:var(--soft);border-bottom:1px solid var(--line)}
.sh .n{flex:none;width:28px;height:28px;border-radius:50%;background:var(--brand);color:#fff;font-weight:800;font-size:13px;display:grid;place-items:center}
.sh b{flex:1;font-size:15.5px;line-height:1.25}.sh small{font-weight:700;color:var(--mute);font-size:12px}.sh.ok .n{background:var(--green)}
.sb{padding:4px 16px 18px}
.fld{margin-top:16px}.fld .lb{display:block;font-weight:800;font-size:14.5px;margin:0 0 3px}.fld .lb i{color:var(--red);font-style:normal;margin-left:3px}.fld .lb em{font-style:normal;font-weight:600;font-size:12px;color:var(--mute);margin-left:6px}
.fld .help{color:var(--mute);font-size:12.5px;margin:0 0 6px}
.fld input,.fld select,.fld textarea{min-height:48px;font-size:16px;border-width:1.5px}
.fld.bad input,.fld.bad select,.fld.bad textarea,.fld.bad .opts{border-color:var(--red);background:rgba(192,38,45,.05)}
.fld .em{display:none;color:var(--red);font-weight:700;font-size:12.5px;margin-top:5px}.fld.bad .em{display:block}
.opts{display:flex;flex-wrap:wrap;gap:8px;padding:2px;border:1.5px solid transparent;border-radius:12px}
.opts label{margin:0;display:flex;align-items:center;gap:8px;padding:11px 14px;border:1.5px solid var(--line);border-radius:12px;font-weight:600;font-size:14.5px;cursor:pointer;background:var(--card);flex:1 1 auto;min-width:120px}
.opts input{width:20px;height:20px;min-height:0;flex:none;accent-color:var(--brand)}
.opts label:has(input:checked){border-color:var(--brand);background:rgba(140,29,36,.07);color:var(--brand)}
.tbl{display:grid;gap:10px}
.trow{border:1.5px solid var(--line);border-radius:14px;padding:10px 12px 12px;background:var(--soft)}
.trow .rt{font-weight:800;font-size:14px;color:var(--brand);margin-bottom:2px}
.trow .g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px}
.trow .g label{margin:6px 0 3px;font-size:12px;font-weight:700;color:var(--mute)}.trow .g input{min-height:44px;font-size:15px}
@media(min-width:640px){.trow .g{grid-template-columns:repeat(4,minmax(0,1fr))}.trow .g.c2{grid-template-columns:repeat(2,minmax(0,1fr))}}
.up{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.pv{width:120px;height:150px;border:1.5px dashed var(--line);border-radius:12px;display:grid;place-items:center;overflow:hidden;background:var(--soft);color:var(--mute);font-size:12px;text-align:center;padding:4px}
.pv.sg{width:210px;height:84px}.pv img{width:100%;height:100%;object-fit:contain}
.ub{display:flex;flex-direction:column;gap:6px;align-items:flex-start}.upl{cursor:pointer}.em2{color:var(--red);font-weight:700;font-size:12.5px}
.jump{display:flex;gap:6px;overflow-x:auto;padding:8px 0 2px;scrollbar-width:none}.jump::-webkit-scrollbar{display:none}
.jump button{flex:none;border:1.5px solid var(--line);background:var(--card);color:var(--mute);border-radius:99px;padding:6px 12px;font:inherit;font-weight:700;font-size:12px;cursor:pointer;white-space:nowrap}
.jump button.ok{border-color:var(--green);color:var(--green)}.jump button.ok:before{content:"\\2713 "}
.two{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.two .btn{flex:1 1 150px}
.draft{font-size:12px;color:var(--mute);text-align:center;margin-top:10px;min-height:18px}
.submit{position:sticky;bottom:0;background:linear-gradient(180deg,transparent,var(--bg) 30%);padding:14px 0 12px;margin-top:10px}
.submit .btn{margin-top:0;box-shadow:0 6px 18px rgba(140,29,36,.28)}
.notice{background:#fff4d6;border:1px solid #f0d78a;color:#5a4300;border-radius:12px;padding:10px 12px;font-size:13px;margin-top:12px}
</style>`;

// Form drawing shared by the circular page (the application) and the dashboard (the profile).
// fields: the designed form [{ id, type, label, required, help, options, columns, rows, rowLabels }]; d: answers by field id.
export const FORM_JS = `
var Files={};
var Form={
 secs:function(fields){var s=[],cur=null;fields.forEach(function(f){if(f.type==='heading'){cur={title:f.label,fields:[]};s.push(cur)}else{if(!cur){cur={title:'Your details',fields:[]};s.push(cur)}cur.fields.push(f)}});return s},
 ctl:function(f,v){
  var id='f_'+f.id,val=v==null?'':v;
  if(f.type==='textarea')return '<textarea id="'+id+'">'+esc(val)+'</textarea>';
  if(f.type==='select')return '<select id="'+id+'"><option value="">Choose one</option>'+f.options.map(function(o){return '<option'+(o===val?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>';
  if(f.type==='radio')return '<div class="opts">'+f.options.map(function(o){return '<label><input type="radio" name="'+id+'" value="'+esc(o)+'"'+(o===val?' checked':'')+'><span>'+esc(o)+'</span></label>'}).join('')+'</div>';
  if(f.type==='checkbox')return '<div class="opts"><label><input type="checkbox" id="'+id+'"'+(v===true?' checked':'')+'><span>'+esc(f.label)+(f.required?'<i style="color:var(--red);font-style:normal"> *</i>':'')+'</span></label></div>';
  if(f.type==='photo'||f.type==='signature')return Form.up(f,v);
  return '<input id="'+id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" value="'+esc(val)+'"'+(f.type==='number'?' step="any" inputmode="decimal"':'')+'>';
 },
 up:function(f,v){
  var url=v&&Files[v]||'',what=f.type==='photo'?'photo':'signature';
  return '<div class="up" id="f_'+f.id+'" data-kind="'+f.type+'" data-path="'+esc(v||'')+'"><div class="pv'+(f.type==='signature'?' sg':'')+'">'+(url?'<img src="'+esc(url)+'" alt="">':'<span>No '+what+' yet</span>')+'</div><div class="ub"><label class="btn sm alt upl">'+(v?'Change ':'Choose ')+what+'<input type="file" accept="image/*" hidden data-up="'+f.id+'"></label><div class="mute">JPEG or PNG. It is made small automatically.</div><div class="em2"></div></div></div>';
 },
 shrink:function(file,kind){
  return new Promise(function(ok,no){
   var img=new Image(),u=URL.createObjectURL(file);
   img.onload=function(){var m=kind==='photo'?[480,600]:[520,200],k=Math.min(1,m[0]/img.width,m[1]/img.height),w=Math.max(1,Math.round(img.width*k)),h=Math.max(1,Math.round(img.height*k)),c=document.createElement('canvas');c.width=w;c.height=h;var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);URL.revokeObjectURL(u);var q=0.88,d=c.toDataURL('image/jpeg',q);while(d.length>420000&&q>0.4){q-=0.1;d=c.toDataURL('image/jpeg',q)}ok(d)};
   img.onerror=function(){no()};img.src=u;
  });
 },
 pick:function(inp){
  var box=inp.closest('.up'),kind=box.getAttribute('data-kind'),file=inp.files&&inp.files[0],msg=box.querySelector('.em2');
  if(!file)return;msg.textContent='Preparing the picture...';
  Form.shrink(file,kind).then(function(data){msg.textContent='Uploading...';return call({action:'upload',token:Auth.token,kind:kind,data:data})}).then(function(r){
   if(!r.ok){msg.textContent=r.message||'Could not upload the picture.';return}
   Files[r.path]=r.files[r.path];box.setAttribute('data-path',r.path);box.querySelector('.pv').innerHTML='<img src="'+esc(r.files[r.path])+'" alt="">';msg.textContent='';
   var lb=box.querySelector('.upl');if(lb&&lb.firstChild)lb.firstChild.nodeValue='Change '+(kind==='photo'?'photo':'signature');
   var w=box.closest('.fld');if(w)w.classList.remove('bad');
   box.dispatchEvent(new Event('input',{bubbles:true}));
  }).catch(function(){msg.textContent='That picture could not be read. Try another one.'});
 },
 tbl:function(f,v){
  var n=f.rowLabels?f.rowLabels.length:f.rows,out='<div class="tbl" data-t="'+f.id+'">';
  for(var r=0;r<n;r++){var row=(v&&v[r])||{};
   out+='<div class="trow"><div class="rt">'+(f.rowLabels?esc(f.rowLabels[r]):'Entry '+(r+1))+'</div><div class="g'+(f.columns.length<=2?' c2':'')+'">'+f.columns.map(function(c){var i='t_'+f.id+'_'+r+'_'+c.id;return '<div><label for="'+i+'">'+esc(c.label)+'</label><input id="'+i+'" type="'+(c.type==='number'?'number':c.type==='date'?'date':'text')+'" value="'+esc(row[c.id])+'"'+(c.type==='number'?' step="any" inputmode="decimal"':'')+'></div>'}).join('')+'</div></div>'}
  return out+'</div>';
 },
 fld:function(f,d,profile){
  var h='<div class="fld" id="w_'+f.id+'">';
  if(f.type!=='checkbox')h+='<label class="lb" for="f_'+f.id+'">'+esc(f.label)+(f.required?'<i>*</i>':profile?'':'<em>optional</em>')+'</label>';
  if(f.help)h+='<div class="help">'+esc(f.help)+'</div>';
  h+=(f.type==='table'?Form.tbl(f,d[f.id]):Form.ctl(f,d[f.id]))+'<div class="em">'+(f.type==='select'||f.type==='radio'?'Please choose an answer.':f.type==='checkbox'?'Please tick this to continue.':'Please fill this in.')+'</div></div>';
  return h;
 },
 html:function(fields,d,profile){
  var h='<div id="form">';
  Form.secs(fields).forEach(function(s,i){h+='<div class="sec"><div class="sh" id="sh_'+i+'"><span class="n">'+(i+1)+'</span><b>'+esc(s.title)+'</b><small></small></div><div class="sb">'+s.fields.map(function(f){return Form.fld(f,d,profile)}).join('')+'</div></div>'});
  return h+'</div>';
 },
 filled:function(f){
  if(f.type==='checkbox')return $('f_'+f.id).checked;
  if(f.type==='photo'||f.type==='signature')return !!$('f_'+f.id).getAttribute('data-path');
  if(f.type==='radio')return !!document.querySelector('input[name="f_'+f.id+'"]:checked');
  if(f.type==='table')return Array.prototype.some.call(document.querySelectorAll('[data-t="'+f.id+'"] input'),function(i){return i.value.trim()!==''});
  return $('f_'+f.id).value.trim()!=='';
 },
 collect:function(fields){
  var a={};
  fields.forEach(function(f){
   if(f.type==='heading')return;
   if(f.type==='checkbox'){a[f.id]=$('f_'+f.id).checked;return}
   if(f.type==='photo'||f.type==='signature'){a[f.id]=$('f_'+f.id).getAttribute('data-path')||'';return}
   if(f.type==='radio'){var s=document.querySelector('input[name="f_'+f.id+'"]:checked');a[f.id]=s?s.value:'';return}
   if(f.type==='table'){var n=f.rowLabels?f.rowLabels.length:f.rows,rows=[];for(var r=0;r<n;r++){var o={};f.columns.forEach(function(c){o[c.id]=$('t_'+f.id+'_'+r+'_'+c.id).value});rows.push(o)}a[f.id]=rows;return}
   a[f.id]=$('f_'+f.id).value;
  });
  return a;
 },
 // progress bar (#pbar, #ptxt) and the green ticks on the section headers; what counts is the required answers
 refresh:function(fields,word){
  var req=fields.filter(function(f){return f.required&&f.type!=='heading'}),done=0;
  req.forEach(function(f){if(Form.filled(f)){done++;var w=$('w_'+f.id);if(w)w.classList.remove('bad')}});
  if($('pbar')){$('pbar').style.width=(req.length?Math.round(done*100/req.length):100)+'%';$('ptxt').innerHTML=req.length?'<b>'+done+'</b> of '+req.length+' '+(word||'required answers done'):'Fill in the form below'}
  Form.secs(fields).forEach(function(s,i){var r=s.fields.filter(function(f){return f.required}),d=r.filter(Form.filled).length,hd=$('sh_'+i),jb=document.querySelector('[data-j="'+i+'"]');if(jb)jb.className=r.length&&d===r.length?'ok':'';if(hd){hd.className='sh'+(r.length&&d===r.length?' ok':'');var sm=hd.querySelector('small');if(sm)sm.textContent=r.length?d+'/'+r.length+' required':''}});
  return {done:done,total:req.length};
 },
 // chips to jump to a part of a long form
 jump:function(fields){var s=Form.secs(fields);return s.length<2?'':'<div class="jump">'+s.map(function(x,i){return '<button type="button" data-j="'+i+'">'+(i+1)+'. '+esc(x.title)+'</button>'}).join('')+'</div>'},
 // a printable copy of the answers in a new window (the window is the preview; its Print button prints or saves as PDF)
 print:function(fields,a,meta){
  var w=window.open('','_blank');if(!w){alert('Please allow pop-ups for this page to preview and print.');return}
  var NL=String.fromCharCode(10),dmy=function(s){return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)?s.slice(8,10)+'-'+s.slice(5,7)+'-'+s.slice(0,4):s};
  var img=function(p,cls){return p&&Files[p]?'<img class="'+cls+'" src="'+esc(Files[p])+'" alt="">':''};
  var photo='',sign='';
  fields.forEach(function(f){if(f.type==='photo'&&!photo)photo=img(a[f.id],'ph');if(f.type==='signature'&&!sign)sign=img(a[f.id],'sg')});
  var body='';
  Form.secs(fields).forEach(function(s){
   var rows='';
   s.fields.forEach(function(f){
    var v=a[f.id];if(f.type==='photo'||f.type==='signature')return;
    if(f.type==='table'){var cols=f.columns||[],n=f.rowLabels?f.rowLabels.length:f.rows,tr='';for(var r=0;r<n;r++){var row=(v&&v[r])||{},any=cols.some(function(c){return String(row[c.id]||'').trim()});if(!any&&!f.rowLabels)continue;tr+='<tr>'+(f.rowLabels?'<th>'+esc(f.rowLabels[r])+'</th>':'<th>'+(r+1)+'</th>')+cols.map(function(c){return '<td>'+esc(c.type==='date'?dmy(row[c.id]||''):row[c.id]||'')+'</td>'}).join('')+'</tr>'}rows+='<tr><td colspan="2"><b>'+esc(f.label)+'</b><table class="g"><tr><th></th>'+cols.map(function(c){return '<th>'+esc(c.label)+'</th>'}).join('')+'</tr>'+tr+'</table></td></tr>';return}
    var shown=f.type==='checkbox'?(v?'Yes':'No'):f.type==='date'?dmy(v||''):esc(v||'').split(NL).join('<br>');
    rows+='<tr><th>'+esc(f.label)+'</th><td>'+(shown||'&nbsp;')+'</td></tr>';
   });
   if(rows)body+='<h2>'+esc(s.title)+'</h2><table class="k">'+rows+'</table>';
  });
  var css='body{font:13px/1.5 Arial,Helvetica,sans-serif;color:#111;margin:0;padding:24px}.bar{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:8px 0;margin:-24px -24px 16px;text-align:center}.bar button{padding:9px 22px;border:0;border-radius:8px;background:#8c1d24;color:#fff;font-weight:700;font-size:14px;cursor:pointer}.top{display:flex;align-items:center;gap:14px;border-bottom:3px solid #e8b923;padding-bottom:10px}.top img{width:70px;height:70px}.top b{font-size:17px}.top div{flex:1}.ph{width:110px;height:136px;object-fit:cover;border:1px solid #999}.sg{max-width:200px;max-height:80px}h1{font-size:16px;margin:14px 0 2px;text-align:center}h2{font-size:13px;background:#f3ece0;margin:14px 0 4px;padding:4px 8px;border-left:4px solid #8c1d24}table.k{width:100%;border-collapse:collapse}table.k>tbody>tr>th{width:34%;text-align:left;vertical-align:top;padding:4px 8px;font-weight:600;border-bottom:1px solid #eee}table.k>tbody>tr>td{padding:4px 8px;border-bottom:1px solid #eee}table.g{width:100%;border-collapse:collapse;margin-top:4px}table.g th,table.g td{border:1px solid #999;padding:3px 6px;text-align:left;font-size:12px}.sig{margin-top:30px;display:flex;justify-content:space-between;align-items:flex-end}.sig div{text-align:center;font-size:12px}@media print{.bar{display:none}body{padding:0}@page{margin:14mm}}';
  var html='<!doctype html><html><head><meta charset="utf-8"><title>'+esc(meta.title)+'</title><style>'+css+'</style></head><body><div class="bar"><button onclick="window.print()">Print or save as PDF</button></div>'
   +'<div class="top"><img src="'+location.origin+'/icons/icon-192.png" alt=""><div><b>${BRAND.name}</b><br>${BRAND.bn}</div>'+photo+'</div>'
   +'<h1>'+esc(meta.title)+'</h1>'+(meta.sub?'<div style="text-align:center">'+esc(meta.sub)+'</div>':'')+body
   +'<div class="sig"><div>Date: '+esc(dmy(new Date().toISOString().slice(0,10)))+'</div><div>'+sign+'<br>Signature of the applicant</div></div></body></html>';
  w.document.open();w.document.write(html);w.document.close();
 },
 // answers from the saved profile for a form: by field id, else by the same wording (not for tables)
 fromProfile:function(fields,profile){
  var d={},byLabel={},norm=function(s){return String(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()};
  Object.keys(profile||{}).forEach(function(k){var e=profile[k];if(e&&e.label)byLabel[norm(e.label)+'|'+e.type]=e});
  fields.forEach(function(f){
   if(f.type==='heading'||f.type==='checkbox')return;
   var e=profile&&profile[f.id];
   if(!(e&&e.type===f.type))e=f.type==='table'?null:byLabel[norm(f.label)+'|'+f.type];
   if(!e||e.value==null||e.value==='')return;
   if((f.type==='select'||f.type==='radio')&&f.options.indexOf(e.value)<0)return;
   d[f.id]=e.value;
  });
  return d;
 }
};
document.addEventListener('change',function(e){var t=e.target;if(t&&t.getAttribute&&t.getAttribute('data-up')!==null)Form.pick(t)});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-j]');if(b){var h=$('sh_'+b.getAttribute('data-j'));if(h)h.scrollIntoView({behavior:'smooth',block:'start'})}});
`;

// Welcome page, progress tracker, chips and the "next step" banner shared by the applicant pages.
export const LAND_CSS = `<style>
.chip{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:800;background:#efe9da;color:#5a4a1a;white-space:nowrap}
.chip.soon{background:#fff1cc;color:#7a5600}.chip.urgent{background:#f6dcdd;color:#8c1d24}.chip.fee{background:#e3f1f7;color:#14607f}.chip.free{background:#dcf1e2;color:#17592f}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.eyebrow{display:inline-block;font-size:11.5px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:var(--brand);background:rgba(140,29,36,.08);padding:4px 10px;border-radius:99px}
.ct{font-size:19px;margin:2px 0 4px}
.hero{background:radial-gradient(900px 320px at 88% -30%,rgba(232,185,35,.38),transparent 62%),linear-gradient(135deg,#8c1d24 0%,#5f1017 100%);color:#fff}
.hero .in{max-width:1080px;margin:0 auto;padding:30px 16px 36px}
.hero .eyebrow{background:rgba(255,255,255,.14);color:#ffe9a6}
.hero h1{font-size:clamp(26px,5vw,40px);line-height:1.15;margin:12px 0 10px;max-width:640px}
.hero p{max-width:580px;margin:0 0 6px;font-size:16.5px;opacity:.96}.hero .bn{font-size:15px;opacity:.85}
.hero .in{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:28px;align-items:center}.hero .need{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);border-radius:18px;padding:16px 18px;backdrop-filter:blur(2px)}.hero .need b{display:block;font-size:14px;margin-bottom:6px;color:#ffe9a6}.hero .need ul{margin:0;padding-left:18px;font-size:14px;opacity:.95}.hero .need li{margin:4px 0}
@media(max-width:900px){.hero .in{display:block}.hero .need{margin-top:18px}}
.hero .cta{display:inline-block;margin-top:16px;background:var(--gold);color:#3a2a00;font-weight:900;padding:13px 24px;border-radius:12px;text-decoration:none}
.lp{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:28px;align-items:start;margin-top:22px}
.lp .auth{position:sticky;top:14px}.lp .auth .card:first-child{margin-top:0}
.intro h2:first-child{margin-top:0}
.steps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.step{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;box-shadow:var(--sh)}
.step .stn{width:34px;height:34px;border-radius:12px;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;display:grid;place-items:center;font-weight:900;margin-bottom:8px}
.step b{display:block;font-size:15px}.step span{display:block;color:var(--mute);font-size:13.5px;margin-top:2px}.step i{display:block;font-style:normal;color:var(--brand);font-size:12.5px;margin-top:5px;font-weight:700}
.post{display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px;margin-top:10px;box-shadow:var(--sh)}
.post b{display:block;font-size:15.5px}.post .btn.sm{flex:none}
.faq details{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-top:8px}
.faq summary{cursor:pointer;font-weight:800;font-size:14.5px;list-style:none;display:flex;justify-content:space-between;gap:10px}
.faq summary::-webkit-details-marker{display:none}.faq summary:after{content:"+";font-weight:900;color:var(--brand);font-size:20px;line-height:1}
.faq details[open] summary:after{content:"\\2212"}
.faq p{margin:8px 0 0;color:var(--mute);font-size:14px}
.trk{list-style:none;margin:12px 0 4px;padding:0;display:flex}
.trk li{flex:1;position:relative;text-align:center;font-size:11.5px;font-weight:700;color:var(--mute);padding-top:28px;min-width:0;line-height:1.25}@media(max-width:560px){.trk li{font-size:10.5px}}
.trk li:before{content:"";position:absolute;top:10px;left:-50%;right:50%;height:3px;background:var(--line)}
.trk li:first-child:before{display:none}
.trk li i{position:absolute;top:0;left:50%;margin-left:-11px;width:22px;height:22px;border-radius:50%;background:var(--card);border:3px solid var(--line);display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:900;color:#fff;z-index:1}
.trk li.t-done{color:var(--green)}.trk li.t-done:before{background:var(--green)}.trk li.t-done i{background:var(--green);border-color:var(--green)}
.trk li.t-now{color:var(--brand)}.trk li.t-now:before{background:var(--green)}.trk li.t-now i{border-color:var(--brand);box-shadow:0 0 0 4px rgba(140,29,36,.14)}
.trk li.t-bad{color:var(--red)}.trk li.t-bad:before{background:var(--green)}.trk li.t-bad i{background:var(--red);border-color:var(--red)}
.shelp{background:var(--soft);border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:13.5px;margin-top:8px}
.shelp.shortlisted{background:#eef7fb;border-color:#c5e1ee}.shelp.interview{background:#fff8e1;border-color:#f0d78a}.shelp.selected{background:#ecf8ef;border-color:#bfe3c9}.shelp.rejected{background:#fdf0f0;border-color:#f3c9c9}
.next{display:flex;gap:14px;align-items:center;background:linear-gradient(135deg,#fff8e1,#fff);border:1px solid #f0d78a;border-radius:18px;padding:16px;margin-top:14px;box-shadow:var(--sh)}
.next .ni{flex:none;width:46px;height:46px;border-radius:14px;background:var(--gold);color:#3a2a00;display:grid;place-items:center}
.next div.nt{flex:1;min-width:0}.next b{display:block;font-size:16px;line-height:1.3}.next p{margin:3px 0 0;color:var(--mute);font-size:13.5px}.next .btn{flex:none;width:auto;margin:0;padding:11px 18px;font-size:14px}
.next.good{background:linear-gradient(135deg,#ecf8ef,#fff);border-color:#bfe3c9}.next.good .ni{background:#2e9e57;color:#fff}
.next.alert{background:linear-gradient(135deg,#fdecec,#fff);border-color:#f3b4b4}.next.alert .ni{background:var(--brand);color:#fff}
.greet{margin-top:18px}.greet h1{font-size:25px}.greet p{color:var(--mute);margin:2px 0 0}
.tile{cursor:pointer;transition:transform .12s;border:1px solid var(--line);font:inherit;box-shadow:var(--sh)}.tile:hover{transform:translateY(-2px)}
.pbar2{height:9px;background:var(--line);border-radius:99px;overflow:hidden;margin-top:8px}.pbar2 i{display:block;height:100%;background:linear-gradient(90deg,var(--brand),var(--gold))}
.ok-ic{width:68px;height:68px;border-radius:50%;background:#dcf1e2;color:var(--green);display:grid;place-items:center;margin:0 auto 12px}
.prep summary{cursor:pointer;font-weight:800;color:var(--brand);font-size:14.5px}.prep ul{margin:8px 0 0;padding-left:20px;font-size:14px}.prep li{margin:5px 0}
.flow{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12.5px;font-weight:800;color:var(--mute);margin-top:12px}.flow span{background:var(--soft);border:1px solid var(--line);padding:5px 11px;border-radius:99px}.flow em{font-style:normal;color:var(--line)}
.nexts{text-align:left;display:inline-block;margin:14px auto 0;padding-left:20px;font-size:14px}.nexts li{margin:6px 0}
@media(max-width:900px){.lp{grid-template-columns:1fr}.lp .auth{position:static;order:-1}}
@media(max-width:560px){.steps{grid-template-columns:1fr}.next{flex-wrap:wrap}.next .btn{width:100%}.post{flex-wrap:wrap}.post .btn.sm{width:100%;text-align:center}}
body.signed .hero,body.signed .intro{display:none}body.signed .lp{display:block;margin-top:0}body.signed .lp .auth{position:static}
</style>`;
