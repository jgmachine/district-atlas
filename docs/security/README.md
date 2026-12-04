# Security and responsible development

Proportionate to what this is today: a static site showing public information. This document says what protects it now, what is deliberately absent, and what must happen before that changes.

## Data classification

| Level                       | Examples                                                                                               | In this release      |
| --------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------- |
| 1. Public                   | School locations and addresses, public phone numbers, the district boundary, the basemap, printed maps | **Yes. Everything.** |
| 2. Internal                 | Staff assignments, project status, non-sensitive operational summaries                                 | No                   |
| 3. Sensitive operational    | Network topology, infrastructure detail, security-related information, privileged integrations         | No                   |
| 4. Regulated or high-impact | Student records, personnel information, administrative capabilities                                    | No                   |

**The rule that matters most:** anything bundled into this app is delivered to every visitor. `district/data/processed/` and everything under `public/` must stay at level 1. Hiding a layer in the interface is not access control. Data at level 2 or above needs a server that authenticates the user and authorises each request before the data leaves it.

## Current posture

- **No server, no database, no accounts, no secrets.** There is nothing to log in to and nothing to leak from configuration. No `.env` file is used.
- **No third-party requests at runtime.** Fonts, tiles, data and code are served from the same origin. No analytics, no CDNs, no map API keys.
- **Inputs are validated.** The dataset is parsed with Zod at start-up; the URL hash is parsed against an allow-list; search input is only ever compared, never rendered as HTML.
- **Logo fetching is narrow.** The logo task of the pack's "Atlas data" workflow reads home pages only from the district's own domain, downloads one image per site only from the district's hosts or its website platform's file store, checks the bytes are really a PNG, JPEG, WebP or SVG under 2 MB, and never runs anything it downloads.
- **Site logos are optional and validated.** `district/public/site-logos/manifest.json` is read at run time and treated as untrusted: only known site ids and plain image file names in that folder are accepted (no paths, no other hosts), and logos are shown through `<img>` or drawn to a canvas, neither of which runs scripts in an SVG.
- **No dynamic HTML.** The UI is React; there is no `dangerouslySetInnerHTML`. Poster SVG is built from numbers and escaped text and shown through an `<img>`, which does not run scripts.
- **Downloaded data is treated as untrusted** in the pipeline: size-limited, parsed as data, filtered by exact district code, validated against the schema, never executed.
- **Dependencies** are few, pinned by lockfile, listed with licences in [dependencies.md](dependencies.md), audited in CI (`npm audit --audit-level=high`) and kept current by Dependabot.
- **External links** open with `rel="noreferrer"`.

## Recommended response headers when it is hosted

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: geolocation=(), camera=(), microphone=()
```

`style-src 'unsafe-inline'` is needed because React sets inline styles and MapLibre positions elements with them. These headers have not been tested on a real host, since none has been chosen; test them when one is.

## Not done yet (honest list)

- No authentication or authorisation. Correct for level 1; a blocker for anything above it.
- No Content Security Policy is enforced by the app itself (a static site cannot set headers).
- GitHub Actions are referenced by version tag, not commit hash.
- No dedicated secret scanner in CI. Enable GitHub secret scanning and push protection on the repository.
- No formal accessibility audit. Keyboard operation, focus visibility, labelled controls and reduced-motion handling are in place and partly tested; the map itself is not accessible to screen readers, the directory is the equivalent.
- No penetration test, no threat model beyond this page.
- Not reviewed line by line by a person. See below.

## Before adding level 2+ data

1. Decide hosting and identity together: OpenID Connect against Google Workspace or Microsoft 365, using an established library. No home-made authentication or cryptography.
2. Put a server in front of the data. Authorise every request on the server, per layer and per role.
3. Keep protected data out of the static bundle and out of client-side environment variables.
4. Prefer read-only integrations with least-privilege service accounts; store their credentials in the host's secret manager.
5. Add audit logging that records access without recording sensitive content.
6. Write the threat model and get it reviewed before the first protected layer ships.

## AI-assisted development

Most of this code was written by an AI coding agent in one session. Treat that as a reason for more review, not less.

- **Human review before production.** Changes arrive as pull requests. A person reads and merges them. The branch protection to enforce that is a repository setting to turn on.
- **Automated checks are evidence, not proof.** Type checks, lint, unit tests, browser tests, a build and a dependency audit run on every push. Tests written by the same agent that wrote the code share its blind spots.
- **Agents work under `AGENTS.md`**: no invented data, public data only, no secrets, no deployment, stop and ask before raising the data risk level.
- **Dependencies suggested by an agent** are checked for existence, maintenance and licence before they are added (a mistyped or invented package name is a real supply-chain risk).
- **Reproducibility.** The lockfile, the committed data snapshots and the recorded source hashes mean a build can be reproduced and a change traced.
- **Ownership.** Production approval and operational ownership rest with the district.

References: [OWASP Secure Coding with AI](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html), [OWASP SAMM guidance for AI-assisted development](https://owaspsamm.org/docs/guides/ai-assisted-development/).
