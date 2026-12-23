// Suggests real addresses as someone types, from addresses.txt.gz (made by scripts/make-addresses.py). Nothing typed leaves this server.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SHORT = {
  n: 'north', s: 'south', e: 'east', w: 'west', nw: 'northwest', ne: 'northeast', sw: 'southwest', se: 'southeast',
  st: 'street', ave: 'avenue', av: 'avenue', rd: 'road', dr: 'drive', ln: 'lane', ct: 'court', cir: 'circle', blvd: 'boulevard', pkwy: 'parkway', pl: 'place', ter: 'terrace', trl: 'trail', hwy: 'highway', sq: 'square', mt: 'mount',
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', oklahoma: 'ok', texas: 'tx',
};
// The data sometimes leaves these off, so they help the ranking but are never required.
const LOOSE = new Set(['north', 'south', 'east', 'west', 'northwest', 'northeast', 'southwest', 'southeast', 'street', 'avenue', 'road', 'drive', 'lane', 'court', 'circle', 'boulevard', 'parkway', 'place', 'terrace', 'trail', 'highway', 'square', 'us', 'state', 'ok', 'tx', 'usa']);
const SIDES = ['north', 'south', 'east', 'west', 'northwest', 'northeast', 'southwest', 'southeast'];
const words = (s) => s.toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map((w) => (Object.hasOwn(SHORT, w) ? SHORT[w] : w));

const rows = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'addresses.txt.gz'))).toString().split('\n').map((line) => {
  const [street, town, state, zip, d, gaps] = line.split('|');
  const road = words(street).join(' ');
  return { street, road: ` ${road} `, all: ` ${road} ${words(town).join(' ')} ${state.toLowerCase()} ${zip} `, place: `${town ? town + ', ' : ''}${state}${zip ? ' ' + zip : ''}`, minutes: d[0] === 'd' ? Number(d.slice(1)) : null, miles: d[0] === 'm' ? Number(d.slice(1)) : 0, gaps };
});
rows.sort((a, b) => (a.minutes ?? 100 + a.miles) - (b.minutes ?? 100 + b.miles));
// How far this number is from the closest one we know on the street: 0 when it is listed.
function gap(row, number) {
  let n = 0, best = Infinity;
  for (const g of row.gaps.split(' ')) { n += Number(g); best = Math.min(best, Math.abs(n - number)); if (n >= number) break; }
  return best;
}
const BLOCK = 100; // a missing number this close to a known one is offered too, since the data has holes

// "Apt 4", "Unit B", "#12": kept as typed and put back into each suggestion.
const UNIT = /(?:^|[\s,])(?:(apt|apartment|unit|suite|ste|lot|trailer)\.?\s*#?\s*|#\s*)([a-z0-9-]{1,8})(?=$|[\s,])/i;
function split(text) {
  const m = text.match(UNIT);
  if (!m) return { unit: '', rest: text };
  const kind = (m[1] || 'unit').toLowerCase();
  return { unit: ` ${{ apartment: 'Apt', suite: 'Ste' }[kind] || kind[0].toUpperCase() + kind.slice(1)} ${m[2].toUpperCase()}`, rest: text.replace(m[0], ' ') };
}

function suggest(text, limit = 20) {
  const { unit, rest } = split(String(text).slice(0, 200));
  const m = rest.trim().match(/^(\d{1,6})\s+(.+)$/);
  if (!m) return [];
  const number = Number(m[1]), asked = words(m[2]);
  if (!number || !asked.length) return [];
  // The last word may be half typed, so it can also be the start of anything: "w" is West, or Washington.
  const typing = /[a-z0-9]$/i.test(rest) ? m[2].toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean).at(-1) : '';
  const before = typing ? asked.slice(0, -1) : asked, last = typing && asked.at(-1);
  const need = before.filter((w) => !LOOSE.has(w)), extra = asked.filter((w) => LOOSE.has(w));
  const sides = extra.filter((w) => SIDES.includes(w));
  const starts = (r, w) => r.all.includes(' ' + w);
  const whole = (r, w) => r.all.includes(` ${w} `);
  // Words before the last are finished, but people shorten them, so a longer one may be a start. A lone letter is a whole name (A Street).
  const fits = (r, w) => (w.length === 1 ? whole(r, w) : starts(r, w));
  const wrongSide = (r) => sides.length && !sides.some((w) => whole(r, w)) && SIDES.some((w) => r.road.includes(` ${w} `));
  const key = need[0] || (last && !LOOSE.has(last) ? last : '');
  const found = new Map();
  for (const r of rows) {
    if (key ? !r.road.includes(' ' + key) : !(r.road.includes(' ' + typing) || asked.some((w) => r.road.includes(` ${w} `)))) continue;
    if (!need.every((w) => fits(r, w)) || (last && !starts(r, typing) && !starts(r, last) && !LOOSE.has(last)) || (wrongSide(r) && !(typing && sides.length === 1 && sides[0] === last && starts(r, typing) && typing !== last))) continue;
    const off = gap(r, number);
    if (off > BLOCK) continue;
    const label = `${number} ${r.street}${unit}, ${r.place}`, seen = found.get(label);
    if (seen && seen.off <= off) continue; // a street can cross drive times: go by the closest known number
    const name = r.road.trim().split(' ').filter((w) => !SIDES.includes(w)).join(' ');
    const score = asked.reduce((n, w) => n + (whole(r, w) ? (LOOSE.has(w) ? 2 : 3) : 0), 0) + (key && name.startsWith(key) ? 1 : 0) + (r.minutes ? 2 : r.miles <= 35 ? 1 : 0) - (off ? 1 : 0);
    found.set(label, { label, minutes: r.minutes, off, score });
    if (found.size >= 400) break; // nearest first, so a vague start still shows the closest
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ label, minutes }) => ({ label, minutes }));
}
// The answer for an address picked from the list, or null when it was typed some other way.
function known(text) {
  const want = String(text).trim().toLowerCase();
  return suggest(text, 400).find((s) => s.label.toLowerCase() === want) || null;
}
module.exports = { suggest, known };
