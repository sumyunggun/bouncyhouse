# bouncyhouse — handoff spec (DRAFT, partial)

Status: **partial handoff**. Compiled from the resolved tickets on the [wayfinder map](https://github.com/sumyunggun/bouncyhouse/issues/2). Two decisions are still open and marked **TBD** below — everything else is settled. This doc gets finalized once [Decide payment provider for deposits](https://github.com/sumyunggun/bouncyhouse/issues/4) and [Define delivery zone boundaries and POA cutoff](https://github.com/sumyunggun/bouncyhouse/issues/6) close.

Terminology throughout follows [GLOSSARY.md](../GLOSSARY.md) — read that first.

## 1. Overview

A single-location events-rental business (North West, South Africa; ZAR; English) renting physical equipment (Jumping Castle, Mobile Fridge, Cabana Tent, Generator, Stretch Tent, Tables & Chairs, Themed Decorations) and a staffed Bar Service. Customers book as guests (no login). Staff use role-gated admin screens. Built as an Angular SPA + Supabase backend (Postgres/Auth/Storage), migrations managed by Drizzle, package manager Bun, hosted on Netlify.

## 2. Data model

Entity definitions: see [GLOSSARY.md](../GLOSSARY.md). Below is the relational shape, not final column-level DDL.

- **Customer** — not a stored account; captured inline on Booking/Inquiry (name, contact).
- **Catalog Item** — `id, name, description, price, kind ('equipment' | 'bar_service')`. 8 rows (Jumping Castle, Mobile Fridge, Cabana Tent, Generator, Stretch Tent, Tables & Chairs, Themed Decorations, Bar Service), hardcoded English (no locale column — see i18n decision below).
- **Unit** — `id, catalog_item_id, label` (e.g. "Jumping Castle #2"). One or more per Catalog Item.
- **Booking** — `id, customer_name, customer_contact, event_date, delivery_zone_id (TBD), status`. Links to one or more Units/Bar Service sessions via a join table `booking_items (booking_id, unit_id, bar_service_session_id)`.
- **Inquiry** — `id, customer_name, customer_contact, event_date, guest_count, note`. No items.
- **Delivery Zone** — `id, name, fee (nullable = POA)`. **Rows TBD — see §6.**
- **Review** — `id, booking_id, text, rating?, status ('pending'|'approved'|'rejected')`. Submitted without login (e.g. via a tokenized link sent post-event), approved by Content Writer.
- **Staff Account** — Supabase Auth user + `staff_roles (staff_account_id, role)` join table. A Staff Account can hold more than one Role.
- **Content** — `id, section_key, value, locale` (default `'en'`). Content Writer-managed, Admin can also edit.
- **Setting** — `id, key, value` (e.g. `whatsapp_number`). Admin-only.
- **Quote** — `id, booking_id?, customer_name, amount, status`. Accounting-managed, can precede a firm Booking.
- **Invoice** — `id, booking_id, amount, kind ('deposit'|'balance'|'full'), status (TBD — depends on §6/payment decision, at minimum: `unpaid`, `paid`, and a manual-refund-happened state), provider_ref`.
- **Receipt** — `id, invoice_id, paid_at, amount`.
- **Audit columns** — every table above also carries `date_created, created_by, date_modified, modified_by, is_active` ([#29](https://github.com/sumyunggun/bouncyhouse/issues/29)). The database sets the first four itself from the signed-in user and the current time (null for a public visitor). Rows are deactivated (`is_active = false`), never deleted: hard deletes are not granted to the public or staff. Only Admin sees and reactivates inactive rows; a deactivated Role (on a Staff Account) or Staff Account grants nothing.
- **Events Log** — `events_log (id, occurred_at, actor_id, actor_roles, table_name, row_id, action ('insert'|'update'|'deactivate'|'reactivate'), changes)`. Append-only; the database writes one row for every insert and update on every other table. Only Admin may read it.

RLS (Supabase): enforced per active Role on `staff_roles` — Admin: all tables, including inactive rows (read-only on `events_log`). Every other Role and the public see only active rows, and nobody deletes rows through the API. Content Writer: `content`, `reviews` (approve/reject only). Accounting: `quotes`, `invoices`, `receipts`. Public (anon): insert-only on `bookings`, `inquiries`, `reviews` (via tokenized link); read on `catalog_items`, `units` (availability), `content`, `delivery_zones`.

## 3. Storefront screens/flows

Resolved in [#9](https://github.com/sumyunggun/bouncyhouse/issues/9):

- **Landing page**: hero + inline catalog showcase + delivery-zone blurb + two CTAs ("Request a Booking", "Just ask a question"). Persistent WhatsApp `wa.me` floating button on every page (pre-filled generic opener), alongside the forms, not replacing them ([#5](https://github.com/sumyunggun/bouncyhouse/issues/5)).
- **Products page** (standalone): catalog grid + persistent sidebar (event date, delivery zone, running total) — this is where a Booking gets built up.
- **Booking completion**: step wizard once items are selected — date → zone → contact details → submit.
- **Inquiry**: simple standalone form (no items required), reachable from the landing page CTA.

Prototype (throwaway, not merged): `prototype/storefront-flow` branch, https://claude.ai/artifact/BRkAw6jT5vTnE6waRwDF64

## 4. Admin screens/flows

Resolved in [#10](https://github.com/sumyunggun/bouncyhouse/issues/10):

- One shared shell/chrome for all roles. Sidebar nav shows **only** the current Staff Account's accessible sections (hidden, not disabled, for out-of-role sections).
- Home screen adapts per Role: Accounting sees invoice/quote KPIs front and center; Content Writer sees pending Reviews; Admin sees a general summary (bookings, inquiries, unpaid invoices).
- **Route guards required**: an Angular route guard checks the Staff Account's Role(s) and redirects away from any URL outside its access — this is UX, not security. Actual enforcement is Supabase RLS (§2) on the data itself; both layers are required.
- v1 tracks **what's booked only** — no job/task assignment or staff rostering (out of scope, see map).

Prototype (throwaway, not merged): `prototype/admin-dashboard` branch, https://claude.ai/artifact/6WsjbaCa5d4pHUxqmBkQZh

## 5. Platform, hosting, integrations

- **Backend**: Supabase (Postgres + Auth + Storage), RLS per Role. Migrations via **Drizzle** (Drizzle Kit) — not Supabase's own branching/GitHub integration (metered, not fully free).
- **Hosting**: **Netlify** for the built Angular SPA (static, CDN, SPA redirect rule). Revisit **Render** only if a custom backend service beyond Supabase shows up later ([#12](https://github.com/sumyunggun/bouncyhouse/issues/12)).
- **Package manager**: **Bun**.
- **Email**: **Supabase's own SMTP** for now; migrates to **Afrihost** once the custom domain is live — a deployment-config change, not a contract change ([#14](https://github.com/sumyunggun/bouncyhouse/issues/14)). Used for: customer booking-confirmation email, and a per-Staff-Account-toggleable new-Booking/Inquiry notification (default on for Admin) ([#8](https://github.com/sumyunggun/bouncyhouse/issues/8)).
- **i18n**: UI stays hardcoded English — no Angular i18n infrastructure. `Content` rows carry a `locale` column (default `'en'`) for cheap future-proofing; `Catalog Item` names stay plain English ([#7](https://github.com/sumyunggun/bouncyhouse/issues/7)).
- **WhatsApp**: `wa.me` click-to-chat link only (no Business API) — see §3.

## 6. Visual design direction

Design system: https://claude.ai/artifact/82RiefZbnbVXp3vSwFxz2U

Adapted from a referenced DTC landing-page style (bold color blocking, big condensed display type, pill CTAs, sticker-badge accents) for an events-rental context, plus a paint-splash motif added on request. In brief:

- Palette: warm off-white background, near-black ink, lime-green as the primary brand color, lavender as the secondary section color (alternates with lime to break up long pages).
- Type: Bricolage Grotesque (display, bold/extra-bold headlines) + Work Sans (body).
- Every clickable action is a pill shape (`radius-pill`) — no square/rounded-rect buttons anywhere.
- The paint-splash (thick, hand-irregular blob, not a starburst/sticker-circle) is the one decorative motif — marks a single callout per screen (price, rating, "New"), never tiled or used as background texture.

Full tokens, usage rules and component previews (CTA button, catalog item card, paint-splash badge) live in the design system link above, not duplicated here.

## 7. Open — TBD before this spec is final

- **[#4] Payment provider for deposits**: Research recommended PayFast (runner-up Yoco Invoices) — not yet confirmed by the owner, who wants to see a working POC first ([#13](https://github.com/sumyunggun/bouncyhouse/issues/13), blocked by [#15](https://github.com/sumyunggun/bouncyhouse/issues/15) sandbox access). Also open: deposit-now-vs-full-payment-upfront model, and exact `Invoice.status` states. Refund handling is tentatively phase-2 (manual, outside the system) pending owner confirmation.
- **[#6] Delivery Zone rows**: "Local" confirmed free (Kwa-Chaneng, Rustenburg North, Phokeng, Ga-Luka). "Regional" zone towns + flat fee, and the POA cutoff rule, are not yet defined — need the person who actually sets pricing.

Everything else on the [map](https://github.com/sumyunggun/bouncyhouse/issues/2) is settled. This file gets a final pass once those two close.
