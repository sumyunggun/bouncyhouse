# Feature map

`docs/feature-map.yaml` lists every feature of the app: where it lives, who can use it, what it does today and what proves it. Agents see only their own repo and a brief from the conductor, so this file is how they learn the shape of the app and avoid building something twice or touching another feature's files.

## Entry format

| field | meaning |
| --- | --- |
| `id` | kebab-case, unique |
| `name` | feature name, in GLOSSARY.md terms |
| `routes` | exact paths from the Angular route config, or empty |
| `roles` | who can see or use it: `public`, `admin`, `content_writer`, `accounting` |
| `owns` | globs of the files this feature owns; a `!` prefix excludes files from the list |
| `tables` | database tables it `read`s and `written`s |
| `behaviour` | what it does today, as observable bullets; never planned work |
| `tests` | spec and test files that prove the behaviour |
| `screenshots` | latest relevant files under `docs/screenshots/` |
| `tickets` | open issue numbers that will change this feature |
| `status` | `live`, `in-progress` (another worker is changing it) or `planned` (placeholder or sample data) |
| `notes` | optional free text |

The top-level `shared` list holds files no single feature owns (`src/styles.css`, `src/app/app.*`, `package.json` and similar). Changes to them need the conductor.

## How agents use it

1. Read your feature's entry first, and the entries of features it touches.
2. Never edit a file owned by another feature, and never edit a `shared` file. If the work needs it, stop and report to the conductor.
3. When a feature's routes, files or behaviour change, update its entry in the same PR, then run `bun scripts/feature-map.ts write` to refresh the table below.
4. Run `bun scripts/feature-map.ts check` (it also runs in `bun run test:scripts`). Each failure says what to add or fix.

The check fails when a route has no entry, an entry's route does not exist, an `owns` glob matches no file, a tracked file under `src/`, `db/`, `drizzle/`, `tests/` or `scripts/` has no owner, a file has two owners, a listed test or screenshot does not exist, or the table below is stale. The route list is read from `src/app/app.routes.ts`, `src/app/admin/admin.routes.ts` and `src/app/admin/admin-sections.ts`.

Work claims (`scripts/claims.ts`) build on this map: the conductor writes a claim per worker in `.orchestra/claims/`, which is not committed.

```yaml
branch: more_cowbell-t35
ticket: 35
features: [storefront-products, storefront-booking]
extra: [src/styles.css]
```

1. `bun scripts/claims.ts overlap <claim files...>` fails when two claims reach the same file. Run it before starting workers.
2. `bun scripts/claims.ts diff <claim file> [base]` fails when the claim's branch changed a file outside its claim (base defaults to `more_cowbell`). Run it before merging. Edits under `docs/` are always allowed.

## Features

Generated from the YAML. Do not edit by hand.

<!-- feature-table:start -->
| id | routes | roles | status |
| --- | --- | --- | --- |
| `storefront-landing` | `/` | public | live |
| `storefront-products` | `/products` | public | in-progress |
| `storefront-booking` | `/book` | public | in-progress |
| `storefront-inquiry` | `/inquire` | public | in-progress |
| `storefront-review` | `/review/:token` | public | live |
| `storefront-catalog` | - | public | in-progress |
| `site-nav` | - | public | in-progress |
| `site-footer` | - | public | live |
| `whatsapp-button` | - | public, admin | in-progress |
| `auth-sign-in` | `/admin/sign-in`, `/admin/no-access` | public | live |
| `supabase-client` | - | public | live |
| `test-fake` | - |  | live |
| `admin-shell` | - | admin, content_writer, accounting | live |
| `admin-home` | `/admin` | admin, content_writer, accounting | live |
| `admin-bookings` | `/admin/bookings` | admin, accounting | live |
| `admin-inquiries` | `/admin/inquiries` | admin | live |
| `admin-inventory` | `/admin/inventory` | admin | live |
| `admin-promotions` | `/admin/promotions` | admin | in-progress |
| `admin-staff` | `/admin/staff` | admin | planned |
| `admin-settings` | `/admin/settings` | admin | live |
| `admin-notifications` | `/admin/notifications` | admin, content_writer, accounting | live |
| `admin-events-log` | `/admin/events-log` | admin | live |
| `admin-content` | `/admin/content` | admin, content_writer | live |
| `admin-reviews` | `/admin/reviews` | admin, content_writer | live |
| `admin-quotes` | `/admin/quotes` | admin, accounting | live |
| `admin-invoices` | `/admin/invoices` | admin, accounting | live |
| `database-rls` | - |  | live |
| `email` | - | public | in-progress |
| `scripts-ci` | - |  | live |
<!-- feature-table:end -->
