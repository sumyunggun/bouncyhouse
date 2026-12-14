# bouncyhouse — project instructions

## PR evidence: screenshots

For any PR that changes rendered UI (a page, component, or layout a user would actually see), include before/after screenshots in the PR description, not just a prose description of the change:

1. Serve the app locally (`bun run start`, or `ng serve`) on a free port.
2. Capture each changed route with headless Chromium: `chromium-browser --headless --disable-gpu --no-sandbox --window-size=1280,900 --screenshot=<path>.png <url>`.
3. Commit the PNGs into the PR branch (e.g. under `docs/screenshots/<pr-or-ticket>/`) and reference them in the PR body via the raw GitHub blob URL (`https://github.com/<owner>/<repo>/blob/<branch>/<path>?raw=true`) — the GitHub API has no endpoint to attach an image to a PR description directly, so this is the reliable path without a human dragging files into the web UI.
4. Skip this for PRs that only touch placeholder/scaffold pages with no real markup yet — a screenshot of unstyled placeholder text isn't evidence of anything. Once a page has real content, screenshot it.

Stop the dev server/background process you started once screenshots are captured.
