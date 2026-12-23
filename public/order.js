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
let place = null, checking = null, checked = '';
const current = () => priceOrder(qty, delivering() ? place?.fee ?? null : 0);
const say = (text, bad) => { $('drive').textContent = text; $('drive').className = bad ? 'drive bad' : 'drive'; };
function checkAddress() {
  const address = $('address').value.trim();
  if (address === checked) return checking;
  checked = address;
  place = null;
  refresh();
  if (address.length < 5) { say(''); return (checking = null); }
  say('Checking the drive…');
  return (checking = (async () => {
    let p = { found: false, fee: null };
    try {
      const r = await fetch('/api/delivery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address }) });
      if (r.ok) p = await r.json();
    } catch {}
    if (address !== checked) return; // they typed a different one meanwhile
    place = p;
    if (p.out) say(`${p.matched} is outside our delivery area. Please choose pickup.`, true);
    else if (!p.found) say("We couldn't find that address on the map. You can still order, and Kyle will confirm the delivery price.");
    else say(`${p.matched}${p.minutes ? `, ${window.CATALOG.drive(p.minutes)}` : ''}. ${p.fee === null ? 'Kyle will confirm the delivery price.' : `Delivery is ${p.fee ? money(p.fee) : 'free'}.`}`);
    refresh();
  })());
}
$('address').addEventListener('change', checkAddress);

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
  if (lines.length && delivering()) lines.push(el('li', order.delivery ? `Delivery ${money(order.delivery)}` : order.delivery === 0 ? 'Free delivery' : place ? 'Delivery: Kyle will confirm' : 'Delivery: enter your address'));
  $('lines').replaceChildren(...lines);
}

function method() {
  const delivery = delivering();
  $('address-field').hidden = !delivery;
  $('date-label').textContent = delivery ? 'Delivery date' : 'Pickup date';
  refresh();
}
form.addEventListener('change', method);

const wanted = new URLSearchParams(location.search).get('add');
if (Object.hasOwn(inputs, wanted || '')) qty[wanted] = 1;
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
    if (delivering()) await checkAddress();
    const r = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), items: qty, shown: current().total }) });
    const d = await r.json();
    if (!r.ok) return showError(d.error || 'Something went wrong. Please try again.', d.field);
    $('done-number').textContent = d.number;
    if (d.summary) {
      const when = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
      $('done-summary').textContent = `${d.summary}. ${d.method === 'delivery' ? 'Delivery' : 'Pickup'} on ${when}. ${money(d.total)}${d.delivery === null ? ' plus delivery' : ''}, paid at ${d.method}.`;
    }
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
