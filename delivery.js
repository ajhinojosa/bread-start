// Works out how far a drive an address is, using zones made once by scripts/make-zones.js.
const { zones } = require('./delivery-zones.json');
const GEOCODER = process.env.GEOCODER_URL || 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
const seen = new Map(); // recent lookups, so the quote and the order agree

// Even-odd rule across every ring, so holes count as outside.
function inside(parts, x, y) {
  return parts.some((rings) => {
    let odd = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  });
}
const zoneAt = (lon, lat) => zones.find((z) => inside(z.parts, lon, lat))?.minutes ?? null;
// The zones hug the roads, so a house set well back can fall just outside: then use the best zone within about 400 m.
function minutesTo(lon, lat) {
  const here = zoneAt(lon, lat);
  if (here) return here;
  const near = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => zoneAt(lon + 0.0043 * Math.cos((i * Math.PI) / 4), lat + 0.0036 * Math.sin((i * Math.PI) / 4))).filter(Boolean);
  return near.length ? Math.min(...near) : null;
}

async function find(address) {
  const r = await fetch(`${GEOCODER}?${new URLSearchParams({ address, benchmark: 'Public_AR_Current', format: 'json' })}`, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`address lookup ${r.status}`);
  return (await r.json()).result.addressMatches.find((m) => /, OK, \d{5}$/.test(m.matchedAddress));
}

// { found: false } or { found: true, matched, minutes }, where minutes is null when it is past the last zone.
async function locate(address) {
  const key = address.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (seen.has(key)) return seen.get(key);
  let place = { found: false };
  try {
    // People leave off the state, or the city when they are in Ardmore.
    const hit = (await find(address)) || (await find(`${address}, OK`)) || (await find(`${address}, Ardmore, OK`));
    if (hit) place = { found: true, matched: hit.matchedAddress, minutes: minutesTo(hit.coordinates.x, hit.coordinates.y) };
  } catch (e) {
    console.error('address lookup failed:', e.message);
    return place; // not remembered, so the next try can work
  }
  if (seen.size >= 500) seen.delete(seen.keys().next().value);
  seen.set(key, place);
  return place;
}

// fee null means Kyle sets the price with the customer: no prices entered yet, or the address was not found.
function quote(place, tiers) {
  if (!tiers.some((t) => t.fee !== null) || !place.found) return { ...place, fee: null, out: false };
  const fee = tiers.find((t) => t.minutes === place.minutes)?.fee ?? null;
  return { ...place, fee, out: fee === null };
}
module.exports = { locate, quote, minutesTo };
