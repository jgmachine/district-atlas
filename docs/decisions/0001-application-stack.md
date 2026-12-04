# 0001. Static Vite + React + TypeScript application

Status: accepted (2026-12-03)

## Context

The first release shows public information: school locations, a boundary, a basemap. The sponsor has had good results with Next.js, PostgreSQL and Prisma, and wants the stack judged on its merits. The code will be continued by district staff and other AI agents, and hosting is undecided.

## Alternatives

- **Next.js (App Router).** Familiar to the sponsor; gives server rendering, API routes and a place for authentication later. For this release every one of those would be unused, while adding a Node server to run, patch and secure.
- **Vite + React single-page app.** Builds to plain files. Hosts anywhere, including an internal file server or object storage.
- **No framework (plain TypeScript + MapLibre).** Smallest, but the Print Studio and site panel are form-heavy UI where React earns its keep, and it is what future contributors expect.

## Decision

Vite 8, React 19, TypeScript 6.0 (strict), Tailwind CSS 4, Zustand for a small amount of view state, a 60-line hash router instead of a routing library.

## Reasoning

- No data in this release needs a server. A server that does nothing is still something to operate and defend.
- A static build is the most portable artefact there is, which matters while hosting is open.
- Hash routes (`#/explore/lincoln-high-school`) work on any file server without rewrite rules.
- React, TypeScript and Tailwind match the sponsor's experience and what coding agents handle well.

## Trade-offs

- No server-side rendering; irrelevant for an internal tool.
- When internal data arrives, a server component must be added. That is intended: it is the moment authorisation gets designed, not retrofitted.
- TypeScript is held at 6.0.x because typescript-eslint does not yet support TypeScript 7. Revisit when it does.

## Consequences

`npm run build` yields a folder that can be served by anything. A future backend should sit behind `src/integrations/` so features do not change. If that backend is substantial, moving the UI into Next.js or adding a small API service are both open; nothing here prevents either.
