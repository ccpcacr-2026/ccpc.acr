/* Files and pictures in chat: choose, upload and show. */
(function () {
  'use strict';
  if (window.CCPC_FILES) return;
  var BY_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  var ACCEPT = Object.keys(BY_EXT).map(function (e) { return '.' + e; }).join(',') + ',image/*';
  var toast = function (t, k) { if (window.showToast) window.showToast(t, k); else window.alert(t); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // A large photo is made smaller before it is sent.
  function shrink(file) {
    return new Promise(function (ok) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1500000) return ok(file);
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var f = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { ok(b ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(file); };
      img.src = url;
    });
  }

  // Choose a file, ask before sending, upload it, then hand the attachment to `done`.
  function send(myId, done) {
    var input = document.createElement('input'); input.type = 'file'; input.accept = ACCEPT;
    input.onchange = function () {
      var picked = input.files[0];
      if (!picked) return;
      if (!window.confirm('Send "' + picked.name + '"?')) return;
      shrink(picked).then(function (file) {
        var type = file.type || BY_EXT[(file.name.split('.').pop() || '').toLowerCase()] || '';
        if (file.size > 10 * 1024 * 1024) { toast('The file must be under 10 MB', 'error'); return; }
        toast('Sending the file…');
        google.script.run.withSuccessHandler(function (r) {
          if (!r || r.result !== 'success') { toast((r && (r.message || r.error)) || 'Could not send the file', 'error'); return; }
          fetch(r.url, { method: 'PUT', headers: { 'Content-Type': type }, body: file }).then(function (up) {
            if (!up.ok) throw new Error();
            done({ path: r.path, type: type, name: file.name, size: file.size });
          }).catch(function () { toast('The upload did not finish. Please try again.', 'error'); });
        }).withFailureHandler(function () { toast('Could not send the file', 'error'); }).getChatUploadUrl(myId, { type: type, size: file.size });
      });
    };
    input.click();
  }

  function html(a) {
    if (!a || !a.url) return a ? '<div style="font-size:12px;opacity:.75">📎 ' + esc(a.name) + ' (not available)</div>' : '';
    if (/^image\//.test(a.type)) return '<a href="' + esc(a.url) + '" target="_blank" rel="noopener"><img src="' + esc(a.url) + '" alt="' + esc(a.name) + '" loading="lazy" style="display:block;max-width:220px;max-height:220px;border-radius:10px;margin:2px 0"></a>';
    return '<a href="' + esc(a.url + '&download=' + encodeURIComponent(a.name)) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:6px;min-height:36px;padding:4px 10px;border-radius:10px;background:rgba(148,163,184,.25);color:inherit;font-weight:800;font-size:12px;word-break:break-all">📎 ' + esc(a.name) + '</a>';
  }

  window.CCPC_FILES = { send: send, html: html };
})();
