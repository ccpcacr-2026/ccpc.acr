// The look and the sign-in box shared by the two public applicant pages (/hr-apply and /hr-apply/<circular>).
// Plain HTML, CSS and a little script, mobile first. Branded with the college crest and colours (crest red, gold, ribbon blue).
// The client script is kept free of backticks, ${ and backslashes so it can sit safely inside this template string.

export const BRAND = { name: 'Chattogram Cantonment Public College', bn: 'চট্টগ্রাম ক্যান্টনমেন্ট পাবলিক কলেজ', site: 'https://ccpc.edu.bd', est: 'Established 17 October 1961' };

export const HEAD = (title) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#8c1d24"><meta name="color-scheme" content="light">
<link rel="icon" href="/icons/favicon-48.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><title>${title}</title>`;

export const CSS = `<style>
:root{color-scheme:light;--ink:#1b1f2a;--mute:#5d6678;--line:#e4e0d8;--bg:#f6f3ec;--card:#fff;--brand:#8c1d24;--brand2:#6f161c;--gold:#e8b923;--blue:#2b8fb3;--green:#1f6b3a;--red:#c0262d;--soft:#fbf8f1}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Bengali",sans-serif}
.top{background:linear-gradient(135deg,#8c1d24,#6f161c);color:#fff;border-bottom:5px solid var(--gold)}
.top .in{max-width:760px;margin:0 auto;padding:14px 16px;display:flex;align-items:center;gap:14px}
.top img{width:64px;height:64px;flex:none;background:#fff;border-radius:50%;padding:3px}
.top b{display:block;font-size:17px;line-height:1.2}.top .bn{font-size:14px;opacity:.92;margin-top:2px}.top small{display:block;opacity:.8;font-size:11.5px;margin-top:3px;letter-spacing:.3px}
.tag{background:var(--gold);color:#3a2a00;text-align:center;font-weight:800;letter-spacing:2px;font-size:11px;text-transform:uppercase;padding:5px}
.w{max-width:760px;margin:0 auto;padding:6px 16px 50px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;margin-top:14px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.job{border-left:5px solid var(--brand)}
h1{font-size:21px;margin:0 0 4px;line-height:1.25}h2{font-size:15px;margin:22px 0 8px;padding-bottom:6px;border-bottom:2px solid var(--gold);color:var(--brand)}h3{font-size:14px;margin:0 0 6px}
.mute{color:var(--mute);font-size:13px}
label{display:block;font-weight:700;font-size:13px;margin:14px 0 4px}label i{color:var(--red);font-style:normal}
input,select,textarea{width:100%;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit}
textarea{min-height:80px;resize:vertical}input:focus,select:focus,textarea:focus{outline:2px solid var(--blue);border-color:transparent}
.btn{display:block;width:100%;margin-top:16px;padding:13px;border:0;border-radius:12px;background:var(--brand);color:#fff;font-weight:800;font-size:15px;cursor:pointer;text-align:center;text-decoration:none}
.btn:hover{background:var(--brand2)}.btn:disabled{opacity:.5;cursor:default}.btn.alt{background:transparent;color:var(--brand);border:1.5px solid var(--brand)}.btn.green{background:var(--green)}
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
@media(min-width:640px){.top img{width:76px;height:76px}.top b{font-size:20px}.btn.sm{padding:10px 20px}}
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
    shell(tabs('in')+'<p class="mute">One account works for every circular. Sign in with your mobile number and password. No SMS is needed.</p><form id="f2"><label for="ph">Mobile number</label><input id="ph" name="username" type="tel" inputmode="tel" autocomplete="username" placeholder="01XXXXXXXXX" value="'+esc(ph)+'" required><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required><label class="chk"><input type="checkbox" id="rem" checked> Keep me signed in on this device</label><button class="btn" id="go">Sign in</button></form><button class="lnk" type="button" id="fg">Forgot your password? Reset it with an SMS code</button>');
    if(note)say(note,1);
    $('tnew').onclick=function(){ph=$('ph').value;step1('new')};
    $('fg').onclick=function(){ph=$('ph').value;if(!ph.trim())return say('Enter your mobile number first.',1);reset()};
    $('f2').onsubmit=function(e){e.preventDefault();var b=$('go');b.disabled=true;say('');ph=$('ph').value;var rem=$('rem').checked;call({action:'login',phone:ph,password:$('pw').value,remember:rem}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);self.done(r,rem,ready)})};
   }else{
    shell(tabs('new')+'<p class="mute">New here? Create your applicant account once. It works for every circular, and you will see all your applications on one dashboard. We send one SMS code to check your number.</p><form id="f1"><label for="ph">Mobile number</label><input id="ph" name="username" type="tel" inputmode="tel" autocomplete="username" placeholder="01XXXXXXXXX" value="'+esc(ph)+'" required><button class="btn" id="go">Continue</button></form>');
    $('tin').onclick=function(){ph=$('ph').value;step1('in')};
    $('f1').onsubmit=function(e){e.preventDefault();var b=$('go');b.disabled=true;say('');ph=$('ph').value;call({action:'status',phone:ph}).then(function(r){b.disabled=false;if(!r.ok)return say(r.message,1);if(r.exists)step1('in','This number already has an account. Please sign in.');else register()})};
   }
   if($('tin'))$('tin').onclick=function(){ph=$('ph').value;step1('in')};
  }
  function codeForm(kind){
   var reg=kind==='register';
   shell('<h3>'+(reg?'Create your account':'Reset your password')+'</h3><p class="mute">'+esc(ph)+' &middot; <button class="lnk" type="button" id="chg">change</button></p><p class="mute" id="sent"></p><form id="f3"><input type="hidden" name="username" autocomplete="username" value="'+esc(ph)+'"><label for="otp">6-digit code from the SMS</label><input id="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>'+(reg?'<label for="nm">Your full name</label><input id="nm" autocomplete="name" required>':'')+'<label for="np">'+(reg?'Choose a password':'New password')+' (6 or more characters)</label><input id="np" name="password" type="password" autocomplete="new-password" minlength="6" required><label class="chk"><input type="checkbox" id="rem" checked> Keep me signed in on this device</label><button class="btn" id="go">'+(reg?'Create account':'Save new password')+'</button></form><button class="btn alt sm" type="button" id="again" style="margin-top:14px">Send the code again</button>');
   $('chg').onclick=function(){step1('in')};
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
.draft{font-size:12px;color:var(--mute);text-align:center;margin-top:10px;min-height:18px}
.submit{position:sticky;bottom:0;background:linear-gradient(180deg,transparent,var(--bg) 30%);padding:14px 0 12px;margin-top:10px}
.submit .btn{margin-top:0;box-shadow:0 6px 18px rgba(140,29,36,.28)}
.notice{background:#fff4d6;border:1px solid #f0d78a;color:#5a4300;border-radius:12px;padding:10px 12px;font-size:13px;margin-top:12px}
</style>`;

