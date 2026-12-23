// Kyle's Bakes: static site, order intake, and the /admin order book. One dependency: web-push.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpushModule = require('web-push');
const webpush = webpushModule.default || webpushModule;
const { MAX_EACH, drive, money } = require('./public/catalog.js');
const Menu = require('./menu.js');
const { locate, quote } = require('./delivery.js');
const { suggest } = require('./addresses.js');

const env = process.env;
const PORT = env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const VIEWS = path.join(__dirname, 'views');
const DATA_DIR = env.DATA_DIR || path.join(__dirname, 'data');
const DB = path.join(DATA_DIR, 'orders.jsonl');
const DEVICES = path.join(DATA_DIR, 'devices.json');
const TZ = 'America/Chicago';
const SITE = env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${PORT}`);
const SECURE = SITE.startsWith('https:');
const RESEND_API_KEY = env.RESEND_API_KEY || '';
const RESEND_URL = env.RESEND_URL || 'https://api.resend.com/emails';
const MAIL_FROM = env.MAIL_FROM || '';
const NOTIFY_TO = (env.NOTIFY_TO || '').split(',').map((s) => s.trim()).filter(Boolean);
// Oklahoma law (2 O.S. 5-4.3) needs the producer's name, phone and address on the page that sells the food.
// PRODUCER_INFO holds that text, or the state registration number that can stand in for it on labels.
const PRODUCER_INFO = env.PRODUCER_INFO || '';
const mailReady = !!(RESEND_API_KEY && MAIL_FROM && NOTIFY_TO.length);
const VAPID_PUBLIC_KEY = env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = env.VAPID_PRIVATE_KEY || '';
const pushReady = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
if (pushReady) webpush.setVapidDetails(env.VAPID_SUBJECT || 'https://kylesbakes.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const SESSION_SECRET = env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMINS = { aj: { name: 'AJ', password: env.ADMIN_AJ_PASSWORD || '' }, kyle: { name: 'Kyle', password: env.ADMIN_KYLE_PASSWORD || '' } };
fs.mkdirSync(DATA_DIR, { recursive: true });
const store = Menu.open(DATA_DIR);

const STATUSES = ['new', 'confirmed', 'ready', 'done', 'canceled'];
const MAX_DAYS_OUT = 90;

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
};

// ---------- small helpers ----------
const buckets = { suggest: new Map(), submit: new Map(), login: new Map(), quote: new Map() };
const WINDOW = { suggest: 10 * 60000, submit: 10 * 60000, login: 15 * 60000, quote: 10 * 60000 };
const LIMIT = { suggest: 600, submit: 5, login: 10, quote: 40 };
function recent(kind, ip) {
  const now = Date.now();
  const list = (buckets[kind].get(ip) || []).filter((t) => now - t < WINDOW[kind]);
  buckets[kind].set(ip, list);
  return list;
}
const hit = (kind, ip) => recent(kind, ip).push(Date.now());
const over = (kind, ip) => recent(kind, ip).length >= LIMIT[kind];
setInterval(() => {
  for (const kind of Object.keys(buckets)) for (const ip of buckets[kind].keys()) if (!recent(kind, ip).length) buckets[kind].delete(ip);
}, 5 * 60000).unref();

// Railway's edge sets X-Real-IP. X-Forwarded-For is client-controlled, so it is never used.
const clientIp = (req) => String(req.headers['x-real-ip'] || req.socket.remoteAddress || '').trim();

function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, ...SECURITY, ...extra });
  res.end(body);
}
const json = (res, code, obj, extra = {}) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store', ...extra });

function readBody(req, max = 20000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// JSON bodies only: another site cannot send this content type without a CORS preflight, which is never granted.
async function readJson(req, max) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return null;
  try {
    const d = JSON.parse(await readBody(req, max));
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  } catch { return null; }
}

const dayIn = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + offset * 864e5));
const prettyDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

// ---------- orders: an append-only log of new orders and status changes ----------
function readOrders() {
  if (!fs.existsSync(DB)) return [];
  const orders = new Map();
  for (const line of fs.readFileSync(DB, 'utf8').split('\n')) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch { console.error('skipped an unreadable line in orders.jsonl'); continue; }
    if (e.kind === 'order') orders.set(e.order.id, { ...e.order, summary: e.order.summary || `${e.order.count} x ${e.order.item}`, status: 'new', history: [] }); // the first orders had one item and no summary
    else if (e.kind === 'status' && orders.has(e.id)) {
      const o = orders.get(e.id);
      o.status = e.status;
      o.history.push({ at: e.at, by: e.by, status: e.status });
    } else if (e.kind === 'waive' && orders.has(e.id)) orders.get(e.id).waivedBy = e.waived ? e.by : '';
  }
  // A waived fee comes off the total everywhere, and `waived` keeps what it was so it can be put back.
  return [...orders.values()].map((o) => (o.waivedBy && o.delivery ? { ...o, waived: o.delivery, delivery: 0, total: Math.round((o.total - o.delivery) * 100) / 100 } : o));
}
// First-run steps under Orders. setup.json holds only choices; whether a step is done is worked out from real data where it can be.
const SETUP = path.join(DATA_DIR, 'setup.json');
function readSetup() {
  try { return JSON.parse(fs.readFileSync(SETUP, 'utf8')); } catch { return {}; }
}
function setupFor(user, orders) {
  const s = readSetup(), { delivery } = store.menu;
  return {
    hidden: !!s[`hidden-${user}`],
    done: {
      ...(pushReady ? { alerts: readDevices().some((d) => d.user === user) } : {}),
      menu: !!s.menu,
      delivery: !delivery.on || delivery.tiers.some((t) => t.fee !== null),
      practice: orders.some((o) => o.practice === user && CLOSED.includes(o.status)),
    },
  };
}
// Practice orders belong to one person and disappear once finished.
const CLOSED = ['done', 'canceled'];
const visibleTo = (user, orders) => orders.filter((o) => !o.practice || (o.practice === user && !CLOSED.includes(o.status)));
const append = (event) => fs.appendFileSync(DB, JSON.stringify(event) + '\n');

async function parseOrder(d) {
  const text = (k, max) => (typeof d[k] === 'string' ? d[k].trim().slice(0, max) : '');
  const fail = (field, error) => ({ field, error });
  const picked = d.items && typeof d.items === 'object' ? d.items : {};
  const { ITEMS, DELIVERY } = store.shop;
  const qty = {};
  for (const { id } of ITEMS) {
    const n = Object.hasOwn(picked, id) ? Number(picked[id]) : 0;
    if (!Number.isInteger(n) || n < 0 || n > MAX_EACH) return fail('items', `Please choose up to ${MAX_EACH} of each item.`);
    qty[id] = n;
  }
  // An item we no longer sell means a stale page: say so instead of quietly dropping it from the order.
  if (Object.keys(picked).some((id) => !Object.hasOwn(qty, id))) return fail('items', 'Our menu just changed. Please refresh the page and order again.');
  if (!Object.values(qty).some(Boolean)) return fail('items', 'Please add something to your order.');
  if (!['delivery', 'pickup'].includes(d.method)) return fail('method', 'Please choose delivery or pickup.');
  if (d.method === 'delivery' && !DELIVERY.on) return fail('method', "We're not delivering right now. Please refresh the page and choose pickup.");
  const name = text('name', 120).replace(/\s+/g, ' ');
  if (!name) return fail('name', 'Please enter your name.');
  const email = text('email', 200);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return fail('email', 'Please enter a valid email.');
  const phone = text('phone', 40);
  if (phone.replace(/\D/g, '').length < 10) return fail('phone', 'Please enter a phone number with area code.');
  const address = text('address', 300); // optional for pickup
  if (d.method === 'delivery' && address.length < 5) return fail('address', 'Please enter the delivery address.');
  const date = text('date', 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return fail('date', 'Please choose a date.');
  if (date < dayIn(1) || date > dayIn(MAX_DAYS_OUT)) return fail('date', `Please choose a date from tomorrow up to ${MAX_DAYS_OUT} days out.`);
  const place = d.method === 'delivery' ? quote(await locate(address), DELIVERY.tiers) : { fee: 0 };
  if (place.down) return fail('address', "We couldn't check that address just now. Please try again in a minute, or choose pickup.");
  if (d.method === 'delivery' && !place.found) return fail('address', "We couldn't find that address, so we can't price the delivery. Please check it, or choose pickup.");
  if (place.out) return fail('address', "Sorry, Kyle can't deliver that far. You can still choose pickup.");
  const { lines, total, delivery } = store.shop.priceOrder(qty, place.fee);
  // Never charge a price the customer did not see.
  if (typeof d.shown === 'number' && d.shown !== total) return fail('items', 'Our prices just changed. Please refresh the page and order again.');
  return { order: {
    id: crypto.randomUUID(), number: 'KB-' + crypto.randomBytes(3).toString('hex').toUpperCase(), at: new Date().toISOString(),
    lines, summary: lines.map((l) => `${l.qty} x ${l.name}`).join(', '), total, delivery, minutes: place.minutes ?? null, method: d.method, date, name, email, phone, address, notes: text('notes', 1000),
  } };
}

// ---------- email (Resend) ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let mailError = '';
async function sendMail(msg) {
  if (!mailReady) return console.log('mail skipped (not set up):', msg.subject);
  try {
    const r = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, ...msg }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    mailError = '';
  } catch (e) {
    mailError = new Date().toISOString();
    console.error('mail failed:', e.message);
  }
}

function emailShell(title, body) {
  const font = "font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#F6F0E6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F0E6"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="${font};font-weight:800;font-size:22px;color:#241A16;padding:0 4px 14px">Kyle's <span style="color:#A3342A">Bakes</span></td></tr>
<tr><td style="${font};background:#FCF9F4;border:1px solid #DBCFC1;border-radius:8px;padding:28px;color:#241A16;font-size:16px;line-height:1.6"><h1 style="margin:0 0 16px;font-size:24px;line-height:1.2">${esc(title)}</h1>${body}</td></tr>
<tr><td style="${font};color:#5E524B;font-size:13px;padding:14px 4px">Kyle's Bakes, Ardmore, Oklahoma</td></tr>
</table></td></tr></table></body></html>`;
}
const table = (rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map(([k, v]) => `<tr><td style="padding:8px 12px 8px 0;border-top:1px solid #DBCFC1;color:#5E524B;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:8px 0;border-top:1px solid #DBCFC1;white-space:pre-wrap;word-break:break-word">${esc(v)}</td></tr>`).join('')}</table>`;
const plain = (rows) => rows.map(([k, v]) => `${k}: ${v}`).join('\n');
const summary = (o) => [['Order', o.number], ['Items', o.lines.map((l) => `${l.qty} x ${l.name}`).join('\n')], ...(o.method === 'delivery' ? [['Delivery fee', o.delivery ? money(o.delivery) : 'Free']] : []), ['Total', money(o.total)], ['Payment', `Cash, Apple Pay or Venmo at ${o.method}`], [o.method === 'delivery' ? 'Delivery' : 'Pickup', prettyDay(o.date)]];

function alertOwners(o) {
  const rows = [...summary(o), ['Name', o.name], ['Email', o.email], ['Phone', o.phone], ...(o.address ? [['Address', o.address + (o.minutes ? ` (${drive(o.minutes)})` : '')]] : []), ...(o.notes ? [['Notes', o.notes]] : [])];
  return sendMail({
    to: NOTIFY_TO, reply_to: o.email,
    subject: `New order ${o.number} from ${o.name.slice(0, 60)}: ${money(o.total)}`,
    html: emailShell(`New order from ${o.name}`, `<p style="margin:0 0 16px">Reply to this email to write back to them directly.</p>${table(rows)}<p style="margin:22px 0 0"><a href="${SITE}/admin" style="display:inline-block;background:#A3342A;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:4px">Open the order book</a></p>`),
    text: `New order. Reply to write back directly.\n\n${plain(rows)}\n\nOrder book: ${SITE}/admin`,
  });
}

let confirmSent = []; // cap on customer emails, so the form cannot be used to flood strangers
function confirmCustomer(o) {
  const now = Date.now();
  confirmSent = confirmSent.filter((t) => now - t < 3600000);
  if (confirmSent.length >= 30) return console.log('confirmation cap reached, skipping', o.number);
  confirmSent.push(now);
  // Nothing the visitor typed is echoed except a plain first name, so this cannot carry spam.
  const word = o.name.split(' ')[0];
  const first = /^[\p{L}'’-]{1,30}$/u.test(word) ? word : 'there';
  const next = `We'll be in touch to confirm the ${o.method} time${o.method === 'pickup' ? ' and share the pickup address' : ''}. Questions or changes? Just reply to this email.`;
  return sendMail({
    to: [o.email], reply_to: NOTIFY_TO[0],
    subject: `We got your order (${o.number})`,
    html: emailShell(`Thanks, ${first}! We got your order.`, `${table(summary(o))}<p style="margin:18px 0 0">${esc(next)}</p>`),
    text: `Thanks, ${first}! We got your order.\n\n${plain(summary(o))}\n\n${next}`,
  });
}

