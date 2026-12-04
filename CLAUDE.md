# Claude-specific notes

Follow [AGENTS.md](AGENTS.md); it is the shared source of truth and nothing here overrides it.

- **Cloud sessions have restricted network access.** Package registries and GitHub usually work; data hosts (CDE, data.ca.gov, Protomaps, Census) usually do not. Do not work around this or substitute other data. Use the pack's "Atlas data" GitHub workflow: in the district pack's repository, change `data/refresh.trigger`, push, then pull the commit the workflow adds.
- **Seeing the app.** Headless Chrome needs software WebGL: `scripts/dev/screenshot.mjs` already passes the right flags. Set `CHROME_PATH=/usr/bin/google-chrome` when Playwright's own browser is not installed.
- **Posters.** `npm run poster:export` renders without the app; `scripts/dev/poster-crop.mjs` screenshots a region at print scale for checking type and linework.
- **Commits** go on a branch, not `main`, and are opened as pull requests for a person to review.
