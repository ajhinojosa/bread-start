// The menu editor at /admin/menu. Edits stay in `draft` until Save, so nothing half-finished reaches customers.
const { SECTIONS, PICS } = window.CATALOG;
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
let saved, draft, wrong = -1;
const opened = new Set(); // items whose details are showing
const data = (m) => JSON.stringify(m, (k, v) => (v === null || typeof v === 'number' ? String(v ?? '') : v)); // "10" and 10 are the same price here
const dirty = () => data(draft) !== data(saved);

function state(text, bad) { $('state').textContent = text; $('state').className = bad ? 'bad' : ''; }
function changed() {
  const d = dirty();
  $('save').disabled = $('discard').disabled = !d;
  state(d ? 'You have unsaved changes.' : '');
}

function field(label, obj, key, { cash, rows, hint, max = 140 } = {}) {
  const l = el('label', label, cash ? 'cash' : ''), input = el(rows ? 'textarea' : 'input');
  if (rows) input.rows = rows; else input.type = 'text';
  input.value = obj[key] ?? '';
  input.maxLength = cash ? 9 : max;
  if (cash) { input.inputMode = 'decimal'; input.setAttribute('aria-label', label); }
  if (hint) input.placeholder = hint;
  input.oninput = () => { obj[key] = input.value; changed(); };
  if (cash) { const s = el('span', '$'); s.append(input); l.append(s); } else l.append(input);
  return l;
}
function check(label, obj) {
  const l = el('label', null, 'check'), box = el('input');
  box.type = 'checkbox';
  box.checked = obj.on;
  box.onchange = () => { obj.on = box.checked; l.closest('.mi')?.classList.toggle('off', !obj.on); changed(); };
  l.append(box, label);
  return l;
}
function button(text, cls, onclick) { const b = el('button', text, cls); b.type = 'button'; b.onclick = onclick; return b; }
const redraw = () => { draw(); changed(); };

function card(item) {
  const at = draft.items.indexOf(item), shared = SECTIONS[item.group].shared;
  const a = el('article', null, 'mi' + (item.on ? '' : ' off') + (at === wrong ? ' wrong' : ''));
  a.dataset.at = at;
  const top = el('div', null, 'menu-form');
  if (item.pic) top.append(Object.assign(el('img', null, 'thumb'), { src: `/img/item-${item.pic}.svg`, alt: '' }));
  top.append(field('Name', item, 'name', { max: 60 }));
  const prices = [field(shared ? 'Own price' : 'Price', item, 'price', { cash: true }), field(shared ? 'Own five for' : 'Five for', item, 'five', { cash: true })];
  if (!shared) top.append(...prices);
  const row = el('div', null, 'row');
  const more = button(opened.has(item) ? 'Less' : 'More', 'link end', () => { opened.has(item) ? opened.delete(item) : opened.add(item); draw(); document.querySelector(`[data-at="${at}"] .link`).focus(); });
  more.setAttribute('aria-expanded', opened.has(item));
  more.setAttribute('aria-label', `${more.textContent} about ${item.name || 'this item'}`);
  row.append(check('On the menu', item), more);
  a.append(top, row);
  if (!opened.has(item)) return a;

  const box = el('div', null, 'more');
  box.append(field('Description', item, 'note'));
  if (shared) {
    const own = el('div', null, 'menu-form');
    own.append(...prices, el('p', 'Leave blank to use the price for all loaves. A loaf with its own price does not count toward the shared five.', 'hint'));
    box.append(own);
  }
  const pics = el('fieldset', null, 'pics');
  pics.append(el('legend', 'Picture'));
  for (const pic of ['', ...PICS]) {
    const b = button(pic ? null : 'None', '', () => { item.pic = pic; redraw(); });
    if (pic) b.append(Object.assign(el('img', null, 'thumb'), { src: `/img/item-${pic}.svg`, alt: pic }));
    b.setAttribute('aria-pressed', item.pic === pic);
    pics.append(b);
  }
  box.append(pics,
    field('Ingredients, only if different from the rest of this section', item, 'ingredients', { rows: 2, max: 500 }),
    field('Allergens, only if different', item, 'contains', { hint: 'wheat, milk', max: 200 }));
  const acts = el('div', null, 'row');
  const mates = draft.items.filter((i) => i.group === item.group), before = mates[mates.indexOf(item) - 1];
  if (before) acts.append(button('Move up', 'link', () => { const b = draft.items.indexOf(before); draft.items[at] = before; draft.items[b] = item; wrong = -1; redraw(); }));
  acts.append(button('Remove', 'link warn end', () => { draft.items.splice(at, 1); wrong = -1; redraw(); }));
  box.append(acts);
  a.append(box);
  return a;
}

