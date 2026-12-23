// The menu: loads and saves it, checks edits from /admin/menu, and writes it into the public pages.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SECTIONS, PICS, DRIVES, money, build } = require('./public/catalog.js');

const BREAD = 'Wheat flour, water, sourdough starter (wheat flour, water), salt';
const item = (id, group, name, note, pic, price = null, five = null) => ({ id, group, name, note, pic, price, five, on: true, ingredients: '', contains: '' });
// Used until someone saves a menu at /admin/menu.
const DEFAULT = {
  version: 0, by: '', at: '',
  groups: {
    loaves: { price: 10, five: 40, ingredients: BREAD, contains: 'wheat' },
    pizza: { price: null, five: null, ingredients: BREAD, contains: 'wheat' },
    starter: { price: null, five: null, ingredients: 'Wheat flour, water, live culture', contains: 'wheat' },
  },
  delivery: { on: true, tiers: DRIVES.map((minutes) => ({ minutes, fee: null })), freeOver: null, area: 'Around Ardmore, up to 30 minutes from the kitchen.' },
  items: [
    item('round', 'loaves', 'Round loaf', 'Deep crust, open crumb.', 'round'),
    item('long', 'loaves', 'Long loaf', 'More crust, even slices.', 'long'),
    item('sandwich', 'loaves', 'Sandwich loaf', 'Pan baked, softer crust.', 'sandwich'),
    item('pizza-12', 'pizza', '12" pizza dough', 'Top it and finish it in your oven.', 'pizza-12', 10, 40),
    item('pizza-16', 'pizza', '16" pizza dough', 'The big one. Check that it fits your oven.', 'pizza-16', 12, 50),
    item('starter-4', 'starter', 'Starter, 4 oz', 'Enough to begin your own.', '', 12),
    item('starter-8', 'starter', 'Starter, 8 oz', 'Bake sooner, with less building up.', '', 18),
    item('starter-16', 'starter', 'Starter, 16 oz', 'For people who bake every week.', '', 30),
  ],
};

function open(dir) {
  const file = path.join(dir, 'menu.json');
  let menu = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : DEFAULT;
  // A menu saved before a drive time was added gets it with no price, so nothing changes until someone enters one.
  menu = { ...menu, delivery: { ...menu.delivery, tiers: DRIVES.map((minutes) => menu.delivery.tiers.find((t) => t.minutes === minutes) || { minutes, fee: null }) } };
  let shop = build(menu);
  return {
    get menu() { return menu; },
    get shop() { return shop; },
    save(next, by) {
      next = { version: menu.version + 1, by, at: new Date().toISOString(), ...next };
      fs.appendFileSync(path.join(dir, 'menu-log.jsonl'), JSON.stringify(next) + '\n'); // every saved menu, in case one needs to come back
      fs.writeFileSync(file + '.tmp', JSON.stringify(next));
      fs.renameSync(file + '.tmp', file);
      menu = next;
      shop = build(menu);
    },
  };
}

