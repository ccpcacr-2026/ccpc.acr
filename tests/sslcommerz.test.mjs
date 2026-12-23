import test from 'node:test';
import assert from 'node:assert/strict';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
const L = await import('../lib/sslcommerz.mjs');

test('the settings screen never gets the store password', () => {
  const v = L.publicView({ ...L.DEFAULTS, storeId: 'ccpc001', storePasswd: 'secret-pass-99', enabled: true });
  assert.equal(JSON.stringify(v).includes('secret-pass'), false);
  assert.equal(v.passwordSet, true);
  assert.ok(v.passwordHint.endsWith('99'));
});

test('saving keeps the old password when none is typed, and checks what is typed', () => {
  const old = { ...L.DEFAULTS, storeId: 'ccpc001', storePasswd: 'old-pass' };
  const kept = L.cleanGatewayInput({ storeId: 'ccpc001', storePasswd: '', mode: 'live', chargePercent: '2.5', enabled: true }, old);
  assert.equal(kept.value.storePasswd, 'old-pass');
  assert.equal(kept.value.mode, 'live');
  assert.equal(kept.value.chargePercent, 2.5);
  assert.ok(L.cleanGatewayInput({ storeId: 'bad id!' }, old).error);
  assert.ok(L.cleanGatewayInput({ enabled: true }, { ...L.DEFAULTS }).error); // cannot switch on without credentials
  assert.equal(L.cleanGatewayInput({ chargePercent: 99 }, old).value.chargePercent, 10);
  assert.ok(L.cleanGatewayInput({ methods: 'bkash;drop' }, old).error);
});

test('the fee the applicant pays: fee plus the gateway charge, free stays free', () => {
  assert.equal(L.payable(500, { chargePercent: 0 }), 500);
  assert.equal(L.payable(500, { chargePercent: 2 }), 510);
  assert.equal(L.payable(0, { chargePercent: 2 }), 0);
});

test('a payment session carries the amount, the return addresses and a unique id', () => {
  const b = L.sessionBody({ ...L.DEFAULTS, storeId: 's1', storePasswd: 'p1', methods: 'bkash,nagad' }, { tranId: 'HR1', amount: 510, name: 'Rahim', phone: '01711111111', valueA: 'app-1' });
  assert.equal(b.total_amount, '510.00');
  assert.equal(b.currency, 'BDT');
  assert.equal(b.tran_id, 'HR1');
  assert.ok(b.ipn_url.endsWith('/hr-apply/pay/ipn') && b.success_url.endsWith('/hr-apply/pay/success'));
  assert.equal(b.multi_card_name, 'bkash,nagad');
  assert.equal(b.product_profile, 'non-physical-goods');
  assert.equal(b.value_a, 'app-1');
});

test('opening a session reports success, a refusal reason, and a network failure', async () => {
  const real = globalThis.fetch, g = { ...L.DEFAULTS, storeId: 's1', storePasswd: 'p1', mode: 'sandbox' };
  try {
    let seen;
    globalThis.fetch = async (url, o) => { seen = { url, body: String(o.body) }; return new Response(JSON.stringify({ status: 'SUCCESS', GatewayPageURL: 'https://pay/x', sessionkey: 'K1' }), { status: 200 }); };
    const ok = await L.openSession(g, { tranId: 'T1', amount: 10 });
    assert.deepEqual([ok.ok, ok.url, ok.sessionKey], [true, 'https://pay/x', 'K1']);
    assert.ok(seen.url.startsWith('https://sandbox.sslcommerz.com/gwprocess/v4/api.php'));
    assert.ok(seen.body.includes('store_id=s1'));
    globalThis.fetch = async () => new Response(JSON.stringify({ status: 'FAILED', failedreason: 'Invalid Store ID' }), { status: 200 });
    assert.deepEqual(await L.openSession(g, { tranId: 'T2', amount: 10 }), { ok: false, error: 'Invalid Store ID' });
    globalThis.fetch = async () => { throw new Error('down'); };
    assert.equal((await L.openSession(g, { tranId: 'T3', amount: 10 })).ok, false);
    assert.equal((await L.openSession({ ...L.DEFAULTS }, { tranId: 'T4', amount: 10 })).ok, false);
  } finally { globalThis.fetch = real; }
});
