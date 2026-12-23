const form = document.getElementById('login');
const error = document.getElementById('error');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.hidden = true;
  let message = "Couldn't reach the server. Try again.";
  try {
    const r = await fetch('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    if (r.ok) return location.replace('/admin');
    message = (await r.json()).error;
  } catch {}
  error.textContent = message;
  error.hidden = false;
});
