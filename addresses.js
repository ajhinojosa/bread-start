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
function has(row, number) {
  let n = 0;
  for (const g of row.gaps.split(' ')) { n += Number(g); if (n >= number) return n === number; }
  return false;
}

// "Apt 4", "Unit B", "#12": kept as typed and put back into each suggestion.
const UNIT = /(?:^|[\s,])(?:(apt|apartment|unit|suite|ste|lot|trailer)\.?\s*#?\s*|#\s*)([a-z0-9-]{1,8})(?=$|[\s,])/i;
function split(text) {
  const m = text.match(UNIT);
  if (!m) return { unit: '', rest: text };
  const kind = (m[1] || 'unit').toLowerCase();
  return { unit: ` ${{ apartment: 'Apt', suite: 'Ste' }[kind] || kind[0].toUpperCase() + kind.slice(1)} ${m[2].toUpperCase()}`, rest: text.replace(m[0], ' ') };
}

function suggest(text, limit = 6) {
  const { unit, rest } = split(String(text).slice(0, 200));
  const m = rest.trim().match(/^(\d{1,6})\s+(.+)$/);
  if (!m) return [];
  const number = Number(m[1]), asked = words(m[2]);
  // The word still being typed may be the start of anything, so it is only loose once it is a whole loose word.
  const need = asked.filter((w) => !LOOSE.has(w)), extra = asked.filter((w) => LOOSE.has(w));
  if (!need.length || need[0].length < (/^\d/.test(need[0]) || asked.length > 1 ? 1 : 2)) return [];
  const sides = asked.filter((w) => SIDES.includes(w));
  // A lone letter is a whole street name (A Street) unless it is still being typed.
  const fits = (r, w) => r.all.includes(' ' + w + (w.length === 1 && w !== asked.at(-1) ? ' ' : ''));
  const wrongSide = (r) => sides.length && !sides.some((w) => r.all.includes(` ${w} `)) && SIDES.some((w) => r.road.includes(` ${w} `));
  const found = [];
  for (const r of rows) {
    if (!need.every((w) => fits(r, w)) || wrongSide(r) || !r.road.includes(' ' + need[0]) || !has(r, number)) continue;
    const score = need.reduce((n, w) => n + (r.all.includes(` ${w} `) ? 3 : 0), r.road.startsWith(` ${need[0]}`) ? 1 : 0) + extra.reduce((n, w) => n + (r.all.includes(` ${w} `) ? 2 : -1), 0);
    found.push({ r, score: score + (r.minutes ? 2 : r.miles <= 35 ? 1 : 0) }); // nearby wins unless they name another town
  }
  found.sort((a, b) => b.score - a.score || (a.r.minutes ?? 100 + a.r.miles) - (b.r.minutes ?? 100 + b.r.miles));
  return found.slice(0, limit).map(({ r }) => ({ label: `${number} ${r.street}${unit}, ${r.place}`, minutes: r.minutes }));
}
// The answer for an address picked from the list, or null when it was typed some other way.
function known(text) {
  const want = String(text).trim().toLowerCase();
  return suggest(text, 50).find((s) => s.label.toLowerCase() === want) || null;
}
module.exports = { suggest, known };
