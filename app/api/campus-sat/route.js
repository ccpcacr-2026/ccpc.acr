export const dynamic = 'force-dynamic';

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const z = parseInt(searchParams.get('z') || '18', 10);
  const x = parseInt(searchParams.get('x') || '0', 10);
  const y = parseInt(searchParams.get('y') || '0', 10);
  const src = String(searchParams.get('src') || 'google_hybrid');

  if (!Number.isFinite(z) || z < 12 || z > 20 || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) {
    return new Response('Invalid tile coordinates', { status: 400 });
  }

  const urls = src === 'esri'
    ? [
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`,
      ]
    : src === 'google_sat'
      ? [
          `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`,
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        ]
      : [
          `https://mt1.google.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}`,
          `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`,
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        ];

  for (const url of urls) {
    try {
      const upstream = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CCPC-CampusMap/1.0)' },
      });
      if (!upstream.ok) continue;
      const buf = await upstream.arrayBuffer();
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      return new Response(buf, {
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=86400',
        },
      });
    } catch (_) {
      // try next fallback tile provider
    }
  }

  return new Response('Tile fetch failed', { status: 502 });
}
