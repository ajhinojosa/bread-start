// Pricing rules, shared by the server, the order page and the menu editor so they cannot disagree.
// The menu itself (items and prices) is edited at /admin/menu. menu.js holds the starting one.
(function (root) {
  // Items without their own price share their group's price, and any mix of them counts toward five.
  const SECTIONS = {
    loaves: { name: 'Sourdough loaves', unit: 'loaf', shared: true },
    pizza: { name: 'Par-baked pizza doughs', hint: 'Par-baked means shaped and partly baked. Add toppings and finish it in your own oven, usually 6 to 10 minutes.' },
    starter: { name: 'Sourdough starter', hint: 'A live culture for baking your own bread. It needs regular feeding.' },
  };
  const PICS = ['round', 'long', 'sandwich', 'pizza-12', 'pizza-16'];
  const MAX_EACH = 30;
  const DRIVES = [5, 10, 15, 20, 30, 45, 60]; // minutes; matches delivery-zones.json
  const drive = (m) => (m === DRIVES[0] ? `under ${m} min` : `${DRIVES[DRIVES.indexOf(m) - 1]} to ${m} min`) + ' drive';
  const cents = (n) => Math.round(n * 100) / 100;
  const money = (n) => '$' + (Number.isInteger(n) ? n : n.toFixed(2));
  const bundle = (five) => (five ? { count: 5, price: five } : undefined);

  function build(menu) {
    const GROUPS = {}, ITEMS = [], pools = [];
    for (const [key, s] of Object.entries(SECTIONS)) {
      const items = menu.items.filter((i) => i.group === key && i.on);
      if (!items.length) continue;
      const g = menu.groups[key], sharing = items.filter((i) => !i.price);
      GROUPS[key] = { name: s.name, unit: s.unit, hint: s.hint, ...(sharing.length ? { price: g.price, bundle: bundle(g.five) } : {}) };
      if (sharing.length) pools.push({ unit: s.unit, price: g.price, bundle: bundle(g.five), ids: sharing.map((i) => i.id) });
      for (const i of items) {
        if (i.price) pools.push({ unit: i.name, price: i.price, bundle: bundle(i.five), ids: [i.id] });
        ITEMS.push({ id: i.id, group: key, name: i.name, note: i.note, img: i.pic ? `/img/item-${i.pic}.svg` : '', price: i.price || undefined, bundle: i.price ? bundle(i.five) : undefined });
      }
    }
    const cost = (p, n) => (p.bundle ? Math.floor(n / p.bundle.count) * p.bundle.price + (n % p.bundle.count) * p.price : n * p.price);

    // qty: { itemId: count }. fee: the delivery price, null until the address is known, 0 for pickup.
    function priceOrder(qty, fee = 0) {
      const lines = ITEMS.filter((i) => qty[i.id] > 0).map((i) => ({ id: i.id, name: i.name, qty: qty[i.id] }));
      let food = 0, saved = 0, nearly = null;
      for (const p of pools) {
        const n = p.ids.reduce((sum, id) => sum + (qty[id] || 0), 0);
        food += cost(p, n);
        saved += n * p.price - cost(p, n);
        if (!nearly && p.bundle && n % p.bundle.count === p.bundle.count - 1) nearly = { unit: p.unit, extra: cents(cost(p, n + 1) - cost(p, n)) };
      }
      const { freeOver } = menu.delivery;
      const delivery = !lines.length || (fee && freeOver && cents(food) >= freeOver) ? 0 : fee;
      return { lines, total: cents(food + (delivery || 0)), delivery, saved: cents(saved), nearly }; // nearly: one short of a five-for price, and what the last one adds
    }
    // Delivery is only offered once it has prices, so every customer sees a real one.
    const DELIVERY = { ...menu.delivery, on: menu.delivery.on && menu.delivery.tiers.some((t) => t.fee !== null) };
    return { GROUPS, ITEMS, MAX_EACH, DELIVERY, priceOrder, money };
  }
  const api = { SECTIONS, PICS, MAX_EACH, DRIVES, drive, money, build };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CATALOG = api;
})(typeof self !== 'undefined' ? self : this);
