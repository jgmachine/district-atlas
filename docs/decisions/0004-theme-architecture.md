# 0004. One theme object for UI, map and print

Status: accepted (2026-12-03)

## Context

The brief asks for several visual themes without rewriting the map, starting with Midnight and one light theme.

## Decision

A theme is a single TypeScript object (`features/themes/themes.ts`) with three palettes: `ui`, `map`, and `category`. `applyTheme()` writes the UI palette to CSS custom properties; Tailwind tokens point at those variables. `buildStyle()` and `renderPoster()` read the `map` and `category` palettes directly.

Three themes shipped first: **Midnight** (the brief's palette), **Executive** (cool light) and **Blueprint** (drafting blue). **City lights** and **Console** were added later as two more theme objects with optional fields (`glow`, `wireframe`) that the map style and the poster renderer both honour; see [ADR 0010](0010-presentation-features.md).

## Alternatives

- Separate MapLibre style JSON per theme: duplicates fifty layers per theme and drifts.
- CSS-only theming: cannot reach the WebGL map or the poster.
- A design-token build step (Style Dictionary): more machinery than three themes justify.

## Trade-offs

Colours for the UI live in TypeScript rather than CSS, so a designer edits a `.ts` file. In exchange, adding a theme is one object and every surface follows, which a unit test confirms (same layers, different colours).

## Consequences

A "District Brand" theme needs only the official colours. A "Monochrome" print theme is a palette, not a feature.
