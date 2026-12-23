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
  if (!rows.length) $('list').append(el('p', orders.length ? 'No orders match.' : 'No orders yet.', 'empty'));
}

function card(o) {
  const open = OPEN.includes(o.status);
  const a = el('article', null, open ? '' : 'closed');
  const head = el('div', null, 'head');
  const pick = el('select');
  pick.setAttribute('aria-label', `Status of ${o.number}`);
  for (const [k, v] of Object.entries(LABEL)) pick.append(new Option(v, k, false, k === o.status));
  pick.onchange = async () => {
    pick.disabled = true;
    try { await api('/admin/api/status', { id: o.id, status: pick.value }); await load(); } catch (e) { pick.value = o.status; pick.disabled = false; notice(e.message || "Couldn't save that. Try again."); }
  };
  head.append(el('h2', o.name), el('span', o.number, 'meta'), pick);
  const late = open && o.date < today;
  const due = el('p', `${o.method === 'delivery' ? 'Deliver' : 'Pickup'} ${day(o.date)}${late ? ' (past due)' : o.date === today ? ' (today)' : ''}`, late ? 'late' : '');
  const contact = el('p');
  contact.append(link('mailto:' + encodeURIComponent(o.email).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(`Your Kyle's Bakes order ${o.number}`), o.email), ' · ', link('tel:' + o.phone.replace(/[^\d+]/g, ''), o.phone));
  a.append(head, el('p', `${o.summary} · ${CATALOG.money(o.total)}${o.delivery ? ` (includes ${CATALOG.money(o.delivery)} delivery)` : o.delivery === null ? ' plus delivery: agree the price with them' : ''}`, 'what'), due);
  if (o.address) { const where = el('p'); where.append(link('https://maps.google.com/?q=' + encodeURIComponent(o.address), o.address), o.minutes ? ` · ${CATALOG.drive(o.minutes)}` : ''); a.append(where); }
  a.append(contact);
  if (o.notes) a.append(el('p', o.notes, 'notes'));
  const last = o.history.at(-1);
  a.append(el('p', `Ordered ${time(o.at)}${last ? ` · ${LABEL[last.status]} by ${last.by} ${time(last.at)}` : ''}`, 'meta'));
  return a;
}

async function load() {
  const d = await api('/admin/api/orders');
  ({ orders, today, mail, pushKey } = d);
  $('who').textContent = `Signed in as ${d.user}`;
  mailNotice();
  render();
  showPhone(pushKey);
}
$('q').addEventListener('input', render);
$('logout').onclick = async () => { try { await removeDevice(); await api('/admin/logout', {}); location.reload(); } catch (e) { notice("Couldn't sign out. Try again."); } };
const refresh = () => load().catch(() => notice("Couldn't load orders. Check your connection."));
refresh();
// Pick up new orders when returning to the tab, unless a status menu is in use.
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.activeElement?.tagName !== 'SELECT') refresh(); });
