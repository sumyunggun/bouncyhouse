# bouncyhouse — project instructions

## PR evidence: screenshots

For any PR that changes rendered UI (a page, component, or layout a user would actually see), include before/after screenshots in the PR description, not just a prose description of the change:

1. Serve the app locally (`bun run start`, or `ng serve`) on a free port.
2. Capture each changed route with headless Chromium: `chromium-browser --headless --disable-gpu --no-sandbox --window-size=1280,900 --screenshot=<path>.png <url>`.
3. Commit the PNGs into the PR branch (e.g. under `docs/screenshots/<pr-or-ticket>/`) and reference them in the PR body via a `raw.githubusercontent.com` URL: `https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<path>`. Verified against this (private) repo: that URL form renders as a real `<img>` through GitHub's own GFM markdown renderer and serves `image/png` bytes to an authenticated request. The `github.com/.../blob/...?raw=true` form does **not** reliably resolve the same way — don't use it. The GitHub API has no endpoint to attach an image to a PR description directly, so a committed-and-linked raw URL is the reliable path without a human dragging files into the web UI.
4. Skip this for PRs that only touch placeholder/scaffold pages with no real markup yet — a screenshot of unstyled placeholder text isn't evidence of anything. Once a page has real content, screenshot it.

Stop the dev server/background process you started once screenshots are captured.

## Parallel work

When two pieces of work touch disjoint files, run them in parallel, then land them as one PR:

1. Give each worker its own git worktree and branch, both cut from the current `more_cowbell` tip (e.g. `more_cowbell` itself for one, `more_cowbell-<slug>` for the other). State in each brief which files the other worker owns.
2. When both finish, merge the side branch into `more_cowbell` with `git merge --no-ff`. Resolve any conflicts there.
3. Re-run `bun run typecheck`, the full test suite, and `bun run build` on the combined branch. Green on each branch alone does not prove green together.
4. Push `more_cowbell` and open a single PR into `master`. Do not open a separate PR for the side branch; delete it once merged. Once a PR is open, its content is fixed: anything finished afterwards goes into a new PR. Keep it committed locally on `more_cowbell` and push it only after the open PR is merged, then open the next PR.
5. The human merges the PR into `master`.

Pick each worker's model for the job instead of inheriting the conductor's:

- **Opus**: database, row-level security, auth and other security-sensitive or cross-cutting design work.
- **Sonnet**: feature work that follows an established pattern (admin sections, storefront pages, CSS).
- **Haiku**: mechanical steps (screenshots, running checks, small doc or comment edits).

Check workers' branches while they run, and move a struggling worker up a model rather than letting it work around a problem.

## How we work

- **Tickets drive the work.** Build work lives in GitHub issues labelled `ready-for-agent`, with acceptance criteria and native blocking links. Start each task from a ticket whose blockers are all closed, and close it from the PR (`Closes #N`). `docs/spec.md` states what the system is; update it in the same PR when a ticket changes a decision recorded there. Wayfinder issues (`wayfinder:*`) are decisions, not build work.
- **Checks before pushing**: `bun run lint`, `bun run typecheck`, `bun run test -- --watch=false --browsers=ChromeHeadless`, `bun run test:scripts`, `bun run test:rls` (needs `RLS_DATABASE_URL` pointing at a throwaway `postgres:17` container), `bun run build`, and no drift from `bunx drizzle-kit generate`. CI runs the same.
- **History is never rewritten.** No amend, rebase, `reset --hard` or force-push; fix mistakes with a new commit. Commit messages carry no attribution trailers or tool mentions.
- **Commit identity**: commit as `sumyunggun <126447063+sumyunggun@users.noreply.github.com>` (pass `-c user.name=... -c user.email=...` if the machine's git config differs).

## Architecture checks

CI runs both after install; run them locally before pushing.

- `bun run check:deps` (dependency-cruiser, rules in `.dependency-cruiser.cjs`) enforces: no circular imports; admin sections never import each other (shared admin code goes in `src/app/admin/data/`, top-level `src/app/admin/*.ts`, `src/app/core` or `src/app/shared`); `src/app/admin/data/` holds admin-only data access, may import only `core`, and is importable only from admin; pages never import other pages or admin; `core`/`shared` never import `pages`/`admin`; `admin` and `pages` never import each other; test helpers (`fake-*.ts`, `testing/`) live only in `src/app/core/testing/`; production code never imports `core/testing/`; no orphan modules in `src/app`; `@supabase/supabase-js` is imported only by `src/app/core/supabase.service.ts` (type-only imports are allowed elsewhere; re-export from that file when you need a value).
- Reading a failure: each line is `error <rule>: <from> -> <to>`. Find the rule by name in `.dependency-cruiser.cjs`; its `comment` says how to fix it. Fix the code (move the file or extract the shared part); do not add ignores.
- `bun run check:dupes` (jscpd, `.jscpd.json`) scans `src/` and `scripts/` TypeScript and HTML for copy-pasted blocks of 60+ tokens and fails when total duplication exceeds the `threshold` percentage. Failures list both file ranges of each clone; extract the shared code. The JSON report is written to `.jscpd-report/` (gitignored). Lower the threshold when duplication drops; never raise it.
- `bun run graph:deps` regenerates `docs/architecture/dependency-graph.md` (Mermaid, collapsed to `core` and `<area>/<section>`). Rerun it when the module layout changes. `bun test scripts/depcruise-rules.test.ts` proves each rule fires on a fixture.

## Database

- The live Supabase project's connection string is in `.env` (gitignored) in the main checkout as `SUPABASE_DB_URL`, using the session pooler on port 5432 (the 6543 transaction pooler breaks prepared statements). Never print it, and never put it in Netlify: Netlify only gets `SUPABASE_URL` and `SUPABASE_ANON_KEY`, which the build guard checks.
- Apply migrations with `bun run db:migrate` only after the migration set includes row-level security and grants for every table it creates. A table must never be reachable through the public API without its policies.
- This project does **not** grant table privileges to `anon`/`authenticated` by default. Every new table needs explicit grants in its migration, and the RLS test bootstrap mirrors these defaults so a missing grant fails the tests.
- Never edit an applied migration; add a new one.

## Tests against Supabase

- Specs never mock the Supabase client or app services by hand. Use the single fake in `src/app/core/testing/fake-supabase.ts`; it mirrors row-level security per table as `tests/rls/matrix.test.ts` asserts.
- A feature that needs a new table in the fake adds that table to the existing store and access model. Never start a second fake or a per-feature fake file.
- Every table except `events_log` must have the audit columns, `is_active`, and the audit and events-log triggers; a test enforces it.

## Feature map and claims

- `docs/feature-map.yaml` says where each feature lives, who can use it, what it does today and which tests prove it; `docs/feature-map.md` explains the format. Read your feature's entry first, and never edit files another feature owns or a `shared` file; if the work needs one, stop and report to the conductor.
- Update the feature map in the same PR whenever a feature's routes, files or behaviour change, run `bun scripts/feature-map.ts write` to refresh the table, and `bun scripts/feature-map.ts check` (also part of `bun run test:scripts`) must pass.
- The conductor writes a claim per worker in `.orchestra/claims/` (not committed): `branch`, `ticket`, `features`, `extra`. Run `bun scripts/claims.ts overlap <claims...>` before spawning workers and `bun scripts/claims.ts diff <claim> [base]` on each worker's branch before merging it.
