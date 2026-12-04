# Builds this district's copy of District Atlas: the public platform at the version
# named in platform.ref, with this pack as its district/ folder.
#
#   docker build -t district-atlas . && docker run -d -p 8080:8080 district-atlas
#
# Works the same on Railway: point a service at this repository.

FROM node:22-alpine AS build
ARG PLATFORM_REPO=https://github.com/jgmachine/district-atlas.git
RUN apk add --no-cache git
COPY platform.ref /tmp/platform.ref
RUN git clone --depth 1 --branch "$(tr -d '[:space:]' < /tmp/platform.ref)" "$PLATFORM_REPO" /app
WORKDIR /app
COPY . /app/district
RUN npm ci && npm run build && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:stable-alpine
ENV PORT=8080
COPY --from=build /app/deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
