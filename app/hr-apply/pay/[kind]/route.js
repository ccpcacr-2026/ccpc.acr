import { NextResponse } from 'next/server';
import { settle, verifySign, dbStore } from '../../../../lib/hr-pay.mjs';
import { getGateway, baseUrl } from '../../../../lib/sslcommerz.mjs';

// Where SSLCommerz sends the applicant back (success, fail, cancel) and where its server reports a payment (ipn).
// Public by design: nobody is believed because of what they send here. A payment is marked paid only after SSLCommerz's own validation
// API confirms it (lib/hr-pay.mjs). Everything that arrives is written to hr_payment_log first.
export const dynamic = 'force-dynamic';

const back = state => NextResponse.redirect(`${baseUrl()}/hr-apply?pay=${state}#apps`, 303);
const ipOf = req => String(req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);

async function fieldsOf(request) {
  const type = String(request.headers.get('content-type') || '');
  try {
    if (type.includes('application/json')) { const j = await request.json(); return j && typeof j === 'object' ? j : {}; }
    return Object.fromEntries(new URLSearchParams(await request.text()));
  } catch { return {}; }
}

export async function GET(request, { params }) {
  const { kind } = await params;
  // a refresh or a bookmark of a return address just goes to the dashboard
  return back(kind === 'success' ? 'check' : kind === 'cancel' ? 'cancelled' : 'failed');
}

export async function POST(request, { params }) {
  const { kind } = await params;
  const f = await fieldsOf(request);
  const ip = ipOf(request);
  const tranId = String(f.tran_id || '').slice(0, 60);
  try {
    if (kind === 'success' || kind === 'ipn') {
      const g = await getGateway();
      const signOk = f.verify_sign ? verifySign(f, g.storePasswd) : undefined;
      const status = String(f.status || '').toUpperCase();
      if (['FAILED', 'CANCELLED', 'EXPIRED', 'UNATTEMPTED'].includes(status) && !f.val_id) {
        await dbStore.log({ tranId, kind, ip, payload: f });
        const p = tranId ? await dbStore.payment(tranId) : null;
        if (p) await dbStore.setStatus(p.id, status === 'CANCELLED' ? 'cancelled' : 'failed');
        return kind === 'ipn' ? NextResponse.json({ ok: true }) : back(status === 'CANCELLED' ? 'cancelled' : 'failed');
      }
      const r = await settle({ tranId, valId: f.val_id, source: kind, payload: f, ip, signOk });
      if (kind === 'ipn') return NextResponse.json({ ok: !!(r.ok), reason: r.reason || null });
      if (r.ok) return back('ok');
      // not confirmed yet (gateway slow, risk hold): keep the payment pending; the re-check will settle it
      return back(r.reason === 'unreachable' || r.reason === 'hold' || r.reason === 'no_val_id' ? 'check' : 'failed');
    }
    if (kind === 'fail' || kind === 'cancel') {
      await dbStore.log({ tranId, kind, ip, payload: f });
      const p = tranId ? await dbStore.payment(tranId) : null;
      if (p) await dbStore.setStatus(p.id, kind === 'cancel' ? 'cancelled' : 'failed');
      return back(kind === 'cancel' ? 'cancelled' : 'failed');
    }
  } catch (e) {
    console.error('[hr-pay]', kind, e);
    // the browser still lands somewhere sensible; an IPN that errored is retried by the gateway and by the re-check
    return kind === 'ipn' ? NextResponse.json({ ok: false }, { status: 500 }) : back('check');
  }
  return NextResponse.json({ ok: false }, { status: 404 });
}
