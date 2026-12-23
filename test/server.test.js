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
const mails = [];
const pushes = [];
let pushStatus = 201;
let child, pushMock, mock, base, ip = 0;
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + 3 * 864e5));
const good = { items: { round: 3, long: 2, 'starter-4': 1 }, method: 'delivery', date, name: 'Pat Lee', email: 'pat@example.com', phone: '405-555-0100', address: '1 Main St, Edmond', notes: '<b>hi</b>' };
const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': `10.0.0.${++ip}`, ...headers }, body: JSON.stringify(body) });
const login = async (user, password) => (await post('/admin/login', { user, password })).headers.get('set-cookie')?.split(';')[0];

before(async () => {
  mock = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { mails.push(JSON.parse(b)); s.end('{}'); }); });
  await new Promise((r) => mock.listen(0, r));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' });
  pushMock = https.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) }, (q, s) => { q.resume(); q.on('end', () => { pushes.push({ url: q.url, headers: q.headers }); s.writeHead(pushStatus); s.end(); }); });
  await new Promise((r) => pushMock.listen(0, r));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://localhost:${port}`;
  child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: port, PUBLIC_URL: base, DATA_DIR: dir, RESEND_API_KEY: 'k', RESEND_URL: `http://localhost:${mock.address().port}`, MAIL_FROM: 'Bread Start <a@example.com>', NOTIFY_TO: 'one@example.com, two@example.com', ADMIN_AJ_PASSWORD: 'aj-pass', ADMIN_KYLE_PASSWORD: 'kyle-pass', SESSION_SECRET: 's', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, NODE_TLS_REJECT_UNAUTHORIZED: '0', PRODUCER_INFO: 'Reg <1>' } });
  await new Promise((r) => child.stdout.on('data', r));
});
after(() => { child.kill(); mock.close(); pushMock.close(); fs.rmSync(dir, { recursive: true }); });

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
  assert.ok(customer.html.includes(d.number) && !customer.html.includes('Main St'));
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

test('repeated wrong passwords lock that address out', async () => {
  const h = { 'X-Real-IP': '8.8.8.8' };
  const codes = await Promise.all(Array.from({ length: 14 }, () => post('/admin/login', { user: 'aj', password: 'no' }, h).then((r) => r.status)));
  assert.equal(codes.filter((c) => c === 401).length, 10);
  assert.equal((await post('/admin/login', { user: 'aj', password: 'aj-pass' }, h)).status, 429);
});

test('pages carry the Oklahoma label and no Oregon copy', async () => {
  const product = await (await fetch(base + '/order.html')).text();
  assert.ok(product.includes('This product was produced in a facility that is exempt from government licensing and inspection.'));
  assert.ok(product.includes('Reg &lt;1&gt;'));
  for (const p of ['/', '/faq.html', '/order.html']) assert.doesNotMatch(await (await fetch(base + p)).text(), /oregon|bend\b|desert|redmond|tumalo|bread start|—/i);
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
  const { priceOrder } = require('../public/catalog.js');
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
  assert.deepEqual(priceOrder({ 'pizza-16': 4 }).nearly, { unit: '16" dough', extra: 2 });
  assert.deepEqual(priceOrder({ round: 4 }).nearly, { unit: 'loaf', extra: 0 });
  assert.equal(total({ 'starter-8': 5 }), 90);
  assert.equal(priceOrder({ round: 5, 'pizza-16': 5 }).saved, 20);
});

test('orders saved before the bakery change still show', async () => {
  fs.appendFileSync(path.join(dir, 'orders.jsonl'), JSON.stringify({ kind: 'order', order: { id: 'old', number: 'BS-1', at: '2026-12-23T00:00:00Z', item: 'Pro Pack (16 oz)', count: 1, total: 30, method: 'pickup', date, name: 'Old' } }) + '\n');
  const Cookie = await login('aj', 'aj-pass');
  const d = await (await fetch(base + '/admin/api/orders', { headers: { Cookie } })).json();
  assert.equal(d.orders.find((o) => o.id === 'old').summary, '1 x Pro Pack (16 oz)');
});
