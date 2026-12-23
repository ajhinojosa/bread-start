// The "notifications on this device" panel. Uses api(), notice() and refresh() from admin.js.
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (canPush) {
  navigator.serviceWorker.register('/sw.js', { scope: '/admin' }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', () => refresh());
}
const subscription = async () => {
  const reg = canPush && await navigator.serviceWorker.getRegistration('/admin');
  return reg ? reg.pushManager.getSubscription() : null;
};
const keyBytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function panel(title, text, label, action) {
  document.getElementById('phone-title').textContent = title;
  document.getElementById('phone-text').textContent = text;
  const b = document.getElementById('phone-button');
  b.hidden = !label;
  b.textContent = label || '';
  b.onclick = async () => {
    b.disabled = true;
    try { await action(); await refresh(); } catch (e) { notice(e.message || "That didn't work. Try again."); } finally { b.disabled = false; }
  };
  document.getElementById('phone').hidden = false;
}

async function showPhone(key) {
  if (!key) return;
  if (!canPush) {
    if (isApple && !installed) return panel('Get order alerts on this phone', "In Safari, tap Share, then Add to Home Screen. Open Kyle's Bakes from your home screen, sign in, and turn on notifications.");
    return panel('Notifications are not available here', isApple ? 'Update to iOS 16.4 or later to get order alerts.' : 'This browser does not support them. Try Chrome or Safari.');
  }
  if (Notification.permission === 'denied') return panel('Notifications are blocked', "Allow notifications for Kyle's Bakes in this device's settings, then reopen this page.");
  if (await subscription()) return panel('Notifications are on', 'This device gets an alert for every new order.', 'Turn off', async () => { await removeDevice(); await showPhone(key); });
  panel('Get order alerts on this device', installed ? 'You get a notification for every new order.' : 'To use it like an app, also choose Install app or Add to Home screen in your browser menu.', 'Turn on', async () => {
    if (await Notification.requestPermission() !== 'granted') return showPhone(key);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    try { await api('/admin/api/device', sub.toJSON()); } catch (e) { await sub.unsubscribe(); throw e; }
    await showPhone(key);
  });
}

// Also runs at sign-out, so a phone that is signed out stops getting orders.
async function removeDevice() {
  const sub = await subscription();
  if (!sub) return;
  await api('/admin/api/device/remove', { endpoint: sub.endpoint });
  await sub.unsubscribe();
}
