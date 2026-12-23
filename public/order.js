const { GROUPS, ITEMS, MAX_EACH, priceOrder } = window.CATALOG;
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
  if (g.bundle) head.append(el('p', `$${g.price} each, ${g.bundle.count} for $${g.bundle.price}`, 'deal'));
  box.append(el('legend', g.name, 'sr'), head);
  for (const item of ITEMS.filter((i) => i.group === key)) {
    const row = el('div', null, 'item');
    const words = el('div');
    if (item.img) { row.classList.add('has-thumb'); row.append(Object.assign(el('img', null, 'thumb'), { src: item.img, alt: '', width: 64, height: 64 })); }
    const name = el('h3', item.name);
    if (item.price) name.append(el('b', `$${item.price}${item.bundle ? `, ${item.bundle.count} for $${item.bundle.price}` : ''}`));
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

// One short line about the best deal within reach.
function nudge({ nearly, saved, total }) {
  if (!total) return 'Add something to get started.';
  if (nearly) return nearly.extra ? `Add a fifth ${nearly.unit} for just $${nearly.extra}.` : `Add a fifth ${nearly.unit} at no extra cost.`;
  return saved ? `You save $${saved} with the five-for price.` : '';
}

let last = 0;
function refresh() {
  const order = priceOrder(qty);
  for (const [id, x] of Object.entries(inputs)) {
    x.input.value = qty[id];
    x.less.disabled = qty[id] === 0;
    x.more.disabled = qty[id] === MAX_EACH;
    x.row.classList.toggle('on', qty[id] > 0);
  }
  const total = $('total');
  total.textContent = '$' + order.total;
  if (order.total !== last) { total.classList.remove('tick'); void total.offsetWidth; total.classList.add('tick'); last = order.total; }
  $('nudge').textContent = nudge(order);
  $('lines').replaceChildren(...order.lines.map((l) => el('li', `${l.qty} x ${l.name}`)));
}

function method() {
  const delivery = form.elements.method.value === 'delivery';
  $('address-field').hidden = !delivery;
  $('date-label').textContent = delivery ? 'Delivery date' : 'Pickup date';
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
  const input = field === 'items' ? Object.values(inputs)[0].more : field && $(field);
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
    const r = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), items: qty }) });
    const d = await r.json();
    if (!r.ok) return showError(d.error || 'Something went wrong. Please try again.', d.field);
    $('done-number').textContent = d.number;
    if (d.summary) {
      const when = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
      $('done-summary').textContent = `${d.summary}. ${d.method === 'delivery' ? 'Delivery' : 'Pickup'} on ${when}. $${d.total}, paid at ${d.method}.`;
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
