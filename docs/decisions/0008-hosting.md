# 0008. Hosting deferred; the build stays host-neutral

Status: accepted (2026-12-03)

## Context

The district has not chosen where this will run. Candidates include an internal container, district infrastructure, a platform service, or plain static hosting.

## Decision

Make no hosting decision. Keep the artefact neutral: `npm run build` produces `dist/`, with relative asset paths (`base: './'`), hash routing, no environment variables, and no calls to outside services.

## What a host needs to provide

- Static file serving over HTTPS. Nothing else.
- Sensible caching: hashed files under `assets/` can be cached forever; `index.html` and `map-assets/` should revalidate.
- Recommended response headers are listed in `docs/security/README.md` (a Content Security Policy that allows only same-origin resources plus `blob:` workers and images).

A container is one line of configuration around any static web server; no Dockerfile is included until a target exists, to avoid shipping an untested one.

## Consequences

Publishing internally before authentication exists is acceptable only because everything shown is already public. The moment a non-public layer is added, hosting, authentication (OpenID Connect against Google Workspace or Microsoft 365) and server-side authorisation must be decided together.
