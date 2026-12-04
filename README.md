# District Atlas

A map-centric view of a school district: where its schools and facilities are, drawn on real geography, with a print studio for large-format wall maps and a full-screen mode for a wall display.

The platform names no district. Everything about one district (its settings, data, map files and logos) lives in a **district pack** in `district/`. Any California district can make its own pack from public sources: see [docs/packs](docs/packs/README.md), which includes a prompt to hand to a coding agent.

Built on public data only. Passing checks is **not approval for production use**; each district decides that for itself.

| Explore                                                | Print studio                                                           | Display                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Interactive map, site directory, search, site profiles | Vector posters from 11 × 17 to 36 × 48 in, exported as PDF, SVG or PNG | Chrome-free overview for a TV or large monitor |

## What works today

- **Explore**: real basemap of the district's area (OpenStreetMap via a self-hosted Protomaps extract), the CDE district boundary, district-run and charter sites, category filters, layer toggles, search by name, street or CDS code, shareable site links, five themes.
- **Looks and views** (all optional, see [ADR 0010](docs/decisions/0010-presentation-features.md)):
  - **3D view**: tilted camera, extruded buildings, raised terrain, a column per site as tall as its enrollment, lit from where the sun actually is.
  - **City lights** (night map with glowing streets) and **Console** (wireframe city on a dispatch screen) themes, on screen and in print.
  - **Distances**: mile rings round a base site and a line that travels to the site you pick, with the straight-line distance.
  - **Enrollment** layer: circles sized by CDE enrollment.
  - **Elevation tint** layer: the land coloured by height, from the valley floor up into the foothills. Striking with terrain shading at whole-district scale.
  - **Save a picture**: the current view as a PNG with title and attribution.
  - **School logos**: the district's and its schools' own logos, read from their websites (see [`district/public/site-logos/`](district/public/site-logos/README.md)), on profiles, in the tour and as badges on the map. The "School logos" layer switches the badges off.
- **Print studio**: a dedicated vector renderer (not a screenshot of the map). Size presets and custom sizes, portrait or landscape, main-area or whole-district extent, legend, site index with grid references, inset map, scale bars, north arrow, attribution. Exports PDF, SVG and PNG.
- **Display mode**: `#/display`, configurable from the link. `?tour=on` flies from site to site with a caption for each; `?3d=on` tilts the overview; `?theme=cycle` changes theme every lap and `?theme=auto` switches to City lights after sunset. Example for a lobby screen: `#/display?tour=on&theme=auto`.
- **Data pipeline**: reproducible fetch → build → validate, with a generated [verification report](district/verification-report.md).

See the [roadmap](docs/roadmap.md) for what is partial, planned and deliberately deferred, and for known limitations.

## Quick start

Requires Node.js 22.12 or newer.

```bash
npm ci
npm run dev          # http://127.0.0.1:5173
```

The repository already contains a data snapshot and basemap extract, so the app runs without any network access beyond `npm ci`.

## Hosting it

It is a static site. For a district server, `docker compose up -d --build` serves it on port 8080; see [docs/deployment](docs/deployment/README.md) for updates, wall screens, HTTPS and what must change before any internal data is added.

## Commands

| Command                                                  | What it does                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev`                                            | Development server with hot reload                                                                |
| `npm run build`                                          | Type-check and build the static site into `dist/`                                                 |
| `npm run preview`                                        | Serve the production build on http://127.0.0.1:4173                                               |
| `npm run check`                                          | Type check, lint, unit tests and build in one go                                                  |
| `npm test`                                               | Unit tests (Vitest), including real poster renders                                                |
| `npm run test:e2e`                                       | Browser tests (Playwright) against the production build                                           |
| `npm run lint` / `npm run format`                        | ESLint / Prettier                                                                                 |
| `npm run data:refresh`                                   | Fetch sources, rebuild processed data, validate (needs internet and the `pmtiles` CLI)            |
| `npm run data:build`                                     | Rebuild processed data from the snapshots already in the repo (offline)                           |
| `npm run data:validate`                                  | Check the processed data against the schema                                                       |
| `npm run poster:export -- --size 36x48 --theme midnight` | Render a poster from the command line (SVG, plus PDF and PNG preview when a browser is available) |

End-to-end tests need a Chromium: `npx playwright install chromium`, or set `CHROME_PATH` to an installed Chrome.

## How it is put together

```
src/
  app/            application shell: top bar, Explore page, view state, About dialog
  domain/         canonical site model (Zod), categories, search; no UI or map imports
  integrations/   the one place that reads the public dataset
  features/
    map/          MapLibre canvas, basemap cartography, style builder, overlays
    sites/        directory sidebar and site profile panel
    layers/       registry of toggleable layers
    themes/       theme definitions (UI + map + print from one object)
    print/        poster renderer, label placement, exporters, Print Studio UI
    display/      Display Mode
  lib/            small shared helpers (geography maths, hash router)
data/
  sources/        raw snapshots as downloaded, each with provenance metadata
  overrides/      district-verified corrections; never overwritten by imports
  registry/       stable site and program ids
  processed/      what the app reads: sites.json, district-boundary.geojson, manifest.json
scripts/          data pipeline, poster export, developer aids
public/map-assets basemap and terrain extracts (PMTiles)
docs/             architecture, decisions (ADRs), data sources, development, security, roadmap
```

Start with [docs/architecture/overview.md](docs/architecture/overview.md). Significant choices are recorded in [docs/decisions](docs/decisions/). AI coding agents: read [AGENTS.md](AGENTS.md) first.

## Data and attribution

- Schools, district record and district boundary: California Department of Education.
- Other district facilities: the district's own website, transcribed by hand with the source page recorded.
- Basemap: © OpenStreetMap contributors, available under the Open Database License; tiles by Protomaps.
- Optional terrain shading: © Mapterhorn.

Details, licences and how to refresh: [docs/data-sources/README.md](docs/data-sources/README.md).

"Source verified" in this project means automated checks against authoritative public sources passed. It does not mean a person confirmed the site. Four sites and one department currently await district review; they are listed in the verification report.

## Security posture in one paragraph

A static site with no server, no accounts and no secrets, serving only public information. No third-party requests at runtime: fonts, tiles and data are bundled. Adding internal or sensitive data requires server-side authorisation first; hiding a layer in the UI is not access control. See [docs/security/README.md](docs/security/README.md).

## Licence

MIT; see [LICENSE](LICENSE). That covers the platform's code. A district pack's contents (data snapshots, logos) belong to their sources and the district, and are not part of this repository. Third-party licences are listed in [docs/security/dependencies.md](docs/security/dependencies.md).
