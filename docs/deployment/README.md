# Running District Atlas on a district server

District Atlas is a folder of static files. The simplest way to host it internally is the
container in this repository: the built site served by nginx, running as an unprivileged
user, with no database, no secrets and no need for outbound network access.

Hosting it is the district's decision. Passing checks is not approval for wider use; the
first release is meant for IT and for screens in the IT office.

## Start it

On any machine with Docker (or Podman) and a copy of this repository:

```sh
docker compose up -d --build
```

The site is then at `http://<server>:8080/`. The build takes a few minutes the first
time. Check it with `curl http://localhost:8080/healthz`, which answers `ok`.

## Update it

```sh
git pull
docker compose up -d --build
```

The old container keeps serving until the new image is built. Browsers pick up the new
version on their next reload.

## A wall screen

Point the screen's browser, in kiosk or full-screen mode, at:

```
http://<server>:8080/#/display?tour=on&theme=auto
```

`theme=auto` uses City lights after sunset and the saved theme by day. Other options are
listed in the README. The tour loads the terrain data (8 MB) once per page load, so a
small PC or a recent stick computer is enough; a GPU that supports WebGL2 is required.

## HTTPS and a name

The container speaks plain HTTP on port 8080 and expects the district's reverse proxy or
load balancer to sit in front of it with a certificate and a name such as
`atlas.<district domain>`. Nothing in the app depends on its address, so it can also be
served under a path.

## On Railway

The same Dockerfile runs on Railway, and the container listens on whatever `PORT` Railway
gives it.

1. In Railway, create a project, choose "Deploy from GitHub repo" and pick this repository
   and branch. Railway finds the Dockerfile and builds it; there is nothing to configure
   in the repository.
2. In the service's settings, under Networking, generate a domain.
3. Optional: set the healthcheck path to `/healthz`, so a new deployment only takes over
   once it answers.

Every push to that branch then redeploys.

Two things to decide before you do this:

- **A Railway domain is public.** Anyone with the address can open the site. The data is
  public, but the app also carries the district's and schools' logos and has not been
  reviewed outside IT. Railway has no built-in sign-in for a static site.
- **Never add internal data to a copy hosted this way** (see the last section).

## Without Docker

Run `npm ci && npm run build` anywhere with Node 22 and copy the `dist/` folder into IIS,
nginx or any web server. Add a MIME type for `.pmtiles` (`application/octet-stream`); IIS
does not serve unknown extensions by default. `deploy/nginx.conf.template` shows the headers worth
copying, in particular the content security policy.

## What the container does and does not protect

- It serves only what is in `dist/`. There is nothing to log in to and nothing to steal
  beyond the public data and the district's logos.
- The content security policy lets the page load only its own files. The app makes no
  requests to other hosts.
- It does **not** restrict who can open it. On the internal network that means anyone on
  that network. Everything in this release is public information, so that is acceptable
  today.

## Before any internal data is added

Ticket counts, technician assignments and similar data must not be added to this static
site: a static site sends everything it has to every browser, and hiding a layer in the
interface does not protect it. That phase needs, at least:

1. Sign-in with district accounts (Entra ID or Google) in front of the app, enforced by
   the proxy or a small server, not by the page.
2. A server-side API that returns only what the signed-in person may see, with the
   source systems' credentials kept on the server.
3. A review of the security architecture, as the project brief requires
   (`docs/security/README.md`).

The container and the internal host carry over to that phase; the static-only design does
not.
