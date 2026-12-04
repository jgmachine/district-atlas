# 0006. Dedicated vector print renderer with outlined type

Status: accepted (2026-12-03)

## Context

The printed wall map is a core reason for the project. A 36 × 48 in sheet at 300 dpi is 10,800 × 14,400 pixels, beyond what a single WebGL canvas reliably provides, and a canvas export is raster in any case. Automatic label collision on the interactive map hides labels; a wall map must not lose a school.

## Alternatives

- **Export the MapLibre canvas** (directly or with an export plugin): raster only, limited by GPU texture size, label placement not controllable, no page composition.
- **Tiled high-resolution canvas capture**: solves size, still raster, still no control of labels.
- **Server-side renderer** (MapLibre Native, Mapnik, QGIS layouts): professional output, but needs a server or desktop GIS and a second copy of the cartography.
- **Browser print (`window.print`) of an HTML layout**: vector, but depends on the print dialog and the user's settings for page size.
- **A renderer of our own that draws SVG from the vector tiles.** Chosen.

## Decision

`renderPoster(spec, data, { tiles, fonts })` reads vector tiles for the map extent from the same PMTiles archive, projects them to page coordinates in points, and writes one SVG document at the real sheet size. It also draws the district boundary, site markers, labels, an index grid, and a title block with legend, site index, inset map, north arrow, scale bars and sources.

- **Labels:** each site tries eight positions beside its marker, then the same directions further out with a leader line; if every position collides the least-bad one is used and a warning is reported. Street, creek, park and place names are placed afterwards and are dropped when they would collide.
- **Type:** text is set with the fonts' own metrics using opentype.js and written as outlines.
- **Export:** SVG as is; PDF with jsPDF + svg2pdf.js at the exact page size; PNG rasterised in strips and encoded as a stream, with the physical resolution written into the file.
- The renderer has no DOM or MapLibre dependency, so the same code runs in the Print Studio, in unit tests and in `npm run poster:export` (which also produces a PDF through Chromium's print engine as an independent second route).

## Reasoning

True vector output at any size, deterministic label placement that can guarantee completeness, one cartography definition shared with the screen through the theme, and no server.

## Trade-offs

- A second implementation of the basemap drawing exists (simpler than the interactive style, but it must be kept in step when the tile schema or palette changes).
- Outlined text is not selectable or searchable in the PDF, and small text is slightly heavier than hinted fonts on low-resolution printers. In exchange, output is identical everywhere and nothing depends on fonts at the print shop.
- Labels along lines are straight, placed on the straightest stretch; long curved roads may go unlabelled.
- Web Mercator is used because the tiles are in it. Over this area the scale varies by well under 1 %; the sheet states the latitude at which the printed scale is exact.
- Colours are RGB. A print shop will convert to its press profile; dark themes use a lot of ink. A proof print is recommended before a final large-format run.

## Validation performed

Page box equals the sheet size in points (checked in unit and browser tests and with `pdfinfo`); PDFs contain no raster images and no font dependencies (`pdfimages`, `pdffonts`); the PDF was rasterised with an independent renderer (Poppler) and compared with the preview by eye. See `docs/development/README.md` for how to repeat this.
