// Makes delivery-zones.json: how far a car gets from the kitchen in 5, 10, 15, 20, 30, 45 and 60 minutes.
// Run once, and again only if the kitchen moves: node scripts/make-zones.js "street, city, state zip"
// Address lookup: US Census geocoder. Drive times: Valhalla on OpenStreetMap roads.
const fs = require('fs');
const path = require('path');
const get = async (url) => { const r = await fetch(url, { headers: { 'User-Agent': 'delivery-zones-script' }, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); return r.json(); };
(async () => {
  const q = new URLSearchParams({ address: process.argv[2], benchmark: 'Public_AR_Current', format: 'json' });
  const hit = (await get(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?${q}`)).result.addressMatches[0];
  if (!hit) throw new Error('address not found');
  const { x: lon, y: lat } = hit.coordinates;
  console.log(hit.matchedAddress, lat, lon);
  const zones = [];
  for (const times of [[5, 10, 15], [20, 30, 45, 60]]) {
    const body = { locations: [{ lat, lon }], costing: 'auto', contours: times.map((time) => ({ time })), polygons: true, denoise: 0, generalize: 40 };
    const d = await get(`https://valhalla1.openstreetmap.de/isochrone?json=${encodeURIComponent(JSON.stringify(body))}`);
    for (const f of d.features) {
      const parts = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      zones.push({ minutes: f.properties.contour, parts: parts.map((rings) => rings.map((ring) => ring.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]))) });
    }
  }
  zones.sort((a, b) => a.minutes - b.minutes);
  fs.writeFileSync(path.join(__dirname, '../delivery-zones.json'), JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', zones }));
  for (const z of zones) { const pts = z.parts.flat(2); console.log(z.minutes, 'min', z.parts.length, 'parts', pts.length, 'points', 'lon', Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), 'lat', Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))); }
})().catch((e) => { console.error(e.message); process.exit(1); });
