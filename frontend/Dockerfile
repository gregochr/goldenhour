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

EXPOSE 80
