# Bread Start: Oklahoma move, ordering, and admin

Approved by AJ on 2026-12-23.

**Why:** Bread Start now operates in Central Oklahoma, and the order button never sent orders anywhere.

**Goals:** Oklahoma copy and label rules; real orders with email alerts to AJ and Kyle and a confirmation to the customer; separate admin logins.

**Non-goals:** online payment, shipping, inventory, editing prices from the admin page.

**Approaches**
- Chosen: a dependency-free Node server on Railway with an append-only file on a volume, as weaselbean does. Easy to run and already proven there. It moves hosting off Vercel, so the old address redirects.
- Not chosen: stay on Vercel with a hosted database. Keeps the address but adds a service and reuses less.

**Law:** Oklahoma HB 3720 (effective 2026-11-01), 2 O.S. 5-4.3. The page that sells the food must show the producer's name, phone and production address, the product, its ingredients and allergens, and the "exempt from government licensing and inspection" statement. A state registration number can replace the producer details on labels.

**Launch needs:** `PRODUCER_INFO`, a sending domain with a Resend key, and Kyle's check of the ingredients and delivery area.
