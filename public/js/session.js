/* Adds the signed-in token to every call this page makes to the portal's own API, and renews it
   silently (with the saved login) if the server says it is missing or no longer valid.
   Must load before any other script that calls /api/. */
(function () {
  'use strict';
  const KEY = 'ccpc_session';
  const raw = window.fetch.bind(window);
  const read = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  let memory = read(KEY);

  function keep(token) {
    if (!token) return;
    memory = token;
    write(KEY, token);
    // The WhatsApp key is only handed to signed-in staff, so fetch it now if the page loaded without it.
    if (!window.WA_API_KEY) {
      call('/api/config', {}).then(r => r.json()).then(c => { if (c && c.waApiKey) window.WA_API_KEY = c.waApiKey; }).catch(() => {});
    }
  }
  function call(input, init) {
    const headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    const token = read(KEY) || memory;
    if (token) headers.set('X-CCPC-Session', token);
    return raw(input, Object.assign({}, init, { headers }));
  }

  let renewing = null;
  function renew() {
    if (renewing) return renewing;
    const id = read('ccpc_user_id'), pass = read('ccpc_pass');
    if (!id || !pass) return Promise.resolve(false);
    renewing = raw('/api/exec', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fn: 'attemptLogin', args: [id, pass] }),
    }).then(r => r.json()).then(res => {
      if (res && res.success && res.session) { keep(res.session); return true; }
      return false;
    }).catch(() => false).finally(() => { setTimeout(() => { renewing = null; }, 1500); });
    return renewing;
  }

  function pathOf(input) {
    try {
      const u = new URL(input instanceof Request ? input.url : String(input), location.href);
      return u.origin === location.origin ? u.pathname : '';
    } catch (e) { return ''; }
  }

  window.fetch = async function (input, init) {
    const path = pathOf(input);
    if (!path.startsWith('/api/')) return raw(input, init);
    const res = await call(input, init);
    if (path === '/api/exec' && res.ok && init && typeof init.body === 'string' && /"fn":"(attemptLogin|loginAndGetProfile)"/.test(init.body)) {
      try { const data = await res.clone().json(); if (data && data.session) keep(data.session); } catch (e) { /* not JSON */ }
      return res;
    }
    if (res.status === 401 && res.headers.get('x-ccpc-signin') && !(input instanceof Request) && await renew()) {
      return call(input, init);
    }
    return res;
  };
})();
