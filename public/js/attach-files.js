/* Turns picked, pasted or photographed files into what the AI chats send: photos (made smaller), PDFs, and text.
   An Excel sheet is sent as text. */
(function () {
  'use strict';
  var ACCEPT = 'image/*,application/pdf,.csv,.txt,.xlsx,.xls';
  var MAX = 4, LIMIT = 8e6; // characters of base64 in all

  var b64 = function (text) { return btoa(unescape(encodeURIComponent(text))); };
  function read(file, how) {
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { no(new Error('Could not read ' + file.name)); }; r[how](file); });
  }
  function photo(file) {
    return read(file, 'readAsDataURL').then(function (url) {
      return new Promise(function (ok, no) {
        var img = new Image();
        img.onload = function () {
          var k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          ok({ name: file.name || 'photo.jpg', type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
        };
        img.onerror = function () { no(new Error('This photo type cannot be opened: ' + file.name)); };
        img.src = url;
      });
    });
  }
  var xlsx = null;
  function sheets() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return xlsx || (xlsx = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = function () { ok(window.XLSX); }; s.onerror = function () { xlsx = null; no(new Error('Could not open Excel files just now.')); };
      document.head.appendChild(s);
    }));
  }
  function one(file) {
    var name = file.name || 'file';
    if (/^image\//.test(file.type)) return photo(file);
    if (file.size > 6e6) return Promise.reject(new Error(name + ' is too big.'));
    if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) return read(file, 'readAsDataURL').then(function (u) { return { name: name, type: 'application/pdf', data: u.split(',')[1] }; });
    if (/\.(csv|txt)$/i.test(name)) return read(file, 'readAsText').then(function (t) { return { name: name, type: 'text/plain', data: b64(t.slice(0, 200000)) }; });
    if (/\.xlsx?$/i.test(name)) {
      return Promise.all([sheets(), read(file, 'readAsArrayBuffer')]).then(function (r) {
        var book = r[0].read(new Uint8Array(r[1]), { type: 'array' });
        var text = book.SheetNames.map(function (n) { return 'Sheet: ' + n + '\n' + r[0].utils.sheet_to_csv(book.Sheets[n]); }).join('\n\n');
        return { name: name, type: 'text/plain', data: b64(text.slice(0, 200000)) };
      });
    }
    return Promise.reject(new Error(name + ': only photos, PDF, Excel, CSV and text files can be sent.'));
  }

  window.CCPC_ATTACH = {
    accept: ACCEPT,
    // add to the files already waiting; says what could not be taken
    add: function (waiting, picked) {
      var problems = [];
      return Array.prototype.slice.call(picked || []).reduce(function (chain, f) {
        return chain.then(function () {
          if (waiting.length >= MAX) { problems.push('At most ' + MAX + ' files at a time.'); return null; }
          return one(f).then(function (x) {
            if (waiting.reduce(function (n, w) { return n + w.data.length; }, x.data.length) > LIMIT) problems.push('Those files are too big together.');
            else waiting.push(x);
          }, function (e) { problems.push(e.message); });
        });
      }, Promise.resolve()).then(function () { return problems.filter(function (p, i) { return problems.indexOf(p) === i; }).join(' '); });
    },
  };
})();
