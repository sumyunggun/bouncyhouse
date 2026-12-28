# bouncyhouse — spec

Status: **in build**. Compiled from the resolved tickets on the [wayfinder map](https://github.com/sumyunggun/bouncyhouse/issues/2), then amended by owner decisions made during the build. Two decisions are still open and marked **TBD** below: [Decide payment provider for deposits](https://github.com/sumyunggun/bouncyhouse/issues/4) and [Define delivery zone boundaries and POA cutoff](https://github.com/sumyunggun/bouncyhouse/issues/6).

This file records what the product is, the decisions made and why, and what is still open. Every other fact lives in one place, and this file points there instead of repeating it:

1. **Behaviour**: the tests. The exact, enforced access rules are in [`tests/rls/`](../tests/rls/).
2. **Data model and columns**: the Drizzle schema in [`db/schema/`](../db/schema/).
3. **Remaining work**: GitHub issues labelled `ready-for-agent` (#29 onward), each with acceptance criteria and native blocking links.
4. **Terms**: [GLOSSARY.md](../GLOSSARY.md). Read that first.

When a ticket changes a decision recorded here, update this file in the same PR.

## 1. Overview

A single-location events-rental business (North West, South Africa; ZAR; English) renting physical equipment (Jumping Castle, Mobile Fridge, Cabana Tent, Generator, Stretch Tent, Tables & Chairs, Themed Decorations) and a staffed Bar Service. Customers book as guests (no login). Staff use role-gated admin screens. Built as an Angular SPA + Supabase backend (Postgres/Auth/Storage), migrations managed by Drizzle, package manager Bun, hosted on Netlify.

Expected scale is about 5 to 50 bookings a month and 1 to 5 staff signed in at once.

Ruled out when the [map](https://github.com/sumyunggun/bouncyhouse/issues/2) was charted:

- **Customer accounts or login.** The storefront is guest-style; a Customer is identified by the contact details on each Booking or Inquiry and is not stored as an account.
- **Multiple locations.** One location only, with no branch switching.
- **Job assignment or staff rostering.** The admin area tracks what is booked, not who works which job.
- **SMS.** Email covers customer confirmations and WhatsApp covers quick chat.
- **Multiple currencies or languages.** ZAR and English only.

## 2. Data and access

The data model is the schema in [`db/schema/`](../db/schema/); the exact access rules, every table against every kind of user, are the tests in [`tests/rls/`](../tests/rls/) (`matrix.test.ts` holds the full matrix). The principles behind them:

- **The database is the security boundary.** Every table has row-level security and explicit table grants. Route guards in the app are UX only, because anyone can call the Supabase API directly with the public key the site ships.
- **No table is reachable without its policies.** This Supabase project grants `anon` and `authenticated` nothing by default, so every new table needs explicit grants in its migration, and the RLS tests mirror those defaults so a missing grant fails them.
- **The public can create but never read customer data.** With no customer login, the database cannot tell one visitor from another, so visitors may submit Bookings and Inquiries but cannot read any back, their own included. Public Bookings always start as `pending`; only Admin sets another status. The storefront submits a Booking and its items in one database call (`submit_booking()`), so a failed submission saves nothing rather than a Booking without its items; the public may only book active Catalog Items.
- **The public reads only what the storefront shows**: the catalog, units, delivery zones, landing content, approved Reviews, live Promotions and the WhatsApp number setting.
- **A Review comes through a single-use link** ([#42](https://github.com/sumyunggun/bouncyhouse/issues/42), [docs/email.md](email.md#review-links)). A daily sweep emails each Customer who gave an email address one link after their event (South African date, events 1 to 14 days ago, Bookings not cancelled or rejected). The link holds a 256-bit random token; the database keeps only its hash, and the link expires at the end of the 60th day after the event. Through it the Customer, with no login, submits one Review for their own Booking, saved `pending` for the Content Writer; the link then no longer works. Every unusable link gets the same answer. The public cannot read the links or any Review that is not approved. The review page is served with `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex` ([#57](https://github.com/sumyunggun/bouncyhouse/issues/57)), so the token in its URL is not sent to other sites or indexed.
- **Landing Content never leaves the page blank, and is never markup** ([#39](https://github.com/sumyunggun/bouncyhouse/issues/39)). Each piece of landing copy and each landing picture is one Content row per section key and locale. The page shows the built-in copy or placeholder for any key with no active row, and the migrations seed the built-in copy as the first rows. Content is plain text, shown as text: HTML in it is never rendered. Pictures live in a public-read Supabase Storage bucket that accepts PNG, JPEG and WebP up to 2 MiB, and only Admin and Content Writer may upload, replace or delete its objects. A replacement picture is uploaded under a new name before its row points at it, and the old object is kept.
- **Promotions price in the database** ([#55](https://github.com/sumyunggun/bouncyhouse/issues/55)). Admin alone creates, edits and deactivates Promotions: a whole-number percentage off chosen Catalog Items between a start and an end. The public can read a Promotion only while it is live (active, start <= now < end), never a future, expired or inactive one. Overlapping live Promotions on an item do not stack: the largest percentage wins. `effective_price()` works out an item's price after its Promotion, the storefront shows it with the regular price struck through, and `submit_booking()` records it on each Booking item at submission, so the price charged never comes from the client. Admin saves a Promotion and its Catalog Items in one call, `save_promotion()` ([#59](https://github.com/sumyunggun/bouncyhouse/issues/59)), which saves all of it or nothing; an item taken off a Promotion has its link deactivated, never deleted.
- **Each Role gets only what its job needs** ([#28](https://github.com/sumyunggun/bouncyhouse/issues/28)). Admin has everything. Content Writer manages landing content and moderates Reviews by changing their status only. Accounting manages Quotes, Invoices and Receipts and reads Bookings. A Staff Account holding several Roles gets the union. Every Staff Account may change one thing on its own account, its new Booking and Inquiry notifications, and nothing else ([#38](https://github.com/sumyunggun/bouncyhouse/issues/38)).
- **Every change is attributable and reversible** ([#29](https://github.com/sumyunggun/bouncyhouse/issues/29)). Nothing is hard-deleted through the API: rows are deactivated. The database itself fills the audit columns and writes every insert, update, deactivation and reactivation to an append-only events log, so changes made directly through the API are recorded too. Only Admin reads the log, and nobody can change it.
- **A Role retires its own records.** Inactive rows are hidden from the public and from every Role except Admin and the Role that manages the table, which can see, deactivate and reactivate them, so each Role retires its own records without Admin ([#39](https://github.com/sumyunggun/bouncyhouse/issues/39), [#40](https://github.com/sumyunggun/bouncyhouse/issues/40), [#41](https://github.com/sumyunggun/bouncyhouse/issues/41)). The app hides inactive rows in normal views. Content Writer cannot deactivate Reviews, Accounting's view of Bookings stays read-only and active-only, and only unpaid Invoices can be deactivated (Receipts and paid Invoices never).
- **Money is recorded by hand and the database keeps it straight** ([#41](https://github.com/sumyunggun/bouncyhouse/issues/41)). Accounting and Admin raise deposit, balance or full Invoices against a Booking, for an amount above zero, stored to the cent. An Invoice is unpaid, then paid, then possibly refunded, and never goes back. Marking it paid records its one Receipt, for the whole amount, in the same transaction; a paid Invoice cannot be paid again, edited or deactivated, and a Receipt is never changed or deactivated. A refund made outside the system is recorded once on the Receipt (up to what was paid) and marks the Invoice refunded; nothing is paid out and no row is deleted. Partial payments are not recorded: raise a deposit and a balance Invoice instead. A Booking's outstanding amount is the total of its active unpaid Invoices.
- **Access ends with the Role.** A deactivated Role assignment, a deactivated Staff Account, or a Role deactivated in the Roles list grants nothing. Deactivating a Role in the list revokes it from everyone holding it, and reactivating it restores their access. The Admin Role cannot be deactivated, since that would lock every Admin out. Nor can the last active Admin be removed ([#60](https://github.com/sumyunggun/bouncyhouse/issues/60)): the database refuses deactivating its Staff Account or its admin Role assignment, or moving that assignment away, until another Staff Account is an active Admin, including when two Admins remove each other at the same time.
- **The Roles are listed in the database; what they grant is not** ([#49](https://github.com/sumyunggun/bouncyhouse/issues/49)). A Roles table gives each Role a name and a plain-language description, so Admin can show and assign Roles from it. Access stays in the RLS policies, and a test fails if the policies and the list name different Roles, so adding a Role means migrations that add it to the database's Role type, its row and its policies, plus their tests. A Staff Account can only be given an active Role. Staff read the list; only Admin changes it. Deactivating a Role in the list stops new assignments and revokes the Role from everyone who already holds it until it is reactivated.

## 3. Storefront screens/flows

Resolved in [#9](https://github.com/sumyunggun/bouncyhouse/issues/9):

- **Landing page**: full-screen hero with two CTAs ("Request a Booking", "Ask a question") + inline catalog showcase, then numbered sections: why us (including free Local delivery), event moods, the staffed bar, approved Reviews (hidden when there are none), how it works, and a seasonal promo. A footer with the delivery note shows on every public page. Persistent WhatsApp `wa.me` floating button on every page (pre-filled generic opener), alongside the forms, not replacing them ([#5](https://github.com/sumyunggun/bouncyhouse/issues/5)).
- **Products page** (standalone): catalog grid + persistent sidebar (event date, delivery zone, running total) — this is where a Booking gets built up. The event date comes first: once it is chosen, items with no free Unit that day show as unavailable and cannot be added, and adding stops at the free count ([#36](https://github.com/sumyunggun/bouncyhouse/issues/36)). The public learns free counts only, through `item_availability()`, never other customers' Bookings or which Units are free: `claim_units_for_date()`, which `submit_booking()` uses to claim Units, refuses any call made outside a submission ([#58](https://github.com/sumyunggun/bouncyhouse/issues/58)). This is advisory; `submit_booking()` refuses a Booking whose Units have gone since, and any deactivated Catalog Item, Unit or Delivery Zone. An item whose Units are all deactivated is unavailable; only an item that never had a Unit is unlimited. A Booking that is cancelled, rejected or deactivated frees its Units; restoring it takes the same Units back, and is refused if another Booking has taken one since.
- **Booking completion**: step wizard once items are selected — date (already chosen in the sidebar, shown and changeable) and zone → contact details → submit.
- **Inquiry**: simple standalone form (no items required), reachable from the landing page CTA.
- **Review** (`/review/<token>`, from the review email only): greets the Customer by first name, asks for a 1 to 5 rating (the database refuses any other rating; a Review may have none), the review and an optional name to show, and thanks them once it is saved. Any link that cannot be used shows one "no longer valid" message.

Prototype (throwaway, not merged): `prototype/storefront-flow` branch, https://claude.ai/artifact/BRkAw6jT5vTnE6waRwDF64

## 4. Admin screens/flows

Resolved in [#10](https://github.com/sumyunggun/bouncyhouse/issues/10):

- One shared shell/chrome for all roles. Sidebar nav shows **only** the current Staff Account's accessible sections (hidden, not disabled, for out-of-role sections).
- Home screen adapts per Role: Accounting sees invoice/quote KPIs front and center; Content Writer sees pending Reviews; Admin sees a general summary (bookings, inquiries, unpaid invoices).
- **Route guards required**: an Angular route guard checks the Staff Account's Role(s) and redirects away from any URL outside its access — this is UX, not security. Actual enforcement is Supabase RLS (§2) on the data itself; both layers are required. The app re-reads the held Roles on each admin navigation and when the tab regains focus ([#61](https://github.com/sumyunggun/bouncyhouse/issues/61)), so a Role granted or revoked mid-session takes effect in the nav and guards without a reload.
- v1 tracks **what's booked only** — no job/task assignment or staff rostering (out of scope, see map).

Prototype (throwaway, not merged): `prototype/admin-dashboard` branch, https://claude.ai/artifact/6WsjbaCa5d4pHUxqmBkQZh

## 5. Platform, hosting, integrations

- **Backend**: Supabase (Postgres + Auth + Storage), RLS per Role. Migrations via **Drizzle** (Drizzle Kit) — not Supabase's own branching/GitHub integration (metered, not fully free). The browser client is put together from supabase-js's own auth, PostgREST and storage packages, without Realtime, to keep the initial bundle small ([#62](https://github.com/sumyunggun/bouncyhouse/issues/62)); using Realtime or calling an Edge Function from the browser means adding that package back.
- **Hosting**: **Netlify** for the built Angular SPA (static, CDN, SPA redirect rule). Revisit **Render** only if a custom backend service beyond Supabase shows up later ([#12](https://github.com/sumyunggun/bouncyhouse/issues/12)).
- **Package manager**: **Bun**.
- **Email**: sent over SMTP by the `send-email` Supabase Edge Function from a transactional outbox (`email_outbox`), using credentials held only as Edge Function secrets ([docs/email.md](email.md), [#37](https://github.com/sumyunggun/bouncyhouse/issues/37)). Supabase's built-in email only sends Auth emails to project team members, so it cannot carry app email; the SMTP server is whatever the secrets name, and moving to **Afrihost** once the custom domain is live is a change of secrets, not of code or contract ([#14](https://github.com/sumyunggun/bouncyhouse/issues/14)). Used for: customer booking-confirmation email, and a per-Staff-Account-toggleable new-Booking/Inquiry notification (default on for Admin) ([#8](https://github.com/sumyunggun/bouncyhouse/issues/8), [#38](https://github.com/sumyunggun/bouncyhouse/issues/38)). Each Staff Account, in any Role, switches its own notifications under My notifications; until it chooses, the default follows whether it holds Admin. Staff emails carry only the Customer's name, the event date, a short summary and an admin link, never contact details or a whole note, and a notification that fails to queue never blocks the Booking or Inquiry ([docs/email.md](email.md)). A Customer's email address is optional and used only for the confirmation email and the review link ([#37](https://github.com/sumyunggun/bouncyhouse/issues/37), [#42](https://github.com/sumyunggun/bouncyhouse/issues/42)).
- **i18n**: UI stays hardcoded English — no Angular i18n infrastructure. `Content` rows carry a `locale` column (default `'en'`) for cheap future-proofing; `Catalog Item` names stay plain English ([#7](https://github.com/sumyunggun/bouncyhouse/issues/7)).
- **WhatsApp**: `wa.me` click-to-chat link only (no Business API) — see §3. The number is a Setting only Admin changes ([#5](https://github.com/sumyunggun/bouncyhouse/issues/5)).

## 6. Visual design direction

An editorial, colour-blocked storefront: square-cornered blocks with thin near-black rules, big condensed headlines, and pill buttons. Tokens live in `src/styles.css`; every text and fill pair is checked for WCAG AA by `scripts/contrast.test.ts`.

- Palette: brand pink `#DF678C` and deep purple `#3D155F` (from the logo and business card), with a soft lavender block colour, a warm off-white page and near-black ink. Brand pink is a fill (white text on it fails AA); `#BE2856` carries pink buttons and pink text. Text on deep purple and on near-black is white or a light pink.
- Type: Bricolage Grotesque at its condensed width for headlines, with one or two words per headline in DM Serif Display italic for contrast; Work Sans for body copy. Small uppercase eyebrow labels, numbered per landing section.
- Shape: blocks and cards are square with 1px near-black borders, and sections are separated by full-width 1px rules. Hard offset shadows (no blur) lift the few raised elements: the featured card and mood, the primary pill, the form card, icon badges and stickers.
- Every button and call to action is a pill; the primary pill carries a round arrow badge. Nav, footer and inline text links stay plain text links.
- Catalog cards are one fixed size per breakpoint whatever their text, in a grid of 3, 2 or 1 across.
- The landing hero fills the first screen below the nav: deep purple copy block with both CTAs, a full-bleed image, a rotated starburst sticker over the seam and a ticker strip.
- Images are local placeholder illustrations in brand colours until real photos exist; no stock photos.
- Reviews appear only when approved Reviews exist; the storefront never shows invented reviews, names or ratings.

## 7. Open — TBD before this spec is final

- **[#4] Payment provider for deposits**: Research recommended PayFast (runner-up Yoco Invoices) — not yet confirmed by the owner, who wants to see a working POC first ([#13](https://github.com/sumyunggun/bouncyhouse/issues/13), blocked by [#15](https://github.com/sumyunggun/bouncyhouse/issues/15) sandbox access). Also open: deposit-now-vs-full-payment-upfront model, and any payment-provider `Invoice.status` states. Until then payments and refunds are recorded by hand (§2, [#41](https://github.com/sumyunggun/bouncyhouse/issues/41)): `unpaid`, `paid`, `manual_refund_recorded`.
- **[#6] Delivery Zone rows**: "Local" confirmed free (Kwa-Chaneng, Rustenburg North, Phokeng, Ga-Luka). "Regional" zone towns + flat fee, and the POA cutoff rule, are not yet defined — need the person who actually sets pricing.

Everything else on the [map](https://github.com/sumyunggun/bouncyhouse/issues/2) is settled. This file gets a final pass once those two close.

## 8. Setup to-do

One-off setup steps not yet done. Tick them off here when complete.

- [ ] **Local commit-message hook**: run `git config core.hooksPath .githooks` once in each clone, so commits with attribution trailers are rejected locally instead of only in CI.
- [ ] **Netlify deploy contexts**: set `SUPABASE_URL` and `SUPABASE_ANON_KEY` for all deploy contexts (production, deploy previews, branch deploys). Previews fail the build guard until then.
- [ ] **GitHub ruleset** (paused by the owner): block force-pushes and deletion on `master` and `more_cowbell`.
- [ ] **First Admin account**: after staff sign-in ([#30](https://github.com/sumyunggun/bouncyhouse/issues/30)) ships, the owner creates their user in Supabase Auth and Admin is granted to it.