// Form drawing shared by the circular page (the application) and the dashboard (the profile).
// fields: the designed form [{ id, type, label, required, help, options, columns, rows, rowLabels }]; d: answers by field id.
export const FORM_JS = `
var Form={
 secs:function(fields){var s=[],cur=null;fields.forEach(function(f){if(f.type==='heading'){cur={title:f.label,fields:[]};s.push(cur)}else{if(!cur){cur={title:'Your details',fields:[]};s.push(cur)}cur.fields.push(f)}});return s},
 ctl:function(f,v){
  var id='f_'+f.id,val=v==null?'':v;
  if(f.type==='textarea')return '<textarea id="'+id+'">'+esc(val)+'</textarea>';
  if(f.type==='select')return '<select id="'+id+'"><option value="">Choose one</option>'+f.options.map(function(o){return '<option'+(o===val?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>';
  if(f.type==='radio')return '<div class="opts">'+f.options.map(function(o){return '<label><input type="radio" name="'+id+'" value="'+esc(o)+'"'+(o===val?' checked':'')+'><span>'+esc(o)+'</span></label>'}).join('')+'</div>';
  if(f.type==='checkbox')return '<div class="opts"><label><input type="checkbox" id="'+id+'"'+(v===true?' checked':'')+'><span>'+esc(f.label)+(f.required?'<i style="color:var(--red);font-style:normal"> *</i>':'')+'</span></label></div>';
  return '<input id="'+id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" value="'+esc(val)+'"'+(f.type==='number'?' step="any" inputmode="decimal"':'')+'>';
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
  if(f.type==='radio')return !!document.querySelector('input[name="f_'+f.id+'"]:checked');
  if(f.type==='table')return Array.prototype.some.call(document.querySelectorAll('[data-t="'+f.id+'"] input'),function(i){return i.value.trim()!==''});
  return $('f_'+f.id).value.trim()!=='';
 },
 collect:function(fields){
  var a={};
  fields.forEach(function(f){
   if(f.type==='heading')return;
   if(f.type==='checkbox'){a[f.id]=$('f_'+f.id).checked;return}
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
  Form.secs(fields).forEach(function(s,i){var r=s.fields.filter(function(f){return f.required}),d=r.filter(Form.filled).length,hd=$('sh_'+i);if(hd){hd.className='sh'+(r.length&&d===r.length?' ok':'');var sm=hd.querySelector('small');if(sm)sm.textContent=r.length?d+'/'+r.length+' required':''}});
  return {done:done,total:req.length};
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
`;
