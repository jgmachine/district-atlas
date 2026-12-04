# District Atlas as one small container: the built site served by nginx.
#
#   docker build -t district-atlas .
#   docker run -d --name district-atlas --restart unless-stopped -p 8080:8080 district-atlas
#
# On Railway: point a service at this repository; it builds this Dockerfile by itself.
#
# The image holds only static files. It needs no database, no secrets and no outbound
# network, and it runs as an unprivileged user. See docs/deployment/README.md.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:stable-alpine
# The port to listen on. Hosts such as Railway set PORT themselves; 8080 is the default.
ENV PORT=8080
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
