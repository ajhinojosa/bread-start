// All order text is written with textContent, so nothing a customer types is parsed as HTML.
const $ = (id) => document.getElementById(id);
const LABEL = { new: 'New', confirmed: 'Confirmed', ready: 'Ready', done: 'Done', canceled: 'Canceled' };
const OPEN = ['new', 'confirmed', 'ready'];
const FILTERS = { open: 'Open', ...LABEL, all: 'All' };
let orders = [], today = '', filter = 'open', mail = 'on', pushKey = '';

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const time = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' });
const link = (href, text) => { const a = el('a', text); a.href = href; return a; };
const matches = (o, f) => f === 'all' || (f === 'open' ? OPEN.includes(o.status) : o.status === f);

function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
function mailNotice() {
  notice(mail === 'off' ? "Email is off, so customers don't get a confirmation. Contact them after each order." : mail === 'failing' ? 'The last order email failed to send. Check for new orders here.' : '');
}

async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { location.reload(); throw new Error('Please sign in again.'); }
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
}

function render() {
  $('chips').replaceChildren(...Object.entries(FILTERS).map(([k, label]) => {
    const b = el('button', `${label} ${orders.filter((o) => matches(o, k)).length}`);
    b.type = 'button';
    b.className = k === filter ? 'chip on' : 'chip';
    b.setAttribute('aria-pressed', k === filter);
    b.onclick = () => { filter = k; render(); [...$('chips').children].find((c) => c.getAttribute('aria-pressed') === 'true').focus(); };
    return b;
  }));
  const q = $('q').value.trim().toLowerCase();
  const rows = orders.filter((o) => matches(o, filter) && (!q || ['number', 'name', 'email', 'phone', 'address', 'notes', 'summary'].some((k) => String(o[k] || '').toLowerCase().includes(q))));
  // Open work is sorted by when it is due; everything else newest first.
  rows.sort((a, b) => (filter === 'open' || OPEN.includes(filter) ? a.date.localeCompare(b.date) || a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
  $('count').textContent = rows.length === 1 ? '1 order' : `${rows.length} orders`;
  $('list').replaceChildren(...rows.map(card));
  if (!rows.length) $('list').append(empty(q));
}

function empty(q) {
  const box = el('div', null, 'empty');
  const act = (text, onclick) => { const b = el('button', text, 'btn ghost sm'); b.type = 'button'; b.onclick = onclick; box.append(b); };
  if (q) {
    box.append(el('h2', 'Nothing matches that search'), el('p', filter === 'all' ? 'Try part of a name, phone number or order number.' : `You are only looking at ${FILTERS[filter].toLowerCase()} orders.`));
    act(filter === 'all' ? 'Clear search' : 'Search all orders', () => { if (filter === 'all') $('q').value = ''; filter = 'all'; render(); $('q').focus(); });
  } else if (filter === 'open' || !orders.length) {
    box.append(el('h2', orders.length ? 'No open orders' : 'No orders yet'), el('p', 'New orders land here, soonest due first. Share the order page to bring some in.'));
    act('Share the order page', async () => {
      const url = location.origin + '/order';
      try {
        if (navigator.share) await navigator.share({ title: "Kyle's Bakes", url });
        else { await navigator.clipboard.writeText(url); box.querySelector('button').textContent = 'Link copied'; }
      } catch (e) { if (e.name !== 'AbortError') notice(`Couldn't share it. The address is ${url}`); }
    });
  } else box.append(el('h2', `No ${FILTERS[filter].toLowerCase()} orders`), el('p', { new: 'Orders nobody has contacted yet show here.', confirmed: 'Orders with a time agreed show here.', ready: 'Orders baked and waiting show here.', done: 'Orders handed over and paid show here.', canceled: 'Canceled orders stay on record here.' }[filter] || ''));
  return box;
}
// What to do next, said on the practice order only.
const COACH = { new: 'With a real order, call, text or email the customer now to agree on a time. Then change New to Confirmed, at the top of this order.', confirmed: "You've agreed on a time. When the bread is baked, change this to Ready.", ready: "Baked and waiting. When it's handed over and paid, change this to Done. This practice order then disappears." };

function card(o) {
  const open = OPEN.includes(o.status);
  const a = el('article', null, open ? (o.practice ? 'practice' : '') : 'closed');
  a.dataset.id = o.id;
  const head = el('div', null, 'head');
  const pick = el('select');
  pick.setAttribute('aria-label', `Status of ${o.number}`);
  for (const [k, v] of Object.entries(LABEL)) pick.append(new Option(v, k, false, k === o.status));
  pick.onchange = async () => {
    pick.disabled = true;
    try { await api('/admin/api/status', { id: o.id, status: pick.value }); await load(); if (o.practice) (document.querySelector('.practice select') || $('q')).focus(); } catch (e) { pick.value = o.status; pick.disabled = false; notice(e.message || "Couldn't save that. Try again."); }
  };
  head.append(el('h2', o.name), el('span', o.number, 'meta'), pick);
  if (o.practice) {
    a.append(head, el('p', `${o.summary} · ${CATALOG.money(o.total)}`, 'what'), el('p', `Pickup ${day(o.date)}`), el('p', COACH[o.status], 'coach'));
    return a;
  }
  const late = open && o.date < today;
  const due = el('p', `${o.method === 'delivery' ? 'Deliver' : 'Pickup'} ${day(o.date)}${late ? ' (past due)' : o.date === today ? ' (today)' : ''}`, late ? 'late' : '');
  const contact = el('p');
  contact.append(link('mailto:' + encodeURIComponent(o.email).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(`Your Kyle's Bakes order ${o.number}`), o.email), ' · ', link('tel:' + o.phone.replace(/[^\d+]/g, ''), o.phone));
  a.append(head, el('p', `${o.summary} · ${CATALOG.money(o.total)}${o.delivery ? ` (includes ${CATALOG.money(o.delivery)} delivery)` : o.waived ? ` (${CATALOG.money(o.waived)} delivery waived by ${o.waivedBy})` : o.delivery === null ? ' plus delivery: agree the price with them' : ''}`, 'what'), due);
  if (open && (o.delivery || o.waived)) {
    const b = el('button', o.waived ? `Charge the ${CATALOG.money(o.waived)} delivery fee again` : `Waive the ${CATALOG.money(o.delivery)} delivery fee`, 'btn ghost sm waive');
    b.type = 'button';
    b.setAttribute('aria-label', `${b.textContent}, ${o.number}`);
    b.onclick = async () => {
      b.disabled = true;
      try { await api('/admin/api/waive', { id: o.id, waived: !o.waived }); await load(); document.querySelector(`[data-id="${o.id}"] .waive`)?.focus(); } catch (e) { b.disabled = false; notice(e.message || "Couldn't save that. Try again."); }
    };
    a.append(b);
  }
  if (o.address) { const where = el('p'); if (o.method === 'pickup') where.append('Customer address: '); where.append(link('https://maps.google.com/?q=' + encodeURIComponent(o.address), o.address), o.minutes ? ` · ${CATALOG.drive(o.minutes)}` : ''); a.append(where); }
  a.append(contact);
  if (o.notes) a.append(el('p', o.notes, 'notes'));
  const last = o.history.at(-1);
  a.append(el('p', `Ordered ${time(o.at)}${last ? ` · ${LABEL[last.status]} by ${last.by} ${time(last.at)}` : ''}`, 'meta'));
  return a;
}

async function load() {
  const d = await api('/admin/api/orders');
  ({ orders, today, mail, pushKey } = d);
  if (location.hash === '#setup' && d.setup.hidden) { await api('/admin/api/setup', { hidden: false }); d.setup.hidden = false; }
  $('who').textContent = `Signed in as ${d.user}`;
  mailNotice();
  render();
  showSetup(d.setup, orders.some((o) => OPEN.includes(o.status)));
  await showPhone(pushKey);
}
$('q').addEventListener('input', render);
$('logout').onclick = async () => { try { await removeDevice(); await api('/admin/logout', {}); location.reload(); } catch (e) { notice("Couldn't sign out. Try again."); } };
const refresh = () => load().catch(() => notice("Couldn't load orders. Check your connection."));
refresh();
// Pick up new orders when returning to the tab, unless a status menu is in use.
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.activeElement?.tagName !== 'SELECT') refresh(); });
addEventListener('hashchange', refresh);
