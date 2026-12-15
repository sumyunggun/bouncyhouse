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
4. Push `more_cowbell` and open (or update) a single PR into `master`. Do not open a separate PR for the side branch; delete it once merged.
5. The human merges the PR into `master`.
