# Bread Start

Sourdough starter orders for Central Oklahoma. A small Node server (one dependency, `web-push`): public pages in `public/`, admin pages in `views/`, everything else in `server.js`.

- Install: `npm install`
- Run: `ADMIN_AJ_PASSWORD=x ADMIN_KYLE_PASSWORD=y node server.js`, then open http://localhost:8080
- Test: `node --test`
- Deploy: `railway up --detach`

Orders are saved to `orders.jsonl` in `DATA_DIR` (a Railway volume at `/data`). Sign in at `/admin` as `aj` or `kyle`.

Prices are set in `SIZES` in `server.js`. If you change one, also change `public/product.html` and `public/order.js`.

| Variable | Purpose |
|---|---|
| `ADMIN_AJ_PASSWORD`, `ADMIN_KYLE_PASSWORD` | Admin passwords. Changing one signs that person out everywhere. |
| `SESSION_SECRET` | Keeps admins signed in across restarts |
| `PRODUCER_INFO` | Producer name, phone and address (or state registration number) shown on the order page. Oklahoma law requires it. |
| `RESEND_API_KEY`, `MAIL_FROM`, `NOTIFY_TO` | Email. `NOTIFY_TO` is a comma-separated list. All three are needed or no email is sent. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Phone notifications. Make a pair with `npx web-push generate-vapid-keys`. Changing them means every phone must turn notifications on again. |
| `PUBLIC_URL` | Site address used in emails. Defaults to the Railway domain. |

## Phone app

Open `/admin` on the phone and add it to the home screen. On iPhone, notifications only work from the home screen app (iOS 16.4 or later): Safari, Share, Add to Home Screen, then open it, sign in, and tap Turn on.