// Returns { menu } or { error, item }, where item is the position of the item that needs fixing.
function parse(d) {
  let bad = null;
  const fail = (error, at) => { bad ||= { error, ...(at === undefined ? {} : { item: at }) }; return null; };
  const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
  const amount = (v, label, at, zero) => {
    const s = String(v ?? '').replace(/[$,\s]/g, '');
    if (!s) return null;
    const n = Number(s);
    if (!/^\d*\.?\d{0,2}$/.test(s) || !Number.isFinite(n) || n > 1000 || (n <= 0 && !zero)) return fail(`${label}: enter an amount like 10 or 12.50.`, at);
    return n;
  };
  const prices = (v, label, at) => {
    const price = amount(v?.price, `${label}, price`, at), five = amount(v?.five, `${label}, five-for price`, at);
    if (five && !price) fail(`${label}: a five-for price needs a single price too.`, at);
    if (five && price && five >= price * 5) fail(`${label}: five for ${money(five)} is no cheaper than buying them one at a time.`, at);
    return { price, five };
  };
  const food = (v, label, at, required) => {
    const ingredients = text(v?.ingredients, 500).replace(/\.$/, ''), contains = text(v?.contains, 200).replace(/\.$/, '');
    // Oklahoma requires both on the page that sells the food.
    if ((required || ingredients || contains) && !(ingredients && contains)) fail(`${label}: fill in both the ingredients and the allergens.`, at);
    return { ingredients, contains };
  };
  const list = Array.isArray(d.items) ? d.items : [];
  if (list.length > 60) fail('That is more than 60 items.');
  const groups = {};
  for (const [key, s] of Object.entries(SECTIONS)) {
    const g = d.groups?.[key];
    groups[key] = { ...(s.shared ? prices(g, s.name) : { price: null, five: null }), ...food(g, s.name, undefined, true) };
    if (s.shared && !groups[key].price) fail(`${s.name}: enter a price.`);
  }
  const ids = new Set();
  const items = list.slice(0, 60).map((v, at) => {
    const name = text(v?.name, 60);
    if (!name) fail('Give this item a name.', at);
    if (!Object.hasOwn(SECTIONS, v?.group)) fail(`${name}: unknown section.`, at);
    const id = typeof v?.id === 'string' && /^[a-z0-9-]{1,40}$/.test(v.id) && !ids.has(v.id) ? v.id : 'item-' + crypto.randomBytes(4).toString('hex');
    ids.add(id);
    const cost = prices(v, name, at);
    if (!cost.price && !SECTIONS[v?.group]?.shared) fail(`${name}: enter a price.`, at);
    return { id, group: v?.group, name, note: text(v?.note, 140), pic: PICS.includes(v?.pic) ? v.pic : '', ...cost, on: v?.on === true, ...food(v, name, at) };
  });
  const v = d.delivery || {};
  const tiers = DRIVES.map((minutes) => ({ minutes, fee: amount(Array.isArray(v.tiers) ? v.tiers.find((t) => t?.minutes === minutes)?.fee : null, `Delivery within ${minutes} minutes`, undefined, true) }));
  const gap = tiers.findIndex((t, i) => t.fee === null && tiers.slice(i).some((x) => x.fee !== null));
  if (gap >= 0) fail(`Delivery within ${tiers[gap].minutes} minutes: enter a price, since you deliver farther than that.`);
  const delivery = { on: v.on === true, tiers, freeOver: amount(v.freeOver, 'Free delivery'), area: text(v.area, 160) };
  return bad || { menu: { groups, delivery, items } };
}

