# 0002. MapLibre GL JS 6

Status: accepted (2026-12-03)

## Context

The map must be beautiful, fully restylable for themes, free of per-request fees, and able to run from self-hosted data.

## Alternatives

- **MapLibre GL JS.** Open source (BSD-3), vector rendering with a declarative style specification, reads PMTiles through a small protocol adapter.
- **Leaflet with raster tiles.** Simple, but styling is fixed by whoever rendered the tiles; themes would mean several tile sets.
- **Commercial SDKs (Mapbox GL JS v2+, Google Maps, ArcGIS).** Capable, but need keys, accounts and usage terms, and tie the styling and hosting to a vendor.
- **OpenLayers.** Strong GIS feature set; vector-tile styling is less direct than MapLibre's style specification.

## Decision

MapLibre GL JS 6.20 with the PMTiles protocol.

## Reasoning

- Version 6 lets a style declare font files (`font-faces`), so map labels use the bundled IBM Plex files and no glyph server exists.
- The style is JSON, so "style = f(state)" is natural and testable.
- Active project with a public roadmap and wide adoption.

## Trade-offs

- Requires WebGL 2. Browsers without it see a clear message and keep the directory. Version 6 is ESM-only and needs its worker URL set explicitly in bundlers (`MapCanvas.tsx`).
- Symbol collision only knows about symbols, so a transparent "footprint" symbol is drawn over each marker to keep names off the dots.
- Version 6 is recent (July 2026). The lockfile pins the exact version; upgrade deliberately and re-run the browser tests.

## Consequences

The basemap provider can change without touching site code: only `basemapStyle.ts` knows the tile schema. Three.js-style custom layers and 3D terrain remain available later.
