const form = document.getElementById('order-form');
const $ = (id) => document.getElementById(id);
const PRICES = { small: 12, medium: 18, large: 30 }; // display only; the server sets the real total
const day = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + offset * 864e5));
$('date').min = day(1);
$('date').max = day(90);

function refresh() {
  const delivery = form.elements.method.value === 'delivery';
  $('address-field').hidden = !delivery;
  $('address').required = delivery;
  $('date-label').textContent = delivery ? 'Preferred delivery date' : 'Preferred pickup date';
  const count = Number($('count').value) || 1;
  $('total').textContent = '$' + PRICES[form.elements.size.value] * count;
}
form.addEventListener('input', refresh);
refresh();

function showError(message, field) {
  $('order-error').textContent = message;
  $('order-error').hidden = false;
  const input = field && $(field);
  if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('place-order');
  $('order-error').hidden = true;
  form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  button.disabled = true;
  button.textContent = 'Sending…';
  try {
    const r = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const d = await r.json();
    if (!r.ok) return showError(d.error || 'Something went wrong. Please try again.', d.field);
    $('done-number').textContent = d.number;
    if (d.item) {
      const when = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
      $('done-summary').textContent = `${d.count} x ${d.item}, ${d.method} on ${when}. Total $${d.total}, paid at ${d.method}.`;
    }
    form.hidden = true;
    $('order-done').hidden = false;
    $('order-done').focus();
  } catch {
    showError("We couldn't reach the server. Check your connection and try again.");
  } finally {
    button.disabled = false;
    button.textContent = 'Place Order';
  }
});