function section(key) {
  const s = SECTIONS[key], g = draft.groups[key], box = el('section', null, 'sect');
  box.append(el('h2', s.name));
  if (s.shared) {
    const p = el('div', null, 'group-price menu-form');
    p.append(field('Price each', g, 'price', { cash: true }), field('Five for', g, 'five', { cash: true }), el('p', 'For every loaf below. Any mix counts toward five.'));
    box.append(p);
  }
  box.append(...draft.items.filter((i) => i.group === key).map(card));
  box.append(button('Add an item', 'btn ghost sm', () => {
    const item = { id: '', group: key, name: '', note: '', pic: { loaves: 'round', pizza: 'pizza-12' }[key] || '', price: '', five: '', on: true, ingredients: '', contains: '' };
    draft.items.push(item);
    opened.add(item);
    redraw();
    document.querySelector(`[data-at="${draft.items.length - 1}"] input`).focus();
  }));
  const label = el('div', null, 'more');
  label.append(field('Ingredients for this section', g, 'ingredients', { rows: 2, max: 500 }), field('Allergens for this section', g, 'contains', { max: 200 }));
  box.append(label);
  return box;
}

function draw() {
  const d = draft.delivery, box = el('section', null, 'sect'), form = el('div', null, 'group-price menu-form');
  form.append(check('Offer delivery', d), el('p', 'Price by driving time from the kitchen. Customers see theirs when they enter an address.'),
    ...d.tiers.map((t) => field(`Within ${t.minutes} min`, t, 'fee', { cash: true })),
    el('p', 'Use 0 for free. Leave the longest drives blank if you do not go that far. If all five are blank, customers can only choose pickup.'),
    field('Free over', d, 'freeOver', { cash: true }), field('Where you deliver', d, 'area', { max: 160 }));
  box.id = 'delivery';
  box.append(el('h2', 'Delivery'), form);
  $('menu').replaceChildren(...Object.keys(SECTIONS).map(section), box);
}

function use(menu) {
  saved = menu;
  draft = structuredClone(menu);
  wrong = -1;
  opened.clear();
  draw();
  changed();
  if (menu.by) state(`Last saved by ${menu.by}, ${new Date(menu.at).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })}`);
}

async function api(body) {
  const r = await fetch('/admin/api/menu', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json();
  if (r.status === 401) throw Object.assign(new Error('You were signed out. Open Orders in a new tab, sign in, then save again.'), { signedOut: true });
  if (!r.ok) throw Object.assign(new Error(d.error), { item: d.item });
  return d;
}
$('save').onclick = async () => {
  $('save').disabled = $('discard').disabled = true;
  state('Saving…');
  try {
    use((await api(draft)).menu);
    state('Saved. The site is up to date.');
  } catch (e) {
    wrong = e.item ?? -1;
    if (wrong >= 0) { opened.add(draft.items[wrong]); draw(); document.querySelector('.wrong').scrollIntoView({ block: 'center' }); }
    $('save').disabled = $('discard').disabled = false;
    state(e instanceof TypeError ? "Couldn't reach the server. Your changes are still here." : e.message, true);
  }
};
$('discard').onclick = () => use(saved);
addEventListener('beforeunload', (e) => { if (draft && dirty()) e.preventDefault(); });
api().then((d) => { $('who').textContent = `Signed in as ${d.user}`; use(d.menu); if (location.hash === '#delivery') $('delivery').scrollIntoView(); }).catch((e) => (e.signedOut ? location.reload() : state("Couldn't load the menu. Check your connection and reload.", true)));
