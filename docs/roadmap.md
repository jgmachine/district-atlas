# Roadmap and status

A living document. Update it in the same pull request as the change it describes.

## Implemented

- Explore: basemap, district boundary with the outside dimmed, sites in categories, search, category and layer toggles, site profile with verification detail, shareable site links, coordinate ticks, scale and attribution, five themes, phone layout.
- Looks and views: 3D view with sunlight and enrollment columns, City lights and Console themes (screen and print), distance view with mile rings, enrollment circles, elevation tint, save-a-picture, and the district's and schools' own logos on profiles, in the tour and as map badges.
- Print Studio: vector poster renderer; 11 × 17, 18 × 24, 24 × 36, 36 × 48 in and custom sizes; portrait and landscape; main-area and whole-district extents; legend, site index with grid references, inset, scale bars, north arrow, sources; PDF, SVG and PNG export.
- Display Mode with link options for view, theme (including cycle and auto), clock, 3D and a flyover tour.
- Data pipeline (fetch, build, validate), stable id registry, overrides, generated verification report, GitHub Actions refresh.
- Unit tests, browser tests, CI, Dependabot, pull request template.
- Documentation: architecture, ten ADRs, data sources, development, security, agent instructions.

## Partly implemented

| Area                         | State                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Terrain shading              | Works on screen as an optional layer, off by default. Not drawn on posters. Attribution text should be reviewed against Mapterhorn's terms before wider use. |
| Print: landscape title block | Functional; the column has spare room and the type could be larger.                                                                                          |
| Print: curved labels         | Street and creek names are straight; long curved features can go unlabelled.                                                                                 |
| Print: whole-district extent | Site names crowd in the built-up core at this scale; the inset carries markers without names.                                                                |
| Accessibility                | Keyboard, focus, labels, reduced motion done. No audit; no screen-reader equivalent for the map beyond the directory.                                        |
| District facilities          | Only facilities with a published address are mapped (for example the district office).                                                                       |

## Planned next

0. A small public sample pack, so the platform's own tests and CI run without any district's private pack (today they assume the first district's pack is in `district/`).

1. District review pass, recorded through `district/data/overrides/`.
2. District Brand and Monochrome themes.
3. More public layers: city limits from an authoritative source, trustee areas, attendance boundaries (the district publishes boundary maps), neighbouring districts (data already fetched).
4. Print refinements: labels along curves, terrain or contour lines, saved poster presets.
5. Presentation ideas not yet built: an oblique (bird's-eye) poster with extruded buildings; a time-of-day slider for the 3D light; a recorded video of the tour; campus footprints from district drawings, so each school stands out as a block.
6. Hardening: pin Actions to commit hashes, enable branch protection and secret scanning, test the recommended response headers on a real host.

## Deferred decisions

| Decision                                                                                                       | Why it waits                                                                                |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Hosting                                                                                                        | No non-public data yet; the build is host-neutral (ADR 0008).                               |
| Authentication and authorisation                                                                               | Needed with the first level 2 layer; to be designed with hosting (security README).         |
| Database                                                                                                       | No data that needs one (ADR 0007).                                                          |
| Operations view and integrations (service desk, network monitoring, wireless, inventory, projects, facilities) | Each needs an owner, a system of record, read-only credentials and the security work above. |
| Source code licence                                                                                            | A district decision.                                                                        |
| Repository home                                                                                                | Currently a personal GitHub account; move to a district organisation when one is chosen.    |

## Known defects and limitations

- OpenStreetMap has building footprints for only part of many towns, so the 3D view and building layer are uneven. Building heights are doubled and terrain is raised 1.5 times in 3D.
- Distances are straight lines between map positions. The app has no routing, so it shows no drive times.
- Saving files (posters, "Save a picture") is a normal download in a browser tab. A host that sandboxes the app and blocks downloads has to offer its own save service; the Claude preview's is supported (`src/lib/download.ts`), and anywhere else the app says the file could not be saved rather than failing silently.
- The basemap and data are snapshots (OpenStreetMap as of 2026-12-03; CDE as of 2026-12-04 UTC). They do not update on their own.
- "Checked" dates are in UTC and can read a day ahead of Pacific time.
- Panning stops at the edge of the basemap extract, so on wide screens the whole district cannot be centred with much margin.
- A site reached by link turns its category on; it does not turn it back off when deselected.
- Marker hover feedback is drawn for circles and rings; square markers only change the cursor.
- PNG export is capped at about 170 megapixels (36 × 48 in at 300 dpi fits; larger custom sizes need a lower resolution or the PDF).
- PDF text is outlined, so it cannot be searched or selected.
- Colours are RGB; print shops convert to their own profile.
- CI's first run on GitHub was not observed from the development sandbox (no API access there); check the Actions tab.
- The app has been run in desktop Chromium (headless, software WebGL) and at a phone-sized viewport. It has not been tried on real phones, Safari or Firefox.

## Technical debt

- Two renderers know the tile schema (`basemapStyle.ts` for screen, `drawBasemap()` for print). A shared table of feature classes would remove the duplication.
- `renderPoster.ts` is long; the title block could move to its own module.
- Font files are imported in two places (map style and poster resources).
- The main JavaScript chunk is about 1.6 MB (MapLibre is most of it). Acceptable on a district network; split if it matters.
- Tests do not compare screenshots; visual regressions are caught by eye.

## Opportunities

- Technology layer: site connectivity, wireless coverage, refresh cycles, with Technology Services as the first internal audience.
- Facilities and Maintenance: modernisation projects and work-order summaries by site.
- Transportation: bus yards, routes and stops from the public GTFS feed if the district publishes one.
- Emergency planning overlays from county open data.
- A public-facing "find my school" view, if attendance boundaries are added.
