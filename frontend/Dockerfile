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

# Run as the image's unprivileged nginx user. The nginx.conf that docker-compose.yml mounts has no `pid` line,
# so nginx writes the built-in /run/nginx.pid and deletes it on stop, which needs it to own the directory. It
# creates its temporary directories in /var/cache/nginx. The base image leaves both directories to root.
# The config needs nothing else from this image, so it runs with any release's nginx.conf.
# Port 80: see `sysctls` in docker-compose.yml.
RUN chown nginx:nginx /run /var/cache/nginx
USER nginx

EXPOSE 80
