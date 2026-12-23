const { GROUPS, ITEMS, MAX_EACH, priceOrder, money } = window.CATALOG.build(window.MENU);
const form = document.getElementById('order-form');
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const day = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + offset * 864e5));
const qty = {};
const inputs = {};
$('date').min = day(1);
$('date').max = day(90);

function setQty(id, n) {
  qty[id] = Math.min(MAX_EACH, Math.max(0, Math.floor(Number(n)) || 0));
  refresh();
}

for (const [key, g] of Object.entries(GROUPS)) {
  const box = el('fieldset', null, 'pick');
  box.id = key;
  const head = el('div', null, 'pick-head');
  head.append(el('h2', g.name));
  const deal = (x, each) => `${money(x.price)}${each}${x.bundle ? `, ${x.bundle.count} for ${money(x.bundle.price)}` : ''}`;
  if (g.price) head.append(el('p', deal(g, ' each'), 'deal'));
  box.append(el('legend', g.name, 'sr'), head);
  if (g.hint) box.append(el('p', g.hint, 'group-hint'));
  for (const item of ITEMS.filter((i) => i.group === key)) {
    const row = el('div', null, 'item');
    const words = el('div');
    if (item.img) { row.classList.add('has-thumb'); row.append(Object.assign(el('img', null, 'thumb'), { src: item.img, alt: '', width: 64, height: 64 })); }
    const name = el('h3', item.name);
    if (item.price) name.append(el('b', deal(item, '')));
    words.append(name, el('p', item.note));
    const step = el('div', null, 'stepper');
    const less = el('button', '−'), more = el('button', '+'), input = el('input');
    less.type = more.type = 'button';
    less.setAttribute('aria-label', `One fewer: ${item.name}`);
    more.setAttribute('aria-label', `One more: ${item.name}`);
    Object.assign(input, { type: 'number', min: 0, max: MAX_EACH, inputMode: 'numeric', value: 0 });
    input.setAttribute('aria-label', `How many: ${item.name}`);
    less.onclick = () => setQty(item.id, qty[item.id] - 1);
    more.onclick = () => setQty(item.id, qty[item.id] + 1);
    input.onchange = () => setQty(item.id, input.value);
    input.onfocus = () => input.select();
    step.append(less, input, more);
    row.append(words, step);
    box.append(row);
    qty[item.id] = 0;
    inputs[item.id] = { row, input, less, more };
  }
  $('items').append(box);
}

if (!ITEMS.length) $('items').append(el('p', 'Nothing is on the menu right now. Please check back soon.'));

// One short line about the best deal within reach.
function nudge({ nearly, saved, total }) {
  if (!total) return 'Add something to get started.';
  if (nearly) return nearly.extra ? `Add a fifth ${nearly.unit} for just ${money(nearly.extra)}.` : `Add a fifth ${nearly.unit} at no extra cost.`;
  return saved ? `You save ${money(saved)} with the five-for price.` : '';
}

