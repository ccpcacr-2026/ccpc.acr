import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
const { makeSettler, makeChecker, verifySign, newTranId, dueForCheck } = await import('../lib/hr-pay.mjs');

// an in-memory stand-in for the database
function memory(payments, apps = {}) {
  const log = [], events = [];
  const store = {
    log: async e => { log.push(e); },
    payment: async t => payments.find(p => p.tran_id === t) || null,
    paidFor: async a => payments.find(p => p.application_id === a && p.status === 'paid') || null,
    markPaid: async (id, f) => { const p = payments.find(x => x.id === id); if (!p || p.status === 'paid') return []; if (payments.some(x => x.val_id && x.val_id === f.val_id)) return []; Object.assign(p, f, { status: 'paid' }); return [p]; },
    markDuplicate: async (id, f) => { Object.assign(payments.find(x => x.id === id), f, { status: 'duplicate' }); },
    setStatus: async (id, s) => { const p = payments.find(x => x.id === id); if (p.status === 'paid') return []; p.status = s; return [p]; },
    touch: async () => {},
    applicationPaid: async a => { apps[a] = 'paid'; },
    event: async (a, text) => { events.push([a, text]); },
  };
  return { store, log, events, apps };
}
const pay = (o = {}) => ({ id: 'p1', application_id: 'a1', tran_id: 'HR1', amount: '510.00', currency: 'BDT', status: 'pending', created_at: new Date().toISOString(), ...o });
const valid = (o = {}) => ({ status: 'VALID', tran_id: 'HR1', amount: '510.00', currency_type: 'BDT', bank_tran_id: 'B123', card_type: 'BKASH-BKash', risk_level: '0', ...o });

test('a valid payment for the right transaction and amount becomes paid, once', async () => {
  const payments = [pay()], m = memory(payments);
  const settle = makeSettler({ store: m.store, validate: async () => ({ ok: true, data: valid() }) });
  const r = await settle({ tranId: 'HR1', valId: 'V1', source: 'success', payload: {} });
  assert.deepEqual([r.ok, r.paid], [true, true]);
  assert.equal(payments[0].status, 'paid');
  assert.equal(payments[0].bank_tran_id, 'B123');
  assert.equal(m.apps.a1, 'paid');
  assert.equal(m.events.length, 1);
  // the same payment reported again (IPN after the browser, a refresh) changes nothing
  const again = await settle({ tranId: 'HR1', valId: 'V1', source: 'ipn', payload: {} });
  assert.deepEqual([again.ok, again.already], [true, true]);
  assert.equal(m.events.length, 1);
  assert.equal(m.log.length, 2); // but every callback is logged
});

test('the browser is not believed: a wrong amount, wrong transaction or a not valid status is not paid', async () => {
  for (const [bad, reason] of [[valid({ amount: '10.00' }), 'mismatch'], [valid({ tran_id: 'OTHER' }), 'mismatch'], [valid({ currency_type: 'USD' }), 'mismatch'], [valid({ status: 'FAILED' }), 'not_valid']]) {
    const payments = [pay()], m = memory(payments);
    const r = await makeSettler({ store: m.store, validate: async () => ({ ok: true, data: bad }) })({ tranId: 'HR1', valId: 'V1', source: 'success', payload: {} });
    assert.equal(r.ok, false); assert.equal(r.reason, reason);
    assert.equal(payments[0].status, 'pending'); assert.equal(m.apps.a1, undefined);
  }
});

test('an unknown transaction, a missing val_id and an unreachable gateway leave the payment open', async () => {
  const payments = [pay()], m = memory(payments);
  const settle = makeSettler({ store: m.store, validate: async () => ({ ok: false, unreachable: true, error: 'down' }) });
  assert.equal((await settle({ tranId: 'NOPE', valId: 'V1', source: 'ipn', payload: {} })).reason, 'unknown');
  assert.equal((await settle({ tranId: 'HR1', source: 'success', payload: {} })).reason, 'no_val_id');
  assert.equal((await settle({ tranId: 'HR1', valId: 'V1', source: 'success', payload: {} })).reason, 'unreachable');
  assert.equal(payments[0].status, 'pending');
});

test('a risky payment is held, not paid', async () => {
  const payments = [pay()], m = memory(payments);
  const r = await makeSettler({ store: m.store, validate: async () => ({ ok: true, data: valid({ risk_level: '1' }) }) })({ tranId: 'HR1', valId: 'V1', source: 'ipn', payload: {} });
  assert.equal(r.reason, 'hold'); assert.equal(payments[0].status, 'pending');
});

