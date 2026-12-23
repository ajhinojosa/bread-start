const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const wp = require('web-push');
const vapid = (wp.default || wp).generateVAPIDKeys();
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bread-start-'));
const seed = structuredClone(require('../menu.js').DEFAULT);
seed.delivery.tiers[0].fee = 0; // delivery needs a price before it is offered
fs.writeFileSync(path.join(dir, 'menu.json'), JSON.stringify(seed));
const mails = [];
const pushes = [];
let pushStatus = 201;
let child, geo, pushMock, mock, base, ip = 0;
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + 3 * 864e5));
const good = { items: { round: 3, long: 2, 'starter-4': 1 }, method: 'delivery', date, name: 'Pat Lee', email: 'pat@example.com', phone: '405-555-0100', address: '1 near st', notes: '<b>hi</b>' };
const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': `10.0.0.${++ip}`, ...headers }, body: JSON.stringify(body) });
const login = async (user, password) => (await post('/admin/login', { user, password })).headers.get('set-cookie')?.split(';')[0];

before(async () => {
  mock = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { mails.push(JSON.parse(b)); s.end('{}'); }); });
  await new Promise((r) => mock.listen(0, r));
  // Stands in for the address lookup: "near", "mid" and "far" are known, anything else is not.
  geo = http.createServer((q, s) => {
    const a = new URL(q.url, 'http://x').searchParams.get('address');
    const at = a.includes('near') ? [-96.9994, 34.2118] : a.includes('mid') ? [-97.1287, 34.1718] : a.includes('far') ? [-97.5, 35.46] : null;
    s.end(JSON.stringify({ result: { addressMatches: at && / OK$/.test(a) ? [{ matchedAddress: `${a.split(',')[0]}, ARDMORE, OK, 73401`, coordinates: { x: at[0], y: at[1] } }] : [] } }));
  });
  await new Promise((r) => geo.listen(0, r));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' });
  pushMock = https.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) }, (q, s) => { q.resume(); q.on('end', () => { pushes.push({ url: q.url, headers: q.headers }); s.writeHead(pushStatus); s.end(); }); });
  await new Promise((r) => pushMock.listen(0, r));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://localhost:${port}`;
  child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: port, PUBLIC_URL: base, DATA_DIR: dir, RESEND_API_KEY: 'k', GEOCODER_URL: `http://localhost:${geo.address().port}`, RESEND_URL: `http://localhost:${mock.address().port}`, MAIL_FROM: 'Bread Start <a@example.com>', NOTIFY_TO: 'one@example.com, two@example.com', ADMIN_AJ_PASSWORD: 'aj-pass', ADMIN_KYLE_PASSWORD: 'kyle-pass', SESSION_SECRET: 's', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, NODE_TLS_REJECT_UNAUTHORIZED: '0', PRODUCER_INFO: 'Reg <1>' } });
  await new Promise((r) => child.stdout.on('data', r));
});
after(() => { child.kill(); mock.close(); geo.close(); pushMock.close(); fs.rmSync(dir, { recursive: true }); });

test('an order is priced by the server, saved, and emailed to both owners and the customer', async () => {
  const r = await post('/api/order', { ...good, total: 1, price: 1 });
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.total, 52); // five loaves for $40, plus a $12 starter
  for (let i = 0; i < 50 && mails.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  const owner = mails.find((m) => m.to.length === 2);
  const customer = mails.find((m) => m.to[0] === 'pat@example.com');
  assert.deepEqual(owner.to, ['one@example.com', 'two@example.com']);
  assert.equal(owner.reply_to, 'pat@example.com');
  assert.ok(owner.html.includes('&lt;b&gt;hi') && !owner.html.includes('<b>hi'));
  assert.ok(customer.html.includes(d.number) && !customer.html.includes('near st'));
});

