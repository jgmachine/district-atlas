# Review of the original project brief

The brief asked for its assumptions to be challenged. This records where the build follows it, where it departs, and why. Each departure has an ADR.

## Followed as written

- MapLibre GL JS with a regional Protomaps PMTiles extract: no API keys, no recurring cost, self-hostable, full control of styling.
- Versioned JSON and GeoJSON instead of a database; Zod validation; Vitest and Playwright.
- Site model separating physical facility from school, programme and department, with stable ids and an override file.
- Four experiences sharing one dataset; Midnight palette as specified; a light theme; print as a first-class feature.
- Risk-level thinking: the release stays at level 1 (public information).

## Changed, with reasons

| Brief                                                            | Built                                                                                                           | Why                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Next.js as the leading suggestion                                | Vite + React static app                                                                                         | Nothing in a public-data release needs a server. A static build is the most portable and has the smallest attack surface. A server arrives with the first internal data source ([ADR 0001](../decisions/0001-application-stack.md)). |
| Export the map for print, possibly via a MapLibre export library | A separate vector renderer that reads the same tiles                                                            | A WebGL canvas exports pixels. Posters need vector linework, controlled label placement and a composed sheet ([ADR 0006](../decisions/0006-print-rendering.md)).                                                                     |
| Inter or Geist as candidate typefaces                            | IBM Plex Sans, Sans Condensed and Mono                                                                          | One family with a condensed cut suited to map labels; all three were on the brief's list or its sibling; bundled, no font service.                                                                                                   |
| Glyph PBFs for map text (implied by MapLibre)                    | Font files declared in the style (`font-faces`, MapLibre 6)                                                     | No glyph server and no generated glyph ranges to maintain.                                                                                                                                                                           |
| Range requests against the PMTiles file                          | Whole archive loaded into memory                                                                                | 7 MB is one request and works on any static host ([ADR 0003](../decisions/0003-geographic-data.md)).                                                                                                                                 |
| Operations in the navigation "when implemented"                  | Left out entirely                                                                                               | An empty Operations view invites placeholder data. It is on the roadmap.                                                                                                                                                             |
| Poster shows the district                                        | Default poster shows the main built-up area, with the whole district as an inset (and the reverse as an option) | All 22 district-run sites fall inside a rectangle of about 7.5 × 7.2 km, roughly 6 % of the district's area (about 850 km² as computed from the CDE boundary). On a whole-district sheet they collapse into a cluster.               |
| Text in exports                                                  | Outlined (drawn as shapes)                                                                                      | Identical output everywhere and nothing for a print shop to substitute. Cost: PDF text is not selectable.                                                                                                                            |

## Added beyond the brief

- An **index grid** on posters (letters and numbers on the neatline, references in the site index).
- **Automated verification** with a generated report: cross-checks between two CDE datasets, the CDE boundary and the district's own school list. It found real discrepancies on the first run.
- **Stable id registry** so identifiers survive renames.
- A **GitHub Actions data refresh**, because cloud development sandboxes often cannot reach data hosts.
- **Terrain shading** as an optional layer (Mapterhorn), off by default.
- Charter schools authorised by the district as a separate, hidden-by-default category, so the map never implies the district runs them.

## Not done, on purpose

Authentication, a database, internal integrations, deployment, and a plugin framework. Each is deferred until there is a concrete need; see the roadmap.
