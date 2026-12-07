import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Public, login-free exam-day "Reception Plan" poster — this is what an
// admin publishes from Admission Candidates > Seat Plan > Reception Plan so
// guardians/teachers can see, on a phone or printed, which play-card line
// (room group) to line up at, under which entrance, before and after the
// test. Only a circular whose reception plan was explicitly published is
// exposed here; everything else (including a nonexistent circular id) gets
// the identical "not available" page, so a guessed id can't be used to
// probe which circulars exist -- same reasoning as app/plan/[id]/route.js.

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sbAdmission(path) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'admission' },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function sbInventory(path) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'inventory' },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function notFoundHtml() {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Reception Plan not available</title>
    <style>body{font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f4f4f5;color:#333;text-align:center;padding:24px;}
    .box{max-width:360px;} h1{font-size:18px;margin-bottom:8px;} p{font-size:13px;color:#666;}</style></head>
    <body><div class="box"><h1>Reception Plan not available</h1><p>This link is either invalid or the plan hasn't been published yet.</p></div></body></html>`;
}

// Up to this many play-cards get drawn as individual numbered boxes (matches
// the sample layout's look); larger rooms fall back to one count pill so the
// page never has to render hundreds of boxes.
const MAX_DRAWN_CARDS = 40;

function cardsHtml(count) {
  if (!count) return '<span class="rl-empty">No candidates assigned yet</span>';
  if (count > MAX_DRAWN_CARDS) return `<span class="rl-pill">${count} students</span>`;
  let out = '';
  for (let i = 1; i <= count; i++) out += `<span class="rl-card">${i}</span>`;
  return out;
}

export async function GET(request, { params }) {
  const { circularId } = await params;
  const id = parseInt(circularId, 10);
  if (!id) return new Response(notFoundHtml(), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

  const [circRows, receptionRows, campusRows, roomRows, bldgRows, candRows] = await Promise.all([
    sbAdmission(`exam_circulars?id=eq.${id}&select=id,name`),
    sbAdmission(`admission_settings?key=eq.seat_plan_reception_${id}&select=value`),
    sbAdmission(`admission_settings?key=eq.seat_plan_campus_map&select=value`),
    sbInventory('rooms?select=id,name,capacity'),
    sbInventory('buildings?select=id,name'),
    sbAdmission(`admission_applications?circular_id=eq.${id}&room_id=not.is.null&select=room_id`),
  ]);

  const circular = Array.isArray(circRows) && circRows[0];
  const reception = (Array.isArray(receptionRows) && receptionRows[0] && receptionRows[0].value) || null;
  if (!circular || !reception || reception.published !== true || !Array.isArray(reception.lines) || !reception.lines.length) {
    return new Response(notFoundHtml(), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  const campusMap = (Array.isArray(campusRows) && campusRows[0] && campusRows[0].value) || null;
  const roomsById = {};
  (Array.isArray(roomRows) ? roomRows : []).forEach(r => { roomsById[r.id] = r; });
  const assignedByRoom = {};
  (Array.isArray(candRows) ? candRows : []).forEach(c => {
    if (c.room_id == null) return;
    assignedByRoom[c.room_id] = (assignedByRoom[c.room_id] || 0) + 1;
  });

  const groundImg = campusMap && campusMap.ground_image ? campusMap.ground_image : '';
  const gate = campusMap && campusMap.gate ? campusMap.gate : null;

  const linesHtml = reception.lines.map(line => {
    const roomIds = Array.isArray(line.room_ids) ? line.room_ids : [];
    const assigned = roomIds.reduce((s, rid) => s + (assignedByRoom[rid] || 0), 0);
    const capacity = roomIds.reduce((s, rid) => s + (parseInt((roomsById[rid] || {}).capacity, 10) || 0), 0);
    const roomNames = roomIds.map(rid => (roomsById[rid] || {}).name).filter(Boolean).join(', ');
    const left = (parseFloat(line.x) || 0) / 640 * 100;
    const top = (parseFloat(line.y) || 0) / 390 * 100;
    const w = (parseFloat(line.w) || 160) / 640 * 100;
    const h = (parseFloat(line.h) || 70) / 390 * 100;
    return `<div class="rl-marker" style="left:${left}%;top:${top}%;width:${w}%;height:${h}%">
      <div class="rl-label">${esc(line.label || 'Line')}</div>
      ${line.entrance_label ? `<div class="rl-entrance">🚪 ${esc(line.entrance_label)}</div>` : ''}
      <div class="rl-cards">${cardsHtml(assigned || capacity)}</div>
      ${roomNames ? `<div class="rl-rooms">${esc(roomNames)}</div>` : ''}
      <div class="rl-count">${assigned}/${capacity || assigned} received</div>
    </div>`;
  }).join('');

  const gateHtml = gate ? `<div class="rl-gate" style="left:${(parseFloat(gate.x) || 0) / 640 * 100}%;top:${(parseFloat(gate.y) || 0) / 390 * 100}%">🏫 ${esc(gate.label || 'MAIN GATE')}</div>` : '';

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(circular.name || 'Reception Plan')} — Reception Plan</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, sans-serif; margin: 0; background: #0f172a; color: #0f172a; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 16px; }
  .hdr { color: #fff; text-align: center; margin-bottom: 14px; }
  .hdr h1 { font-size: 18px; margin: 0 0 4px; }
  .hdr p { font-size: 11px; color: #94a3b8; margin: 0; }
  .stage { position: relative; width: 100%; aspect-ratio: 640 / 390; background: #0f172a; border-radius: 16px; overflow: hidden; border: 2px solid #334155; }
  .stage img.ground { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0.6; }
  .rl-gate { position: absolute; transform: translate(-50%,-50%); background: linear-gradient(135deg,#2563eb,#1d4ed8); border: 2px solid #93c5fd; color: #fff; font-size: 11px; font-weight: 900; padding: 5px 11px; border-radius: 10px; white-space: nowrap; }
  .rl-marker { position: absolute; background: rgba(15,23,42,0.82); border: 2px solid #34d399; border-radius: 10px; padding: 6px 8px; display: flex; flex-direction: column; gap: 3px; overflow: hidden; }
  .rl-label { color: #fff; font-weight: 900; font-size: 11px; }
  .rl-entrance { color: #fbbf24; font-weight: 800; font-size: 9px; }
  .rl-rooms { color: #cbd5e1; font-size: 9px; }
  .rl-count { color: #34d399; font-weight: 800; font-size: 9px; }
  .rl-cards { display: flex; flex-wrap: wrap; gap: 2px; }
  .rl-card { width: 14px; height: 14px; line-height: 14px; text-align: center; background: #1e293b; color: #e2e8f0; border: 1px solid #475569; border-radius: 3px; font-size: 8px; font-weight: 700; }
  .rl-pill { background: #1e293b; color: #e2e8f0; border: 1px solid #475569; border-radius: 999px; padding: 2px 8px; font-size: 9px; font-weight: 800; }
  .rl-empty { color: #64748b; font-size: 9px; font-style: italic; }
  .actions { text-align: center; margin-top: 14px; }
  .actions button { background: #2563eb; color: #fff; border: none; padding: 10px 20px; border-radius: 10px; font-weight: 900; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; cursor: pointer; }
  @media print {
    body { background: #fff; }
    .actions { display: none; }
    @page { size: A3 landscape; margin: 10mm; }
  }
</style></head>
<body>
  <div class="wrap">
    <div class="hdr">
      <h1>${esc(circular.name || '')} — Reception Plan</h1>
      <p>Find your line/room number below, line up by play-card number, and wait to be received by your room's teacher.</p>
    </div>
    <div class="stage">
      ${groundImg ? `<img class="ground" src="${esc(groundImg)}">` : ''}
      ${gateHtml}
      ${linesHtml}
    </div>
    <div class="actions"><button onclick="window.print()">Print / Save as Poster</button></div>
  </div>
</body></html>`;

  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
