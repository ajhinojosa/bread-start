// What Kyle sells and what it costs. The server and the order page both read this file, so prices cannot disagree.
// The home page and FAQ also mention prices in their text: update those by hand.
(function (root) {
  const GROUPS = {
    loaves: { name: 'Sourdough loaves', unit: 'loaf', units: 'loaves', price: 10, bundle: { count: 5, price: 40 } },
    pizza: { name: 'Par-baked pizza doughs', unit: 'pizza dough', units: 'pizza doughs', price: 10, bundle: { count: 5, price: 40 } },
    starter: { name: 'Sourdough starter', unit: 'jar', units: 'jars' },
  };
  const ITEMS = [
    { id: 'round', group: 'loaves', name: 'Round loaf', note: 'The classic country loaf. Deep crust, open crumb.' },
    { id: 'long', group: 'loaves', name: 'Long loaf', note: 'More crust, even slices. Good for toast and boards.' },
    { id: 'sandwich', group: 'loaves', name: 'Sandwich loaf', note: 'Baked in a pan. Square slices, softer crust.' },
    { id: 'pizza', group: 'pizza', name: 'Par-baked pizza dough', note: 'Shaped and half baked. Top it, then finish it in your oven.' },
    { id: 'starter-4', group: 'starter', name: 'Starter, 4 oz', note: 'Enough to begin your own.', price: 12 },
    { id: 'starter-8', group: 'starter', name: 'Starter, 8 oz', note: 'Bake sooner, with less building up.', price: 18 },
    { id: 'starter-16', group: 'starter', name: 'Starter, 16 oz', note: 'For people who bake every week.', price: 30 },
  ];
  const MAX_EACH = 30;

  // qty: { itemId: count }. Any mix inside a group counts toward its five-for price; groups do not combine.
  function priceOrder(qty) {
    const lines = ITEMS.filter((i) => qty[i.id] > 0).map((i) => ({ id: i.id, name: i.name, qty: qty[i.id] }));
    let total = 0, saved = 0;
    const counts = {};
    for (const [key, g] of Object.entries(GROUPS)) {
      const mine = ITEMS.filter((i) => i.group === key && qty[i.id] > 0);
      const count = mine.reduce((n, i) => n + qty[i.id], 0);
      const full = mine.reduce((n, i) => n + qty[i.id] * (i.price ?? g.price), 0);
      const cost = g.bundle ? Math.floor(count / g.bundle.count) * g.bundle.price + (count % g.bundle.count) * g.price : full;
      counts[key] = count;
      total += cost;
      saved += full - cost;
    }
    return { lines, total, saved, counts };
  }
  const api = { GROUPS, ITEMS, MAX_EACH, priceOrder };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CATALOG = api;
})(typeof self !== 'undefined' ? self : this);
