// What Kyle sells and what it costs. The server and the order page both read this file, so prices cannot disagree.
// The home page and FAQ also mention prices in their text: update those by hand.
(function (root) {
  const GROUPS = {
    loaves: { name: 'Sourdough loaves', unit: 'loaf', price: 10, bundle: { count: 5, price: 40 } },
    pizza: { name: 'Par-baked pizza doughs' },
    starter: { name: 'Sourdough starter' },
  };
  const ITEMS = [
    { id: 'round', img: '/img/item-round.svg', group: 'loaves', name: 'Round loaf', note: 'The classic country loaf. Deep crust, open crumb.' },
    { id: 'long', img: '/img/item-long.svg', group: 'loaves', name: 'Long loaf', note: 'More crust, even slices. Good for toast and boards.' },
    { id: 'sandwich', img: '/img/item-sandwich.svg', group: 'loaves', name: 'Sandwich loaf', note: 'Baked in a pan. Square slices, softer crust.' },
    { id: 'pizza-12', img: '/img/item-pizza-12.svg', group: 'pizza', name: '12" pizza dough', unit: '12" dough', note: 'Shaped and half baked. Top it, then finish it in your oven.', price: 10, bundle: { count: 5, price: 40 } },
    { id: 'pizza-16', img: '/img/item-pizza-16.svg', group: 'pizza', name: '16" pizza dough', unit: '16" dough', note: 'The big one. Check that it fits your pan and oven.', price: 12, bundle: { count: 5, price: 50 } },
    { id: 'starter-4', group: 'starter', name: 'Starter, 4 oz', note: 'Enough to begin your own.', price: 12 },
    { id: 'starter-8', group: 'starter', name: 'Starter, 8 oz', note: 'Bake sooner, with less building up.', price: 18 },
    { id: 'starter-16', group: 'starter', name: 'Starter, 16 oz', note: 'For people who bake every week.', price: 30 },
  ];
  const MAX_EACH = 30;

  // Everything that is priced together. Loaves share one five-for price in any mix; each pizza size has its own.
  const POOLS = [];
  for (const [key, g] of Object.entries(GROUPS)) {
    const items = ITEMS.filter((i) => i.group === key);
    if (g.price) POOLS.push({ unit: g.unit, price: g.price, bundle: g.bundle, ids: items.map((i) => i.id) });
    else for (const i of items) POOLS.push({ unit: i.unit, price: i.price, bundle: i.bundle, ids: [i.id] });
  }
  const cost = (p, n) => (p.bundle ? Math.floor(n / p.bundle.count) * p.bundle.price + (n % p.bundle.count) * p.price : n * p.price);

  // qty: { itemId: count }
  function priceOrder(qty) {
    const lines = ITEMS.filter((i) => qty[i.id] > 0).map((i) => ({ id: i.id, name: i.name, qty: qty[i.id] }));
    let total = 0, saved = 0, nearly = null;
    for (const p of POOLS) {
      const n = p.ids.reduce((sum, id) => sum + (qty[id] || 0), 0);
      total += cost(p, n);
      saved += n * p.price - cost(p, n);
      if (!nearly && p.bundle && n % p.bundle.count === p.bundle.count - 1) nearly = { unit: p.unit, extra: cost(p, n + 1) - cost(p, n) };
    }
    return { lines, total, saved, nearly }; // nearly: one short of a five-for price, and what the last one adds
  }
  const api = { GROUPS, ITEMS, MAX_EACH, priceOrder };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CATALOG = api;
})(typeof self !== 'undefined' ? self : this);
