// Runs inside the portal's server (see instrumentation.js): every two minutes it asks SSLCommerz about every payment that has not ended
// yet, so a payment is never missed even if the applicant closed the page and the gateway's own call (IPN) never arrived.
import { sweepPayments } from './hr-pay.mjs';

const EVERY_MS = 2 * 60 * 1000;
let started = false, busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const r = await sweepPayments({ limit: 25 });
    if (r.checked) console.log(`[pay sweep] checked ${r.checked}, paid ${r.paid}, still open ${r.still}, gateway unreachable ${r.unreachable}`);
  } catch (e) {
    console.error('[pay sweep]', e && e.message);
  } finally { busy = false; }
}

export function startPaySweeper() {
  if (started) return;
  started = true;
  setTimeout(tick, 20000); // soon after the server starts, to pick up anything that arrived while it was down
  setInterval(tick, EVERY_MS).unref();
}