test('bad orders are refused with the field that is wrong', async () => {
  for (const [field, value] of [['items', {}], ['items', null], ['items', { constructor: 1 }], ['items', { round: 1.5 }], ['items', { round: -1, long: 5 }], ['items', { round: 31 }], ['items', { round: 1, pizza: 2 }], ['method', 'mail'], ['name', ' '], ['email', 'nope'], ['email', 'a@b.co,c@d.co'], ['phone', '123'], ['address', ''], ['date', '2020-01-01'], ['date', '2027-02-31'], ['date', '']]) {
    const r = await post('/api/order', { ...good, [field]: value });
    assert.equal(r.status, 400, field);
    assert.equal((await r.json()).field, field);
  }
});

test('hidden field and rate limit stop bots', async () => {
  const lines = () => fs.readFileSync(path.join(dir, 'orders.jsonl'), 'utf8').split('\n').length;
  const n = lines();
  assert.equal((await post('/api/order', { ...good, website: 'x' })).status, 200);
  assert.equal(lines(), n);
  const same = { 'X-Real-IP': '9.9.9.9' };
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/order', good, same)).status, 200);
  assert.equal((await post('/api/order', good, same)).status, 429);
});

test('admin needs a login, and AJ and Kyle each have their own', async () => {
  assert.equal((await fetch(base + '/admin/api/orders')).status, 401);
  assert.equal((await fetch(base + '/admin/export.csv')).status, 401);
  assert.equal((await post('/admin/api/status', { id: 'x', status: 'done' })).status, 401);
  assert.equal(await login('kyle', 'aj-pass'), undefined);
  assert.equal(await login('constructor', ''), undefined);
  for (const [u, name] of [['AJ', 'AJ'], ['kyle', 'Kyle']]) {
    const Cookie = await login(u, `${name.toLowerCase()}-pass`);
    const d = await (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json();
    assert.equal(d.user, name);
    const forged = Cookie.replace(/=\w+\./, u === 'AJ' ? '=kyle.' : '=aj.');
    assert.equal((await fetch(base + '/admin/api/orders', { headers: { Cookie: forged } })).status, 401);
  }
});

test('the guide shows live prices and leaves no blanks', async () => {
  const cookie = await login('aj', 'aj-pass');
  const html = await (await fetch(base + '/admin/help', { headers: { cookie } })).text();
  assert.ok(!html.includes('{{') && !html.includes('undefined'));
  assert.match(html, /If they reply, it goes to one@example.com/);
});

test('pages say how to pay', async () => {
  for (const p of ['/', '/order', '/faq']) assert.match(await (await fetch(base + p)).text(), /cash, Apple Pay or Venmo/i);
});

test('only signed-in owners see the switch between site and admin', async () => {
  const page = async (p, cookie) => { const r = await fetch(base + p, { headers: cookie ? { cookie } : {} }); return { html: await r.text(), set: r.headers.getSetCookie() }; };
  const r = await post('/admin/login', { user: 'aj', password: 'aj-pass' });
  const jar = r.headers.getSetCookie().map((c) => c.split(';')[0]);
  const side = jar.find((c) => c.startsWith('kb_side='));
  assert.equal(side, 'kb_side=1');
  for (const p of ['/', '/order', '/faq']) {
    assert.ok(!(await page(p)).html.includes('class="sides"'));
    assert.match((await page(p, side)).html, /class="sides".*href="\/" aria-current/);
  }
  for (const p of ['/admin', '/admin/menu', '/admin/help']) assert.match((await page(p, jar.join('; '))).html, /class="sides".*href="\/admin" aria-current/);
  // The marker alone opens nothing, and a dead sign-in clears it.
  const out = await page('/admin', side);
  assert.match(out.html, /id="login"/);
  assert.ok(!out.html.includes('class="sides"') && !out.html.includes('{{'));
  assert.ok(out.set.some((c) => c.startsWith('kb_side=1') && c.includes('Max-Age=0')));
  assert.equal((await fetch(base + '/admin/api/orders', { headers: { cookie: side } })).status, 401);
});

test('status changes are saved with who made them', async () => {
  const Cookie = await login('kyle', 'kyle-pass');
  const get = async () => (await (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json()).orders[0];
  const { id } = await get();
  assert.equal((await post('/admin/api/status', { id, status: 'bogus' }, { Cookie })).status, 400);
  assert.equal((await post('/admin/api/status', { id, status: 'confirmed' }, { Cookie })).status, 200);
  const o = await get();
  assert.equal(o.status, 'confirmed');
  assert.equal(o.history[0].by, 'Kyle');
});

test('a delivery fee can be waived and put back, and pickup can carry an address', async () => {
  const Cookie = await login('kyle', 'kyle-pass'), ip = { 'X-Real-IP': '7.7.7.7' };
  const all = async () => (await (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json()).orders;
  const waive = async (id, waived, c = Cookie) => (await post('/admin/api/waive', { id, waived }, { Cookie: c })).status;
  const file = path.join(dir, 'orders.jsonl');
  const sample = (await all()).find((o) => !o.practice);
  const fee = { ...sample, id: 'fee-1', number: 'KB-FEE', method: 'delivery', delivery: 12, total: 52 };
  fs.appendFileSync(file, JSON.stringify({ kind: 'order', order: fee }) + '\n');
  const get = async (id) => (await all()).find((o) => o.id === id);
  assert.equal(await waive('fee-1', true, ''), 401);
  assert.equal(await waive('fee-1', true), 200);
  assert.equal(await waive('fee-1', true), 200); // twice takes it off once
  let o = await get('fee-1');
  assert.deepEqual([o.total, o.delivery, o.waived, o.waivedBy], [40, 0, 12, 'Kyle']);
  assert.equal(await waive('fee-1', false), 200);
  o = await get('fee-1');
  assert.deepEqual([o.total, o.delivery, o.waived], [52, 12, undefined]);
  assert.equal(await waive('nope', true), 404);

  for (const address of ['', '12 Main St, Ardmore, OK 73401']) {
    const r = await post('/api/order', { ...good, method: 'pickup', address }, ip);
    assert.equal(r.status, 200);
    const { number, delivery } = await r.json();
    const p = (await all()).find((x) => x.number === number);
    assert.equal(p.address, address);
    assert.equal(delivery, 0);
    assert.equal(await waive(p.id, true), 400);
  }
});

test('typing an address suggests real ones, and far ones are turned down for delivery only', async () => {
  const find = async (q) => (await (await post('/api/address', { q })).json()).found;
  const near = '1200 Sam Noble Parkway, Ardmore, OK 73401', far = '100 West Main Street, Davis, OK 73030';
  assert.equal((await find('1200 sam nob'))[0], near);
  assert.equal((await find('1200 Sam Noble Pkwy apt 4'))[0], near.replace(',', ' Apt 4,'));
  assert.ok((await find('100 w main st davis')).includes(far));
  assert.ok((await find('23 s washington')).every((a) => !a.includes('North')));
  const sulphur = '201 West 12th Street, Sulphur, OK 73086'; // the data has this street but not this number
  for (const q of ['201 w 12', '201 W 12th St, Sulphur, OK', sulphur]) assert.equal((await find(q))[0], sulphur);
  assert.ok((await find('201 w')).length > 5);
  const { quote } = require('../delivery.js');
  const place = { found: true, minutes: (await (await post('/api/delivery', { address: sulphur })).json()).minutes };
  assert.equal(place.minutes, 45);
  assert.equal(quote(place, [{ minutes: 30, fee: 20 }, { minutes: 45, fee: null }]).out, true);
  assert.equal(quote(place, [{ minutes: 30, fee: 20 }, { minutes: 45, fee: 25 }]).fee, 25);
  for (const q of ['', '23', 'main', 5, null, '((((']) assert.deepEqual(await find(q), []);
  assert.equal((await post('/api/address', { q: '1 '.repeat(5000) })).status, 200);
  const ask = async (address) => (await post('/api/delivery', { address })).json();
  assert.deepEqual([(await ask(near)).minutes, (await ask(near)).matched], [15, near]);
  assert.deepEqual([(await ask(far)).found, (await ask(far)).out], [true, true]);
  const ip = { 'X-Real-IP': '6.6.6.6' };
  const no = await post('/api/order', { ...good, address: far }, ip);
  assert.deepEqual([no.status, (await no.json()).error], [400, "Sorry, Kyle can't deliver that far. You can still choose pickup."]);
  assert.equal((await post('/api/order', { ...good, method: 'pickup', address: far }, ip)).status, 200);
});

test('repeated wrong passwords lock that address out', async () => {
  const h = { 'X-Real-IP': '8.8.8.8' };
  const codes = await Promise.all(Array.from({ length: 14 }, () => post('/admin/login', { user: 'aj', password: 'no' }, h).then((r) => r.status)));
  assert.equal(codes.filter((c) => c === 401).length, 10);
  assert.equal((await post('/admin/login', { user: 'aj', password: 'aj-pass' }, h)).status, 429);
});

test('pages carry the Oklahoma label and no Oregon copy', async () => {
  const product = await (await fetch(base + '/order')).text();
  assert.ok(product.includes('This product was produced in a facility that is exempt from government licensing and inspection.'));
  assert.ok(product.includes('Reg &lt;1&gt;'));
  for (const [from, to] of [['/order.html?add=x', '/order?add=x'], ['/faq.html', '/faq'], ['/index.html', '/'], ['/product.html', '/order'], ['/order/', '/order']]) {
    const r = await fetch(base + from, { redirect: 'manual' });
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), to);
  }
  for (const p of ['/', '/faq', '/order']) assert.doesNotMatch(await (await fetch(base + p)).text(), /\.html/);
  for (const p of ['/', '/faq', '/order']) assert.doesNotMatch(await (await fetch(base + p)).text(), /oregon|bend\b|desert|redmond|tumalo|bread start|—/i);
  assert.equal((await fetch(base + '/..%2fserver.js')).status, 403);
});

test('a signed-in phone gets a push for each order, and a dead phone is dropped', async () => {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const device = { endpoint: `https://localhost:${pushMock.address().port}/phone`, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  const devices = () => JSON.parse(fs.readFileSync(path.join(dir, 'devices.json'), 'utf8'));
  const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f()); };
  assert.equal((await post('/admin/api/device', device)).status, 401);
  const Cookie = await login('kyle', 'kyle-pass');
  assert.equal((await post('/admin/api/device', { ...device, endpoint: 'http://localhost/x' }, { Cookie })).status, 400);
  assert.equal((await post('/admin/api/device', device, { Cookie })).status, 200);
  assert.equal((await post('/admin/api/device', device, { Cookie })).status, 200);
  assert.equal(devices().length, 1);
  assert.equal(devices()[0].user, 'kyle');
  const n = pushes.length;
  assert.equal((await post('/api/order', good)).status, 200);
  await until(() => pushes.length === n + 1);
  assert.match(pushes[n].headers.authorization, /^(vapid|WebPush) /);
  assert.equal(pushes[n].headers['content-encoding'], 'aes128gcm');
  pushStatus = 410;
  assert.equal((await post('/api/order', good)).status, 200);
  await until(() => devices().length === 0);
});

