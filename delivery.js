// Works out how far a drive an address is, using zones made once by scripts/make-zones.js.
const { known } = require('./addresses.js');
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
  const all = (await r.json()).result.addressMatches;
  return { ok: all.find((m) => /, OK, \d{5}$/.test(m.matchedAddress)), any: all[0] };
}

// { found: false } or { found: true, matched, minutes }, where minutes is null when it is past the last zone.
async function locate(address) {
  const key = address.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const listed = known(address);
  if (listed) return { found: true, matched: listed.label, minutes: listed.minutes };
  if (seen.has(key)) return seen.get(key);
  let place = { found: false };
  try {
    // People leave off the state, or the city when they are in Ardmore.
    const first = await find(address);
    // A match in another state only counts when they named the state or ZIP. It is real, just too far.
    const named = /\b\d{5}(-\d{4})?$|,\s*[a-z]{2}\.?$/i.test(address.trim()) ? first.any : null;
    const hit = first.ok || named || (await find(`${address}, OK`)).ok || (await find(`${address}, Ardmore, OK`)).ok;
    if (hit) place = { found: true, matched: hit.matchedAddress, minutes: minutesTo(hit.coordinates.x, hit.coordinates.y) };
  } catch (e) {
    console.error('address lookup failed:', e.message);
    return { found: false, down: true }; // not remembered, so the next try can work
  }
  if (seen.size >= 500) seen.delete(seen.keys().next().value);
  seen.set(key, place);
  return place;
}

// fee null means there is no price: the address was not found (found: false) or is too far (out: true).
function quote(place, tiers) {
  if (!place.found) return { ...place, fee: null, out: false };
  const fee = tiers.find((t) => t.minutes === place.minutes)?.fee ?? null;
  return { ...place, fee, out: fee === null };
}
module.exports = { locate, quote, minutesTo };
