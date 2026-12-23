// First-run steps on the Orders page. Uses api(), notice() and refresh() from admin.js.
const box = document.getElementById('setup');
const steps = [...box.querySelectorAll('[data-step]')];
let opened = false; // only choose which step is open once, so a refresh never closes what someone is reading

function showSetup({ hidden, done }, busy) {
  const names = steps.filter((s) => s.dataset.step in done);
  const left = names.filter((s) => !done[s.dataset.step]);
  const phone = document.getElementById('phone');
  for (const s of steps) {
    const { step } = s.dataset, ok = done[step];
    s.hidden = !(step in done);
    if (ok && !s.classList.contains('ok')) s.open = false;
    s.classList.toggle('ok', !!ok);
    let mark = s.querySelector('.sr');
    if (!mark) { mark = document.createElement('span'); mark.className = 'sr'; s.querySelector('summary').append(mark); }
    mark.textContent = ok ? ' (done)' : '';
  }
  document.getElementById('setup-count').textContent = `${names.length - left.length} of ${names.length} done`;
  box.hidden = hidden || !left.length;
  // The alerts switch sits inside its step until it is on, then goes back to its usual place.
  if (!box.hidden && done.alerts === false) box.querySelector('[data-step=alerts]').append(phone); else box.after(phone);
  if (!box.hidden && !opened && !busy) left[0].open = true;
  opened = true;
}

async function setup(body) {
  try { await api('/admin/api/setup', body); await refresh(); } catch (e) { notice(e.message); }
}
document.getElementById('setup-hide').onclick = () => setup({ hidden: true });
box.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => setup({ done: b.dataset.done }); });
document.getElementById('practice').onclick = async (e) => {
  e.target.disabled = true;
  try {
    await api('/admin/api/practice', {});
    filter = 'open';
    $('q').value = '';
    await refresh();
    document.querySelector('.practice')?.scrollIntoView({ block: 'center' });
    document.querySelector('.practice select')?.focus({ preventScroll: true });
  } catch (err) { notice(err.message); } finally { e.target.disabled = false; }
};
