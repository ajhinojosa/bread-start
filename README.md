# Kyle's Bakes

Orders for sourdough loaves, par-baked pizza doughs and starter in Ardmore, Oklahoma. Live at https://kylesbakes.com. A small Node server (one dependency, `web-push`): public pages in `public/`, admin pages in `views/`, everything else in `server.js`.

- Install: `npm install`
- Run: `ADMIN_AJ_PASSWORD=x ADMIN_KYLE_PASSWORD=y node server.js`, then open http://localhost:8080
- Test: `node --test`
- Deploy: `railway up --detach`

Orders are saved to `orders.jsonl` in `DATA_DIR` (a Railway volume at `/data`). Sign in at `/admin` as `aj` or `kyle`.

Items, prices, ingredients and delivery are edited at `/admin/menu` and saved to `menu.json` in `DATA_DIR` (every saved version is also kept in `menu-log.jsonl`). `menu.js` holds the starting menu and writes prices into the pages where they say `{{NAME}}`. `public/catalog.js` holds the pricing rules, used by both the server and the browser.

The design is Kyle's Catering's system (see DESIGN.md in that repo). Photos in `public/img` are public-domain (CC0) stand-ins from rawpixel until Kyle has his own.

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

## Delivery prices

`delivery-zones.json` holds the areas a car reaches from the kitchen in 5, 10, 15, 20, 30, 45 and 60 minutes, made once from OpenStreetMap roads. If the kitchen moves, run `node scripts/make-zones.js "street, city, state zip"`. `addresses.txt.gz` holds every known address within 100 miles, each already matched to a zone, so the order page can suggest real addresses with no outside service. It comes from the public-domain National Address Database; remake it with `uv run --no-project --with duckdb --with numpy python scripts/make-addresses.py` after the zones, or yearly for new houses. An address typed in full that is not in that file is looked up with the free US Census geocoder and matched in `delivery.js`. If an address can't be found or priced, the customer is asked to check it or choose pickup. Delivery is not offered until prices are entered.
