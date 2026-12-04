# 0003. Self-hosted Protomaps extract; CDE as the authority for schools and boundary

Status: accepted (2026-12-03)

## Context

Geography must be real and verifiable, the app should not depend on external services while running, and licensing must be clean for both screen and print.

## Decision

- **Basemap:** a regional extract of the Protomaps daily build (OpenStreetMap data, schema v4), cut with `pmtiles extract` to the district boundary's bounding box plus a 0.06° margin, zoom 0 to 15. About 7 MB. Committed to the repository under `district/public/map-assets/`.
- **Schools and the district record:** the California Department of Education public schools directory (`pubschls`), filtered to CDS district code 04-61424.
- **District boundary:** CDE "California School District Areas 2025-26" feature service.
- **Cross-check:** CDE "California Public Schools 2025-26" GIS layer (a second coordinate and Census Day enrollment).
- **Facilities that are not schools:** the district website, transcribed by hand with the page and date recorded; geocoded with the U.S. Census geocoder when no CDE record shares the address.
- **Terrain (optional layer):** Mapterhorn terrain tiles, same bounding box, zoom 0 to 12.

## Alternatives considered

- **Hosted tile APIs** (Protomaps API, MapTiler, Stadia): convenient, but a runtime dependency with keys and quotas.
- **Building tiles ourselves with Planetiler** from a Geofabrik extract: full control, but a Java toolchain and far more data than a district needs. Worth revisiting only if the Protomaps schema becomes limiting.
- **County or city GIS** for streets and parcels: authoritative locally, but coverage, licensing and formats vary; a candidate for future layers (parcels, city limits) rather than the basemap.
- **Scraping the district website for school locations:** it publishes names and links, not coordinates. It is used only as a cross-check of which schools the district lists.

## Reasoning

OpenStreetMap coverage of the first district's area is detailed (streets, creeks, parks, building footprints). The CDE is the body that assigns CDS codes and maintains district boundaries with the Census Bureau, so it is the right authority for "which schools, where, and what is the district". Keeping two CDE datasets side by side lets the pipeline detect disagreements automatically.

## Trade-offs

- The basemap is a snapshot (build 20261203). Streets change slowly; refresh it when a new subdivision or school site matters.
- The archive is loaded into memory in one request instead of with HTTP range requests. Simple and host-independent at 7 MB; switch to range requests if the extract grows beyond a few tens of MB.
- OpenStreetMap is community-edited. It is used for context, never as the source of a district site's position.

## Licensing and attribution

- OpenStreetMap data: Open Database License 1.0. The tiles and the rendered maps are Produced Works; the visible credit "© OpenStreetMap contributors" appears on the map, in Display Mode and on every poster.
- Protomaps tiles: credited alongside.
- CDE data: published as open data with no licence statement on the catalogue pages; credited as the source on screen and in print.
- Mapterhorn: "© Mapterhorn" shown when the terrain layer is on. The terrain layer is not drawn on posters yet.

No tiles are fetched from OpenStreetMap's own tile servers at any point.