test('other addresses redirect to the main one', async () => {
  const r = await fetch(base.replace('localhost', '127.0.0.1') + '/admin?a=1', { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), base + '/admin?a=1');
});

test('five-for prices apply per group, in any mix', () => {
  const { priceOrder } = require('../public/catalog.js').build(require('../menu.js').DEFAULT);
  const total = (q) => priceOrder(q).total;
  assert.equal(total({ round: 1 }), 10);
  assert.equal(total({ round: 2, long: 2, sandwich: 1 }), 40);
  assert.equal(total({ round: 7 }), 60);
  assert.equal(total({ 'pizza-12': 1 }), 10);
  assert.equal(total({ 'pizza-12': 5 }), 40);
  assert.equal(total({ 'pizza-16': 1 }), 12);
  assert.equal(total({ 'pizza-16': 6 }), 62);
  assert.equal(total({ 'pizza-12': 3, 'pizza-16': 2 }), 54); // sizes do not combine
  assert.equal(total({ round: 3, 'pizza-12': 2 }), 50); // nor do loaves and pizza
  assert.deepEqual(priceOrder({ 'pizza-16': 4 }).nearly, { unit: '16" pizza dough', extra: 2 });
  assert.deepEqual(priceOrder({ round: 4 }).nearly, { unit: 'loaf', extra: 0 });
  assert.equal(total({ 'starter-8': 5 }), 90);
  assert.equal(priceOrder({ round: 5, 'pizza-16': 5 }).saved, 20);
});

