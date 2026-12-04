# Architecture overview

District Atlas is a **static single-page application**: HTML, JavaScript, fonts, a JSON dataset and a PMTiles basemap, served as files. There is no server, database, account system or third-party service at runtime. That is a deliberate fit for the first release, which holds only public data (see [ADR 0001](../decisions/0001-application-stack.md), [ADR 0007](../decisions/0007-persistence.md)).

## The three flows

```
 DATA (build time)                APP (browser)                        PRINT (browser or Node)

 CDE directory ─┐                 integrations/publicData.ts           features/print/renderPoster.ts
 CDE boundary  ─┤ fetch → build   └ validates district/data/processed/*.json    ├ reads tiles from the same PMTiles
 district web  ─┤ → validate         │                                 ├ reads the same sites + boundary
 Census geocode ┘   │                ▼                                 ├ places labels (labeling.ts)
                    ▼             app/store.ts (theme, layers,         └ emits one SVG at real page size
 district/data/processed/*.json            categories)  +  URL hash (view,           │
 district/public/map-assets/*.pmtiles      selected site)                            ▼
                                     │                                 exporters.ts → PDF · SVG · PNG
                                     ▼
                                  features/map/buildStyle.ts
                                  style = f(theme, layers, categories, selection)
                                     │
                                     ▼
                                  MapLibre GL JS (MapCanvas.tsx)
```

Three properties hold the design together:

1. **One dataset, three consumers.** Explore, Display and Print all read `district/data/processed/` through `integrations/publicData.ts` (or the same files in Node). The poster cannot disagree with the map.
2. **The map style is a pure function of state.** `buildStyle()` returns a complete MapLibre style; `MapCanvas` calls `setStyle(..., { diff: true })` when state changes. There is one place that decides what the map looks like, and it is unit-tested without a browser.
3. **A theme is one object.** `features/themes/themes.ts` holds UI colours, map colours and category colours per theme. The UI reads them as CSS variables, the map and the poster read them directly.

## Modules and their boundaries

| Module                                           | Responsibility                                                                  | Must not                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------- |
| `src/domain`                                     | Site and Program schema, categories, search                                     | import React, MapLibre or features            |
| `src/integrations/publicData.ts`                 | Load and validate the public dataset; expose typed accessors                    | be bypassed by direct JSON imports elsewhere  |
| `src/features/map`                               | Map canvas, basemap cartography, declarative style, overlays, camera controller | know about panels, routing or print           |
| `src/features/sites`                             | Directory, search UI, site profile                                              | call MapLibre directly (use `mapController`)  |
| `src/features/layers`                            | Definitions of toggleable layers                                                | contain rendering code                        |
| `src/features/themes`                            | Theme objects and applying them to CSS variables                                | hard-code colours in components               |
| `src/features/print`                             | Poster spec, renderer, label placement, typesetting, export                     | depend on the DOM or MapLibre in the renderer |
| `src/features/display`                           | Display Mode and its flyover tour                                               | add its own data access                       |
| `src/app`                                        | Shell, page composition, view state                                             | hold domain logic                             |
| `scripts/data-import`, `scripts/data-validation` | Fetch, build, validate                                                          | run in the browser or at app start-up         |

## Sites and programs

A **Site** is a physical place with a stable id and one coordinate. A **Program** is a school, programme or department at a site. Several programs can share one address; that is one site with four programs. Future integrations (inventory, tickets, network, facilities) should key on `Site.id`, and can carry their own identifiers in `externalIds`. See [ADR 0005](../decisions/0005-site-model.md).

## Layers

`features/layers/registry.ts` lists every layer a user can toggle, with its source, geometry and access level. Style layers carry `metadata: { 'atlas:layer': <id> }`; `buildStyle` drops the ones that are off. To add a layer:

1. Add the definition to the registry (all layers are `access: 'public'` in this release).
2. Add its style layers in `features/map/`, tagged with the layer id.
3. If it needs new data, add the source to the pipeline and to `docs/data-sources/README.md`.
4. If it should print, draw it in `renderPoster.ts` too.

A layer whose data is not public needs a server that authorises the request before sending the data. See the security notes.

## Interface design notes

The interface borrows from drawing sheets rather than dashboards: a neatline with coordinate ticks around the map, a single status line with scale and attribution, and on posters a title block with index grid. Panels are flat with hairline rules, corners are nearly square, and type is IBM Plex (Condensed for labels and headings, Sans for text, Mono for coordinates and identifiers). Colour is reserved for the things that matter: site markers and the district boundary. Marker **shape** also carries meaning (circle: school, square: district facility, ring: charter), so colour is never the only cue.

## Where the first release stops

Operations (tickets, connectivity, projects) is not implemented and nothing in the UI pretends otherwise. The architecture anticipates it in three ways: sites have stable ids; the profile panel is built from independent sections; and `integrations/` is the seam where a server-backed, authorised data source would be added. See the [roadmap](../roadmap.md).
