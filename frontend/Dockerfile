# Stage 1: Build React app
FROM node:22-slim AS builder
ARG VITE_TURNSTILE_SITE_KEY
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# Stage 2: Serve with Nginx
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html

# Run as the image's unprivileged nginx user. Neither nginx.conf (the one docker-compose.yml mounts) has a `pid`
# line, so nginx writes the built-in /run/nginx.pid (and deletes it on stop, so it must own the directory), and it
# creates its temporary directories in /var/cache/nginx. Both directories are root-owned in the base image. The config itself needs no change, so this image runs with any release's
# nginx.conf. Port 80: see `sysctls` in docker-compose.yml.
RUN chown nginx:nginx /run /var/cache/nginx
USER nginx

EXPOSE 80