// ---------- delivery price, looked up from the address ----------
const delivering = () => form.elements.method.value === 'delivery';
let place = null, checking = null, checked = '', timer;
const current = () => priceOrder(qty, delivering() ? place?.fee ?? null : 0);
const say = (text, bad) => { $('drive').textContent = text; $('drive').className = bad ? 'drive bad' : 'drive'; };
const typed = (id) => $(id).value.trim();
const whole = () => /\d/.test(typed('address')) && typed('address').length > 6;
function forget() { // drop the last answer, including one still on its way
  place = checking = null;
  checked = '';
  say(delivering() ? 'Pick your address from the list to see your delivery price. It is set by distance.' : "Not needed for pickup. Add it if you'd like Kyle to have it.");
  $('address-clear').hidden = !typed('address');
  refresh();
}
function checkAddress() {
  if (!delivering()) return null; // pickup has nothing to price
  const asked = typed('address');
  if (whole() && asked === checked) return checking;
  forget();
  if (!whole()) return null;
  checked = asked;
  say('Checking the drive…');
  return (checking = (async () => {
    let p = null;
    try {
      const r = await fetch('/api/delivery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: asked }) });
      if (r.ok) p = await r.json();
    } catch {}
    if (asked !== checked) return; // they typed a different one meanwhile
    place = p || { found: false, fee: null };
    if (!place.found) checked = ''; // so the same address can be tried again
    if (!p || p.down) say("We couldn't check that address just now. Please try again in a minute, or choose pickup.", true);
    else if (p.out) say("Sorry, Kyle can't deliver that far. You can still choose pickup.", true);
    else if (!p.found) say("We couldn't find that address on the map. Check it and include your city, or choose pickup.", true);
    else say([p.matched === asked ? '' : p.matched, p.minutes && window.CATALOG.drive(p.minutes)].filter(Boolean).join(', ') + `. Delivery is ${p.fee ? money(p.fee) : 'free'}.`);
    refresh();
  })());
}
// ---------- the list of real addresses under the box ----------
const box = $('address'), list = $('address-list');
let options = [], at = -1, asking = 0;
function close() { clearTimeout(timer); asking++; options = []; at = -1; list.hidden = true; list.replaceChildren(); box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); }
function mark(i) {
  at = i;
  [...list.children].forEach((li, n) => li.setAttribute('aria-selected', n === i));
  if (i < 0) box.removeAttribute('aria-activedescendant');
  else { box.setAttribute('aria-activedescendant', `address-${i}`); list.children[i].scrollIntoView({ block: 'nearest' }); }
}
function choose(i) { box.value = options[i]; close(); forget(); checkAddress(); }
async function suggest() {
  const turn = ++asking, q = typed('address');
  let found = [];
  try {
    const r = await fetch('/api/address', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }) });
    if (r.ok) ({ found } = await r.json());
  } catch {}
  if (turn !== asking) return; // they typed more, or left
  if (!found.length) { close(); if (whole() && delivering()) say('No match in the list yet. Keep typing, and include your city.'); return; }
  options = found;
  list.replaceChildren(...found.map((text, i) => {
    const li = el('li', text);
    li.id = `address-${i}`;
    li.setAttribute('role', 'option');
    li.onpointerdown = (e) => e.preventDefault(); // keep the cursor in the box, so leaving it does not close the list first
    li.onclick = () => choose(i);
    return li;
  }));
  list.hidden = false;
  box.setAttribute('aria-expanded', 'true');
  mark(-1);
}
box.addEventListener('input', () => { forget(); clearTimeout(timer); asking++; if (/^\s*\d+\s+\S/.test(box.value)) timer = setTimeout(suggest, 160); else close(); });
box.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (at >= 0) choose(at); else { close(); checkAddress(); } return; } // never sends the order from here
  if (list.hidden) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); mark((at + 1) % options.length); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at <= 0 ? options.length - 1 : at - 1); }
  else if (e.key === 'Escape') close();
});
// An address that is not in the list can still be typed in full: it is looked up when they leave the box.
box.addEventListener('blur', () => { close(); if (!place) checkAddress(); });
$('address-clear').onclick = () => { box.value = ''; close(); forget(); box.focus(); };

let last = 0;
function refresh() {
  const order = current();
  for (const [id, x] of Object.entries(inputs)) {
    x.input.value = qty[id];
    x.less.disabled = qty[id] === 0;
    x.more.disabled = qty[id] === MAX_EACH;
    x.row.classList.toggle('on', qty[id] > 0);
  }
  const total = $('total');
  total.textContent = money(order.total);
  if (order.total !== last) { total.classList.remove('tick'); void total.offsetWidth; total.classList.add('tick'); last = order.total; }
  $('nudge').textContent = nudge(order);
  const lines = order.lines.map((l) => el('li', `${l.qty} x ${l.name}`));
  if (lines.length && delivering()) lines.push(el('li', order.delivery ? `Delivery ${money(order.delivery)}` : order.delivery === 0 ? 'Free delivery' : place ? 'Delivery: not available there' : 'Delivery: enter your address'));
  $('lines').replaceChildren(...lines);
}