// ---------- phone notifications (web push) ----------
// devices.json: [{ user, endpoint, keys }]. One entry per phone or browser that turned notifications on.
function readDevices() {
  if (!fs.existsSync(DEVICES)) return [];
  try { return JSON.parse(fs.readFileSync(DEVICES, 'utf8')); } catch (e) { console.error('devices.json is unreadable:', e.message); return []; }
}
function writeDevices(list) {
  fs.writeFileSync(DEVICES + '.tmp', JSON.stringify(list));
  fs.renameSync(DEVICES + '.tmp', DEVICES);
}
async function pushTo(devices, message) {
  if (!pushReady) return 0;
  const results = await Promise.all(devices.map(async (d) => {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys }, JSON.stringify(message), { TTL: 86400, urgency: 'high', timeout: 10000 });
      return true;
    } catch (e) {
      // 404 and 410 mean the phone removed the app or turned notifications off.
      if (e.statusCode === 404 || e.statusCode === 410) writeDevices(readDevices().filter((x) => x.endpoint !== d.endpoint));
      else console.error('push failed:', d.user, e.statusCode || '', e.message);
      return false;
    }
  }));
  return results.filter(Boolean).length;
}
const pushOrder = (o, devices = readDevices()) => pushTo(devices, { title: `New order from ${o.name.slice(0, 60)}`, body: `${o.summary}. ${money(o.total)}. ${o.method === 'delivery' ? 'Deliver' : 'Pickup'} ${prettyDay(o.date)}.`, tag: o.number });