test('delivery is not offered until it has prices, and the price list shows before an address', () => {
  const { DEFAULT, words } = require('../menu.js');
  assert.equal(words(DEFAULT, '').DELIVERY_OPTION, '');
  assert.match(words(seed, '').DELIVERY_OPTION, /Price calculated by address below\./);
  assert.match(words(seed, '').DELIVERY_FAQ, /set by distance: free within 5 minutes/);
});

test('orders saved before the bakery change still show', async () => {
  fs.appendFileSync(path.join(dir, 'orders.jsonl'), JSON.stringify({ kind: 'order', order: { id: 'old', number: 'BS-1', at: '2026-12-23T00:00:00Z', item: 'Pro Pack (16 oz)', count: 1, total: 30, method: 'pickup', date, name: 'Old' } }) + '\n');
  const Cookie = await login('aj', 'aj-pass');
  const d = await (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json();
  assert.equal(d.orders.find((o) => o.id === 'old').summary, '1 x Pro Pack (16 oz)');
});

test('setup steps track real progress, and a practice order stays private to the person trying it', async () => {
  assert.equal((await post('/admin/api/practice', {})).status, 401);
  const aj = await login('aj', 'aj-pass'), kyle = await login('kyle', 'kyle-pass');
  const get = async (Cookie) => (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json();
  assert.deepEqual((await get(aj)).setup, { hidden: false, done: { alerts: false, menu: false, delivery: true, practice: false } });
  const mailed = mails.length;
  for (let i = 0; i < 2; i++) assert.equal((await post('/admin/api/practice', {}, { Cookie: aj })).status, 200);
  const mine = (await get(aj)).orders.filter((o) => o.practice);
  assert.equal(mine.length, 1);
  assert.ok(!(await get(kyle)).orders.some((o) => o.practice));
  assert.equal(mails.length, mailed);
  assert.equal((await post('/admin/api/status', { id: mine[0].id, status: 'done' }, { Cookie: aj })).status, 200);
  assert.equal((await post('/admin/api/setup', { done: 'menu' }, { Cookie: aj })).status, 200);
  assert.equal((await post('/admin/api/setup', { done: 'practice' }, { Cookie: aj })).status, 400);
  assert.equal((await post('/admin/api/setup', { hidden: true }, { Cookie: aj })).status, 200);
  const d = await get(aj);
  assert.ok(!d.orders.some((o) => o.practice));
  assert.deepEqual(d.setup, { hidden: true, done: { alerts: false, menu: true, delivery: true, practice: true } });
  assert.deepEqual((await get(kyle)).setup, { hidden: false, done: { alerts: false, menu: true, delivery: true, practice: false } });
  assert.ok(!(await (await fetch(base + '/admin/export.csv', { headers: { Cookie: aj } })).text()).includes('PRACTICE'));
});

test('menu edits reach the pages, the prices and the label, and bad ones are refused', async () => {
  assert.equal((await fetch(base + '/admin/api/menu')).status, 401);
  assert.equal((await post('/admin/api/menu', {})).status, 401);
  const Cookie = await login('kyle', 'kyle-pass');
  const get = async () => (await (await fetch(base + '/admin/api/menu', { headers: { Cookie } })).json()).menu;
  const save = (m) => post('/admin/api/menu', m, { Cookie });
  const page = async (p) => (await fetch(base + p)).text();
  for (const p of ['/', '/faq', '/order']) assert.doesNotMatch(await page(p), /\{\{|undefined|null/);
  const start = await get();
  const edit = (f) => { const m = structuredClone(start); f(m); return m; };
  for (const [f, item] of [[(m) => (m.items[3].price = ''), 3], [(m) => (m.items[3].five = 50), 3], [(m) => (m.items[0].name = ' '), 0], [(m) => (m.items[0].contains = 'milk'), 0], [(m) => (m.groups.loaves.price = 'ten')], [(m) => (m.groups.loaves.price = '1.234')], [(m) => (m.groups.pizza.contains = '')], [(m) => (m.delivery.tiers[0].fee = '-5')], [(m) => (m.delivery.tiers[2].fee = '9')]]) {
    const r = await save(edit(f));
    assert.equal(r.status, 400, String(f));
    assert.equal((await r.json()).item, item);
  }
  assert.deepEqual(await get(), start);

  const next = edit((m) => {
    m.groups.loaves.price = '$11'; m.groups.loaves.five = '45.50';
    m.items[1].on = false;
    m.items.push({ id: '', group: 'loaves', name: 'Cheddar <loaf>', note: '', pic: 'evil', price: '14', five: '', on: true, ingredients: 'Flour, cheddar', contains: 'wheat, milk' });
    m.delivery = { ...m.delivery, tiers: [[5, '0'], [10, '4'], [15, '5'], [20, '7.50'], [30, '']].map(([minutes, fee]) => ({ minutes, fee })), freeOver: '50' };
  });
  assert.equal((await save(next)).status, 200);
  assert.equal((await save(next)).status, 409); // an older copy cannot overwrite a newer one
  const now = await get();
  assert.equal(now.by, 'Kyle');
  const cheddar = now.items.at(-1);
  assert.equal(cheddar.pic, '');
  const home = await page('/'), order = await page('/order');
  assert.ok(home.includes('5 for $45.50') && home.includes('Cheddar &lt;loaf&gt;') && !home.includes('Long loaf'));
  assert.ok(order.includes('Contains wheat, milk.') && (await page('/faq')).includes('Free on orders of $50 or more.'));
  assert.ok(!(await page('/menu.js')).includes('Long loaf'));
  const buy = async (items, more = {}) => { const r = await post('/api/order', { ...good, items, ...more }); return { status: r.status, ...(await r.json()) }; };
  const ask = async (address) => (await post('/api/delivery', { address })).json();
  const mid = await ask('1 mid st');
  assert.ok([15, 20].includes(mid.minutes) && mid.fee === { 15: 5, 20: 7.5 }[mid.minutes]);
  assert.deepEqual(await ask('1 near st'), { found: true, matched: '1 near st, ARDMORE, OK, 73401', minutes: 5, fee: 0, out: false });
  assert.deepEqual(await ask('1 lost st'), { found: false, fee: null, out: false });
  assert.equal((await ask('1 far st')).out, true);
  assert.equal((await buy({ round: 5 }, { address: '1 mid st' })).total, 45.5 + mid.fee);
  assert.equal((await buy({ round: 1 }, { address: '1 near st' })).total, 11);
  const lost = await buy({ round: 1 }, { address: '1 lost st' });
  assert.deepEqual([lost.status, lost.field], [400, 'address']); // no price, so no delivery
  assert.equal((await buy({ round: 1 }, { address: '1 far st' })).field, 'address');
  assert.equal((await buy({ round: 5, [cheddar.id]: 1 }, { address: '1 mid st' })).total, 59.5); // over $50, so delivery is free
  assert.equal((await buy({ round: 4, [cheddar.id]: 1 }, { method: 'pickup' })).total, 58); // its own price does not join the five
  assert.equal((await buy({ round: 1 }, { method: 'pickup', shown: 10 })).status, 400); // they saw the old price
  assert.equal((await buy({ round: 1 }, { method: 'pickup', shown: 11 })).status, 200);
  assert.equal((await buy({ long: 1 })).status, 400); // off the menu

  for (const p of ['/admin/menu', '/admin/help']) {
    assert.ok((await page(p)).includes('Sign in'));
    assert.doesNotMatch(await (await fetch(base + p, { headers: { Cookie } })).text(), /\{\{|undefined|Sign in ·/);
  }
  assert.equal((await save({ ...now, delivery: { ...now.delivery, on: false }, items: [] })).status, 200);
  assert.equal((await buy({ round: 1 })).status, 400);
  for (const p of ['/', '/faq', '/order']) assert.doesNotMatch(await page(p), /\{\{|undefined|or delivery|local delivery/i);
  assert.equal(fs.readFileSync(path.join(dir, 'menu-log.jsonl'), 'utf8').trim().split('\n').length, 2);
});
