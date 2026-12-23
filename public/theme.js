// Runs in <head> so the saved theme applies before the page paints.
(() => {
  const root = document.documentElement;
  try { const t = localStorage.getItem('kb_theme'); if (t === 'light' || t === 'dark') root.dataset.theme = t; } catch {}
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('theme');
    if (!button) return;
    const dark = () => (root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
    const label = () => button.setAttribute('aria-label', dark() ? 'Switch to light theme' : 'Switch to dark theme');
    label();
    button.addEventListener('click', () => {
      root.dataset.theme = dark() ? 'light' : 'dark';
      try { localStorage.setItem('kb_theme', root.dataset.theme); } catch {}
      label();
    });
  });
})();
