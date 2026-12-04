# Development guide

## Setup

```bash
node --version     # 22.12 or newer
npm ci
npm run dev
```

No environment variables are needed. The data snapshot and basemap are in the repository.

## Everyday loop

1. Change code.
2. `npm run check` (type check, lint, unit tests, production build).
3. `npm run test:e2e` (builds must be current: run `npm run build` first).
4. Look at the result in a browser.

## Tests

| Layer      | Tool       | Where                                      | Notes                                                                                    |
| ---------- | ---------- | ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Unit       | Vitest     | `src/**/*.test.ts`, `scripts/**/*.test.ts` | Includes schema checks on the real dataset and full poster renders from the real basemap |
| End-to-end | Playwright | the pack's `tests/e2e/`                    | Runs the production build in Chromium with software WebGL                                |

Tests use the real data snapshot wherever behaviour depends on it, and small synthetic inputs for isolated rules (name matching, address keys, label placement). Synthetic values never leave test files.

To run browser tests without downloading Playwright's Chromium: `CHROME_PATH=/path/to/chrome npm run test:e2e`.

Automated tests show that behaviour and dimensions are right. They do not judge appearance, and tests written with AI assistance are not independent proof of correctness. Review output by eye.

## Looking at the app and the posters

```bash
# Screenshot a page (waits for the map to settle)
node scripts/dev/screenshot.mjs http://127.0.0.1:5173/#/explore/lincoln-high-school out.png 1440 900
PREFS='{"themeId":"executive"}' CLICK='Show the whole district' node scripts/dev/screenshot.mjs http://127.0.0.1:5173/ out.png

# Render a poster without the app
npm run poster:export -- --size 36x48 --theme midnight --out exports
npm run poster:export -- --size 24x36 --orientation landscape --theme executive --extent district

# Inspect a region of a poster at print scale: x y w h in points, then zoom
node scripts/dev/poster-crop.mjs exports/poster.svg crop.png 1150 1050 900 700 1.4

# See what a basemap tile contains
node scripts/dev/inspect-tiles.mjs
```

## Checking a poster before sending it to print

1. `pdfinfo poster.pdf`: the page size must be the sheet size in points (36 × 48 in is 2592 × 3456 pt).
2. `pdfimages -list poster.pdf` should list nothing (fully vector); `pdffonts poster.pdf` should list nothing (text is outlined).
3. Open the PDF at 100 % and read the smallest text: street names, the site index, the sources.
4. Check every site in the index appears on the map, and that warnings in the Print Studio are understood.
5. Order a small proof (a section at full scale) before a large-format run, especially for the dark themes.

## Changing the map's look

- Colours: `src/features/themes/themes.ts`.
- Which features draw, at what zoom and weight on screen: `src/features/map/basemapStyle.ts`.
- The same for print: `drawBasemap()` in `src/features/print/renderPoster.ts`.
- The tile schema is documented at https://docs.protomaps.com/basemaps/layers.

## Environment notes

- **Cloud sandboxes** often block data hosts. The app and all tests run offline; only `npm run data:fetch` needs the internet. Use the Data refresh workflow there.
- **Headless WebGL:** MapLibre needs WebGL 2. Chromium flags `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` are set in `playwright.config.ts` and the screenshot script.
- **Display Mode on a kiosk:** open `#/display?view=sites&theme=midnight` and press F for full screen. It makes no network requests after loading.

## Hosts that refuse `.pmtiles` files

Some static hosts serve only a fixed list of file types. For those, pack the archives into JSON in a copy of the build; the loader in `src/features/map/archives.ts` falls back to `<name>.pmtiles.json` when the plain file is missing:

```bash
npm run build && cp -r dist packed && node scripts/dev/pack-archives.mjs packed
```

The packed files are about a third larger and decode more slowly, so use the plain build wherever the host allows it.

## Releasing

There is no deployment. A release is a tagged commit whose CI is green and whose changes a person has reviewed:

```bash
npm version minor       # updates package.json and tags
git push --follow-tags
```

Rollback is `git revert` or checking out the previous tag and rebuilding; the build is reproducible from the lockfile and the committed data.