let before = delivering();
function method() {
  const delivery = delivering();
  if (delivery !== before) { before = delivery; close(); forget(); checkAddress(); } // an address typed for pickup gets priced when they switch
  $('address-title').textContent = delivery ? 'Delivery address' : 'Address (optional)';
  $('drive-credit').hidden = !delivery;
  $('date-label').textContent = delivery ? 'Delivery date' : 'Pickup date';
  refresh();
}
form.addEventListener('change', method);
forget();

// ---------- ready-made first orders, for people who have not ordered on this device ----------
let ordered = false;
try { ordered = !!localStorage.getItem('kb_ordered'); } catch {}
const loaves = ITEMS.filter((i) => i.group === 'loaves' && !i.price), pizza = ITEMS.find((i) => i.group === 'pizza');
const starts = [];
if (loaves.length) starts.push(['One loaf to try', { [loaves[0].id]: 1 }, loaves[0].name]);
if (loaves.length && GROUPS.loaves.bundle) {
  const five = {};
  for (let i = 0; i < 5; i++) { const { id } = loaves[i % loaves.length]; five[id] = (five[id] || 0) + 1; }
  starts.push([loaves.length > 1 ? 'Five loaves, mixed' : 'Five loaves', five, 'Eat one, freeze the rest']);
}
if (pizza) starts.push(['Pizza night', { [pizza.id]: 2 }, `Two of the ${pizza.name}`]);
for (const [title, add, note] of starts) {
  const b = el('button', null, 'start');
  b.type = 'button';
  b.append(el('b', title), el('span', note), el('strong', money(priceOrder(add).total)));
  b.onclick = () => { for (const [id, n] of Object.entries(add)) qty[id] = Math.min(MAX_EACH, qty[id] + n); refresh(); };
  $('start-list').append(b);
}

const wanted = new URLSearchParams(location.search).get('add');
if (Object.hasOwn(inputs, wanted || '')) qty[wanted] = 1;
$('starts').hidden = ordered || !starts.length || Object.hasOwn(inputs, wanted || '') || !!location.hash;
refresh();
method();
// These sections are drawn by this script, so the browser could not jump to them on its own.
if (Object.hasOwn(GROUPS, location.hash.slice(1))) $(location.hash.slice(1)).scrollIntoView();

function showError(message, field) {
  $('order-error').textContent = message;
  $('order-error').hidden = false;
  const input = field === 'items' ? Object.values(inputs)[0]?.more : field && $(field);
  if (input) { if (field !== 'items') { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'order-error'); } input.focus(); }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('place-order');
  $('order-error').hidden = true;
  form.querySelectorAll('[aria-invalid]').forEach((i) => { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); });
  button.disabled = true;
  button.textContent = 'Sending…';
  try {
    if (delivering()) {
      if (!place) await checkAddress();
    }
    const r = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), items: qty, shown: current().total }) });
    const d = await r.json();
    if (!r.ok) return showError(d.error || 'Something went wrong. Please try again.', d.field);
    $('done-number').textContent = d.number;
    if (d.summary) {
      const when = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
      $('done-summary').textContent = `${d.summary}. ${d.method === 'delivery' ? 'Delivery' : 'Pickup'} on ${when}. ${money(d.total)}, paid at ${d.method} by cash, Apple Pay or Venmo.`;
    }
    $('done-contact').textContent = `Expect a call, text or email to agree on a time. We have ${typed('phone')} and ${typed('email')}.`;
    $('done-get').textContent = d.method === 'delivery' ? 'Kyle brings it to your address.' : "Pick it up at Kyle's kitchen on Rustic Rd in Ardmore.";
    try { localStorage.setItem('kb_ordered', '1'); } catch {}
    form.hidden = $('order-head').hidden = true;
    document.body.classList.remove('ordering');
    $('order-done').hidden = false;
    $('order-done').focus();
    scrollTo(0, 0);
  } catch {
    showError("We couldn't reach the server. Check your connection and try again.");
  } finally {
    button.disabled = false;
    button.textContent = 'Place order';
  }
});
