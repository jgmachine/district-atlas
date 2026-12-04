# 0010. Presentation features draw only on data the app already has

Status: accepted (2026-12-03)

## Context

After the first build the request was for more visual impact: a 3D view, school logos, a look like a dispatcher's console, and whatever else would make the map more striking on a wall or in a slide. The first release is limited to public data, and the project's rule is that nothing on the map may be invented.

## Decision

Every presentation feature is built from data the app already holds, or from pure calculation, and is opt-in. The four original looks are unchanged.

| Feature                        | What it is made from                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 3D view                        | OpenStreetMap building footprints and heights, Mapterhorn terrain, CDE enrollment for the site columns  |
| Sunlight in the 3D view        | The sun's position over the district at the current time, calculated in `src/lib/sun.ts`                |
| City lights and Console themes | Two more theme objects; the same basemap drawn with street glow, or as outlines over a kilometre grid   |
| Display Mode tour              | The site list, visited nearest-neighbour from the district office                                       |
| Distance view                  | Great-circle distance between site coordinates, with mile rings round a chosen base site                |
| Elevation tint                 | Mapterhorn terrain heights, coloured by a ramp per theme                                                |
| Enrollment circles             | CDE Census Day enrollment                                                                               |
| Save a picture                 | The map as drawn, plus a strip with the title and the required attribution                              |
| Site logos                     | Header logos read from each school's own website on the district's domain, and the emblem cut from each |

## Reasoning and rules that follow

- **No simulated activity.** The Console theme borrows the feel of a dispatch screen (line work, grid, a sweep, a line travelling to a site), not its content. There are no incidents, alerts, statuses or vehicles, because the app has no such data and made-up ones could be mistaken for real. The sweep and the travelling line are decoration and are described as such in the code.
- **Distances are labelled as straight lines.** The app has no routing data, so it never shows drive times or routes. The panel and the site profile both say "straight line".
- **Exaggeration is stated.** Building heights are doubled in the 3D view (true heights read as flat at city scale) and terrain is raised 1.5 times. Columns are sized in screen pixels, so they compare sites with each other and are not to map scale. The status line says what the columns mean.
- **Logos come only from the district.** They are the district's marks. For the first district, at its IT director's request, a workflow read the header logo from each district-run school's own website (the build sandbox cannot reach those sites; a GitHub runner can). Every file was looked at before it was listed. The emblem used on badges is a crop of the published logo, never a redrawing. Charter schools' logos are not used. The manifest is read at run time and validated: file names in the logo folder only, known site ids only.
- **Themes still drive everything.** A theme adds optional fields (`glow`, `wireframe`); the interactive style and the poster renderer both honour them, so a new look prints the way it appears.
- **Posters stay vector.** Street glow in print is stacked translucent strokes, not a blur filter, so the PDF still contains no images.
- **Motion is optional.** The tour, the sweep and the travelling line jump or disappear when the system asks for reduced motion.

## Trade-offs

- The 3D view loads the terrain archive (8 MB) the first time it is used.
- OpenStreetMap has building footprints for only part of the first district's town, so some blocks stay flat. That is the state of the source, not a rendering fault.
- While a line is travelling in the distance view the style is rebuilt every frame for about a second. It is cheap at this size, and it keeps the map a pure function of state.
- The tour shows street-level position estimates for sites whose coordinates still need review; the caption says so.
