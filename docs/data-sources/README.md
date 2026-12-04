# Data sources and pipeline

Everything the app shows is built from public sources by three scripts. Nothing is typed in by hand except the short list of non-school facilities, and each of those cites the page it came from.

## Sources

| What                                  | Source                                                                                                                     | Used for                                                                        | Snapshot file                                                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Public schools and district record    | California Department of Education, [Public Schools and Districts data file](https://www.cde.ca.gov/ds/si/ds/pubschls.asp) | Schools, CDS codes, addresses, coordinates, status, charter flag                | `district/data/sources/cde/pubschls-district.tsv`                                                      |
| District boundary                     | CDE, [California School District Areas 2025-26](https://data.ca.gov/dataset/california-school-district-areas-2025-26)      | The service-area polygon                                                        | `district/data/sources/cde/district-area.geojson`                                                      |
| School points (GIS)                   | CDE, [California Public Schools 2025-26](https://data.ca.gov/dataset/california-public-schools-2025-26)                    | Second coordinate for cross-checking; Census Day enrollment                     | `district/data/sources/cde/school-sites.geojson`                                                       |
| The district's own school list        | [the district website's list of schools](https://www.example-district.org/our-schools/)                                    | Display names, school websites, cross-check of which schools the district lists | `district/data/sources/district/school-list.json` (transcribed)                                        |
| Non-school facilities and departments | the district website's department pages                                                                                    | Sites and departments that are not schools                                      | `district/data/sources/district/facilities.json` (transcribed)                                         |
| School and district logos             | The header of each district-run site's own website on the district's domain                                                | Logos on profiles, in the tour and as map badges                                | `district/public/site-logos/`, report in `district/data/sources/district/site-logos.fetch-report.json` |
| Street addresses to coordinates       | [U.S. Census Geocoder](https://geocoding.geo.census.gov/)                                                                  | Facilities with no CDE record at the same address                               | `district/data/sources/geocode/census-geocoder.json`                                                   |
| Basemap                               | [Protomaps](https://docs.protomaps.com/basemaps/downloads) daily build of OpenStreetMap                                    | Streets, water, parks, buildings, place names                                   | `district/public/map-assets/basemap/basemap.pmtiles`                                                   |
| Terrain (optional layer)              | [Mapterhorn](https://mapterhorn.com/)                                                                                      | Hill shading                                                                    | `district/public/map-assets/terrain/terrain.pmtiles`                                                   |

Every downloaded file has a sibling `*.meta.json` with the URL, retrieval time, byte count and SHA-256. Also kept for context: all of the county's rows of the CDE directory, and the neighbouring district boundaries (neither is shown yet).

## Pipeline

```
npm run data:fetch      needs internet + the pmtiles CLI     writes district/data/sources/, district/public/map-assets/
npm run data:build      offline, deterministic               writes district/data/processed/, district/data/registry/, the verification report
npm run data:validate   offline                              fails if the processed files break the schema or basic geography
npm run data:refresh    all three
```

**In a restricted environment** (for example a cloud coding sandbox), use the GitHub workflow instead: in the pack repository, edit `data/refresh.trigger`, push, wait for the "Data refresh" run, then pull. From the Actions tab the workflow can also be started by hand on the default branch.

**Locally**, install the `pmtiles` CLI from [github.com/protomaps/go-pmtiles/releases](https://github.com/protomaps/go-pmtiles/releases) and put it on `PATH`. Single steps: `npm run data:fetch -- --only=pubschls,boundary`.

A refresh is a normal commit. Read the diff of `district/data/processed/` and of `verification-report.md` before merging it.

## How records become sites

1. Rows with status Active or Pending whose CDS code starts with the district's 7-digit code become **programs**. Closed and merged rows are counted in the report and left out.
2. Category comes from CDE's instructional level and education option (`scripts/data-import/lib/normalize.ts`). Charter schools get their own category and `operator: 'charter'`.
3. Display names follow the district's own usage where the district lists the school; the CDE name is kept as `directoryName`.
4. Programs at the same normalised street address form one **site**. The district-run program with the largest enrollment names it.
5. Facilities from `facilities.json` are added. Their coordinate comes from a CDE record at the same address if there is one, otherwise from the Census geocoder (street-level, flagged).
6. Overrides are applied, checks run, and every site gets a verification status with notes.

## Verification statuses

| Status             | Meaning                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| District confirmed | A staff member confirmed it in the overrides file                                                                    |
| Source verified    | Active in the CDE directory, inside the CDE boundary, two CDE datasets agree within 250 m, and the district lists it |
| Needs review       | Sourced, but a check failed or the position rests on something weaker than a CDE school record                       |
| Unverified         | No usable coordinate; listed, not mapped                                                                             |

The current results are in [verification-report.md](verification-report.md) (generated).

## Correcting data: overrides

`district/data/overrides/sites.overrides.json` is applied after every import and is never overwritten.

```json
{
  "sites": {
    "transportation": {
      "location": { "latitude": 38.59, "longitude": -121.49 },
      "confirmedBy": "Staff member name",
      "confirmedOn": "2026-12-10",
      "note": "Entrance on Mill Street."
    },
    "valley-view-high-school": { "name": "Mill Street Campus", "shortName": "Mill St Campus" }
  },
  "programs": {
    "center-for-alternative-learning": {
      "hidden": true,
      "note": "Program closed; CDE record not yet updated."
    }
  }
}
```

Site fields: `name`, `shortName`, `category`, `location`, `hidden`, `confirmedBy`, `confirmedOn`, `note`. Program fields: `name`, `shortName`, `category`, `hidden`, `note`. Setting `confirmedOn` marks the site District confirmed. The example values above are illustrations of the format, not real corrections.

To add a facility the district has not published (for example Maintenance and Operations), add it to `district/data/sources/district/facilities.json` with its address and the source of that address, then run a refresh so it is geocoded.

## Attribution requirements

- **OpenStreetMap:** "© OpenStreetMap contributors" must be visible wherever the map is shown or printed. It is in the map's status line, in Display Mode and on every poster. Licence: Open Database License 1.0.
- **Protomaps:** credited next to OpenStreetMap.
- **CDE:** credited as the source of schools and the boundary.
- **Mapterhorn:** "© Mapterhorn" is shown while the terrain layer is on.

## Known gaps

Gaps are specific to a district, so they are kept in the pack: see `district/NOTES.md` and the generated `district/verification-report.md`.