function parseDevice(d, user) {
  const { endpoint, keys } = d || {};
  const short = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
  if (!short(endpoint, 1000) || !endpoint.startsWith('https://') || !URL.canParse(endpoint) || !short(keys?.p256dh, 300) || !short(keys?.auth, 100)) return null;
  return { user, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

// Tells the order page what delivery to an address costs.
async function handleQuote(req, res) {
  const ip = clientIp(req);
  if (over('quote', ip)) return json(res, 429, { error: 'Too many address checks. Please try again in 10 minutes.' });
  hit('quote', ip);
  const d = await readJson(req);
  const address = typeof d?.address === 'string' ? d.address.trim().slice(0, 300) : '';
  if (address.length < 5) return json(res, 400, { error: 'Please enter the delivery address.' });
  return json(res, 200, quote(await locate(address), store.menu.delivery.tiers));
}

// Real addresses that match what someone has typed so far. Sent as a POST so addresses stay out of access logs.
async function handleSuggest(req, res) {
  const ip = clientIp(req);
  if (over('suggest', ip)) return json(res, 429, { error: 'Too many address checks. Please try again in 10 minutes.' });
  hit('suggest', ip);
  const d = await readJson(req);
  return json(res, 200, { found: typeof d?.q === 'string' ? suggest(d.q).map((s) => s.label) : [] });
}

async function handleOrder(req, res) {
  const ip = clientIp(req);
  if (over('submit', ip)) return json(res, 429, { error: 'Too many orders from this connection. Please try again in 10 minutes.' }, { 'Retry-After': '600' });
  const d = await readJson(req);
  if (!d) return json(res, 400, { error: 'That order could not be read. Please try again.' });
  if (d.website) return json(res, 200, { ok: true, number: 'KB-000000' }); // hidden field filled in: a bot
  const r = await parseOrder(d);
  if (r.error) return json(res, 400, r);
  if (over('submit', ip)) return json(res, 429, { error: 'Too many orders from this connection. Please try again in 10 minutes.' }); // others may have finished during the address lookup
  hit('submit', ip);
  append({ kind: 'order', order: r.order });
  alertOwners(r.order);
  pushOrder(r.order).catch((e) => console.error('push failed:', e.message));
  confirmCustomer(r.order);
  json(res, 200, { ok: true, number: r.order.number, summary: r.order.summary, total: r.order.total, delivery: r.order.delivery, method: r.order.method, date: r.order.date });
}

// ---------- admin ----------
const SESSION_DAYS = 30;
const COOKIE = 'bs_admin';
const cookie = (value, age) => `${COOKIE}=${value}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${SECURE ? '; Secure' : ''}`;
// The sign-in cookie is only sent to /admin. This one just tells the public pages to show the switch; it unlocks nothing.
const SIDE = 'kb_side';
const sideCookie = (age) => `${SIDE}=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${SECURE ? '; Secure' : ''}`;
const showsSwitch = (req) => /(?:^|;\s*)kb_side=1(?:;|$)/.test(String(req.headers.cookie || ''));
const sideSwitch = (admin) => `<nav class="sides" aria-label="Switch between site and admin"><a href="/"${admin ? '' : ' aria-current="true"'}>Public site</a><a href="/admin"${admin ? ' aria-current="true"' : ''}>Admin</a></nav>`;
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
// The password is part of the key, so changing one signs that person out everywhere.
const sign = (user, exp) => crypto.createHmac('sha256', SESSION_SECRET + '\0' + ADMINS[user].password).update(`${user}.${exp}`).digest('hex');
function whoami(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)bs_admin=([a-z]+)\.(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!m || !Object.hasOwn(ADMINS, m[1]) || !ADMINS[m[1]].password || Number(m[2]) < Date.now()) return null;
  return same(m[3], sign(m[1], m[2])) ? m[1] : null;
}

function csv() {
  const cols = ['number', 'at', 'status', 'summary', 'total', 'delivery', 'method', 'date', 'name', 'email', 'phone', 'address', 'notes'];
  const q = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // block spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return [cols.join(','), ...readOrders().filter((o) => !o.practice).map((o) => cols.map((c) => q(o[c])).join(','))].join('\r\n');
}

const PAGES = { '/admin': 'admin.html', '/admin/menu': 'menu.html', '/admin/help': 'help.html' };
// The guide says what is really switched on, not what was on when it was written.
function guideWords() {
  const devices = readDevices();
  const count = Object.entries(ADMINS).map(([id, a]) => { const n = devices.filter((d) => d.user === id).length; return `${a.name}: ${n || 'no'} ${n === 1 ? 'device' : 'devices'}`; }).join(', ');
  const { tiers, freeOver } = store.menu.delivery;
  const priced = tiers.filter((t) => t.fee !== null);
  const prices = priced.map((t) => `${t.fee ? money(t.fee) : 'free'} within ${t.minutes} minutes`).join(', ');
  return {
    MAIL_NOW: !mailReady ? '<strong>Off.</strong> Nobody gets emails yet, so contact each customer yourself.' : mailError ? '<strong>Failing.</strong> The last email did not send. Tell AJ.' : `<strong>On.</strong> Order emails go to ${esc(NOTIFY_TO.join(' and '))}, and the customer gets a confirmation.`,
    PUSH_NOW: !pushReady ? '<strong>Off.</strong>' : `<strong>${devices.length ? 'On' : 'Ready, but no device has them turned on'}.</strong> ${count}.`,
    DELIVERY_NOW: !store.menu.delivery.on ? '<strong>Off.</strong> Customers can only choose pickup.' : priced.length ? `<strong>On.</strong> ${prices[0].toUpperCase() + prices.slice(1)}.${freeOver ? ` Free on orders of ${money(freeOver)} or more.` : ''}` : '<strong>Not offered yet.</strong> Enter delivery prices under Menu, and customers can choose it.',
    REPLIES_TO: esc(NOTIFY_TO[0] || 'you'),
  };
}

async function handleAdmin(req, res, p) {
  const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  const session = (id) => { const exp = String(Date.now() + SESSION_DAYS * 864e5); return { 'Set-Cookie': [cookie(`${id}.${exp}.${sign(id, exp)}`, SESSION_DAYS * 86400), sideCookie(SESSION_DAYS * 86400)] }; };
  const user = whoami(req);
  // Each visit renews the sign-in, so the phone app stays signed in while it is being used.
  if (req.method === 'GET' && Object.hasOwn(PAGES, p)) return send(res, 200, Menu.fill(fs.readFileSync(path.join(VIEWS, user ? PAGES[p] : 'login.html'), 'utf8'), user ? { ...guideWords(), SIDES: sideSwitch(true) } : {}), TYPES['.html'], { ...noStore, ...(user ? session(user) : showsSwitch(req) ? { 'Set-Cookie': sideCookie(0) } : {}) });
  if (req.method === 'POST' && p === '/admin/login') {
    const ip = clientIp(req);
    if (over('login', ip)) return json(res, 429, { error: 'Too many tries. Wait 15 minutes and try again.' });
    hit('login', ip); // counted before the check so parallel guesses cannot slip past; cleared on success
    const d = await readJson(req);
    const id = String(d?.user || '').trim().toLowerCase();
    const known = Object.hasOwn(ADMINS, id) && ADMINS[id].password;
    const ok = same(String(d?.password || ''), known || crypto.randomBytes(16).toString('hex'));
    if (!known || !ok) return json(res, 401, { error: 'That name and password do not match.' });
    buckets.login.delete(ip);
    return json(res, 200, { ok: true }, session(id));
  }
  if (!user) return json(res, 401, { error: 'Please sign in again.' });
  if (req.method === 'POST' && p === '/admin/logout') return json(res, 200, { ok: true }, { 'Set-Cookie': [cookie('', 0), sideCookie(0)] });
  if (req.method === 'GET' && p === '/admin/api/orders') {
    const orders = readOrders();
    return json(res, 200, { user: ADMINS[user].name, mail: !mailReady ? 'off' : mailError ? 'failing' : 'on', pushKey: pushReady ? VAPID_PUBLIC_KEY : '', today: dayIn(), orders: visibleTo(user, orders), setup: setupFor(user, orders) });
  }
  if (req.method === 'POST' && p === '/admin/api/setup') {
    const d = await readJson(req);
    const s = readSetup();
    if (typeof d?.hidden === 'boolean') s[`hidden-${user}`] = d.hidden;
    else if (d?.done === 'menu') s.menu = true;
    else return json(res, 400, { error: 'Unknown setup step.' });
    fs.writeFileSync(SETUP + '.tmp', JSON.stringify(s));
    fs.renameSync(SETUP + '.tmp', SETUP);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/admin/api/practice') { // no email, and only this person's devices hear about it
    if (visibleTo(user, readOrders()).some((o) => o.practice)) return json(res, 200, { ok: true, sent: 0 });
    const first = store.shop.ITEMS[0];
    if (!first) return json(res, 400, { error: 'Put something on the menu first.' });
    const { lines, total, delivery } = store.shop.priceOrder({ [first.id]: 2 });
    const o = { id: crypto.randomUUID(), number: 'PRACTICE', practice: user, at: new Date().toISOString(), lines, summary: lines.map((l) => `${l.qty} x ${l.name}`).join(', '), total, delivery, minutes: null, method: 'pickup', date: dayIn(1), name: 'Practice customer', email: '', phone: '', address: '', notes: '' };
    append({ kind: 'order', order: o });
    return json(res, 200, { ok: true, sent: await pushOrder(o, readDevices().filter((d) => d.user === user)) });
  }
  if (req.method === 'POST' && p === '/admin/api/status') {
    const d = await readJson(req);
    if (!d || !STATUSES.includes(d.status)) return json(res, 400, { error: 'Unknown status.' });
    const o = readOrders().find((x) => x.id === d.id);
    if (!o) return json(res, 404, { error: 'That order was not found.' });
    if (o.status !== d.status) append({ kind: 'status', id: o.id, status: d.status, by: ADMINS[user].name, at: new Date().toISOString() });
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/admin/api/waive') { // take the delivery fee off one order, or put it back
    const d = await readJson(req);
    if (typeof d?.waived !== 'boolean') return json(res, 400, { error: 'Choose whether to waive the fee.' });
    const o = readOrders().find((x) => x.id === d.id);
    if (!o) return json(res, 404, { error: 'That order was not found.' });
    if (!o.delivery && !o.waived) return json(res, 400, { error: 'That order has no delivery fee.' });
    if (!!o.waived !== d.waived) append({ kind: 'waive', id: o.id, waived: d.waived, by: ADMINS[user].name, at: new Date().toISOString() });
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && p === '/admin/api/menu') return json(res, 200, { user: ADMINS[user].name, menu: store.menu });
  if (req.method === 'POST' && p === '/admin/api/menu') {
    const d = await readJson(req, 200000);
    if (!d) return json(res, 400, { error: 'That menu could not be read. Please try again.' });
    if (d.version !== store.menu.version) return json(res, 409, { error: `${store.menu.by || 'Someone'} changed the menu while you were editing. Reload this page to see it, then make your changes again.` });
    const r = Menu.parse(d);
    if (r.error) return json(res, 400, r);
    store.save(r.menu, ADMINS[user].name);
    return json(res, 200, { menu: store.menu });
  }
  if (req.method === 'POST' && p === '/admin/api/device') { // turn on, and send a first notification as proof
    const device = parseDevice(await readJson(req), user);
    if (!device) return json(res, 400, { error: 'This device could not be saved.' });
    writeDevices([...readDevices().filter((d) => d.endpoint !== device.endpoint), device].slice(-20));
    const sent = await pushTo([device], { title: "Kyle's Bakes", body: "Notifications are on. You'll hear about new orders here.", tag: 'test' });
    return sent ? json(res, 200, { ok: true }) : json(res, 502, { error: 'Saved, but the test notification failed. Turn notifications off and on again.' });
  }
  if (req.method === 'POST' && p === '/admin/api/device/remove') {
    const d = await readJson(req);
    writeDevices(readDevices().filter((x) => x.endpoint !== d?.endpoint));
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && p === '/admin/export.csv') return send(res, 200, '\ufeff' + csv(), 'text/csv; charset=utf-8', { ...noStore, 'Content-Disposition': 'attachment; filename="kyles-bakes-orders.csv"' });
  return json(res, 404, { error: 'Not found' });
}

// Public pages have addresses without ".html"; the old addresses still work, so saved links do not break.
const CLEAN = { '/': '/index.html', '/order': '/order.html', '/faq': '/faq.html' };
const MOVED = { '/index.html': '/', '/order.html': '/order', '/faq.html': '/faq', '/product.html': '/order', '/order/': '/order', '/faq/': '/faq' };

http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/healthz') return send(res, 200, 'ok');
    // One address only: the phone app and its notifications belong to the address they were installed from.
    if (env.PUBLIC_URL && (req.method === 'GET' || req.method === 'HEAD') && req.headers.host !== new URL(SITE).host) return send(res, 301, '', undefined, { Location: new URL(SITE).origin + req.url });
    if (p === '/api/order' && req.method === 'POST') return await handleOrder(req, res);
    if (p === '/api/address' && req.method === 'POST') return await handleSuggest(req, res);
    if (p === '/api/delivery' && req.method === 'POST') return await handleQuote(req, res);
    if (Object.hasOwn(MOVED, p) && (req.method === 'GET' || req.method === 'HEAD')) return send(res, 301, '', undefined, { Location: MOVED[p] + new URL(req.url, 'http://x').search });
    if (p === '/admin/') return send(res, 302, '', undefined, { Location: '/admin' });
    if (p === '/admin' || p.startsWith('/admin/')) return await handleAdmin(req, res, p);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (p === '/menu.js') return send(res, 200, Menu.forBrowser(store.menu), TYPES['.js'], { 'Cache-Control': 'no-cache' });
    if (Object.hasOwn(CLEAN, p)) p = CLEAN[p];
    const file = path.normalize(path.join(PUBLIC, p));
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'Not found');
      if (p.endsWith('.html')) buf = Menu.fill(String(buf), Menu.words(store.menu, PRODUCER_INFO)).replace('<header class="top">', (h) => (showsSwitch(req) ? sideSwitch(false) : '') + h);
      send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream', { 'Cache-Control': 'no-cache', ...(p.endsWith('.html') ? { Vary: 'Cookie' } : {}) });
    });
  } catch (e) {
    console.error('request failed:', e.message);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}).listen(PORT, () => console.log(`bread-start listening on ${PORT}; email ${mailReady ? 'on' : 'OFF'}, push ${pushReady ? 'on' : 'OFF'}`));