test('two callbacks at the same moment settle one payment', async () => {
  const payments = [pay()], m = memory(payments);
  const settle = makeSettler({ store: m.store, validate: async () => ({ ok: true, data: valid() }) });
  const rs = await Promise.all([settle({ tranId: 'HR1', valId: 'V1', source: 'success', payload: {} }), settle({ tranId: 'HR1', valId: 'V1', source: 'ipn', payload: {} })]);
  assert.equal(rs.filter(r => r.paid).length + rs.filter(r => r.already).length, 2);
  assert.equal(m.events.length, 1);
});

test('a second payment for an application already paid is marked duplicate', async () => {
  const payments = [pay({ id: 'p1', status: 'paid', val_id: 'V1' }), pay({ id: 'p2', tran_id: 'HR2' })], m = memory(payments);
  const r = await makeSettler({ store: m.store, validate: async () => ({ ok: true, data: valid({ tran_id: 'HR2' }) }) })({ tranId: 'HR2', valId: 'V2', source: 'ipn', payload: {} });
  assert.equal(r.duplicate, true);
  assert.equal(payments[1].status, 'duplicate');
});

test('re-checking: a paid attempt is settled, a failed one is closed, an old unknown one expires', async () => {
  const run = async (elements, found, p) => {
    const payments = [p], m = memory(payments);
    const settleFn = makeSettler({ store: m.store, validate: async () => ({ ok: true, data: valid() }) });
    const check = makeChecker({ store: m.store, query: async () => ({ ok: true, found, elements }), settleFn });
    return { r: await check(p), payments };
  };
  let o = await run([{ status: 'VALIDATED', val_id: 'V9' }], 1, pay());
  assert.equal(o.r.status, 'paid'); assert.equal(o.payments[0].status, 'paid');
  o = await run([{ status: 'FAILED' }], 1, pay());
  assert.equal(o.payments[0].status, 'failed');
  o = await run([], 0, pay({ created_at: new Date(Date.now() - 2 * 3600e3).toISOString() }));
  assert.equal(o.payments[0].status, 'expired');
  o = await run([], 0, pay());
  assert.equal(o.payments[0].status, 'pending'); // young attempt: the applicant may still be on the payment page
});

test('the IPN signature is checked the way SSLCommerz builds it', () => {
  const md5 = s => createHash('md5').update(s).digest('hex');
  const f = { tran_id: 'HR1', status: 'VALID', amount: '510.00', verify_key: 'tran_id,status,amount' };
  f.verify_sign = md5(['amount=510.00', 'status=VALID', 'store_passwd=' + md5('pw'), 'tran_id=HR1'].join('&'));
  assert.equal(verifySign(f, 'pw'), true);
  assert.equal(verifySign({ ...f, amount: '1.00' }, 'pw'), false);
  assert.equal(verifySign(f, 'other'), false);
  assert.equal(verifySign({ tran_id: 'x' }, 'pw'), false);
});

test('transaction ids are unique and short enough for the gateway', () => {
  const ids = new Set(Array.from({ length: 200 }, newTranId));
  assert.equal(ids.size, 200);
  assert.ok([...ids].every(i => /^HR[0-9A-F]+$|^HR[0-9A-Z]+$/.test(i) && i.length <= 30));
});

test('dueForCheck: young open attempts are looked at often, old ones rarely', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const ago = ms => new Date(now - ms).toISOString();
  // 5 minutes old, last checked 2 minutes ago -> due; checked 30 s ago -> not yet
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(5 * 60e3), last_checked_at: ago(120e3) }, now), true);
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(5 * 60e3), last_checked_at: ago(30e3) }, now), false);
  // never checked -> due
  assert.equal(dueForCheck({ status: 'created', created_at: ago(60e3) }, now), true);
  // 1 hour old: every 10 minutes
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(3600e3), last_checked_at: ago(5 * 60e3) }, now), false);
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(3600e3), last_checked_at: ago(11 * 60e3) }, now), true);
  // 10 hours old: hourly
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(10 * 3600e3), last_checked_at: ago(30 * 60e3) }, now), false);
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(10 * 3600e3), last_checked_at: ago(61 * 60e3) }, now), true);
});

test('dueForCheck: ended attempts get a second look for a day; paid and old ones never', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const ago = ms => new Date(now - ms).toISOString();
  assert.equal(dueForCheck({ status: 'failed', created_at: ago(2 * 3600e3), last_checked_at: ago(40 * 60e3) }, now), true);
  assert.equal(dueForCheck({ status: 'cancelled', created_at: ago(2 * 3600e3), last_checked_at: ago(10 * 60e3) }, now), false);
  assert.equal(dueForCheck({ status: 'expired', created_at: ago(30 * 3600e3), last_checked_at: ago(3600e3) }, now), false);
  assert.equal(dueForCheck({ status: 'paid', created_at: ago(3600e3) }, now), false);
  assert.equal(dueForCheck({ status: 'pending', created_at: ago(8 * 864e5) }, now), false);
});