// ---------- words and prices written into the public pages as {{NAMES}} ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dot = (s) => (/[.!?]$/.test(s) ? s : s + '.');
function words(menu, producer) {
  const { GROUPS, ITEMS, DELIVERY: d } = build(menu);
  const loaf = GROUPS.loaves?.price ? GROUPS.loaves : null;
  const each = (x) => `${money(x.price)} each${x.bundle ? ` or five for ${money(x.bundle.price)}` : ''}`;
  const priced = (key) => ITEMS.filter((i) => i.group === key && i.price);
  const from = (key) => { const p = priced(key).map((i) => i.price); return p.length ? money(Math.min(...p)) : ''; };
  const row = (i) => {
    const p = i.price ? i : GROUPS[i.group];
    return `<tr><th scope="row"><span class="with-thumb">${i.img ? `<img class="thumb" src="${i.img}" alt="" width="64" height="64">` : ''}<span><a class="cz" href="/order?add=${i.id}">${esc(i.name)}</a><span class="dish">${esc(i.note)}</span></span></span></th><td class="p">${money(p.price)}</td><td class="p">${p.bundle ? money(p.bundle.price) : ''}</td></tr>`;
  };
  const board = ITEMS.filter((i) => i.group !== 'starter');
  const label = (name, f) => `<dt>${esc(name)}</dt><dd>${esc(dot(f.ingredients))} <strong>Contains ${esc(dot(f.contains))}</strong></dd>`;
  const labels = Object.entries(GROUPS).flatMap(([key, g]) => {
    const items = menu.items.filter((i) => i.group === key && i.on);
    return [...(items.some((i) => !i.ingredients) ? [label(g.name, menu.groups[key])] : []), ...items.filter((i) => i.ingredients).map((i) => label(i.name, i))];
  });
  const tiers = d.tiers.filter((t) => t.fee !== null);
  const free = tiers.length && d.freeOver ? `Free on orders of ${money(d.freeOver)} or more.` : '';
  const cost = `The price is set by distance: ${tiers.map((t) => `${t.fee ? money(t.fee) : 'free'} within ${t.minutes} minutes`).join(', ')}, by road from the kitchen.`;
  const pizza = priced('pizza');
  return {
    LOAF_LINE: loaf ? `Loaves ${each(loaf)}.` : '',
    STICKER: loaf ? `<div class="price-sticker" aria-hidden="true"><span class="label">${loaf.bundle ? `${money(loaf.price)} a loaf` : 'Every loaf'}</span><b>${loaf.bundle ? `5 for ${money(loaf.bundle.price)}` : money(loaf.price)}</b></div>` : '',
    BOARD_SUB: loaf?.bundle ? 'Mix any loaves you like to make five.' : 'Baked to order.',
    BOARD: board.map(row).join('\n          ') || '<tr><th scope="row">Nothing on the board right now. Check back soon.</th><td></td><td></td></tr>',
    STARTER: from('starter') ? `Want to bake your own? <a href="/order#starter">Live sourdough starter</a> from ${from('starter')} a jar.` : '',
    CLOSER: loaf?.bundle ? `Five loaves, ${money(loaf.bundle.price)}.` : 'Fresh bread, baked for you.',
    ORDER_LEDE: [loaf && `Loaves are ${each(loaf)}.`, pizza.length && `Pizza doughs start at ${from('pizza')}.`, 'Pay by cash, Apple Pay or Venmo when you get them.'].filter(Boolean).join(' '),
    FIVE_FAQ: [loaf?.bundle && `Any five loaves are ${money(loaf.bundle.price)}, in any mix of shapes.`, ...pizza.filter((i) => i.bundle).map((i) => `${esc(i.name)}: ${money(i.price)} each, five for ${money(i.bundle.price)}.`), 'Any other mix is priced one at a time, and the order page adds it up for you.'].filter(Boolean).join(' '),
    LABELS: labels.join('\n        '),
    PRODUCER: producer ? `<dt>Produced by</dt><dd>${esc(producer)}</dd>` : '',
    DELIVERY_OPTION: d.on ? `<label class="opt"><input type="radio" name="method" value="delivery"><span><b>Local delivery</b><span>${esc([d.area && dot(d.area), 'Price calculated by address below.'].filter(Boolean).join(' '))}</span></span></label>` : '',
    OR_DELIVERY: d.on ? ' or delivery' : '',
    OR_LOCAL: d.on ? ', or local delivery' : '',
    OR_ASK: d.on ? ', or get local delivery' : '',
    DELIVERY_FAQ: d.on ? esc([d.area && dot(d.area), cost, 'Enter your address on the order page to see yours.', free].filter(Boolean).join(' ')) : 'Not right now. Pickup is in Ardmore.',
  };
}
const fill = (html, w) => html.replace(/\{\{([A-Z_]+)\}\}/g, (all, k) => w[k] ?? all);
// What the browser needs to price an order. Items that are off stay private.
const forBrowser = (menu) => `window.MENU = ${JSON.stringify({ groups: Object.fromEntries(Object.entries(menu.groups).map(([k, g]) => [k, { price: g.price, five: g.five }])), delivery: menu.delivery, items: menu.items.filter((i) => i.on).map(({ ingredients, contains, ...i }) => i) })};`;

module.exports = { DEFAULT, open, parse, words, fill, forBrowser };
