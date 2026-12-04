# District packs

District Atlas is two things kept apart:

- **The platform** (this repository, public, MIT): the app, the print studio, the data
  pipeline, the themes. Its code names no district.
- **A district pack** (one per district, usually a private repository): that district's
  settings, data, map files and logos. The platform reads it from a folder called
  `district/`.

A district never edits the platform to change its own content, and platform improvements
reach every district by moving to a newer platform version.

## What is in a pack

```
district.json                   who the district is (name, state district code, website)
platform.ref                    the platform version this pack is built with
data/
  sources/                      snapshots the pipeline downloads, with where and when
  sources/district/             facilities and departments transcribed from the district's site
  overrides/                    corrections confirmed by district staff
  registry/                     stable ids, so links keep working across refreshes
  processed/                    what the app loads (generated)
public/
  map-assets/                   basemap and terrain cut to the district (generated)
  site-logos/                   logos and their manifest
verification-report.md          what was cross-checked and what still needs a person (generated)
tests/                          optional: tests of this district's data and of the app showing it
NOTES.md                        the district's own open questions
.github/workflows/atlas.yml     runs the pipeline for this pack
Dockerfile                      builds this district's site
```

`district.json` is described field by field in `src/domain/district.ts`, which also
validates it.

## Starting a pack for a new district

California districts only, for now: the pipeline reads the California Department of
Education's school directory and boundary files.

1. Create a new private repository and copy the contents of `pack-template/` into it.
2. Fill in `district.json`. The one value that drives everything is `cdCode`: the 7-digit
   county-district code (the first seven digits of any of the district's CDS codes).
3. Run the "Atlas data" workflow with the task `refresh`. A GitHub runner downloads the
   public sources, cuts the basemap and builds the data. Ten to twenty minutes.
4. Read `verification-report.md`. Add the district's non-school sites to
   `district/data/sources/district/facilities.json`, each with the page it was read from, and run
   `refresh` again.
5. Optional: run the task `logos`, look at every image, and list the good ones in
   `district/public/site-logos/manifest.json`.
6. Build it: `docker build -t district-atlas .`, or locally as below.

The quickest way through steps 2 to 5 is to give a coding agent the prompt in
[new-district-prompt.md](new-district-prompt.md). Doing it by hand works too: every file
involved is plain JSON.

## Tests

The platform's own tests cover code that needs no district. Tests that assert a
district's data (how many sites, which names, what a poster contains) belong to the pack:
`tests/unit/*.test.ts` run with `npm test` and `tests/e2e/*.spec.ts` with
`npm run test:e2e`, both from the platform with the pack in place.

## Working locally

Clone the platform, then clone the pack into it as `district/` (the platform's
`.gitignore` leaves that folder alone):

```sh
git clone https://github.com/jgmachine/district-atlas.git
cd district-atlas
git clone <your pack repository> district
npm ci && npm run dev
```

Platform changes are committed in the outer repository and pack changes in `district/`.
With a coding agent, open the pack repository and add the platform as a second
repository, or the other way round, depending on which one the work is in.

## Moving a pack to a newer platform

Change `platform.ref` to the new tag (or leave it at `main` to follow the latest), run the
workflow's `check` task, and rebuild. If the platform changed the shape of
`district.json` or of the data, `check` fails with a message naming the field.

## What must never go in a pack that is public, or in the platform

Internal data: ticket counts, staff assignments, network details, anything about
students. A built site sends everything in the pack to every browser that opens it. That
kind of data needs sign-in and a server-side API first (see `docs/deployment/README.md`).

Logos belong to each district. Keep them in the district's own pack.
