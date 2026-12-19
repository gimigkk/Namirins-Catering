FROM node:20-alpine AS frontend
WORKDIR /app
COPY fs/frontend/package*.json ./
RUN npm ci
COPY fs/frontend/ ./
RUN npm run build

FROM caddy:2-alpine
COPY --from=frontend /app/dist /srv
COPY infra/Caddyfile /etc/caddy/Caddyfile
