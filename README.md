# bouncyhouse

Angular SPA + backend for a small/medium events rental business (jumping castles, mobile fridges, cabana tents, generators, stretch tents, tables & chairs, themed decorations, and a staffed bar service).

Phase 1 scaffold is in place: Angular standalone-component SPA (`src/`), Drizzle schema + migration setup (`db/`), design tokens in `src/styles.css`. See `docs/spec.md` for the handoff spec and `GLOSSARY.md` for domain terminology.

## Conventions

- Package manager: **Bun**, not npm/yarn.
- Branching: work happens on `more_cowbell`, PR'd into `master`. Never push directly to `master`.

## Development

```bash
bun install
bun run start   # ng serve
bun run test    # ng test
bun run build   # ng build
```

Database migrations (Drizzle Kit) — see `.env.example` for required env vars:

```bash
bun run db:generate   # generate migration from schema
bun run db:migrate    # apply migrations
```
